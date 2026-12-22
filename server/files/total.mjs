// The figures of the files a model makes, checked by the code.
// The user asked for a total, and the table the model made has none, whatever the answer says of it: seen by adding the
// figures up. Asked for once; when it is still not there, OpenLab says so.
import { tr } from '../i18n.mjs';
import { numbersIn } from '../projects/studies.mjs';
import { extOf, readCsv, readXlsx } from './preview.mjs';
import { sheetsOf } from './write.mjs';

const TOTAL = /(?<!\p{L})(?:totaux|totals?|sommes?|sum)(?!\p{L})/iu;
/** A cell that holds one amount, and nothing else. */
const numberOf = (c) => (/^[\s€$£%\d.,+−-]+$/.test(String(c ?? '')) ? (numbersIn(c)[0] ?? NaN) : NaN);

/** The columns of amounts: the numbers of the lines (1, 2, 3…) are not amounts. `running`: it adds up another column. */
function columnsOf(rows) {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const all = Array.from({ length: width }, (_, c) => rows.map((r) => numberOf(r[c])));
  return all
    .map((col) => ({ col, some: col.filter(Number.isFinite) }))
    .filter(({ some }) => some.length >= 3 && some.length >= (rows.length - 1) * 0.8 && !some.every((n, i) => n === some[0] + i))
    .map(({ col, some }) => ({
      sum: some.reduce((x, y) => x + y, 0),
      zeros: some.every((n) => n === 0),
      running: all.some((o) => {
        if (o === col) return false;
        const steps = col.map((n, i) => n - col[i - 1] - o[i]).filter(Number.isFinite);
        return steps.length >= 2 && steps.length >= some.length - 1 && steps.every((d) => Math.abs(d) <= 0.02);
      }),
    }));
}
/** Sheet by sheet. */
async function tablesOf({ name, data }) {
  const ext = extOf(name);
  if (ext === 'csv' || ext === 'tsv') return [readCsv(data.toString('utf8').replace(/^\ufeff/, '')).rows];
  return ext === 'xlsx' ? (await readXlsx(data)).sheets.map((s) => s.rows) : [];
}
// A cent for each line: amounts are often rounded one by one.
const same = (a, b, rows) => Math.abs(a - b) <= 0.01 * Math.max(1, rows.length);
/** The sums of a table whose line "Total" holds something else, such as the sum of its running total; null when it is right. */
function wrongIn(rows) {
  const isTotal = (r) => r.some((c) => typeof c === 'string' && Number.isNaN(numberOf(c)) && TOTAL.test(c));
  const lines = rows
    .slice(1)
    .filter(isTotal)
    .flatMap((r) => r.map(numberOf).filter(Number.isFinite));
  const body = [rows[0], ...rows.slice(1).filter((r) => !isTotal(r))];
  const columns = columnsOf(body);
  const sums = columns.filter((c) => !c.running).map((c) => c.sum);
  // Formulas that aim at the wrong cells: a whole table of zeros.
  if (columns.length && columns.every((c) => c.zeros)) return { sums: [0], rows: body.length - 1, written: 0, zeros: true };
  if (!lines.length || !sums.length) return null;
  const runs = columns.filter((c) => c.running).map((c) => c.sum);
  const right = lines.some((n) => sums.some((s) => same(n, s, body))) && !lines.some((n) => runs.some((s) => same(n, s, body)));
  return right ? null : { sums, rows: body.length - 1, written: lines[0] };
}

/**
 * @param {{asked:string, text:string, files:{name:string, data:Buffer}[]}} p `files`: made during this answer, the latest last
 * @returns {Promise<{none:string[], wrong:{name:string, sums:number[], rows:number, written:number}[]}>} the tables without the total that was asked for, and
 *   those where it is not the sum of the amounts
 */
export async function withoutTotal({ asked, text, files }) {
  const out = { none: [], wrong: [] };
  if (!TOTAL.test(asked)) return out;
  const said = numbersIn(text);
  for (const f of new Map(files.map((x) => [x.name, x])).values()) {
    try {
      const tables = await tablesOf(f);
      const rows = tables.flat();
      if (rows.length < 4) continue;
      if (rows.flat().some((c) => TOTAL.test(String(c ?? '')))) {
        const wrong = tables.map(wrongIn).find(Boolean);
        if (wrong) out.wrong.push({ name: f.name, ...wrong });
        continue;
      }
      // In the answer itself, it is given too.
      const sums = columnsOf(rows).map((c) => c.sum);
      if (sums.length && !sums.some((s) => said.some((n) => same(n, s, rows)))) out.none.push(f.name);
    } catch {
      // damaged or not a table: nothing is said of it
    }
  }
  return out;
}

