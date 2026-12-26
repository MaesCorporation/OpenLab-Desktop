// The reference studies of cases.json, led by a packaged application with the model of your choice. One file per study:
// tokens, calls, time, state, sources, report. A study that fails or stops is kept as it is: it is a measure too.
//
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/run.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//
//   --type     ollama (default), openai-compat… The type of the provider, as in the settings.
//   --case     one study only, several with commas, or all: the twenty questions. Default: the five usual ones, one after the
//              other. The very detailed report of ten parts is long: it is made only when it is named (--case detailed).
//   --tag      the questions of one kind only: usual, figures, documents, foreign, example.
//   --file     your own questions instead of cases.json, for example the secret ones, kept out of this repository and never
//              shown to the tool that writes the code: [{ "id": "secret-1", "question": "…", "level": "balanced", "documents": [] }].
//              All of them are run. The documents are read from the folder “documents” beside that file. Choose --out out of the
//              repository too: the results hold the questions.
//   --timeout  minutes for one study before it is stopped and noted as such. Default: 120.
//   --team     full (default), the five roles, or small: a researcher and a writer, as the application proposes them.
//   --with     specialists of the catalogue to add to this team, by their id: --with law,health.
//              Their examination is exams.json: --file tests/bench/exams.json --tag law, once with --with law and once without,
//              same model, then versus.mjs. Its expected facts are to be read again by the user first; until a specialist
//              does better on them, nothing says that it was tested.
//   --seek     on (default) or off: may the specialists search by themselves (server/research/seek.mjs)? The same questions
//              with --with law --seek on, then --seek off, in two folders: versus.mjs puts them side by side.
//   --lead     missions: the model gives each agent its mission and says who is not needed, as the screen does from two agents.
//              hybrid: a model proposes the plan, the code checks it. Otherwise rules (default) or model: with two specialists, the model then moderates the exchanges (moderate.mjs). Its
//              plan is accepted at once: nobody is there to read it.
//   --skill    the folder of a skill made of words only: it is installed in the profile, as a user would, and given to each
//              specialist of --with. alone.mjs takes the same option.
//   --until    write: the study stops once everybody has searched, before anything is checked or written. alone.mjs --search then
//              writes the report in one call: the specialists search, a single writer.
//   --judge    another model of the same provider, that only judges the report (tests/bench/juge.mjs says which one).
//   --room     characters of the pages in front of the only writer: 16000 by default, 60000 at most, when its model has the room.
//   --solo     one writer writes the whole report in one call, checked as usual.
//   --level    the same level for every question (quick, balanced, deep), instead of the one of each question.
//   --think    how much each member thinks (none, low, medium, high, on), as the user can set it. Default: the application chooses.
//   --minutes  the longest time of each study, as the user can set it: the same for each way that is compared.
//   --cap      the most one study may cost, in USD. OPENLAB_BENCH_KEY: the key of a provider that wants one.
//
//   --profile  a profile that already exists, with --provider <id>, instead of --url: the one where you typed your key. It is
//              used as it is and kept. Online, only a model that costs nothing is accepted: a paid one is refused here.
//
// Beside each study, <case>.pages.json keeps the text of its sources: alone.mjs gives the same ones to one model alone, and
// sample.mjs draws sentences of the reports and shows them beside those texts. What was measured: tests/bench/RESULTS.md.
//
// <case>.study.json is the whole study: its notes, its journal and what was taken out, to look for the errors by hand.
//
// Each study has its own application and, without --profile, its own profile, thrown away at the end. Vitest never runs
// this file.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { factsFound } from './sentences.mjs';

const here = import.meta.dirname;
const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    type: { type: 'string', default: 'ollama' },
    case: { type: 'string', default: '' },
    tag: { type: 'string', default: '' },
    file: { type: 'string', default: '' },
    timeout: { type: 'string', default: '120' },
    minutes: { type: 'string', default: '0' },
    cap: { type: 'string', default: '0' },
    team: { type: 'string', default: 'full' },
    with: { type: 'string', default: '' },
    seek: { type: 'string', default: 'on' },
    lead: { type: 'string', default: 'rules' },
    skill: { type: 'string', default: '' },
    level: { type: 'string', default: '' },
    until: { type: 'string', default: '' },
    judge: { type: 'string', default: '' },
    room: { type: 'string', default: '' },
    solo: { type: 'boolean', default: false },
    think: { type: 'string', default: '' },
    profile: { type: 'string', default: '' },
    provider: { type: 'string', default: '' },
  },
});
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
if (!(o.url || (o.profile && o.provider)) || !o.model || !o.out)
  stop('--url (or --profile and --provider), --model and --out are needed: see the top of tests/bench/run.mjs');
