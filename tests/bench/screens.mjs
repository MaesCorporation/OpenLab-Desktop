// Pictures of the screens of the studies, without any model: 1280 × 800, light, in tests/bench/ecrans.
//
//   OPENLAB_E2E_BINARY=<application> node tests/bench/screens.mjs [--out <folder>] [--url http://127.0.0.1:11434 --model <name>]
import http from 'node:http';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    url: { type: 'string', default: '' },
    model: { type: 'string', default: '' },
    out: { type: 'string', default: path.join(import.meta.dirname, 'ecrans') },
  },
});
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY || '');
const { Driver, sleep } = await import('../e2e/driver.mjs');
const server = http.createServer((q, r) => {
  const body = q.url.endsWith('/api/tags')
    ? { models: [{ name: 'modele-local:9b', model: 'modele-local:9b', size: 5e9, details: { family: 'x', parameter_size: '9B' } }] }
    : { version: '0.40.0', capabilities: ['completion', 'tools'], model_info: {} };
  r.setHeader('Content-Type', 'application/json');
  r.end(JSON.stringify(body));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const app = new Driver();
app.shots = path.resolve(o.out);
const press = async (s) => {
  if (!(await app.ev(`(() => { const e = document.querySelector(${JSON.stringify(s)}); if (e) e.click(); return !!e; })()`)))
    throw new Error(`nothing at ${s}`);
  await sleep(400);
};
try {
  await app.start();
  await app.welcome();
  await app.size(1280, 800);
  await app.theme('light');
  await app.mustClick(process.env.OPENLAB_LOCALE?.startsWith('en') ? 'Studies' : 'Études');
  await sleep(800);
  await app.shot('01-accueil');
  // Without any model first, then with the one of a small server that only gives its name.
  await app.fill('[data-testid=need]', 'Gérer les réservations de salles d’une association');
  await press('[data-testid=start-go]');
  await sleep(1000);
  await app.shot('06-aucun-modele');
  await app.mustClick('Retour');
  const saved = await app.api('/api/providers', {
    id: 'bench',
    name: 'Bench',
    type: 'ollama',
    base_url: o.url || `http://127.0.0.1:${server.address().port}`,
    enabled: true,
    config: { kind: 'local' },
  });
  if (saved.error) throw new Error(saved.error);
  await app.ev("window.dispatchEvent(new Event('openlab:refresh-models')); true");
  await sleep(1500);
  // With --url and --model, the questions and the suggestions are those of a real model.
  if (o.model) {
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: `bench:${o.model}` } });
    await app.send('Page.reload');
    await app.ready();
    await app.mustClick('Études');
    await sleep(800);
  }
  const answered = async () => {
    for (let n = 0; o.model && n < 90 && (await app.ev("!!document.querySelector('[data-testid=questions-busy]')")); n++) await sleep(1000);
  };
  await app.fill('[data-testid=need]', 'Gérer les réservations de salles d’une association');
  await app.shot('02-accueil-atelier');
  await press('[data-testid=start-go]');
  await sleep(1200);
  await answered();
  await app.shot('03-atelier-lancer');
  await press('[data-testid=who-works-open]');
  await app.shot('07-qui-fait-le-travail');
  await app.mustClick('Retour');
  await sleep(500);
  await app.fill('[data-testid=need]', 'Que dois-je respecter pour vendre un jouet en ligne ?');
  const picked = await app.ev("document.querySelector('input[name=entry]:checked')?.value");
  if (picked !== 'deep') throw new Error(`after Back, a question goes to ${picked}`);
  await app.shot('04-accueil-deep-search');
  await press('[data-testid=start-go]');
  await sleep(1200);
  await answered();
  await app.shot('05-deep-search-lancer');
  console.log(app.errors.length ? app.errors : 'no error in the page');
} finally {
  await app.dispose();
  server.close();
}