const plain = (n) => String(Math.round(n * 100) / 100);
export const askTotal = ({ none, wrong }) =>
  [
    tr('[Vérification d’OpenLab]', '[Check by OpenLab]'),
    none.length && tr(`Le total demandé n’est pas dans ${none.join(', ')}.`, `The total asked for is not in ${none.join(', ')}.`),
    ...wrong.map(({ name, sums, rows, written, zeros }) =>
      zeros
        ? tr(
            `Dans ${name}, tous les montants sont à 0 : ses formules visent de mauvaises cellules. La ligne 1 porte les titres, les données commencent à la ligne 2. Écris dans les cellules les montants calculés par le programme.`,
            `In ${name}, all the amounts are 0: its formulas aim at the wrong cells. Line 1 holds the headings, the data start at line 2. Write in the cells the amounts worked out by the program.`
          )
        : tr(
            `Dans ${name}, le total écrit est ${plain(written)}, mais la somme de ses ${rows} lignes est ${sums.map(plain).join(' ou ')}. Il manque une ligne, ou un montant est faux, ou tu as additionné une colonne de cumul. La ligne « Total » vient après la dernière ligne, elle n’en remplace aucune.`,
            `In ${name}, the total written is ${plain(written)}, but the sum of its ${rows} lines is ${sums.map(plain).join(' or ')}. A line is missing, or an amount is wrong, or you added up a running total. The line “Total” comes after the last line, it replaces none.`
          )
    ),
    tr(
      'Refais ces fichiers sous le même nom avec une dernière ligne « Total », et mets-le aussi dans les autres fichiers demandés. Puis réponds en une ou deux phrases.',
      'Make these files again under the same name with a last line “Total”, and put it in the other files asked for too. Then answer in one or two sentences.'
    ),
  ]
    .filter(Boolean)
    .join(' ');
export const noTotal = ({ none, wrong }) =>
  [
    none.length &&
      tr(
        `**Vérifié par OpenLab :** le total demandé n’est pas dans ${none.join(', ')}.`,
        `**Checked by OpenLab:** the total asked for is not in ${none.join(', ')}.`
      ),
    ...[false, true].map((zeros) => {
      const names = wrong.filter((w) => Boolean(w.zeros) === zeros).map((w) => w.name);
      if (!names.length) return '';
      return zeros
        ? tr(
            `**Vérifié par OpenLab :** tous les montants de ${names.join(', ')} sont à 0.`,
            `**Checked by OpenLab:** all the amounts of ${names.join(', ')} are 0.`
          )
        : tr(
            `**Vérifié par OpenLab :** le total écrit dans ${names.join(', ')} n’est pas la somme des montants.`,
            `**Checked by OpenLab:** the total written in ${names.join(', ')} is not the sum of the amounts.`
          );
    }),
  ]
    .filter(Boolean)
    .join('\n\n');

/** The cells of a table, one on each line: a comma between two of them is no decimal one. */
export const cellsOf = (name, content) =>
  ['csv', 'tsv', 'xlsx'].includes(extOf(name)) && typeof content === 'string'
    ? sheetsOf(content)
        .flatMap((s) => s.rows.flat())
        .join('\n')
    : content;
/** What the tables among these files hold, as words. */
export async function figuresOf(files) {
  const out = [];
  for (const f of files)
    try {
      out.push((await tablesOf(f)).flat(2).join('\n'));
    } catch {
      // damaged: nothing to read in it
    }
  return out;
}
/**
 * What a file made by a tool holds, for the model to speak of it without making it up. An online model only gets its
 * headings and its size.
 */
