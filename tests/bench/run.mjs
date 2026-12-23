// The reference studies of cases.json, led by a packaged application with the model of your choice. One file per study:
// tokens, calls, time, state, sources, report. A study that fails or stops is kept as it is: it is a measure too.
//
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/run.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//
//   --type     ollama (default), openai-compat… The type of the provider, as in the settings.
//   --case     one study only, several with commas. Default: all of them, one after the other.
//   --timeout  minutes for one study before it is stopped and noted as such. Default: 120.
//   --cap      the most one study may cost, in USD. OPENLAB_BENCH_KEY: the key of a provider that wants one.
//
// Each study has its own application and its own profile, thrown away at the end. Vitest never runs this file.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

const here = import.meta.dirname;
const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    type: { type: 'string', default: 'ollama' },
    case: { type: 'string', default: '' },
    timeout: { type: 'string', default: '120' },
    cap: { type: 'string', default: '0' },
  },
});
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
if (!o.url || !o.model || !o.out) stop('--url, --model and --out are needed: see the top of tests/bench/run.mjs');
// Never the default of the tests: the version measured is the one that was named.
if (!fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) stop('OPENLAB_E2E_BINARY must be the path of a packaged application');
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');
const { databaseFile } = JSON.parse(fs.readFileSync(path.join(here, '../../openlab.config.json'), 'utf8'));

const all = JSON.parse(fs.readFileSync(path.join(here, 'cases.json'), 'utf8'));
const wanted = o.case.split(',').filter(Boolean);
const unknown = wanted.filter((id) => !all.some((c) => c.id === id));
if (unknown.length) stop(`unknown: ${unknown.join(', ')}. Known: ${all.map((c) => c.id).join(', ')}`);
const cases = all.filter((c) => !wanted.length || wanted.includes(c.id));
const local = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(o.url);
const TEAM = ['researcher', 'analyst', 'critic', 'checker', 'writer'].map((role) => ({ role }));

/** Before the field `measure` (1.3.0 and older): the usage log of the profile, which holds this study only. */
function fromLog(profile, ms) {
  const file = fs.readdirSync(profile, { recursive: true }).find((f) => path.basename(f) === databaseFile);
  if (!file) return null;
  const db = new DatabaseSync(path.join(profile, file), { readOnly: true });
  try {
    const { tokens_cached, estimated, ...m } = db
      .prepare(
        `SELECT COUNT(*) AS calls, SUM(tokens_in + tokens_cache_read + tokens_cache_write) AS tokens_in, SUM(tokens_cache_read) AS tokens_cached,
           SUM(tokens_out) AS tokens_out, MAX(is_estimated) AS estimated FROM usage_logs WHERE source = 'study'`
      )
      .get();
    return m.calls ? { ...m, tokens_cached: tokens_cached || null, estimated: Boolean(estimated), ms } : null;
  } finally {
    db.close();
  }
}

async function run(c) {
  const app = new Driver();
  const started = Date.now();
  const out = { case: c.id, question: c.question, level: c.level, model: o.model, at: new Date().toISOString(), ended: 'error' };
  try {
    await app.start();
    await app.welcome();
    out.version = await app.ev('window.electronAPI.getAppVersion?.()').catch(() => undefined);
    const provider = { id: 'bench', name: 'Bench', type: o.type, base_url: o.url, enabled: true, config: local ? { kind: 'local' } : {} };
    const saved = await app.api('/api/providers', { ...provider, ...(process.env.OPENLAB_BENCH_KEY ? { api_key: process.env.OPENLAB_BENCH_KEY } : {}) });
    if (saved.error) throw new Error(saved.error);
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: `bench:${o.model}` } });
    const documents = c.documents.map((name) => ({ name, content: fs.readFileSync(path.join(here, 'documents', name), 'utf8') }));
    const made = await app.api('/api/research', {
      question: c.question,
      level: c.level,
      documents,
      team: TEAM.map((m) => ({ ...m, model: `bench:${o.model}` })),
      use: { web: !documents.length },
      cap_usd: Number(o.cap),
    });
    if (made.error) throw new Error(made.error);
    const read = async () => (await app.api(`/api/research/${made.study.id}`)).study;
    let s = made.study;
    let told = '';
    out.ended = 'finished';
    while (s.status === 'running') {
      if (Date.now() - started > Number(o.timeout) * 60_000) {
        out.ended = 'timeout';
        await app.api(`/api/research/${s.id}/stop`, {}, 'POST');
        s = await read();
        break;
      }
      await sleep(2000);
      s = await read();
      const now = `${s.steps.filter((x) => x.state === 'done').length}/${s.steps.length}`;
      if (now !== told) console.log(`  ${c.id} ${(told = now)} ${Math.round((Date.now() - started) / 1000)} s`);
    }
    Object.assign(out, {
      status: s.status,
      measure: s.measure ?? fromLog(app.profile, s.elapsed_ms),
      measured_from: s.measure ? 'study' : 'usage log',
      spent_usd: s.spent_usd,
      steps: s.steps.map((x) => ({ kind: x.kind, member: x.member, state: x.state })),
      errors: s.events.filter((e) => e.kind === 'error').map((e) => ({ body: e.body, ...(e.data.detail ? { detail: e.data.detail } : {}) })),
      sources: s.sources.map((x) => ({ n: x.n, kind: x.kind, title: x.title, url: x.url, read: x.was_read, status: x.status })),
      claims: (s.report.claims || []).map((x) => ({ text: x.text, status: x.status, why: x.why })),
      report: s.markdown,
    });
  } catch (err) {
    out.error = String(err.message || err);
  } finally {
    await app.dispose().catch((err) => console.error(`  profile left behind: ${err.message}`));
  }
  return { ...out, wall_ms: Date.now() - started };
}

fs.mkdirSync(o.out, { recursive: true });
const summary = {};
for (const c of cases) {
  console.log(`${c.id}: ${c.question}`);
  const r = await run(c);
  fs.writeFileSync(path.join(o.out, `${c.id}.json`), `${JSON.stringify(r, null, 2)}\n`);
  summary[c.id] = {
    ended: r.ended,
    status: r.status || '',
    ...r.measure,
    steps: `${r.steps?.filter((x) => x.state === 'done').length ?? 0}/${r.steps?.length ?? 0}`,
    sources: r.sources?.length ?? 0,
    read: r.sources?.filter((x) => x.read).length ?? 0,
    verified: r.claims?.filter((x) => x.status === 'verified').length ?? 0,
    report_chars: r.report?.length ?? 0,
    ...(r.error ? { error: r.error } : {}),
  };
  console.log(`  ${JSON.stringify(summary[c.id])}`);
  // Written after each study: what is done stays, whatever happens to the next one.
  fs.writeFileSync(path.join(o.out, 'summary.json'), `${JSON.stringify({ version: r.version, model: o.model, at: r.at, cases: summary }, null, 2)}\n`);
}