if (o.profile && !fs.existsSync(o.profile)) stop('this profile does not exist');
// Never the default of the tests: the version measured is the one that was named.
if (!fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) stop('OPENLAB_E2E_BINARY must be the path of a packaged application');
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver, sleep } = await import('../e2e/driver.mjs');
const { databaseFile } = JSON.parse(fs.readFileSync(path.join(here, '../../openlab.config.json'), 'utf8'));

if (!['on', 'off'].includes(o.seek) || !['rules', 'model', 'missions', 'hybrid'].includes(o.lead))
  stop('--seek is on or off, --lead is rules, model, missions or hybrid');
if (o.until && o.until !== 'write') stop('--until is write');
if (o.level && !['quick', 'balanced', 'deep'].includes(o.level)) stop('--level is quick, balanced or deep');
if (o.skill && (!fs.existsSync(path.join(o.skill, 'SKILL.md')) || !o.with)) stop('--skill is a folder with a SKILL.md, and goes with --with');
if (o.file && !fs.existsSync(o.file)) stop('this file of questions does not exist');
const from = path.resolve(o.file || path.join(here, 'cases.json'));
const all = JSON.parse(fs.readFileSync(from, 'utf8')).map((c, i) => ({
  id: `question-${i + 1}`,
  level: 'balanced',
  documents: [],
  ...c,
  ...(o.level ? { level: o.level } : {}),
}));
if (all.some((c) => !c.question || !/^[\w-]+$/.test(c.id)) || new Set(all.map((c) => c.id)).size < all.length)
  stop('each question needs its text, and an id of its own made of letters, figures and dashes');
const wanted = o.case.split(',').filter((id) => id && id !== 'all');
const unknown = wanted.filter((id) => !all.some((c) => c.id === id));
if (unknown.length) stop(`unknown: ${unknown.join(', ')}. Known: ${all.map((c) => c.id).join(', ')}`);
const usual = !o.file && !o.tag && o.case !== 'all';
const cases = all.filter((c) =>
  wanted.length ? wanted.includes(c.id) : !c.apart && (!o.tag || c.tags?.includes(o.tag)) && (!usual || c.tags.includes('usual'))
);
if (!cases.length) stop('no question of this kind');
const local = !o.profile && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(o.url);
const small = o.team === 'small';
const BASE = ['researcher', 'analyst', 'critic', 'checker', 'writer'];
/** A question can name its own specialists: `with` in the file of questions. */
const teamOf = (c) =>
  (small ? ['researcher', 'writer'] : BASE).concat(o.with.split(',').filter(Boolean), (o.with === '' && c.with) || []).map((role) => ({ role }));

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

/** The sources of the only study of this profile, with their text: what the team could read. */
function pagesOf(profile, id) {
  const file = fs.readdirSync(profile, { recursive: true }).find((f) => path.basename(f) === databaseFile);
  const db = new DatabaseSync(path.join(profile, file), { readOnly: true });
  try {
    return db.prepare('SELECT n, kind, title, url, snippet, content, found_by, published, extent FROM research_sources WHERE study_id = ? ORDER BY n').all(id);
  } finally {
    db.close();
  }
}

/** Online with somebody's own key: nothing is sent before the application itself says that the model is free. */
async function freeOnly(app) {
  const { models } = await app.api('/api/models');
  const m = models.find((x) => x.fullId === `${o.provider}:${o.model}`);
  if (!m) throw new Error('this model is not offered by this provider');
  if (m.isLocal) return;
  if (m.priceIn !== 0 || m.priceOut !== 0 || m.priceRequest) throw new Error('refused: this model is not free');
  if (!m.hasKey) throw new Error('the key of this provider is not in this profile yet');
}

