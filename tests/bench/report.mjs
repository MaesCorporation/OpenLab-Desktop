// The figures of RESULTS.md, taken from the files of a measure and put between its marks <!-- figures:fr --> … <!-- /figures -->.
// The words around them are written by hand; no figure of a table is.
//
//   node tests/bench/report.mjs --from <folder of the measure> [--check]
//
// In that folder: one folder for each mode (run.mjs, alone.mjs), judged/<draw>/key.json (sample.mjs), judged/<draw>/verdicts.json
// { "P001": { "v": "yes|no|unclear|opinion", "why": "…" } } and judged/covered.json { "team-4b/figures": [1, 0.5, 0, 1] }, one
// value for each question of `asks` in cases.json: 1 answered, 0.5 in part, 0 not. --check: fails when RESULTS.md is not up to date.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { factsFound } from './sentences.mjs';

const here = import.meta.dirname;
const { values: o } = parseArgs({ options: { from: { type: 'string' }, check: { type: 'boolean', default: false } } });
if (!o.from) {
  console.error('--from is needed: see the top of tests/bench/report.mjs');
  process.exit(1);
}
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const cases = read(path.join(here, 'cases.json')).filter((c) => !c.apart);
const judged = path.join(o.from, 'judged');
const [key, totals, verdicts, seeds] = [{}, {}, {}, new Set()];
for (const draw of fs.readdirSync(judged).filter((d) => fs.existsSync(path.join(judged, d, 'key.json')))) {
  const k = read(path.join(judged, draw, 'key.json'));
  const said = read(path.join(judged, draw, 'verdicts.json'));
  for (const [id, x] of Object.entries(k.of)) [key[`${draw}/${id}`], verdicts[`${draw}/${id}`]] = [x, said[id]];
  Object.assign(totals, k.totals);
  seeds.add(k.seed);
}
const seed = [...seeds].join(', ');
const covered = read(path.join(judged, 'covered.json'));
const summaries = Object.fromEntries(
  fs
    .readdirSync(o.from)
    .filter((d) => fs.existsSync(path.join(o.from, d, 'summary.json')))
    .map((d) => [d, read(path.join(o.from, d, 'summary.json')).cases])
);

const sum = (list) => list.reduce((n, x) => n + (x || 0), 0);
/** 95 % interval of a share (Wilson): with sixty sentences, a few points of difference are nothing. */
function range(k, n) {
  if (!n) return [0, 0];
  const [z, p] = [1.96, k / n];
  const mid = p + (z * z) / (2 * n);
  const side = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [mid - side, mid + side].map((x) => Math.round((100 * x) / (1 + (z * z) / n)));
}
export function measured(mode, ids) {
  const runs = ids.map((id) => summaries[mode]?.[id]).filter(Boolean);
  const cover = ids.map((id) => covered[`${mode}/${id}`]).filter(Boolean);
  const said = Object.entries(key).filter(([id, k]) => k.mode === mode && ids.includes(k.case) && verdicts[id] && (!k.only || ids === five));
  const musts = cases.filter((c) => c.must && ids.includes(c.id) && summaries[mode]?.[c.id]);
  const count = (v, list = said) => list.filter(([id]) => verdicts[id].v === v).length;
  const facts = said.filter(([id]) => verdicts[id].v !== 'opinion');
  // What the reader takes for sure: without the mark « non vérifié ».
  const plain = facts.filter(([, k]) => !k.flagged);
  return {
    runs: runs.length,
    failed: runs.filter((r) => r.ended !== 'finished' || r.status !== 'done').length,
    calls: sum(runs.map((r) => r.calls)) / (runs.length || 1),
    tokens: sum(runs.map((r) => r.tokens_in + r.tokens_out)) / (runs.length || 1),
    seconds: sum(runs.map((r) => r.ms - (r.load_ms || 0))) / 1000 / (runs.length || 1),
    covered: sum(cover.flat()),
    asks: cover.flat().length,
    found: sum(musts.map((c) => factsFound(read(path.join(o.from, mode, `${c.id}.json`)).report || '', c.must))),
    musts: sum(musts.map((c) => c.must.length)),
    facts: facts.length,
    yes: count('yes'),
    no: count('no'),
    unclear: count('unclear'),
    opinion: count('opinion'),
    range: range(count('yes'), facts.length),
    plain: plain.length,
    plainYes: count('yes', plain),
    flagged: totals[mode]?.flagged,
    sentences: totals[mode]?.sentences,
  };
}

