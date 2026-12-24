// The same studies led in two ways, side by side: with and without the searches of the specialists, with and without a
// specialist, with and without the moderator. Two folders of run.mjs, only the questions that both have.
//
//   node tests/bench/versus.mjs --a <folder> --b <folder>
//
// Quality is what the code can count: the facts expected, and the claims found in their source. For the rest, sample.mjs then
// a reader. A few questions prove nothing: a table of this kind is an indication, and is kept even when it is bad.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: { a: { type: 'string' }, b: { type: 'string' } } });
if (!o.a || !o.b) {
  console.error('--a and --b are needed: see the top of tests/bench/versus.mjs');
  process.exit(1);
}
const [a, b] = [o.a, o.b].map((dir) => JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')));
if (a.model !== b.model) console.error(`Not the same model (${a.model}, ${b.model}): the difference says nothing of the setting.`);
const ids = Object.keys(a.cases).filter((id) => b.cases[id]);
const name = (x) => [x.team, x.with && `+ ${x.with}`, `seek ${x.seek || 'on'}`, x.lead === 'model' && 'moderator'].filter(Boolean).join(' ');
const sum = (x, get) => ids.reduce((n, id) => n + (get(x.cases[id]) || 0), 0);
const rows = [
  ['Studies finished', (x) => `${ids.filter((id) => x.cases[id].ended === 'finished' && x.cases[id].status === 'done').length}/${ids.length}`],
  ['Expected facts found', (x) => `${sum(x, (c) => c.found)}/${sum(x, (c) => c.musts)}`],
  ['Claims found in their source', (x) => sum(x, (c) => c.verified)],
  ['Sources read', (x) => sum(x, (c) => c.read)],
  ['Searches of the specialists', (x) => sum(x, (c) => c.own_searches)],
  ['Calls', (x) => sum(x, (c) => c.calls)],
  ['Tokens', (x) => sum(x, (c) => (c.tokens_in || 0) + (c.tokens_out || 0))],
  // A price nobody knows is not zero.
  [
    'Cost (USD)',
    (x) => (ids.some((id) => x.cases[id].spent_usd === null || x.cases[id].spent_usd === undefined) ? 'unknown' : sum(x, (c) => c.spent_usd).toFixed(4)),
  ],
  ['Time (s)', (x) => Math.round(sum(x, (c) => c.ms) / 1000)],
];
console.log(`${ids.length} question(s), ${a.model}\n\n|  | ${name(a)} | ${name(b)} |\n| --- | --: | --: |`);
for (const [what, get] of rows) console.log(`| ${what} | ${get(a)} | ${get(b)} |`);
