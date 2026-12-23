// The figures of a study: worked out by a program in the closed box, never by a model in its head. A second program,
// written without seeing the first, does it again. What both find is the only table of the report and of its files.
import { readCsv } from '../files/preview.mjs';
import { numbersIn } from '../projects/studies.mjs';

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
  const cell = (c, k) => (typeof c === 'number' && decimals[k] ? shown(Number.isInteger(c) ? c + 1e-9 : c, lang) : shown(c, lang));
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
      if (table && strange.length >= 3 && strange.filter(near).length >= strange.length / 2) point();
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
