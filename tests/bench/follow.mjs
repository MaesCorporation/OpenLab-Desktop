// A real study followed with a real model: woken twice with nothing changed, then once with a page that differs from what
// was read. The packaged application reads no page of this computer, so the change is made on the other side: a figure of
// the text the study had read is altered in its database, and the live page then says something else than what is written.
//
//   OPENLAB_E2E_BINARY=<packaged application> node tests/bench/follow.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//
// Vitest never runs this file.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { mattersIn } from '../../server/research/follow.mjs';

const { values: o } = parseArgs({ options: { url: { type: 'string' }, model: { type: 'string' }, out: { type: 'string' }, timeout: { type: 'string', default: '25' } } });
if (!o.url || !o.model || !o.out || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) {
  console.error('OPENLAB_E2E_BINARY, --url, --model and --out are needed: see the top of tests/bench/follow.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');

const QUESTION = 'Quelles aides et quels coûts pour installer une pompe à chaleur air-eau dans une maison ancienne ?';
fs.mkdirSync(o.out, { recursive: true });
const app = new Driver();
const summary = { model: o.model, at: new Date().toISOString(), wakes: [] };
const save = () => fs.writeFileSync(path.join(o.out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
const wait = async (check) => {
  const end = Date.now() + Number(o.timeout) * 60_000;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error('too long');
    await sleep(3000);
  }
};
try {
  await app.start();
  await app.welcome();
  await app.api('/api/providers', { id: 'bench', name: 'Bench', type: 'ollama', base_url: o.url, enabled: true, config: { kind: 'local' } });
  const { settings } = await app.api('/api/bootstrap');
  const ref = `bench:${o.model}`;
  await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: ref } });
  const made = await app.api('/api/research', { question: QUESTION, level: 'quick', team: ['researcher', 'writer'].map((role) => ({ role, model: ref })), use: { web: true } });
  if (made.error) throw new Error(made.error);
  const id = made.study.id;
  const study = async () => (await app.api(`/api/research/${id}`)).study;
  const first = await wait(async () => ((s) => s.status !== 'running' && s)(await study()));
  summary.study = { status: first.status, calls: first.measure?.calls, tokens_in: first.measure?.tokens_in, sources: first.sources.length };
  fs.writeFileSync(path.join(o.out, 'before.md'), first.markdown);
  const saved = await app.api('/api/tasks', { name: 'Suivre', prompt: 'Suivre', cron_expr: '0 9 * * 1', study_id: id, study_minutes: 10 });
  const task = saved.tasks.find((t) => t.study_id === id);

  const wake = async (name) => {
    const before = (await study()).measure;
    const n = (await app.api(`/api/tasks/${task.id}/runs`)).runs.length;
    const started = Date.now();
    await app.api(`/api/tasks/${task.id}/run`, {}, 'POST');
    const run = await wait(async () => {
      const { runs } = await app.api(`/api/tasks/${task.id}/runs`);
      return runs.length > n && ['succeeded', 'failed'].includes(runs[0].status) && runs[0];
    });
    const after = await study();
    const w = {
      name,
      status: run.status,
      said: run.output_text || run.error_message,
      calls: after.measure.calls - before.calls,
      tokens_in: after.measure.tokens_in - before.tokens_in,
      tokens_out: after.measure.tokens_out - before.tokens_out,
      seconds: Math.round((Date.now() - started) / 1000),
    };
    summary.wakes.push(w);
    save();
    console.log(JSON.stringify(w));
    return after;
  };
  await wake('same-1');
  await wake('same-2');

  // The application holds its database: it is closed like a user does while the text is changed, then opened again.
  if ((await app.quit()) !== 'clean') app._kill();
  await sleep(2000);
  const db = fs
    .readdirSync(app.profile, { recursive: true })
    .filter((f) => /\.(db|sqlite)$/.test(String(f)))
    .map((f) => new DatabaseSync(path.join(app.profile, String(f)), { timeout: 10_000 }))
    .find((x) => x.prepare("SELECT 1 FROM sqlite_master WHERE name = 'research_sources'").get());
  const rows = db.prepare("SELECT n, content FROM research_sources WHERE study_id = ? AND kind = 'web' AND content != '' ORDER BY n").all(id);
  const cited = new Set([...first.markdown.matchAll(/\[\[?(\d+)\]/g)].map((m) => Number(m[1])));
  const altered = [...rows.filter((x) => cited.has(x.n)), ...rows]
    .flatMap((x) => [...mattersIn(x.content, `${QUESTION}\n${first.title}`).values()].map((said) => ({ n: x.n, content: x.content, said })))
    .find((x) => /\d[\d  ]*\s?(?:€|%|euros)/.test(x.said) && x.content.includes(x.said));
  if (!altered) throw new Error('no figure to alter');
  const other = altered.said.replace(/\d[\d  ]*(?=\s?(?:€|%|euros))/, '17 ');
  db.prepare('UPDATE research_sources SET content = ? WHERE study_id = ? AND n = ?').run(altered.content.replace(altered.said, other), id, altered.n);
  db.close();
  await app.start();
  summary.altered = { n: altered.n, read_then: other, page_says: altered.said };
  const now = await wake('changed');
  fs.writeFileSync(path.join(o.out, 'after.md'), now.markdown);
  await wake('after');
} finally {
  save();
  await app.dispose().catch((e) => console.error(e.message));
}
