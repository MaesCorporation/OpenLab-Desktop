// How often does a model give a prototype that can really be shown? N prototypes from N different neutral sentences, each one
// built by OpenLab, shown at the width of a phone, all its buttons pressed: display errors, buttons without an effect, and what
// is wider than 390 pixels are counted. Accepted when 8 out of 10 have no display error.
//
// With a packaged application, as somebody would see it:
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/prototype.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
// Without it: the server of this folder, and Chrome or Edge, hidden, in place of the window:
//   node tests/bench/prototype.mjs --browser <path of Chrome or Edge> --url … --model … --out …
//
//   --count    how many, from 1 to 12 (default: 10)
//   --only     the number of one sentence, several with commas
//   --type     ollama (default), openai-compat… The type of the provider, as in the settings.
//   --web      look on the web first. Default: no, so that only the construction is measured.
//   --timeout  minutes for one prototype (default: 60)
//   --cap      the most one may cost, in USD. OPENLAB_BENCH_KEY: the key of a provider that wants one. An online model writes
//              the whole interface; one of this computer fills the template of OpenLab.
//
// The sheet is validated as the model wrote it. Each page is kept in <folder>, with its picture when --browser is used.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const SENTENCES = [
  'Un prototype pour répartir les créneaux des bénévoles d’une fête de quartier.',
  'Fais-moi un prototype de site pour vendre des vélos d’occasion.',
  'Un prototype d’application pour suivre l’arrosage de ses plantes.',
  'Fais un prototype pour réserver une salle dans une médiathèque.',
  'Un prototype pour noter les réparations d’un parc de machines à coudre.',
  'Crée une application pour préparer les menus de la semaine d’une cantine.',
  'Un prototype de site pour une école de musique et ses cours.',
  'Fais-moi un prototype pour prêter des outils entre voisins.',
  'Un prototype pour suivre les colis reçus à l’accueil d’un immeuble.',
  'Crée une application pour organiser un tournoi de tennis de table.',
  'Un prototype de site pour présenter les sentiers de randonnée d’une vallée.',
  'Fais un prototype pour suivre les présences à un atelier de poterie.',
];