export async function glimpse(f, { whole = true } = {}) {
  const ext = extOf(f.name);
  const about = { name: f.name, size: f.data.length };
  try {
    if (['csv', 'tsv', 'xlsx'].includes(ext)) {
      const rows = (await tablesOf(f))[0] || [];
      return {
        ...about,
        lines: rows.length,
        ...(whole
          ? {
              beginning: rows
                .slice(0, 30)
                .map((r) => r.join(' ; '))
                .join('\n')
                .slice(0, 2000),
            }
          : { columns: (rows[0] || []).join(' ; ').slice(0, 300) }),
      };
    }
    if (whole && ['txt', 'md', 'json', 'html', 'xml', 'log'].includes(ext)) return { ...about, beginning: f.data.subarray(0, 2000).toString('utf8') };
  } catch {
    // damaged, or of another kind: its name and its size say enough
  }
  return about;
}
export const joinedNote = () =>
  tr(
    'Ces fichiers existent déjà et sont joints à ta réponse. Ne les refais pas. Donne leur nom, sans lien.',
    'These files already exist and are joined to your answer. Do not make them again. Give their names, no link.'
  );

/** Those whose total is there and right, to make again the ones where it is not. */
export async function rightTables(files) {
  const out = [];
  for (const f of files)
    try {
      const tables = await tablesOf(f);
      if (
        tables.some((rows) =>
          rows
            .slice(1)
            .flat()
            .some((c) => TOTAL.test(String(c ?? '')))
        ) &&
        !tables.some((rows) => rows.length && wrongIn(rows))
      )
        out.push({ ...f, columns: tables[0][0].length });
    } catch {
      // damaged
    }
  return out;
}

/** A table that a model writes over the one of a tool: more than a third of its cells were never read anywhere. */
export function notFrom(cells, texts) {
  const read = texts.map(lines).join('\n').toLowerCase();
  const numbers = new Set(numbersIn(read));
  const all = String(cells)
    .split('\n')
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  const unread = all.filter((c) => (Number.isFinite(numberOf(c)) ? !numbers.has(numberOf(c)) : !read.includes(c)));
  return unread.length > all.length / 3;
}

const lines = (t) => String(t).replace(/\\[nrt]/g, '\n');
/**
 * What can hold amounts that were worked out: all of a table; of a document, its tables and its prices. “Water with 2.5 cm
 * a week” in a guide is what the model knows, not a sum it did in its head.
 */
export const amountsIn = (name, content) =>
  ['csv', 'tsv', 'xlsx'].includes(extOf(name))
    ? cellsOf(name, content)
    : lines(content)
        .split('\n')
        .filter((l) => /\|.*\||[€$£]|\b(?:euros?|dollars?|EUR|USD)\b/i.test(l))
        .join('\n');
/**
 * Amounts that come from nothing: neither the request, nor what was read, nor a program.
 * @param {string} content a table, a document or, with `code`, a program that would only copy them
 * @param {string[]} texts what they may come from
 */
export function madeUp(content, texts, { code = false } = {}) {
  // "3,330.75" and "2 315" are one amount, or a line and its amount: both are looked for.
  const there = texts
    .map((t) => lines(t).slice(0, 200_000))
    .flatMap((t) => [...numbersIn(t), ...numbersIn(t.replace(/[,\s]/g, ' ; '))])
    .sort((a, b) => a - b);
  const near = (n) => {
    const gap = Number.isInteger(n) ? 0.51 : Number.isInteger(Math.round(n * 1e4) / 1e3) ? 0.051 : 0.0051;
    let [lo, hi] = [0, there.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (there[mid] < n - gap) lo = mid + 1;
      else hi = mid;
    }
    return there[lo] <= n + gap;
  };
  // The numbers of the lines and the years are not amounts; nor are the sizes, colours and rates of a program.
  const aside = (n) => (code ? Math.abs(n) < 10 || Number.isInteger(n * 2) : Number.isInteger(n) && (Math.abs(n) <= 100 || (n >= 1900 && n <= 2100)));
  const known = (n) => aside(n) || near(n);
  const out = new Set();
  // A formula is worked out by OpenLab. In a program, a comma always parts two values: 50,700 is a place on a page.
  const text = code ? lines(content).replaceAll(',', ' , ') : lines(content).replace(/=[^;\n|]*/g, ' ');
  for (const [token] of text.matchAll(/(?<![\p{L}\p{N}.,])[-−]?\d+(?:[ \u202f\u00a0]\d{3}(?!\d))*(?:[.,]\d+)*/gu)) {
    const whole = numbersIn(token)[0];
    const parts = token.split(',').flatMap((p) => numbersIn(p));
    if (known(whole) || (parts.length > 1 && known(parts[0]) && parts.slice(1).every(near))) continue;
    for (const n of parts.length > 2 || (parts.length > 1 && token.includes('.')) ? parts : [whole]) if (!known(n)) out.add(n);
  }
  return out.size;
}
/**
 * A table written in the answer whose amounts are not those of the files under it: the files are right, it goes.
 * @param {{text:string, texts:string[], files:{name:string, data:Buffer}[]}} p `texts`: what its amounts may come from too
 * @returns {Promise<{text:string, cut:string[]}>}
 */
