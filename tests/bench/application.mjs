// Complete applications made for real, each one from a single sentence, by one or several models, without anyone watching.
//
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/application.mjs --url http://127.0.0.1:11434 --out <folder> \
//     --model <small one> --big <another> --big <another>
//
//   --model   makes the nine ideas, OpenLab choosing the level
//   --big     as many times as wanted: makes the ideas of --same, once at the free level, once at the small one (`guided`)
//   --same    the ideas of the big ones, by name, separated by commas (default: the first three)
//   --compare one idea, by name: --model makes it guided, each --big makes it free, and RESUME.md puts them side by side
//   --type    ollama (default), or an online provider for the --big ones: its key is read in OPENLAB_BENCH_KEY, given to
//             OpenLab only, never written here; only ids that end in `:free` are taken
//   --only    these ideas only, by name, for all; --question: another sentence (its name is then `own`)
//   --team    another model, for a checker and a critic added to the team: the same ideas as --model alone, in a folder of
//             their own (application.mjs run twice with the same --only, once without --team, then once with it)
//   --way     forces a level for --model: guided, supple or free
//   --cut     OpenLab is closed as soon as a first business file is made, then opened again: nothing must be made twice
//   --timeout minutes for one application (default: 90)
//
// Started again with the same --out, it goes on where it was: a finished application is never made twice. The application measured
// must stay the same during the whole series: another one is refused. Each result is saved at once, and RESUME.md is written
// again. One application that breaks does not stop the others. Vitest never runs this file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';