const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    type: { type: 'string', default: 'ollama' },
    count: { type: 'string', default: '10' },
    only: { type: 'string', default: '' },
    web: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '60' },
    cap: { type: 'string', default: '0' },
    browser: { type: 'string', default: '' },
  },
});
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
if (!o.url || !o.model || !o.out) stop('--url, --model and --out are needed: see the top of tests/bench/prototype.mjs');
if (o.browser && !fs.existsSync(o.browser)) stop('--browser must be the path of Chrome or Edge');
if (!o.browser && !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) stop('OPENLAB_E2E_BINARY must be the path of a packaged application, or use --browser');
const only = o.only.split(',').filter(Boolean).map(Number);
const list = SENTENCES.map((question, i) => ({ n: i + 1, question })).filter((x) =>
  only.length ? only.includes(x.n) : x.n <= Math.max(1, Math.min(SENTENCES.length, Number(o.count) || 10))
);
const local = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(o.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(o.out, { recursive: true });

/** The packaged application: its own window shows the page and tries it. */
async function application() {
  process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
  const { Driver, until } = await import('../e2e/driver.mjs');
  const app = new Driver();
  await app.start();
  await app.welcome();
  return {
    api: (method, p, body) => app.api(p, body, method),
    /** The study has to be in front: it is its own screen that tries the page. */
    async open(title) {
      await app.send('Page.reload');
      await app.ready();
      await app.mustClick('Études', "document.querySelector('nav')");
      await until(
        () =>
          app.ev(
            `(() => { const b = [...document.querySelectorAll('[data-testid=studies] li button')].find((x) => x.innerText.includes(${JSON.stringify(title.slice(0, 40))})); b?.click(); return !!b; })()`
          ),
        'the study in the list'
      );
      await until(() => app.ev("!!document.querySelector('[data-testid=study-run]')"), 'the study');
    },
    look: async () => {},
    close: () => app.dispose().catch((err) => console.error(`profile left behind: ${err.message}`)),
  };
}

/** The server of this folder; a hidden browser does what the window does (src/components/studies/Build.tsx). */
async function withoutIt() {
  const { startTestServer, rawRequest, appHeaders } = await import('../security/helpers.mjs');
  const { openScreen } = await import('./screen.mjs');
  const srv = await startTestServer();
  await srv.ready;
  const screen = await openScreen(o.browser, srv.base);
  const api = async (method, p, body) => (await rawRequest(srv.base, { method, path: p, headers: appHeaders, body })).json;
  let done = '';
  return {
    api,
    open: async () => {},
    async look(s) {
      const { trial, version } = s.report.build || {};
      const id = `${s.id}-${version}-${trial?.n}`;
      if (trial?.state !== 'wait' || done === id) return;
      done = id;
      await api('POST', `/api/research/${s.id}/tried`, { version, started: true });
      const { page } = await api('GET', `/api/research/${s.id}/page`);
      const report = await screen.tryArtifact({ kind: page.kind, code: page.content });
      await screen.shot(path.join(o.out, `${s.n}.png`));
      await api('POST', `/api/research/${s.id}/tried`, { version, report });
    },
    close: async () => {
      await screen.close();
      await srv.stop();
    },
  };
}

async function one(host, { n, question }) {
  const started = Date.now();
  const out = { n, question, ended: 'finished' };
  try {
    const made = await host.api('POST', '/api/research', {
      question,
      level: 'quick',
      recipe: { id: 'prototype-app' },
      team: ['researcher', 'writer'].map((role) => ({ role, model: `bench:${o.model}` })),
      use: { web: o.web, check: false },
      cap_usd: Number(o.cap) || 0,
    });
    if (made.error) throw new Error(made.error);
    await host.open(made.study.title);
    let s = made.study;
    while (!['done', 'stopped'].includes(s.status)) {
      if (Date.now() - started > Number(o.timeout) * 60_000) {
        out.ended = 'timeout';
        await host.api('POST', `/api/research/${s.id}/stop`, {});
      } else if (s.awaiting === 'sheet') await host.api('POST', `/api/research/${s.id}/sheet`, {});
      else if (s.status === 'paused') throw new Error(s.note || 'paused');
      else await host.look({ ...s, n });
      await sleep(400);
      s = (await host.api('GET', `/api/research/${s.id}`)).study;
    }
    const b = s.report.build || {};
    const first = s.events.filter((e) => e.kind === 'check' && /^(?:Essai|Try) 1/.test(e.body))[0]?.body || '';
    const problems = b.trial?.problems || [];
    const count = (re) => problems.filter((p) => re.test(p)).length;
    if (b.artifact_id)
      fs.writeFileSync(path.join(o.out, `${n}.${b.kind === 'react' ? 'jsx' : 'html'}`), (await host.api('GET', `/api/research/${s.id}/page`)).page.content);
    Object.assign(out, {
      by: b.by || '',
      fallback: Boolean(b.fallback),
      screens: b.sheet?.screens.map((x) => `${x.title} (${x.kind})`) || [],
      tried: b.trial?.state === 'done',
      tries: b.tries || 0,
      buttons: b.trial?.buttons || 0,
      // What a user would see at the end, then what the first page of the model was like.
      shown: b.trial?.state === 'done' && !b.trial.broken && !count(/^(?:Écran jamais ouvert|Screen never opened)/),
      display_errors: count(/^(?:Erreur d’affichage|Display error|Écran jamais ouvert|Screen never opened)/),
      dead_buttons: count(/^(?:Bouton sans effet|Button without)/),
      too_wide: count(/^(?:Plus large|Wider)/),
      problems,
      first_try: first,
      calls: s.measure?.calls ?? 0,
      tokens_out: s.measure?.tokens_out ?? 0,
      errors: s.events.filter((e) => e.kind === 'error').map((e) => e.body),
      sheet: b.sheet,
    });
  } catch (err) {
    Object.assign(out, { ended: 'error', error: String(err.message || err) });
  }
  return { ...out, seconds: Math.round((Date.now() - started) / 1000) };
}

const host = await (o.browser ? withoutIt() : application());
const all = [];
try {
  const provider = { id: 'bench', name: 'Bench', type: o.type, base_url: o.url, enabled: true, config: local ? { kind: 'local' } : {} };
  const saved = await host.api('POST', '/api/providers', { ...provider, ...(process.env.OPENLAB_BENCH_KEY ? { api_key: process.env.OPENLAB_BENCH_KEY } : {}) });
  if (saved.error) throw new Error(saved.error);
  const { settings } = await host.api('GET', '/api/bootstrap');
  await host.api('POST', '/api/settings/assistant', { value: { ...settings.assistant, defaultModel: `bench:${o.model}` } });
  for (const x of list) {
    const r = await one(host, x);
    all.push(r);
    fs.writeFileSync(path.join(o.out, `${x.n}.json`), `${JSON.stringify(r, null, 2)}\n`);
    console.log(
      `${x.n}. ${r.shown ? 'shown' : 'NOT SHOWN'} · ${r.display_errors ?? '?'} display error(s) · ${r.dead_buttons ?? '?'}/${r.buttons ?? '?'} dead button(s) · ${r.too_wide ?? '?'} too wide · try ${r.tries ?? 0} · ${r.seconds} s${r.error ? ` · ${r.error}` : ''} — ${x.question}`
    );
    const good = all.filter((y) => y.shown).length;
    const sum = (k) => all.reduce((m, y) => m + (y[k] || 0), 0);
    // Written after each one: what is done stays.
    const summary = {
      model: o.model,
      at: new Date().toISOString(),
      made: all.length,
      without_display_error: good,
      accepted: good >= Math.ceil(all.length * 0.8),
      display_errors: sum('display_errors'),
      dead_buttons: sum('dead_buttons'),
      buttons: sum('buttons'),
      too_wide: sum('too_wide'),
      replaced_by_template: all.filter((y) => y.fallback).length,
      seconds: sum('seconds'),
    };
    fs.writeFileSync(path.join(o.out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
    if (x === list.at(-1)) console.log(JSON.stringify(summary));
  }
} finally {
  await host.close();
}
process.exit(0);
