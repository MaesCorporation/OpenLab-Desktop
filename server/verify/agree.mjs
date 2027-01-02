// The same figure in two files says the same thing: a report and its slides, a table and its summary.
import path from 'node:path';
import { extractDocumentText } from '../rag/extract.mjs';
import { tr } from '../i18n.mjs';
import { numbersIn } from './numbers.mjs';

const KINDS = new Set(['docx', 'pptx', 'pdf', 'md', 'csv', 'xlsx']);
/** « Budget total : 12 400 € », or a line of a table with one figure. Nothing else: a sentence says too many things. */
const LINE = /^[\s|*#•\-–]*(\p{L}[^:|=;\t\n]{3,70}?)\**\s*[:|=;\t]\s*\**\s*([-−]?\d[\d\s.,]*)\s*(€|\$|%|k€|M€|euros?|dollars?)?\**[\s|.;]*$/u;
const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const unit = (u) => ({ euro: '€', euros: '€', dollar: '$', dollars: '$' })[u] || u || '';

/** @returns {Map<string, {label:string, value:number, shown:string}>} a label said twice with two values is left out: it is not one figure */
export function figuresOf(text) {
  const out = new Map();
  const unsure = new Set();
  for (const line of String(text).split('\n')) {
    const m = LINE.exec(line);
    if (!m) continue;
    const [value] = numbersIn(m[2]);
    const key = `${plain(m[1])} ${unit(m[3])}`;
    if (value === undefined || !plain(m[1])) continue;
    if (out.has(key) && out.get(key).value !== value) unsure.add(key);
    out.set(key, { label: m[1].trim(), value, shown: `${m[2].trim()}${m[3] ? ` ${m[3]}` : ''}` });
  }
  for (const k of unsure) out.delete(k);
  return out;
}

/**
 * @param {{name:string, data:Buffer}[]} files
 * @returns {Promise<{shared:number, apart:string[]}>} `shared`: figures found in several files; `apart`: those that differ, in words
 */
export async function agree(files) {
  const read = [];
  for (const f of files.filter((x) => KINDS.has(path.extname(x.name).slice(1).toLowerCase())).slice(0, 12)) {
    const text = await extractDocumentText({ filename: f.name, data: f.data }).then((r) => r.text, () => '');
    if (text) read.push({ name: f.name, figures: figuresOf(text) });
  }
  const apart = [];
  let shared = 0;
  const seen = new Set();
  for (const a of read)
    for (const [key, x] of a.figures) {
      if (seen.has(key)) continue;
      const others = read.filter((b) => b !== a && b.figures.has(key));
      if (!others.length) continue;
      seen.add(key);
      shared++;
      const off = others.find((b) => b.figures.get(key).value !== x.value);
      if (off) apart.push(tr(`« ${x.label} » : ${x.shown} dans ${a.name}, ${off.figures.get(key).shown} dans ${off.name}`, `“${x.label}”: ${x.shown} in ${a.name}, ${off.figures.get(key).shown} in ${off.name}`));
    }
  return { shared, apart };
}
