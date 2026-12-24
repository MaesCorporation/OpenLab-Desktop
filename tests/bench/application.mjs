// Complete applications made for real, each one from a single sentence: how many files, tests, corrections, how long, how many
// tokens. Each one is left in its folder, started from its archive as a user would.
//
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/application.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//
//   --only     one idea, by its name below; --question: another sentence (its name is then `own`)
//   --cut      OpenLab is closed as soon as a first business file is made, then opened again: what was made must not be made twice
//   --timeout  minutes for one application (default: 60)
//
// Vitest never runs this file.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';

const IDEAS = {
  planning: 'Une application pour qu’un artisan plombier suive ses interventions chez ses clients, son planning et ce qui reste à facturer',
  prets: 'Une application pour qu’une association de quartier gère les prêts de son matériel à ses adhérents',
  stock: 'Une application simple pour suivre le petit stock d’un atelier de couture et savoir quoi recommander',
};
const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string', default: '' },
    question: { type: 'string', default: '' },
    cut: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '60' },
  },
});
if (!o.url || !o.model || !o.out || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) {
  console.error('--url, --model, --out and OPENLAB_E2E_BINARY are needed: see the top of tests/bench/application.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');
const out = path.resolve(o.out);
fs.mkdirSync(out, { recursive: true });
const app = new Driver();
const bytes = async (id) =>
  Buffer.from(
    await app.ev(`fetch('/api/files/${id}', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } })
      .then((r) => r.arrayBuffer()).then((b) => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s); })`),
    'base64'
  );
const ideas = o.question ? { own: o.question } : Object.fromEntries(Object.entries(IDEAS).filter(([k]) => !o.only || k === o.only));

try {
  await app.start();
  await app.welcome();
  const saved = await app.api('/api/providers', { id: 'bench', name: 'Bench', type: 'ollama', base_url: o.url, enabled: true, config: { kind: 'local' } });
  if (saved.error) throw new Error(saved.error);
  const { settings } = await app.api('/api/bootstrap');
  await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: `bench:${o.model}` } });
  for (const [name, question] of Object.entries(ideas)) {
    const from = Date.now();
    const at = () => Math.round((Date.now() - from) / 1000);
    const made = await app.api('/api/research', { question, level: 'quick', team: ['researcher', 'designer', 'developer', 'writer'].map((role) => ({ role })), use: { web: true }, results: [{ id: 'application-complete' }] });
    if (made.error) throw new Error(made.error);
    const { id } = made.study;
    let s;
    let last = '';
    let agreed = 0;
    let cut = !o.cut;
    for (;;) {
      s = (await app.api(`/api/research/${id}`)).study;
      const [x] = s.outcomes;
      const line = `${x.state} ${x.progress.join(' · ')}`;
      if (line !== last) console.log(`  ${name} ${at()} s  ${(last = line)}`);
      if (s.awaiting === 'sheet') {
        agreed = at();
        fs.mkdirSync(path.join(out, name), { recursive: true });
        fs.writeFileSync(path.join(out, name, 'sheet.json'), JSON.stringify(s.report.build.sheet, null, 2));
        await app.api(`/api/research/${id}/sheet`, { network: true });
      } else if (!cut && Object.values(s.report.build?.app?.modules || {}).some((m) => m.ok)) {
        cut = true;
        const before = s.report.build.app.modules;
        console.log(`  ${name} ${at()} s  closed, with ${Object.keys(before).join(', ')}`);
        await app.restart();
        await app.ready();
        await app.api(`/api/research/${id}/start`, {});
        s = { ...s, status: 'running' };
      } else if (!['running', 'paused'].includes(s.status)) break;
      if (at() > Number(o.timeout) * 60) {
        await app.api(`/api/research/${id}/stop`, {});
        s = (await app.api(`/api/research/${id}`)).study;
        break;
      }
      await sleep(1500);
    }
    const folder = path.join(out, name);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'study.json'), JSON.stringify(s, null, 2));
    const [x] = s.outcomes;
    const a = s.report.build?.app || {};
    for (const f of x.files) {
      const data = await bytes(f.id);
      fs.writeFileSync(path.join(folder, f.name), data);
      if (!f.name.endsWith('.zip')) continue;
      for (const [n, z] of Object.entries((await JSZip.loadAsync(data)).files)) {
        if (z.dir) continue;
        fs.mkdirSync(path.dirname(path.join(folder, n)), { recursive: true });
        fs.writeFileSync(path.join(folder, n), await z.async('nodebuffer'));
      }
    }
    const summary = {
      question,
      state: x.state,
      complete: s.application?.complete || false,
      why: x.why,
      files: a.files,
      business: Object.fromEntries(Object.entries(a.modules || {}).map(([k, m]) => [k, m.ok ? m.tries : 'stopped'])),
      tests: a.tests && { passed: a.tests.passed, failed: a.tests.failed, skipped: a.tests.skipped },
      corrections: a.errors || 0,
      window: a.trial && { steps: `${a.trial.steps.filter((y) => y.ok).length}/${a.trial.steps.length}`, buttons: a.trial.buttons, screens: a.trial.screens, problems: a.trial.problems },
      seconds: { until_sheet: agreed, total: at() },
      measure: s.measure,
      cut: o.cut,
    };
    fs.writeFileSync(path.join(folder, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
  }
} finally {
  await app.dispose();
}