const twenty = cases.map((c) => c.id);
const five = cases.filter((c) => c.tags.includes('figures')).map((c) => c.id);
const eight = Object.keys(summaries['team-9b'] || {});
const words = {
  fr: {
    names: { alone: 'Un modèle seul', team: 'Petite équipe (défaut)', five: 'Cinq rôles' },
    sets: [
      'Les 20 questions, modèle de 4 milliards de paramètres',
      'Les 5 questions chiffrées, même modèle',
      `${eight.length} questions, modèle de 9 milliards de paramètres`,
    ],
    head: [
      '',
      'Sous-questions couvertes',
      'Faits attendus retrouvés par le code',
      'Phrases soutenues',
      'Fausses ou absentes de la source',
      'Pas clair',
      'Soutenues, sans la marque « non vérifié »',
      'Appels',
      'Tokens par question',
      'Durée',
      'Échecs',
    ],
    n: (x, d = 0) =>
      x
        .toFixed(d)
        .replace('.', ',')
        .replace(/\B(?=(\d{3})+(?!\d)(?=,|$))/g, ' '),
    to: 'à',
    pc: ' %',
    drawn: `Graine du tirage : ${seed}.`,
    duel: (what, a, b, same) => `${what} : le modèle seul couvre plus de sous-questions ${a} fois, l’équipe ${b} fois, égalité ${same} fois.`,
    marks: (name, yes, n) => `${name} : sur ${n} phrases factuelles marquées « non vérifié » par l’application, ${yes} étaient pourtant soutenues.`,
  },
  en: {
    names: { alone: 'One model alone', team: 'Small team (default)', five: 'Five roles' },
    sets: ['The 20 questions, 4-billion-parameter model', 'The 5 figure questions, same model', `${eight.length} questions, 9-billion-parameter model`],
    head: [
      '',
      'Sub-questions covered',
      'Expected facts found by the code',
      'Sentences supported',
      'False or missing from the source',
      'Unclear',
      'Supported, without the mark “not verified”',
      'Calls',
      'Tokens per question',
      'Time',
      'Failures',
    ],
    n: (x, d = 0) => x.toFixed(d).replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ','),
    to: 'to',
    pc: '%',
    drawn: `Seed of the draw: ${seed}.`,
    duel: (what, a, b, same) => `${what}: one model alone covers more sub-questions ${a} times, the team ${b} times, equal ${same} times.`,
    marks: (name, yes, n) => `${name}: of ${n} factual sentences marked “not verified” by the application, ${yes} were supported all the same.`,
  },
};
/** The same question, the two modes side by side. */
function duel(t, what, ids, size) {
  const d = ids
    .filter((id) => covered[`alone-${size}/${id}`] && covered[`team-${size}/${id}`])
    .map((id) => sum(covered[`alone-${size}/${id}`]) - sum(covered[`team-${size}/${id}`]));
  return d.length && t.duel(what, d.filter((x) => x > 0).length, d.filter((x) => x < 0).length, d.filter((x) => !x).length);
}
/** Is the mark « non vérifié » right? */
function marks(t, mode) {
  const list = Object.entries(key).filter(([id, k]) => k.mode === mode && k.flagged && verdicts[id] && verdicts[id].v !== 'opinion');
  const name = `${t.names[mode.split('-')[0]]}, ${mode.split('-')[1].toUpperCase()}`;
  return list.length && t.marks(name, list.filter(([id]) => verdicts[id].v === 'yes').length, list.length);
}
const row = (cells) => `| ${cells.join(' | ')} |`;
/** Both languages at once: only names and figures. */
function questions() {
  const modes = ['alone-4b', 'team-4b', 'five-4b', 'alone-9b', 'team-9b'];
  const cell = (list, asks) => (list ? `${String(sum(list)).replace('.', ',')}/${asks.length}` : '');
  return [
    row([
      '',
      ...modes.map(
        (m) => `${{ alone: 'Seul / Alone', team: 'Équipe / Team', five: 'Cinq rôles / Five roles' }[m.split('-')[0]]}, ${m.split('-')[1].toUpperCase()}`
      ),
    ]),
    row(['---', ...modes.map(() => '--:')]),
    ...cases.map((c) => row([`\`${c.id}\``, ...modes.map((m) => cell(covered[`${m}/${c.id}`], c.asks))])),
  ].join('\n');
}
function tables(lang) {
  const t = words[lang];
  const half = (x) => t.n(x, Number.isInteger(x) ? 0 : 1);
  const line = (mode, ids) => {
    const m = measured(mode, ids);
    const share = (k, n) => (n ? `${Math.round((100 * k) / n)}${t.pc}` : '–');
    return row([
      t.names[mode.split('-')[0]],
      `${half(m.covered)}/${m.asks} (${share(m.covered, m.asks)})`,
      `${m.found}/${m.musts} (${share(m.found, m.musts)})`,
      m.facts ? `${m.yes}/${m.facts} (${share(m.yes, m.facts)}, ${m.range[0]} ${t.to} ${m.range[1]})` : '–',
      m.facts ? m.no : '–',
      m.facts ? m.unclear : '–',
      m.plain ? `${m.plainYes}/${m.plain} (${share(m.plainYes, m.plain)})` : '–',
      t.n(m.calls, 1),
      t.n(m.tokens),
      `${t.n(m.seconds)} s`,
      `${m.failed}/${m.runs}`,
    ]);
  };
  const head = [row(t.head), row(t.head.map((_h, i) => (i ? '--:' : '---')))];
  const sets = [
    [twenty, ['alone-4b', 'team-4b']],
    [five, ['alone-4b', 'team-4b', 'five-4b']],
    [eight, ['alone-9b', 'team-9b']],
  ];
  return [
    ...sets.map(([ids, list], i) => `**${t.sets[i]}**\n\n${[...head, ...list.map((m) => line(m, ids))].join('\n')}`),
    [
      ...[
        [twenty, '4b', 0],
        [eight, '9b', 2],
      ].map(([ids, size, i]) => duel(t, t.sets[i], ids, size)),
      ...['team-4b', 'five-4b', 'team-9b'].map((m) => marks(t, m)),
      t.drawn,
    ]
      .filter(Boolean)
      .map((l) => `- ${l}`)
      .join('\n'),
  ].join('\n\n');
}

const file = path.join(here, 'RESULTS.md');
const before = fs.readFileSync(file, 'utf8');
const after = before.replace(
  /(<!-- figures:(fr|en|questions) -->)[\s\S]*?(<!-- \/figures -->)/g,
  (_m, a, lang, b) => `${a}\n\n${lang === 'questions' ? questions() : tables(lang)}\n\n${b}`
);
if (o.check && after !== before) {
  console.error('RESULTS.md does not say what the files say: run tests/bench/report.mjs');
  process.exit(1);
}
fs.writeFileSync(file, after);
console.log(tables('en'));
