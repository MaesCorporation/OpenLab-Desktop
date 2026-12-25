// Sentences of the reports, drawn at random, to be judged against the text of their sources: supported, not, or unclear.
//
//   node tests/bench/sample.mjs --from <folder> --modes alone-4b=60,team-4b=60,five-4b=60,alone-4b:figures=20 --seed 20261224 --out <folder>
//
// It writes, in --out: sentences.json (the sentences mixed together, without the name of their mode, with the passages of the
// sources), key.json (which one comes from which mode: do not open it before the end) and to-judge.csv, the same thing for a
// person: one line, one sentence, an empty column for the verdict. The same seed draws the same sentences from the same reports.
// A mode is a folder of --from, with how many sentences to draw. “:figures” adds some from the questions of this tag only; they
// count for these questions, never for the twenty.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { passagesFor } from '../../server/research/cards.mjs';
import { excerptFor, readings } from '../../server/research/text.mjs';
import { dice, sentencesOf, shuffled } from './sentences.mjs';

const { values: o } = parseArgs({
  options: {
    from: { type: 'string' },
    modes: { type: 'string' },
    seed: { type: 'string', default: '20261224' },
    out: { type: 'string' },
  },
});
if (!o.from || !o.modes || !o.out) {
  console.error('--from, --modes and --out are needed: see the top of tests/bench/sample.mjs');
  process.exit(1);
}

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const roll = dice(Number(o.seed));
const drawn = [];
const totals = {};
const cases = read(path.join(import.meta.dirname, 'cases.json'));
for (const [, mode, tag, count] of o.modes.split(',').map((m) => /^([\w-]+)(?::(\w+))?=(\d+)$/.exec(m) || [])) {
  if (!mode) throw new Error('--modes: name=count, or name:tag=count');
  const dir = path.join(o.from, mode);
  const all = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !/\.(pages|study)\.json$/.test(f) && f !== 'summary.json')
    .sort()
    .flatMap((f) => {
      const r = read(path.join(dir, f));
      return sentencesOf(r.report || '').map((s) => ({ ...s, mode, case: r.case, question: r.question }));
    });
  totals[mode] = { sentences: all.length, flagged: all.filter((s) => s.flagged).length };
  const left = all.filter(
    (s) => (!tag || cases.find((c) => c.id === s.case)?.tags.includes(tag)) && !drawn.some((d) => d.mode === mode && d.case === s.case && d.text === s.text)
  );
  drawn.push(
    ...shuffled(left, roll)
      .slice(0, Number(count))
      .map((s) => ({ ...s, ...(tag ? { only: tag } : {}) }))
  );
}
const pages = new Map();
const pagesOf = (mode, id) => {
  // One model alone had the pages of the team; since then, they are beside its answer too.
  const own = path.join(o.from, mode, `${id}.pages.json`);
  const file = fs.existsSync(own) ? own : path.join(o.from, mode.replace(/^alone/, 'team'), `${id}.pages.json`);
  if (!pages.has(file)) pages.set(file, read(file));
  return pages.get(file);
};
const mixed = shuffled(drawn, roll).map((s, i) => {
  const all = pagesOf(s.mode, s.case).map((x) => ({ ...x, content: x.content || x.snippet || '' }));
  const cites = [...new Set([...s.text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))];
  const used = all.filter((x) => cites.includes(x.n) && x.content);
  const bare = s.text.replace(/\[\d+\]/g, '');
  const passages = used.length
    ? used.map((x) => `[${x.n}] ${x.title} : ${excerptFor({ text: bare, figures: [...readings(bare)] }, x, 900).replace(/\s+/g, ' ')}`)
    : [passagesFor(all, bare, 1200).replace(/\[S(\d+)\]/g, '[$1]')].filter(Boolean);
  return { id: `P${String(i + 1).padStart(3, '0')}`, ...s, cites, passages };
});

fs.mkdirSync(o.out, { recursive: true });
const write = (name, data) => fs.writeFileSync(path.join(o.out, name), data);
write(
  'sentences.json',
  `${JSON.stringify(
    mixed.map(({ id, question, text, cites, passages }) => ({ id, question, text, cites, passages })),
    null,
    2
  )}\n`
);
write(
  'key.json',
  `${JSON.stringify({ seed: Number(o.seed), modes: o.modes, totals, of: Object.fromEntries(mixed.map((s) => [s.id, { mode: s.mode, case: s.case, flagged: s.flagged, part: s.part, ...(s.only ? { only: s.only } : {}) }])) }, null, 2)}\n`
);
const cell = (v) =>
  `"${String(v)
    .replace(/"/g, '""')
    .replace(/^[=+@-]/, "'$&")}"`;
write(
  'to-judge.csv',
  `\uFEFF${[
    ['numéro', 'question', 'phrase du rapport', 'passages des sources', 'verdict (oui / non / pas clair / avis)', 'remarque'],
    ...mixed.map((s) => [s.id, s.question, s.text, s.passages.join('\n'), '', '']),
  ]
    .map((l) => l.map(cell).join(';'))
    .join('\r\n')}\r\n`
);
console.log(JSON.stringify({ drawn: mixed.length, totals }));