const IDEAS = {
  planning: 'Une application pour qu’un artisan plombier suive ses interventions chez ses clients, son planning et ce qui reste à facturer',
  prets: 'Une application pour qu’une association de quartier gère les prêts de son matériel à ses adhérents',
  stock: 'Une application simple pour suivre le petit stock d’un atelier de couture et savoir quoi recommander',
  // Written once the code was finished, and never tried while it was made.
  plantes: 'Une application toute simple pour noter ses plantes d’intérieur et savoir lesquelles arroser aujourd’hui',
  garde: 'Une application pour une crèche familiale, avec une responsable, des assistantes et un accès en lecture pour les parents, qui suit les présences des enfants',
  controles: 'Une application pour qu’un petit garage suive les dates de contrôle technique et de révision des véhicules de ses clients',
  cotisations: 'Une application pour que la trésorière d’un club de judo suive les cotisations, les paiements en plusieurs fois et ce que chaque famille doit encore',
  salles: 'Une application pour qu’une mairie de village réserve sa salle des fêtes et son terrain sans jamais les donner deux fois',
  recettes: 'Une application pour qu’une cantine d’école prévoie ses menus de la semaine et repère les plats qui contiennent un allergène',
};
/** Only when --only names them: beside `stock` and `salles`, the four requests where one model alone is compared with the team. */
const ASKED = {
  depenses: 'Une application pour suivre les dépenses d’une famille, par catégorie, avec un budget à ne pas dépasser chaque mois',
  clients: 'Une application pour qu’une graphiste indépendante suive ses clients, ses devis et qui relancer cette semaine',
};
const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string', default: '' },
    big: { type: 'string', multiple: true, default: [] },
    same: { type: 'string', default: 'planning,prets,stock' },
    out: { type: 'string' },
    only: { type: 'string', default: '' },
    question: { type: 'string', default: '' },
    way: { type: 'string', default: '' },
    team: { type: 'string', default: '' },
    compare: { type: 'string', default: '' },
    type: { type: 'string', default: 'ollama' },
    cut: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '90' },
  },
});
const online = o.type !== 'ollama';
if (online && (!process.env.OPENLAB_BENCH_KEY || !o.big.length || o.big.some((m) => !m.endsWith(':free')))) {
  console.error('An online provider needs OPENLAB_BENCH_KEY, and --big ids that end in ":free": nothing else is ever sent.');
  process.exit(1);
}
if (o.compare && (!Object.hasOwn(IDEAS, o.compare) || !o.model || !o.big.length)) {
  console.error('--compare needs the name of an idea, --model and --big.');
  process.exit(1);
}
if ((!o.url && (o.model || !online)) || !(o.model || o.big.length) || !o.out || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) {
  console.error('--url, --model or --big, --out and OPENLAB_E2E_BINARY are needed: see the top of tests/bench/application.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');
const out = path.resolve(o.out);
fs.mkdirSync(out, { recursive: true });

// --- What is made, and what is already there ---------------------------------------------------------------------------------

const wanted = (names) => (o.question ? { own: o.question } : Object.fromEntries(Object.entries(o.only ? { ...IDEAS, ...ASKED } : IDEAS).filter(([k]) => (o.only || names || k).split(',').includes(k))));
const slug = (s) => s.replace(/[^a-z0-9]+/gi, '-');
const runs = o.compare
  ? [{ model: o.model, way: 'guided', idea: o.compare, question: IDEAS[o.compare] }, ...o.big.map((model) => ({ model, way: 'free', idea: o.compare, question: IDEAS[o.compare] }))].map((r) => ({ ...r, folder: path.join(out, slug(r.model), r.way, r.idea) }))
  : [
  ...(o.model ? Object.entries(wanted('')).map(([idea, question]) => ({ model: o.model, way: o.way, idea, question })) : []),
  ...o.big.flatMap((model) => ['free', 'guided'].flatMap((way) => Object.entries(wanted(o.same)).map(([idea, question]) => ({ model, way, idea, question })))),
].map((r) => ({ ...r, folder: path.join(out, `${slug(r.model)}${o.team ? `-team-${slug(o.team)}` : ''}`, r.way || 'auto', r.idea) }));
const read = (r) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(r.folder, 'summary.json'), 'utf8'));
  } catch {
    return null;
  }
};
/** The application itself, by its content: a series is only worth something on one version. */
function version() {
  const h = crypto.createHash('sha256');
  const root = path.dirname(process.env.OPENLAB_E2E_BINARY);
  for (const f of [process.env.OPENLAB_E2E_BINARY, ...['resources/app.asar', '../Resources/app.asar'].map((x) => path.join(root, x))]) if (fs.existsSync(f)) h.update(fs.readFileSync(f));
  for (const dir of ['resources/app', 'resources/app.asar.unpacked/server/research/build']) {
    const at = path.join(root, dir, dir.endsWith('/app') ? 'server/research/build' : '');
    if (fs.existsSync(at)) for (const f of fs.readdirSync(at, { recursive: true }).sort()) if (fs.statSync(path.join(at, f)).isFile()) h.update(fs.readFileSync(path.join(at, f)));
  }
  return h.digest('hex').slice(0, 16);
}
const mark = path.join(out, 'version.txt');
const now = version();
if (fs.existsSync(mark) && fs.readFileSync(mark, 'utf8').trim() !== now) {
  console.error('Another version of the application was measured in this folder: give another --out.');
  process.exit(1);
}
fs.writeFileSync(mark, now);

