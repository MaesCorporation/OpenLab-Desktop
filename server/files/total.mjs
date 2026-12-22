// The user asked for a total, and the table the model made has none, whatever the answer says of it: seen by adding the
// figures up. Asked for once; when it is still not there, OpenLab says so.
import { tr } from '../i18n.mjs';
import { numbersIn } from '../projects/studies.mjs';
import { extOf, readCsv, readXlsx } from './preview.mjs';

const TOTAL = /(?<!\p{L})(?:totaux|totals?|sommes?|sum)(?!\p{L})/iu;
/** A cell that holds one amount, and nothing else. */
const numberOf = (c) => (/^[\s€$£%\d.,+−-]+$/.test(String(c ?? '')) ? (numbersIn(c)[0] ?? NaN) : NaN);

/** The sums of the columns of amounts: the numbers of the lines (1, 2, 3…) are not amounts. */
function sumsOf([head, ...rows]) {
  const out = [];
  head.forEach((_, c) => {
    const all = rows.map((r) => numberOf(r[c])).filter(Number.isFinite);
    if (all.length < 3 || all.length < rows.length * 0.8 || all.every((n, i) => n === all[0] + i)) return;
    out.push(all.reduce((a, b) => a + b, 0));
  });
  return out;
}

/**
 * @param {{asked:string, text:string, files:{name:string, data:Buffer}[]}} p `files`: made during this answer, the latest last
 * @returns {Promise<string[]>} the tables without the total that was asked for
 */
export async function withoutTotal({ asked, text, files }) {
  if (!TOTAL.test(asked)) return [];
  const said = numbersIn(text);
  const out = [];
  for (const f of new Map(files.map((x) => [x.name, x])).values()) {
    try {
      const ext = extOf(f.name);
      const rows =
        ext === 'csv' || ext === 'tsv'
          ? readCsv(f.data.toString('utf8').replace(/^\ufeff/, '')).rows
          : ext === 'xlsx'
            ? (await readXlsx(f.data)).sheets.flatMap((s) => s.rows)
            : [];
      if (rows.length < 4 || rows.flat().some((c) => TOTAL.test(String(c ?? '')))) continue;
      // A cent for each line: amounts are often rounded one by one. In the answer itself, it is given too.
      const sums = sumsOf(rows);
      if (sums.length && !sums.some((s) => said.some((n) => Math.abs(n - s) <= 0.01 * rows.length))) out.push(f.name);
    } catch {
      // damaged or not a table: nothing is said of it
    }
  }
  return out;
}

export const askTotal = (names) =>
  tr(
    `[Vérification d’OpenLab] Le total demandé n’est pas dans ${names.join(', ')}. Refais ces fichiers sous le même nom avec une dernière ligne « Total », et mets-le aussi dans les autres fichiers demandés. Puis réponds en une ou deux phrases.`,
    `[Check by OpenLab] The total asked for is not in ${names.join(', ')}. Make these files again under the same name with a last line “Total”, and put it in the other files asked for too. Then answer in one or two sentences.`
  );
export const noTotal = (names) =>
  tr(
    `**Vérifié par OpenLab :** le total demandé n’est pas dans ${names.join(', ')}.`,
    `**Checked by OpenLab:** the total asked for is not in ${names.join(', ')}.`
  );
