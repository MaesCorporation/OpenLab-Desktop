// Pictures of the screens of the studies, without any model: 1280 × 800, light, in tests/bench/ecrans.
//
//   OPENLAB_E2E_BINARY=<application> node tests/bench/screens.mjs [--out <folder>]
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: { out: { type: 'string', default: path.join(import.meta.dirname, 'ecrans') } } });
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY || '');
const { Driver, sleep } = await import('../e2e/driver.mjs');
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
  await app.fill('[data-testid=need]', 'Gérer les réservations de salles d’une association');
  await app.shot('02-accueil-atelier');
  await press('[data-testid=start-go]');
  await sleep(1200);
  await app.shot('03-atelier-lancer');
  await app.mustClick('Retour');
  await sleep(500);
  await app.fill('[data-testid=need]', 'Que dois-je respecter pour vendre un jouet en ligne ?');
  await app.shot('04-accueil-deep-search');
  await press('[data-testid=start-go]');
  await sleep(1200);
  await app.shot('05-deep-search-lancer');
  console.log(app.errors.length ? app.errors : 'no error in the page');
} finally {
  await app.dispose();
}