export async function withoutGuesses({ text, texts, files }) {
  const cells = [];
  for (const f of files)
    try {
      for (const rows of await tablesOf(f)) {
        cells.push(...rows.flat());
        // A running total of these amounts is right too, though the file does not hold it.
        for (let c = 0; c < Math.max(0, ...rows.map((r) => r.length)); c++) {
          let sum = 0;
          for (const r of rows) if (Number.isFinite(numberOf(r[c]))) cells.push((sum += numberOf(r[c])).toFixed(2));
        }
      }
    } catch {
      // damaged: it says nothing
    }
  if (cells.filter((c) => Number.isFinite(numberOf(c))).length < 3) return { text, cut: [] };
  const from = [...texts, cells.join('\n')];
  const cut = [];
  const left = text.replace(/```[^\n]*\n[\s\S]*?(?:```|$)|(?:^[ \t]*\|.*\|[ \t]*(?:\n|$)){3,}/gm, (block) => {
    if (madeUp(block.replaceAll('|', ' | '), from) < 3) return block;
    cut.push(block);
    return '';
  });
  return {
    text: cut.length
      ? left
          .replace(/<\/?files>/g, '')
          .replace(/\n{3,}/g, '\n\n')
          .trim()
      : text,
    cut,
  };
}
export const tableCut = () =>
  tr(
    '**Vérifié par OpenLab :** un tableau de cette réponse a été retiré, ses montants n’étaient pas ceux des fichiers. Les fichiers font foi.',
    '**Checked by OpenLab:** a table was taken out of this answer, its amounts were not those of the files. The files are the reference.'
  );
export const askProgram = () =>
  tr(
    'Refusé : plusieurs de ces montants ont été calculés de tête. Ne calcule jamais de tête. Écris un programme (sandbox_run) qui part des nombres de la demande et calcule chaque montant, par exemple montant = 300 * 1.05 ** i, puis crée lui-même les fichiers. Dans un tableau, tu peux aussi écrire des formules, comme =B2*1.05 et =SUM(B2:B13).',
    'Refused: several of these amounts were worked out in your head. Never do that. Write a program (sandbox_run) that starts from the numbers of the request and works out each amount, for example amount = 300 * 1.05 ** i, then makes the files itself. In a table, you can also write formulas, such as =B2*1.05 and =SUM(B2:B13).'
  );
export const alreadyRight = (names) =>
  tr(
    `Refusé : ces montants ont été calculés de tête, et ton programme a déjà calculé ${names.join(', ')}. Garde ces fichiers : ils sont joints à ta réponse. S’il manque un total, corrige le programme et relance-le. Sinon, réponds en une ou deux phrases.`,
    `Refused: these amounts were worked out in your head, and your program has already worked out ${names.join(', ')}. Keep these files: they are joined to your answer. If a total is missing, correct the program and run it again. Otherwise, answer in one or two sentences.`
  );
/** The same file by a tool, before: words of the model do not take its place. */
export const madeByTool = (name) =>
  tr(
    `Refusé : ${name} existe déjà. Un outil l’a fait, il est joint à ta réponse, et ce contenu-ci ne vient pas de lui. S’il faut vraiment le changer, écris un programme (sandbox_run) qui ouvre ce fichier, dans ton dossier ou dans entrees/. Sinon, garde-le et réponds en une ou deux phrases, en donnant son nom.`,
    `Refused: ${name} already exists. A tool made it, it is joined to your answer, and this content does not come from it. If it really has to change, write a program (sandbox_run) that opens this file, in your folder or in entrees/. Otherwise keep it, and answer in one or two sentences, giving its name.`
  );
export const byHand = (names) =>
  tr(
    `**Vérifié par OpenLab :** les montants de ${names.join(', ')} viennent du modèle lui-même, sans programme ni source. Vérifiez-les avant de vous en servir.`,
    `**Checked by OpenLab:** the amounts of ${names.join(', ')} come from the model itself, with no program and no source. Check them before you use them.`
  );