function resume() {
  const cell = (v) => String(v ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 220);
  const lines = runs.map((r) => {
    const s = read(r);
    if (!s) return `| ${cell(r.model)} | ${r.way || 'auto'} | ${r.idea} | à faire | | | | | | | |`;
    const yes = (v) => (v ? 'oui' : 'non');
    return `| ${cell(r.model)} | ${r.way || 'auto'} → ${s.level || '?'}${s.downs?.length ? ` (${s.downs.map((d) => `${d.from} → ${d.to} : ${cell(d.why).slice(0, 80)}`).join(' ; ')})` : ''} | ${r.idea} | ${s.complete ? '**complète**' : 'incomplète'} | ${yes(s.starts)} | ${yes(s.kept)} | ${s.tests ? `${s.tests.passed}/${s.tests.passed + s.tests.failed}` : '-'} | ${s.window?.steps || '-'} | ${cell(s.dropped?.join(' ; ')) || '-'}${s.set_aside?.length ? ` (${s.set_aside.length} proposition(s) écartée(s) sur la fiche)` : ''} | ${s.corrections ?? '-'} · ${Math.round((s.seconds?.total || 0) / 60)} min · ${Math.round(((s.measure?.tokens_in || 0) + (s.measure?.tokens_out || 0)) / 1000)}k | ${s.complete ? '' : cell(s.why)} |`;
  });
  const groups = [...new Set(runs.map((r) => `${r.model}|${r.way || 'auto'}`))].map((g) => {
    const mine = runs.filter((r) => `${r.model}|${r.way || 'auto'}` === g).map(read);
    return `- ${g.replace('|', ', niveau ')} : ${mine.filter((s) => s?.complete).length} complète(s) sur ${mine.filter(Boolean).length} finie(s), ${mine.length} prévue(s)`;
  });
  // The same idea, side by side.
  const sides = runs.map((r) => ({ r, s: read(r) }));
  const row = (title, f) => `| ${title} | ${sides.map(({ s }) => (s?.done ? cell(f(s) ?? '-') : 'à faire')).join(' | ')} |`;
  const beside = o.compare
    ? `## Même idée : ${o.compare}\n\n| | ${sides.map(({ r }) => `${cell(r.model)}, ${r.way}`).join(' | ')} |\n| --- |${' --- |'.repeat(sides.length)}\n${[
        row('Résultat', (s) => (s.complete ? 'complète' : `incomplète : ${s.why}`)),
        row('Niveau à la fin', (s) => [s.level, ...(s.downs || []).map((d) => `${d.from} → ${d.to} : ${d.why}`)].join(' ; ')),
        row('Fichiers créés', (s) => `${s.files}, dont ${s.by_model ?? '?'} écrits par le modèle`),
        row('Lignes de la fiche réussies', (s) => s.lines && `${s.lines.passed}/${s.lines.of}`),
        row('Preuve de l’extérieur', (s) => s.outside && `${s.outside.passed}/${s.outside.of}`),
        row('Tests', (s) => s.tests && `${s.tests.passed}/${s.tests.passed + s.tests.failed}`),
        row('Parcours en fenêtre', (s) => s.window?.steps),
        row('Données gardées', (s) => (s.kept ? 'oui' : 'non')),
        row('Corrections', (s) => s.corrections),
        row('Durée', (s) => `${Math.round((s.seconds?.total || 0) / 60)} min`),
        row('Tokens lus et écrits', (s) => `${s.measure?.tokens_in ?? 0} et ${s.measure?.tokens_out ?? 0}`),
      ].join('\n')}\n\n`
    : '';
  fs.writeFileSync(path.join(out, o.team ? 'RESUME-team.md' : 'RESUME.md'), `# Applications complètes : série\n\n${beside}Version mesurée : ${now}. Écrit par tests/bench/application.mjs, le ${new Date().toISOString().slice(0, 16)}.\n\n${groups.join('\n')}\n\n| Modèle | Niveau demandé → obtenu | Idée | Résultat | Démarre | Données gardées | Tests | Fenêtre | Lignes abandonnées | Corrections · temps · tokens | Raison |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n${lines.join('\n')}\n`);
}

// --- One application -------------------------------------------------------------------------------------------------------------

let app = null;
let loaded = '';
const away = (model) => online && o.big.includes(model);
const unload = async (model) => !away(model) && fetch(`${o.url}/api/generate`, { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) }).then((r) => r.text()).catch(() => {});
/** OpenLab, opened with this model. One model at a time on the graphics card. */
async function opened(model) {
  if (app && loaded === model) return;
  await app?.dispose().catch(() => {});
  if (loaded && loaded !== model) await unload(loaded);
  app = new Driver();
  loaded = model;
  await app.start();
  await app.welcome();
  const known = (await app.api('/api/bootstrap')).providers?.find((p) => p.type === o.type);
  if (away(model) && !known) throw new Error(`--type ${o.type}: OpenLab has no such provider`);
  const saved = await app.api('/api/providers', away(model)
    ? { id: 'bench', name: 'Bench', type: o.type, base_url: known.base_url, enabled: true, api_key: process.env.OPENLAB_BENCH_KEY }
    : { id: 'bench', name: 'Bench', type: 'ollama', base_url: o.url, enabled: true, config: { kind: 'local' } });
  if (saved.error) throw new Error(saved.error);
  const { settings } = await app.api('/api/bootstrap');
  await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: `bench:${model}` } });
}
const bytes = async (id) =>
  Buffer.from(
    await app.ev(`fetch('/api/files/${id}', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } })
      .then((r) => r.arrayBuffer()).then((b) => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s); })`),
    'base64'
  );

