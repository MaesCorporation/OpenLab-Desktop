// The library of sources, measured with a real model: the same study twice, then a close one, on one profile. Pages opened,
// pages taken from the library, tokens and sentences the sources support, one line per study.
//
//   OPENLAB_E2E_BINARY=<packaged application> node tests/bench/library.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>  [--off]
//
// Vitest never runs this file.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    off: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '25' },
  },
});
if (!o.url || !o.model || !o.out || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) {
  console.error('OPENLAB_E2E_BINARY, --url, --model and --out are needed: see the top of tests/bench/library.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');

const FIRST = 'Pompe à chaleur air-eau ou chaudière à granulés pour chauffer une maison ancienne de 120 m² : avantages, limites et coûts ?';
const CLOSE = 'Quelles aides et quels coûts pour installer une pompe à chaleur air-eau dans une maison ancienne ?';
const RUNS = [
  ['first', FIRST],
  ['again', FIRST],
  ['close', CLOSE],
];

fs.mkdirSync(o.out, { recursive: true });
const app = new Driver();
const summary = {};
try {
  await app.start();
  await app.welcome();
  await app.api('/api/providers', { id: 'bench', name: 'Bench', type: 'ollama', base_url: o.url, enabled: true, config: { kind: 'local' } });
  const { settings } = await app.api('/api/bootstrap');
  // The control: the same three studies with the library left aside.
  if (o.off) await app.api('/api/research/library', { offer: false });
  const ref = `bench:${o.model}`;
  await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: ref } });
  for (const [name, question] of RUNS) {
    const started = Date.now();
    const made = await app.api('/api/research', {
      question,
      level: 'balanced',
      team: ['researcher', 'writer'].map((role) => ({ role, model: ref })),
      use: { web: true, check: true },
    });
    if (made.error) throw new Error(made.error);
    let s = made.study;
    while (s.status === 'running') {
      if (Date.now() - started > Number(o.timeout) * 60_000) await app.api(`/api/research/${s.id}/stop`, {}, 'POST');
      await sleep(3000);
      s = (await app.api(`/api/research/${s.id}`)).study;
    }
    const checks = s.report.checks || [];
    const web = s.sources.filter((x) => x.kind === 'web');
    summary[name] = {
      status: s.status,
      calls: s.measure?.calls,
      tokens_in: s.measure?.tokens_in,
      tokens_out: s.measure?.tokens_out,
      seconds: Math.round((Date.now() - started) / 1000),
      sources: s.sources.length,
      pages_opened: web.filter((x) => x.was_read && !(x.library_id > 0)).length,
      from_library: s.sources.filter((x) => x.library_id > 0).length,
      sentences: checks.length,
      verdicts: checks.reduce((n, c) => ({ ...n, [c.verdict]: (n[c.verdict] || 0) + 1 }), {}),
    };
    fs.writeFileSync(
      path.join(o.out, `${name}.json`),
      `${JSON.stringify({ question, sources: s.sources, checks, coverage: s.report.coverage, report: s.markdown }, null, 2)}\n`
    );
    fs.writeFileSync(path.join(o.out, 'summary.json'), `${JSON.stringify({ model: o.model, at: new Date().toISOString(), runs: summary }, null, 2)}\n`);
    console.log(name, JSON.stringify(summary[name]));
  }
} finally {
  await app.dispose().catch((e) => console.error(e.message));
}