async function run(c) {
  const app = new Driver();
  if (o.profile) {
    fs.rmSync(app.profile, { recursive: true, force: true });
    app.profile = path.resolve(o.profile);
  }
  const ref = `${o.profile ? o.provider : 'bench'}:${o.model}`;
  const started = Date.now();
  const out = {
    case: c.id,
    question: c.question,
    level: c.level,
    model: o.model,
    ...(c.must ? { must: c.must } : {}),
    at: new Date().toISOString(),
    ended: 'error',
  };
  try {
    await app.start();
    if (!o.profile) await app.welcome();
    else await app.ready();
    out.version = await app.ev('window.electronAPI.getAppVersion?.()').catch(() => undefined);
    if (o.profile) await freeOnly(app);
    else {
      const provider = { id: 'bench', name: 'Bench', type: o.type, base_url: o.url, enabled: true, config: local ? { kind: 'local' } : {} };
      const saved = await app.api('/api/providers', { ...provider, ...(process.env.OPENLAB_BENCH_KEY ? { api_key: process.env.OPENLAB_BENCH_KEY } : {}) });
      if (saved.error) throw new Error(saved.error);
      const { settings } = await app.api('/api/bootstrap');
      await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: ref } });
    }
    let skills;
    if (o.skill) {
      const shown = await app.api('/api/skills/preview', { source: { type: 'folder', path: path.resolve(o.skill) } });
      const kept = shown.token ? await app.api('/api/skills/install', { token: shown.token }) : shown;
      if (!kept.id) throw new Error(kept.error || 'this skill could not be installed');
      skills = [kept.id];
    }
    const documents = c.documents.map((name) => ({ name, content: fs.readFileSync(path.join(path.dirname(from), 'documents', name), 'utf8') }));
    // The bases that the screen would propose, with those the specialists ask first.
    const bases =
      (o.with || c.with) && !documents.length
        ? (await app.api('/api/research/sources/choice', { question: c.question, team: teamOf(c) })).proposed.map((b) => b.id)
        : [];
    const made = await app.api('/api/research', {
      question: c.question,
      level: c.level,
      documents,
      ...(c.recipe ? { recipe: c.recipe } : {}),
      team: teamOf(c).map((m) => ({
        ...m,
        model: ref,
        ...(o.think ? { reasoning: o.think } : {}),
        ...(skills && !BASE.includes(m.role) ? { skills } : {}),
      })),
      ...(o.lead !== 'rules' ? { orchestrator: o.lead === 'hybrid' ? 'hybrid' : 'model', orchestrator_model: ref } : {}),
      use: {
        web: !documents.length,
        ...(bases.length ? { bases } : {}),
        ...(small ? { check: true } : {}),
        ...(o.seek === 'off' ? { seek: false } : {}),
        ...(o.solo ? { solo: true } : {}),
        ...(o.room ? { room: Number(o.room) } : {}),
        ...(o.lead === 'missions' ? { plan_only: true } : {}),
        ...(o.judge ? { judge: ref.replace(o.model, o.judge) } : {}),
      },
      // Free online: the smallest cap all the same, should a price appear on the way.
      ...(Number(o.minutes) > 0 ? { max_minutes: Number(o.minutes) } : {}),
      cap_usd: Number(o.cap) || (o.profile ? 0.01 : 0),
    });
    if (made.error) throw new Error(made.error);
    const read = async () => (await app.api(`/api/research/${made.study.id}`)).study;
    let s = made.study;
    let told = '';
    out.ended = 'finished';
    while (s.status === 'running' || s.awaiting === 'plan') {
      if (Date.now() - started > Number(o.timeout) * 60_000) {
        out.ended = 'timeout';
        await app.api(`/api/research/${s.id}/stop`, {}, 'POST');
        s = await read();
        break;
      }
      // What the search alone took, whoever writes afterwards: read when the last of those who search is done.
      if (!out.search && s.steps.length && s.steps.every((x) => !['search', 'work'].includes(x.kind) || ['done', 'failed', 'skipped'].includes(x.state))) {
        out.search = s.measure;
        if (o.until) {
          await app.api(`/api/research/${s.id}/stop`, {}, 'POST');
          s = await read();
          break;
        }
      }
      if (s.awaiting === 'plan') await app.api(`/api/research/${s.id}/start`, {}, 'POST');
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
      cost_unknown: s.cost_unknown,
      specialists: s.team.filter((m) => !BASE.includes(m.role)).map((m) => m.name),
      steps: s.steps.map((x) => ({ kind: x.kind, member: x.member, state: x.state })),
      errors: s.events.filter((e) => e.kind === 'error').map((e) => ({ body: e.body, ...(e.data.detail ? { detail: e.data.detail } : {}) })),
      sources: s.sources.map((x) => ({ n: x.n, kind: x.kind, title: x.title, url: x.url, read: x.was_read, status: x.status })),
      // Which questions have their answer, and after how many rounds: decided by the code of the application.
      ...(s.report.coverage ? { coverage: s.report.coverage } : {}),
      // What the specialists searched by themselves, and what was seen of the model on the way.
      ...(s.report.sought ? { sought: s.report.sought } : {}),
      ...(s.report.strained ? { strained: s.report.strained } : {}),
      ...(s.report.moderator ? { moderator: s.report.moderator } : {}),
      claims: (s.report.claims || []).map((x) => ({ text: x.text, status: x.status, why: x.why })),
      ...(c.recipe ? { checks: s.report.checks || [], exempt: s.report.exempt || [], sections: s.report.sections || [], cross: s.report.cross } : {}),
      report: s.markdown,
    });
    fs.writeFileSync(path.join(o.out, `${c.id}.study.json`), `${JSON.stringify(s, null, 2)}\n`);
    fs.writeFileSync(path.join(o.out, `${c.id}.pages.json`), `${JSON.stringify(pagesOf(app.profile, s.id), null, 2)}\n`);
  } catch (err) {
    out.error = String(err.message || err);
  } finally {
    // The profile of somebody is closed, never erased.
    if (o.profile) await app.quit().catch(() => {});
    else await app.dispose().catch((err) => console.error(`  profile left behind: ${err.message}`));
  }
  return { ...out, wall_ms: Date.now() - started };
}

