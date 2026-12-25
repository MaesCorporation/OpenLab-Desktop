// The figures of a study: worked out by a program in the closed box, never by a model in its head. A second program,
// written without seeing the first, does it again. What both find is the only table of the report and of its files.
import { readCsv } from '../files/preview.mjs';
import { getServerLang, tr } from '../i18n.mjs';
import { numbersIn } from '../projects/studies.mjs';
import { BASE } from './roles.mjs';

const ASKS =
  /calcul|chiffr(?:e|age)|tableau|budget|co[uû]te?|combien|mensualit|rentab|pr[ée]vision|projection|simul|estime|total|excel|xlsx?|csv|marge|amorti|int[ée]r[êe]ts|pourcent|par mois|par an|comput|forecast|how much|table|spreadsheet|per month|per year|margin|instal?ment|break.?even/i;
const TABLES = /\b(xlsx?|excel|csv)\b/i;

/** Is there something to compute, with something to compute it from? */
export const toCompute = (question, documents = '') =>
  ASKS.test(question) && (numbersIn(question).length >= 2 || (TABLES.test(question) && (numbersIn(question).length > 0 || numbersIn(documents).length > 3)));

/** The program in an answer: the longest block of code, else the whole answer when it is one. */
export function programIn(body) {
  const blocks = [...String(body).matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const best = blocks.sort((a, b) => b.length - a.length)[0] || (/console\.log\s*\(/.test(body) ? String(body) : '');
  return /console\.log\s*\(/.test(best) ? best.trim() : '';
}

const asNumber = (cell) => {
  const t = String(cell)
    .trim()
    .replace(/[\s  €$%]/g, '');
  return /^[-+]?\d+(?:[.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : null;
};

/**
 * The table a program printed. Throws, in words a model can act on, when it is not one.
 * @returns {{columns:string[], rows:(string|number)[][]}}
 */
export function tableOf(output) {
  const lines = String(output)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.includes(';'));
  if (lines.length < 2) throw new Error('no table: print the titles then each row with console.log, the cells separated by ";"');
  const { rows } = readCsv(lines.join('\n'));
  const [columns, ...data] = rows.map((r) => r.map((c) => String(c ?? '').trim()));
  if (columns.length < 2) throw new Error('the table needs two columns at least');
  if (data.some((r) => r.length !== columns.length)) throw new Error('every row must have as many cells as there are titles');
  if (data.length > 400) throw new Error('too many rows: 400 at most');
  if (data.flat().some((c) => /^(nan|undefined|null|[-+]?infinity|\[object)/i.test(c)))
    throw new Error('a cell holds NaN, undefined or null: the calculation is wrong');
  const out = data.map((r) => r.map((c, i) => (i === 0 && !/^\d+$/.test(c) ? c : (asNumber(c) ?? c))));
  if (!out.some((r) => r.slice(1).some((c) => typeof c === 'number'))) throw new Error('no number in the table');
  return { columns, rows: out };
}

/** Results typed in the program instead of being worked out: more than half of them are written in its code. */
export function copied(table, code, given = []) {
  const known = new Set([...given, 0, 1]);
  const written = new Set(numbersIn(code.replace(/(\d)_(\d)/g, '$1$2')));
  const cells = [...new Set(table.rows.flatMap((r) => r.slice(1)).filter((c) => typeof c === 'number' && !known.has(c)))];
  return cells.length > 3 && cells.filter((c) => written.has(c)).length > cells.length / 2;
}

/** What the program starts from that nobody gave and no source says: shown as an assumption. */
export function assumed(code, texts) {
  const bare = code
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
    .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, ' ')
    .replace(/(\d)_(\d)/g, '$1$2');
  const there = new Set(texts.flatMap((t) => numbersIn(String(t))));
  const out = [];
  for (const m of bare.matchAll(/(?:(?:const|let|var)\s+)?([A-Za-z_$][\w$]*)\s*[:=]\s*(\d+(?:\.\d+)?)(?![\w.])/g)) {
    const n = Number(m[2]);
    // 0.05 is the 5 % of the question; 1.05 too.
    const same = [n, round(n * 100), round((n - 1) * 100)];
    if (n === 0 || n === 1 || same.some((x) => there.has(x)) || /^(i|j|k|n|m|index|decimals?|digits?)$/i.test(m[1])) continue;
    out.push({ name: m[1], value: n });
  }
  return out.slice(0, 8);
}

export const round = (n, d = 2) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;

/** Cells where two tables disagree, beyond the rounding of a cent. null: they do not speak of the same thing. */
export function differences(a, b) {
  const numbers = (t) => t.rows.map((r) => r.map((c) => (typeof c === 'number' ? c : null)));
  const [x, y] = [numbers(a), numbers(b)];
  if (x.length !== y.length || a.columns.length !== b.columns.length) return null;
  const out = [];
  x.forEach((r, i) =>
    r.forEach((v, k) => {
      const w = y[i][k];
      if (v === null && w === null) return;
      if (v === null || w === null || Math.abs(v - w) > 0.011 + Math.abs(v) * 1e-6)
        out.push({ row: String(a.rows[i][0]), column: a.columns[k], first: a.rows[i][k], second: b.rows[i][k] });
    })
  );
  return out;
}

const shown = (c, lang) =>
  typeof c !== 'number'
    ? String(c).replace(/\|/g, '/')
    : c.toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR', { minimumFractionDigits: Number.isInteger(c) ? 0 : 2, maximumFractionDigits: 2 }).replace(/\s/g, ' ');

/** Money and shares keep the same number of decimals all along a column. */
export function markdownOf(table, lang) {
  const decimals = table.columns.map((_, k) => table.rows.some((r) => typeof r[k] === 'number' && !Number.isInteger(r[k])));
  // A year is a name, not a quantity: 2023, never “2 023”.
  const years = table.columns.map((c) => /^(?:ann[ée]es?|years?)$/i.test(c.trim()));
  const cell = (c, k) => {
    if (typeof c === 'number' && years[k] && Number.isInteger(c)) return String(c);
    return typeof c === 'number' && decimals[k] ? shown(Number.isInteger(c) ? c + 1e-9 : c, lang) : shown(c, lang);
  };
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(table.columns.map((c) => c.replace(/\|/g, '/'))), line(table.columns.map(() => '---')), ...table.rows.map((r) => line(r.map(cell)))].join('\n');
}
export const csvOf = (table) =>
  [table.columns, ...table.rows]
    .map((r) => r.map((c) => (typeof c === 'number' ? String(round(c)) : /[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';'))
    .join('\n');

/** Every way the figures of the table can be written in a sentence. */
export const figuresOf = (table) =>
  new Set(table.rows.flatMap((r) => r.filter((c) => typeof c === 'number').flatMap((c) => [c, round(c), round(c, 1), Math.round(c)])));

// --- One table, everywhere ---

const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
/**
 * The tables and the lists of figures a model wrote in a part of the report. The table of the study replaces those that
 * say the same thing; one whose figures nobody knows is taken out of what is established, and marked elsewhere.
 * @param {{known:Set<number>, table?:object, inSources:(numbers:number[], text:string) => boolean, strict?:boolean, see:string, mark:string}} o
 */
export function settleTables(md, { known, table, inSources, strict = false, see, mark }) {
  const lines = String(md)
    // A file written in the text: the real one is joined to the report.
    .replace(/```(?:csv|tsv|text|txt)?[ \t]*\n([\s\S]*?)```/gi, (all, body) => (table && numbersIn(body).length > 3 ? '' : all))
    .split('\n');
  const labels = table ? new Set(table.rows.map((r) => String(r[0]).toLowerCase())) : new Set();
  const cells = table ? [...figuresOf(table)] : [];
  const near = (n) => cells.some((c) => Math.abs(c - n) <= Math.max(1, Math.abs(c) * 0.03));
  const out = [];
  let pointed = false;
  const point = () => {
    if (!pointed) out.push('', `*${see}*`, '');
    pointed = true;
  };
  for (let i = 0; i < lines.length; i++) {
    if (!isRow(lines[i])) {
      const numbers = numbersIn(lines[i].replace(/\[[^\]]*\](?:\([^)]*\))?/g, ' '));
      // "1: 300, 2: 315, 3: 332": the same table, written in a line.
      const strange = numbers.filter((n) => !known.has(n) && Math.abs(n) > 12);
      // A sentence that gives them with their source is an answer, not a second table: what it takes from nowhere else is in
      // the table as it is.
      const cited = strange.filter((n) => inSources([n], lines[i], true));
      const answer = cited.length > 0 && strange.every((n) => cited.includes(n) || cells.some((c) => Math.abs(c) === Math.abs(n)));
      if (table && !answer && strange.length >= 3 && strange.filter(near).length >= strange.length / 2) point();
      else out.push(lines[i]);
      continue;
    }
    const rows = [];
    while (i < lines.length && isRow(lines[i])) rows.push(lines[i++]);
    i--;
    const body = rows.slice(2).map((r) =>
      r
        .trim()
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim())
    );
    const numbers = body.flatMap((r) => r.slice(1)).flatMap((c) => numbersIn(c));
    const same = body.filter((r) => labels.has(r[0].replace(/\*/g, '').toLowerCase())).length;
    if (table && numbers.length && (same >= Math.max(2, body.length / 2) || numbers.filter(near).length >= numbers.length / 2)) point();
    else if (
      !numbers.length ||
      numbers.every((n) => known.has(n)) ||
      inSources(
        numbers.filter((n) => !known.has(n)),
        rows.join('\n')
      )
    )
      out.push(...rows);
    else if (!strict) out.push(...rows, '', `*(${mark})*`);
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The steps of a study that work the figures out: methods of Research (research.mjs). */
export const figures = {
  /** The figures come from a program, when there is something to compute and a box to do it in. */
  _computes(s) {
    const documents = this.sources(s.id, { withText: true })
      .filter((x) => x.kind === 'document')
      .map((x) => x.content)
      .join('\n');
    return Boolean(this.made?.sandbox) && s.freedom.level !== 'read' && toCompute(s.question, documents);
  },

  _calculator(s) {
    const by = (role) => s.team.find((m) => m.role === role);
    return (by('finance') || by('analyst') || by('technology') || s.team.find((m) => !BASE.includes(m.key)) || by('writer') || s.team[0]).key;
  },

  /**
   * The figures: a program written by one member, run in the box, then a second one written by another who does not see
   * the first. When they differ, a third one decides; when nothing agrees, the table says so.
   */
  async _calc(id, step, signal) {
    const s = this._row(id);
    const who = this._memberOf(id, step);
    const other = s.team.find((m) => m.role === 'checker') || s.team.find((m) => m.role === 'critic') || s.team.find((m) => m.key !== who.key) || who;
    const first = await this._compute(id, who, signal);
    if (!first) {
      this._event(id, 'error', {
        author: who.key,
        body: tr(
          'Aucun programme n’a abouti : les chiffres du rapport ne sont pas calculés, ils sont marqués « non vérifié ».',
          'No program worked: the figures of the report are not worked out, they are marked “not verified”.'
        ),
      });
      return;
    }
    const second = await this._compute(id, other, signal, first.table);
    let kept = first;
    let status = 'once';
    let gap = second && differences(first.table, second.table);
    if (second && gap && !gap.length) status = 'twice';
    else if (second) {
      const third = await this._compute(id, who, signal, first.table);
      const like = (x) => third && differences(x.table, third.table)?.length === 0;
      if (like(first) || like(second)) {
        kept = like(first) ? first : second;
        status = 'twice';
      } else status = 'differs';
    }
    if (status !== 'differs') gap = null;
    const { table, code, runId } = kept;
    const texts = [s.question, ...this.sources(id, { withText: true }).map((x) => `${x.content} ${x.snippet}`)];
    const figures = {
      ...table,
      by: kept === second ? other.key : who.key,
      second: second ? other.key : '',
      status,
      run_id: runId,
      copied: kept.copied,
      assumed: assumed(code, texts),
    };
    this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, figures }) });
    if (gap?.length)
      this._event(id, 'disagreement', {
        author: other.key,
        target: who.key,
        body: tr(
          `Mon calcul ne donne pas les mêmes chiffres : ${gap
            .slice(0, 3)
            .map((g) => `${g.row}, ${g.column} : ${g.second} au lieu de ${g.first}`)
            .join(' ; ')}.`,
          `My calculation does not give the same figures: ${gap
            .slice(0, 3)
            .map((g) => `${g.row}, ${g.column}: ${g.second} instead of ${g.first}`)
            .join('; ')}.`
        ),
        data: { status: 'open' },
      });
    this._event(id, 'note', { author: 'orchestrator', body: `${this._figuresNote(s, figures)}\n\n${markdownOf(table, getServerLang())}` });
  },

  /** One program, repaired once with its own error. null: none gave a table. */
  async _compute(id, who, signal, like = null) {
    const s = this._row(id);
    let wrong = '';
    for (let n = 0; n < 3; n++) {
      const body = await this._ask(
        id,
        who,
        [
          tr(
            'Écris UN programme JavaScript court qui calcule les chiffres que demande le sujet. Réponds seulement avec le programme, dans un bloc ```js.',
            'Write ONE short JavaScript program that works out the figures the subject asks for. Answer with the program only, in a ```js block.'
          ),
          tr(
            'Règles : les données viennent du sujet ou du dossier, chacune dans une constante bien nommée ; le programme calcule tout (boucles, formules), n’écris aucun résultat toi-même ; garde tous les chiffres après la virgule pendant le calcul et arrondis à 2 décimales seulement à l’affichage, avec toFixed(2). Affiche avec console.log un seul tableau : les titres des colonnes, puis une ligne par période ou par cas, les cellules séparées par « ; », un point pour les décimales, sans symbole ni unité dans les cellules (mets l’unité dans le titre). Ajoute une ligne Total si elle a un sens. Pas de bibliothèque, pas de fichier, pas de réseau.',
            'Rules: the data come from the subject or the file, each in a well named constant; the program computes everything (loops, formulas), write no result yourself; keep every decimal during the calculation and round to 2 decimals only when printing, with toFixed(2). Print one table with console.log: the titles of the columns, then one line for each period or case, the cells separated by ";", a point for the decimals, no symbol or unit in the cells (put the unit in the title). Add a Total line if it makes sense. No library, no file, no network.'
          ),
          like &&
            tr(
              `Affiche exactement ces colonnes : ${like.columns.join(' ; ')}. Et ces lignes, dans cet ordre : ${like.rows
                .map((r) => r[0])
                .slice(0, 60)
                .join(' ; ')}. Un collègue fait le même calcul de son côté : ne devine pas ses chiffres, calcule.`,
              `Print exactly these columns: ${like.columns.join('; ')}. And these rows, in this order: ${like.rows
                .map((r) => r[0])
                .slice(0, 60)
                .join('; ')}. A colleague does the same calculation apart: do not guess their figures, compute.`
            ),
          wrong &&
            tr(
              `Ton programme précédent n’a pas marché : ${wrong}\nCorrige-le et donne-le en entier.`,
              `Your previous program did not work: ${wrong}\nFix it and give it whole.`
            ),
        ]
          .filter(Boolean)
          .join('\n\n'),
        signal,
        { notes: !like, figures: false }
      );
      const code = programIn(body);
      if (!code) {
        wrong = tr('il n’y avait pas de programme dans ta réponse.', 'there was no program in your answer.');
        continue;
      }
      const where = { conversationId: '', run: { box: `study:${id}` } };
      const args = await this.made.sandbox.prepare({ language: 'javascript', code }, where);
      // No wall on this system: a program would need the consent of the user, a study does not stop for it.
      if (args._risk?.consent === 'ask') return null;
      const r = await this.made.sandbox.run(args, { ...where, author: who.name, model: this._model(s, who), signal });
      signal.throwIfAborted();
      this._event(id, 'run', { author: who.key, data: { run_id: r.run_id } });
      if (r.status !== 'succeeded') {
        wrong = String(r.message || r.output || r.status).slice(-600);
        continue;
      }
      try {
        const table = tableOf(r.output);
        const typed = copied(table, code, []);
        if (typed && n < 2) {
          wrong = tr(
            'les résultats étaient écrits dans le programme au lieu d’être calculés.',
            'the results were written in the program instead of being worked out.'
          );
          continue;
        }
        return { table, code, runId: r.run_id, copied: typed };
      } catch (err) {
        wrong = err.message;
      }
    }
    return null;
  },

  _figuresNote(s, f) {
    const name = (k) => s.team.find((m) => m.key === k)?.name || 'OpenLab';
    return [
      f.copied
        ? tr(`Chiffres fournis par ${name(f.by)}, non calculés : *non vérifié*.`, `Figures given by ${name(f.by)}, not worked out: *not verified*.`)
        : f.status === 'twice'
          ? tr(
              'Calculés par un programme, dans la boîte fermée, puis recalculés par un second programme écrit à part : mêmes résultats.',
              'Worked out by a program, in the closed box, then again by a second program written apart: same results.'
            )
          : f.status === 'differs'
            ? tr(
                `Calculés par le programme de ${name(f.by)}. Celui de ${name(f.second)} donne d’autres chiffres : *non vérifié*, voir les désaccords.`,
                `Worked out by the program of ${name(f.by)}. The one of ${name(f.second)} gives other figures: *not verified*, see the disagreements.`
              )
            : tr(
                'Calculés par un programme, dans la boîte fermée. Le second calcul n’a pas abouti.',
                'Worked out by a program, in the closed box. The second calculation did not work.'
              ),
      f.assumed?.length &&
        tr(
          `Hypothèses de l’équipe, sans source : ${f.assumed.map((a) => `${a.name} = ${a.value}`).join(', ')}.`,
          `Assumptions of the team, without a source: ${f.assumed.map((a) => `${a.name} = ${a.value}`).join(', ')}.`
        ),
    ]
      .filter(Boolean)
      .join(' ');
  },

  /** What may be written without a source: the figures of the subject, and those worked out. */
  _known(s) {
    const f = s.report.figures;
    const own = numbersIn(s.question);
    // `table`: what a recipe read in the documents, or found in the text of the sources, and added up.
    const worked = [...(f && !f.copied && f.status !== 'differs' ? figuresOf(f) : []), ...(s.report.table?.known || []), ...(s.from_id ? this.facts(s.id).flatMap((x) => (x.value === null ? [] : [x.value, Math.abs(x.value)])) : [])];
    // "5,190" in English is read as 5.19.
    return new Set([...own, ...worked, ...(getServerLang() === 'en' ? worked.filter((n) => n >= 1000).map((n) => n / 1000) : [])]);
  },
};
