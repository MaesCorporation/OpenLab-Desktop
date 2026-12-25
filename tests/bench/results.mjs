// One study, several results: are the figures the same everywhere, and is the web left alone? A real study is made once and
// kept in a profile; each result is then asked for from it, as the screen does. The files are read again by check-results.mjs.
//
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/results.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//
//   --question  the study to make when the profile has none yet
//   --results   the results asked for, in this order (default: business-plan,slides,comparison,prototype-app)
//   --study     only make the study
//   --point     then search the first point the business plan lacks, alone, on the web of the settings
//   --timeout   minutes for one of them (default: 90)
//
// The profile stays in <folder>/profile: a second launch starts from the same study. Vitest never runs this file.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    question: { type: 'string', default: 'Ouvrir une salle de sport à Valenciennes ?' },
    results: { type: 'string', default: 'business-plan,slides,comparison,prototype-app' },
    study: { type: 'boolean', default: false },
    point: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '90' },
  },
});
if (!o.url || !o.model || !o.out || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) {
  console.error('--url, --model, --out and OPENLAB_E2E_BINARY are needed: see the top of tests/bench/results.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');

const out = path.resolve(o.out);
const profile = path.join(out, 'profile');
const known = fs.existsSync(profile);
fs.mkdirSync(profile, { recursive: true });
const app = new Driver();
fs.rmSync(app.profile, { recursive: true, force: true });
app.profile = profile;
const ref = `bench:${o.model}`;

/** A file handed over, as the window downloads it. */
const bytes = async (id) =>
  Buffer.from(
    await app.ev(`fetch('/api/files/${id}', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } })
      .then((r) => r.arrayBuffer()).then((b) => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s); })`),
    'base64'
  );
/** Until it is over; the sheet of a prototype is validated as the model wrote it. */
async function follow(id, label) {
  const from = Date.now();
  let told = '';
  for (;;) {
    const s = (await app.api(`/api/research/${id}`)).study;
    const now = `${s.status} ${s.steps.filter((x) => x.state === 'done').length}/${s.steps.length}`;
    if (now !== told) console.log(`  ${label} ${(told = now)} ${Math.round((Date.now() - from) / 1000)} s`);
    if (s.awaiting === 'sheet') await app.api(`/api/research/${id}/sheet`, {}, 'POST');
    else if (s.status !== 'running') return s;
    if (Date.now() - from > Number(o.timeout) * 60_000) {
      await app.api(`/api/research/${id}/stop`, {}, 'POST');
      return (await app.api(`/api/research/${id}`)).study;
    }
    await sleep(2000);
  }
}

try {
  await app.start();
  if (known) await app.ready();
  else {
    await app.welcome();
    const saved = await app.api('/api/providers', { id: 'bench', name: 'Bench', type: 'ollama', base_url: o.url, enabled: true, config: { kind: 'local' } });
    if (saved.error) throw new Error(saved.error);
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: ref } });
  }
  const { studies } = await app.api('/api/research');
  let study = studies.filter((s) => s.status === 'done' && !s.from_id).at(-1);
  if (!study) {
    const made = await app.api('/api/research', {
      question: o.question,
      level: 'balanced',
      team: ['researcher', 'analyst', 'writer'].map((role) => ({ role, model: ref })),
      use: { web: true, check: true },
    });
    if (made.error) throw new Error(made.error);
    study = await follow(made.study.id, 'study');
  }
  const whole = (await app.api(`/api/research/${study.id}`)).study;
  fs.writeFileSync(path.join(out, 'study.json'), JSON.stringify(whole, null, 2));
  console.log('study', whole.status, JSON.stringify(whole.measure), `${whole.sources.length} sources`);
  if (!o.study) {
    const summary = {};
    for (const recipe of o.results.split(',')) {
      const made = await app.api(`/api/research/${study.id}/result`, { recipe: { id: recipe } }, 'POST');
      if (made.error) {
        console.log(`  ${recipe}: ${made.error}`);
        continue;
      }
      const s = await follow(made.study.id, recipe);
      const folder = path.join(out, recipe);
      fs.rmSync(folder, { recursive: true, force: true });
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'result.json'), JSON.stringify(s, null, 2));
      fs.writeFileSync(path.join(folder, 'result.md'), s.markdown);
      for (const f of s.events.flatMap((e) => e.data.files || [])) fs.writeFileSync(path.join(folder, f.name), await bytes(f.id));
      if (s.report.build?.artifact_id) fs.writeFileSync(path.join(folder, 'page.html'), (await app.api(`/api/research/${s.id}/page`)).page.content);
      summary[recipe] = {
        status: s.status,
        ...s.measure,
        searches: s.events.filter((e) => e.kind === 'search').length,
        wrong: s.report.build?.wrong || [],
        missing: s.report.build?.missing || [],
        errors: s.events.filter((e) => e.kind === 'error').map((e) => e.body),
      };
      console.log(`  ${recipe} ${JSON.stringify(summary[recipe])}`);
      fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
    }
    fs.writeFileSync(path.join(out, 'facts.json'), JSON.stringify((await app.api(`/api/research/${study.id}/facts`)).facts, null, 2));
    if (o.point) {
      const { made_from } = (await app.api(`/api/research/${study.id}`)).study;
      const from = made_from.filter((r) => r.missing.length).at(-1);
      const before = (await app.api(`/api/research/${study.id}`)).study;
      const asked = await app.api(`/api/research/${from.id}/point`, { ask: from.missing[0] }, 'POST');
      if (asked.error) throw new Error(asked.error);
      const s = await follow(study.id, 'point');
      const calls = (k) => (s.measure?.[k] || 0) - (before.measure?.[k] || 0);
      console.log(
        `  point ${JSON.stringify({ ask: from.missing[0], calls: calls('calls'), tokens_in: calls('tokens_in'), tokens_out: calls('tokens_out'), sources: s.sources.length - before.sources.length, ...s.report.points.at(-1) })}`
      );
      const { facts } = await app.api(`/api/research/${study.id}/facts`);
      for (const f of facts.filter((f) => s.report.points.at(-1).facts.includes(f.n))) console.log(`    F${f.n} ${f.shown} (${f.status}) ${f.label}`);
    }
  }
} catch (err) {
  console.error(String(err.stack || err));
  process.exitCode = 1;
} finally {
  await app.quit().catch(() => {});
}