async function make({ model, way, question, folder }) {
  await opened(model);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const from = Date.now();
  const at = () => Math.round((Date.now() - from) / 1000);
  const made = await app.api('/api/research', { question, level: 'quick', team: ['researcher', 'designer', 'developer', 'writer'].map((role) => ({ role })).concat(o.team ? ['checker', 'critic'].map((role) => ({ role, model: `bench:${o.team}` })) : []), use: { web: true }, results: [{ id: 'application-complete' }] });
  if (made.error) throw new Error(made.error);
  const { id } = made.study;
  let s;
  let agreed = 0;
  let cut = !o.cut;
  for (;;) {
    s = (await app.api(`/api/research/${id}`)).study;
    if (s.awaiting === 'sheet') {
      agreed = at();
      fs.writeFileSync(path.join(folder, 'sheet.json'), JSON.stringify(s.report.build.sheet, null, 2));
      await app.api(`/api/research/${id}/sheet`, { network: true, ...(way ? { sheet: { ...s.report.build.sheet, way } } : {}) });
    } else if (!cut && Object.values(s.report.build?.app?.modules || {}).some((m) => m.ok)) {
      cut = true;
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
    done: true,
    question,
    level: a.level,
    power: a.power,
    downs: a.downs || [],
    state: x.state,
    complete: s.application?.complete || false,
    why: x.why,
    starts: Boolean(a.proof?.steps[0]?.ok && (!a.trial || a.trial.steps[0]?.ok)),
    kept: Boolean(a.proof?.steps.at(-1)?.ok && (!a.trial || a.trial.steps.find((y) => y.key === 'restart')?.ok)),
    dropped: [...(a.stopped || []).map((y) => y.what), ...(s.report.build?.sheet?.refused || []).filter((y) => y.yours).map((y) => y.label)],
    set_aside: (s.report.build?.sheet?.refused || []).map((y) => `${y.label} : ${y.why}`),
    by_code: ['rules', 'computed', 'actions', 'indicators'].flatMap((k) => (s.report.build?.sheet?.[k] || []).map((y) => Boolean(y.form))).filter(Boolean).length,
    by_model: a.level === 'free' ? a.free?.done?.length : (s.report.build?.sheet ? ['rules', 'computed', 'actions', 'indicators'].flatMap((k) => s.report.build.sheet[k]).filter((y) => !y.form).length : 0) + (a.own?.length || 0),
    // The lines of the sheet, one by one: those that were agreed to and really hold.
    lines: s.report.build?.sheet && a.proof && ((all) => ({ of: all.length, passed: all.filter((l) => a.proof.steps.some((y) => y.ok && y.said === `« ${l.label} »`)).length }))(['rules', 'computed', 'actions', 'indicators'].flatMap((k) => s.report.build.sheet[k])),
    outside: a.proof && { passed: a.proof.steps.filter((y) => y.ok).length, of: a.proof.steps.length, untried: a.proof.untried },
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
  return summary;
}

try {
  resume();
  for (const r of runs) {
    if (read(r)?.done) continue;
    let s = null;
    try {
      s = await make(r);
    } catch (err) {
      // Said, and made again at the next start; the others go on with a fresh OpenLab.
      s = { complete: false, why: `essai interrompu : ${String(err.message).replaceAll(process.env.OPENLAB_BENCH_KEY || '\0', '••••').slice(0, 200)}` };
      fs.mkdirSync(r.folder, { recursive: true });
      fs.writeFileSync(path.join(r.folder, 'summary.json'), JSON.stringify(s, null, 2));
      await app?.dispose().catch(() => {});
      app = null;
    }
    resume();
    console.log(`${slug(r.model)} ${r.way || 'auto'} ${r.idea}: ${s.complete ? 'complete' : `incomplete (${String(s.why).slice(0, 90)})`}`);
  }
} finally {
  await app?.dispose().catch(() => {});
  if (loaded) await unload(loaded);
}
