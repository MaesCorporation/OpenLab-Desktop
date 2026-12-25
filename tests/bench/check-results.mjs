// Reads again the files made by results.mjs, as somebody who opens them: is each figure a fact of the study, the same in every
// result, with its state; and does no mark, no source of OpenLab's own stay in clear?
//
//   node tests/bench/check-results.mjs <folder>
import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown } from '../../server/files/change.mjs';
import { readXlsx } from '../../server/files/preview.mjs';
import { numbersIn } from '../../server/projects/studies.mjs';
import { figuresOf, unitOf } from '../../server/research/facts.mjs';

const out = process.argv[2];
const facts = JSON.parse(fs.readFileSync(path.join(out, 'facts.json'), 'utf8')).filter((f) => f.value !== null);
const own = new Set(numbersIn(JSON.parse(fs.readFileSync(path.join(out, 'study.json'), 'utf8')).question));
const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a));
const of = (f) => {
  const u = unitOf(f.unit);
  return facts.filter((x) => near(Math.abs(x.value) * unitOf(x.unit).scale, Math.abs(f.value) * u.scale) && unitOf(x.unit).base === u.base);
};
const FLAG = /non vérifié|not verified|hypothèse|hypothesis/i;

/** The lines of a file, as they are read. */
async function linesOf(file) {
  const data = fs.readFileSync(file);
  if (file.endsWith('.html')) {
    const page = JSON.parse(/var PROTO = (\{[\s\S]*?\n\});\n/.exec(data.toString('utf8'))?.[1] || '{"screens":[]}');
    return page.screens.flatMap((s) => [s.title, s.intro, s.button, ...(s.points || []).flatMap((p) => [p.title, p.text])]);
  }
  if (file.endsWith('.xlsx')) return (await readXlsx(data)).sheets.flatMap((s) => s.rows.map((r) => ({ cells: r })));
  if (file.endsWith('.pdf')) {
    const { getDocumentProxy, extractText } = await import('unpdf');
    // Lines are cut by the page: read whole.
    return [(await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: true })).text.replace(/\s+/g, ' ')];
  }
  return (await toMarkdown(data, path.basename(file))).split('\n');
}

const seen = new Map();
let wrong = 0;
for (const result of fs.readdirSync(out)) {
  const folder = path.join(out, result);
  if (!fs.existsSync(path.join(folder, 'result.json'))) continue;
  for (const name of fs.readdirSync(folder).filter((n) => /\.(docx|pptx|pdf|xlsx|html)$/.test(n))) {
    const odd = [];
    const count = { fact: 0, flagged: 0, own: 0 };
    let sources = false;
    for (const line of await linesOf(path.join(folder, name))) {
      if (line.cells) {
        // A line of a budget: its numbers are facts, or it says its state and its amount is its price by its quantity.
        const cells = line.cells.map((c) => c?.value ?? c?.v ?? c ?? '');
        const numbers = cells
          .map((c) => (typeof c === 'number' ? c : Number(String(c).replace(',', '.'))))
          .filter((n, i) => Number.isFinite(n) && String(cells[i]).trim() !== '' && Math.abs(n) > 12 && !(n >= 1900 && n <= 2100));
        // Price, what it is for, quantity, amount; the price of a year counts for a twelfth.
        const [a, , b, c] = cells.slice(2, 6).map((x) => Number(String(x).replace(',', '.')));
        for (const n of numbers) {
          if (facts.some((f) => near(f.value, n))) count.fact++;
          else if ((near(a * b, c) || near(Math.round((a * b * 100) / 12) / 100, c)) && n === c) count.fact++;
          // The money since the start, month by month: worked out by the sheet, and checked by ticked.mjs.
          else if (cells.length === 6 && n === cells.at(-1) && Number.isInteger(cells[0])) count.fact++;
          else if (!cells.some((x) => /\d{4}-\d\d/.test(String(x)))) odd.push(`${n} in ${JSON.stringify(cells).slice(0, 120)}`);
        }
        // “24,99 € [S7]” in a cell of words.
        for (const c of cells.filter((c) => typeof c === 'string' && !/^https?:/.test(c))) for (const f of figuresOf(c)) if (of(f).length) count.fact++;
        continue;
      }
      const text = String(line || '')
        .replace(/\[?\b\d+\]? \(https?:[^)]*\)/g, '')
        .replace(/\(https?:[^)]*\)/g, '');
      // The titles of the sources are the words of others.
      if (/^#+ /.test(text)) sources = /^#+ Sources/.test(text);
      if (/\{\{|\}\}|[\ue000-\uf8ff]|\[S\d|(?<![\p{L}\p{N}])F\d{1,3}(?![\p{L}\p{N}])/u.test(text)) odd.push(`mark: ${text.slice(0, 160)}`);
      if (sources || /^\W*(?:Sources\s*:|\[?\d+\] )/.test(text)) continue;
      const body = name.endsWith('.pdf')
        ? text
            .split(/ Sources\s*:?\s*•?\s*\[\d+\]/)[0]
            // The table that gives each fact by its own sentence says its state in a column.
            .split(/Faits de l’étude utilisés|Facts of the study used here/)[0]
            .replace(/ \d+ \/ \d+ /g, ' ')
        : text;
      for (const f of figuresOf(body)) {
        const known = of(f);
        const after = body.slice(f.end, f.end + 40);
        const shown = body.slice(f.at, f.end).trim();
        if (known.length) {
          count.fact++;
          for (const k of [known[0]]) {
            const e = seen.get(k.n) || { fact: k, by: new Map() };
            e.by.set(result, new Set([...(e.by.get(result) || []), shown]));
            seen.set(k.n, e);
          }
          // A hypothesis or a doubt says so beside its value, or on its line of a table.
          if (known.every((k) => k.status !== 'checked') && !FLAG.test(after) && !(body.includes('|') && FLAG.test(body)) && !/^\s*\|/.test(body))
            odd.push(`state not said: ${shown} in ${body.slice(Math.max(0, f.at - 60), f.end + 40)}`);
        } else if (FLAG.test(after)) count.flagged++;
        else if (own.has(f.value)) count.own++;
        else odd.push(`no fact: ${shown} in ${body.slice(Math.max(0, f.at - 50), f.end + 40)}`);
      }
    }
    wrong += odd.length;
    console.log(`${result}/${name}: ${count.fact} facts, ${count.flagged} said not verified${odd.length ? `, ${odd.length} ODD` : ''}`);
    for (const o of odd.slice(0, 12)) console.log(`    ${o}`);
  }
}
console.log('\nThe same facts in several results:');
for (const { fact, by } of [...seen.values()].filter((x) => x.by.size > 1).sort((a, b) => a.fact.n - b.fact.n))
  console.log(`  F${fact.n} ${fact.shown} (${fact.status}): ${[...by].map(([r, s]) => `${r} ${[...s].join(' / ')}`).join(' · ')}`);
process.exitCode = wrong ? 1 : 0;
