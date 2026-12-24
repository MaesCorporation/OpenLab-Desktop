// Several results ticked from one sentence, for real: the files a user would open, one folder each, and the same figures looked
// for in all of them. Then check-results.mjs reads them again, and --recompute works the Excel files out a second time.
//
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/ticked.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//
//   --question  the sentence; --results: what is ticked (default: report,business-plan,financial-model,slides)
//   --level     how far the search goes (default: balanced)
//   --timeout   minutes for the whole (default: 120)
//   --recompute <folder>  no study: only the comparison, on the files already there
//
// Vitest never runs this file.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Book } from '../../server/files/book.mjs';
import { toMarkdown } from '../../server/files/change.mjs';

const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    question: { type: 'string', default: 'Ouvrir un atelier de réparation de vélos dans une ville moyenne' },
    results: { type: 'string', default: 'report,business-plan,financial-model,slides' },
    level: { type: 'string', default: 'balanced' },
    timeout: { type: 'string', default: '120' },
    recompute: { type: 'string' },
  },
});

/** The figures that must be said the same way: which files hold each total of the budget, and what each formula gives. */
async function compare(out) {
  const facts = JSON.parse(fs.readFileSync(path.join(out, 'facts.json'), 'utf8'));
  const sums = facts.filter((f) => f.how === 'sum');
  const files = fs
    .readdirSync(out, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'profile')
    .flatMap((d) => fs.readdirSync(path.join(out, d.name)).map((n) => path.join(d.name, n)))
    .filter((n) => /\.(docx|pptx|xlsx)$/.test(n));
  const texts = new Map();
  for (const n of files) texts.set(n, (await toMarkdown(fs.readFileSync(path.join(out, n)), path.basename(n))).replace(/[\s\u00a0\u202f]/g, ''));
  const table = sums.map((f) => {
    const forms = [String(f.value), String(f.value).replace('.', ','), f.value.toFixed(2).replace('.', ',')];
    return {
      label: f.label,
      value: f.value,
      unit: f.unit,
      in: files.filter((n) => forms.some((x) => new RegExp(`(?<![\\d.,])${x.replace(/\./g, '\\$&')}(?![\\d]|[.,]\\d)`).test(texts.get(n)))),
    };
  });
  const books = {};
  for (const n of files.filter((x) => x.endsWith('.xlsx'))) {
    const book = await Book.open(fs.readFileSync(path.join(out, n)));
    books[n] = book.sheets.map((s, i) => ({ name: s.name, formulas: Object.keys(book.formulas(i)).length, rows: book.values(i) }));
  }
  fs.writeFileSync(path.join(out, 'compare.json'), JSON.stringify({ table, books }, null, 2));
  for (const t of table) console.log(`${t.label}: ${t.value} ${t.unit} → ${t.in.join(', ') || 'nowhere'}`);
  for (const [n, sheets] of Object.entries(books)) console.log(n, sheets.map((s) => `${s.name} ${s.formulas} formulas`).join(' · '));
}
if (o.recompute) {
  await compare(path.resolve(o.recompute));
  process.exit(0);
}
if (!o.url || !o.model || !o.out || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) {
  console.error('--url, --model, --out and OPENLAB_E2E_BINARY are needed: see the top of tests/bench/ticked.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');
const out = path.resolve(o.out);
fs.mkdirSync(out, { recursive: true });
const app = new Driver();
const ref = `bench:${o.model}`;
const bytes = async (id) =>
  Buffer.from(
    await app.ev(`fetch('/api/files/${id}', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } })
      .then((r) => r.arrayBuffer()).then((b) => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s); })`),
    'base64'
  );

try {
  await app.start();
  await app.welcome();
  const saved = await app.api('/api/providers', { id: 'bench', name: 'Bench', type: 'ollama', base_url: o.url, enabled: true, config: { kind: 'local' } });
  if (saved.error) throw new Error(saved.error);
  const { settings } = await app.api('/api/bootstrap');
  await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: ref } });
  const made = await app.api('/api/research', {
    question: o.question,
    level: o.level,
    team: ['researcher', 'writer'].map((role) => ({ role })),
    use: { web: true, check: true },
    results: o.results.split(',').map((id) => ({ id })),
  });
  if (made.error) throw new Error(made.error);
  const { id } = made.study;
  const from = Date.now();
  const seen = {};
  let s;
  for (;;) {
    s = (await app.api(`/api/research/${id}`)).study;
    for (const x of s.outcomes)
      if (seen[x.id]?.state !== x.state) {
        seen[x.id] = { state: x.state, at: Math.round((Date.now() - from) / 1000) };
        console.log(`  ${seen[x.id].at} s  ${x.id}: ${x.state}${x.why ? ` (${x.why})` : ''}`);
        if (x.state === 'sheet') await app.api(`/api/research/${x.study}/sheet`, {}, 'POST');
      }
    if (!['running', 'paused'].includes(s.status)) break;
    if (Date.now() - from > Number(o.timeout) * 60_000) {
      await app.api(`/api/research/${id}/stop`, {}, 'POST');
      s = (await app.api(`/api/research/${id}`)).study;
      break;
    }
    await sleep(2000);
  }
  fs.writeFileSync(path.join(out, 'study.json'), JSON.stringify(s, null, 2));
  const summary = {
    status: s.status,
    note: s.note,
    seconds: Math.round((Date.now() - from) / 1000),
    measure: s.measure,
    sources: s.sources.length,
    results: {},
  };
  for (const x of s.outcomes) {
    const folder = path.join(out, x.id);
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder, { recursive: true });
    const small = x.study === id ? s : x.study && (await app.api(`/api/research/${x.study}`)).study;
    if (small) fs.writeFileSync(path.join(folder, 'result.json'), JSON.stringify(small, null, 2));
    for (const f of x.files) fs.writeFileSync(path.join(folder, f.name), await bytes(f.id));
    summary.results[x.id] = {
      state: x.state,
      why: x.why,
      ready_after_s: seen[x.id].at,
      files: x.files.map((f) => f.name),
      ...(small && small !== s
        ? {
            ...small.measure,
            wrong: small.report.build?.wrong || [],
            missing: small.report.build?.missing || [],
            stray: small.report.build?.stray || [],
            errors: small.events.filter((e) => e.kind === 'error').map((e) => e.body),
          }
        : { errors: s.events.filter((e) => e.kind === 'error').map((e) => e.body) }),
    };
  }
  fs.writeFileSync(path.join(out, 'facts.json'), JSON.stringify((await app.api(`/api/research/${id}/facts`)).facts, null, 2));
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 1));
  await compare(out);
} catch (err) {
  console.error(String(err.stack || err));
  process.exitCode = 1;
} finally {
  await app.quit().catch(() => {});
}