fs.mkdirSync(o.out, { recursive: true });
// The same folder can be filled in several times: what is already there with the same model is kept.
const kept = fs.existsSync(path.join(o.out, 'summary.json')) ? JSON.parse(fs.readFileSync(path.join(o.out, 'summary.json'), 'utf8')) : {};
const summary = kept.model === o.model ? kept.cases : {};
for (const c of cases) {
  console.log(`${c.id}: ${c.question}`);
  const r = await run(c);
  fs.writeFileSync(path.join(o.out, `${c.id}.json`), `${JSON.stringify(r, null, 2)}\n`);
  summary[c.id] = {
    ended: r.ended,
    status: r.status || '',
    ...(o.with ? { with: o.with } : {}),
    ...r.measure,
    ...(r.search ? { search_tokens: (r.search.tokens_in || 0) + (r.search.tokens_out || 0), search_ms: r.search.ms } : {}),
    steps: `${r.steps?.filter((x) => x.state === 'done').length ?? 0}/${r.steps?.length ?? 0}`,
    sources: r.sources?.length ?? 0,
    read: r.sources?.filter((x) => x.read).length ?? 0,
    ...(r.coverage
      ? {
          covered: `${r.coverage.asks.filter((x) => x.state === 'covered').length}/${r.coverage.asks.length}`,
          after_one_round: r.coverage.first,
          rounds: r.coverage.rounds,
        }
      : {}),
    spent_usd: r.cost_unknown ? null : (r.spent_usd ?? null),
    // The facts expected, looked for by the code: words and figures only.
    ...(c.must ? { found: factsFound(r.report || '', c.must, r.specialists), musts: c.must.length } : {}),
    ...(r.sought ? { own_searches: Object.values(r.sought).reduce((n, x) => n + x.searches, 0) } : {}),
    verified: r.claims?.filter((x) => x.status === 'verified').length ?? 0,
    report_chars: r.report?.length ?? 0,
    ...(r.error ? { error: r.error } : {}),
  };
  console.log(`  ${JSON.stringify(summary[c.id])}`);
  // Written after each study: what is done stays, whatever happens to the next one.
  fs.writeFileSync(
    path.join(o.out, 'summary.json'),
    `${JSON.stringify({ version: r.version, model: o.model, team: small ? 'small' : 'full', with: o.with, seek: o.seek, lead: o.lead, skill: Boolean(o.skill), ...(o.level ? { level: o.level } : {}), ...(o.think ? { think: o.think } : {}), at: r.at, cases: summary }, null, 2)}\n`
  );
}
