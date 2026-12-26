// A study led by a team: a question, a few roles, and one shared file that everyone reads and writes.
//
// OpenLab conducts. Each member is one call to a model, with a role, the shared file and what was asked of it; the
// members never talk outside of the journal. OpenLab itself runs the searches, reads the pages, numbers the
// sources and compares the sentences with them: a source is never written by a model. The members have no tool
// (an invited agent keeps its reading tools, a specialist can ask for a search: seek.mjs), so nothing can be sent, changed
// or deleted by a study.
//
// Here: creating a study, its run and its routes. The rest of the class is in team.mjs, prompt.mjs, search.mjs, calc.mjs,
// verify.mjs, write.mjs, review.mjs, facts.mjs, ticked.mjs, living.mjs, advice.mjs, mine.mjs and build/build.mjs (recipes), each one a set of methods added to it below.
import crypto from 'node:crypto';
import { cleanFreedom } from '../agents/freedom.mjs';
import { plainFault, worthLess } from '../ai/plain.mjs';
import { tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';
import { able } from './able.mjs';
import { advice, cleanPrecise } from './advice.mjs';
import { gapsOf } from './build/application/real.mjs';
import { build } from './build/build.mjs';
import { figures } from './calc.mjs';
import { fail, iso, LEVELS, missionOf, short, text, WRITES } from './common.mjs';
import { facts, shownOf } from './facts.mjs';
import { filing, markOf, projectOfStudy } from './filing.mjs';
import { follow } from './follow.mjs';
import { human, PATIENCE } from './human.mjs';
import { libraryRoutes, sourceLibrary } from './library.mjs';
import { living } from './living.mjs';
import { mine, specialistRoutes } from './mine.mjs';
import { moderator } from './moderate.mjs';
import { myRecipes, recipeRoutes } from './my-recipes.mjs';
import { prompt } from './prompt.mjs';
import { finder, review } from './review.mjs';
import { BASE, experts } from './roles.mjs';
import { search } from './search.mjs';
import { seek } from './seek.mjs';
import { addressKey, doiAt } from './sources/index.mjs';
import { team } from './team.mjs';
import { HELD, ticked } from './ticked.mjs';
import { bilan } from './bilan.mjs';
import { path as pathOf } from './path.mjs';
import { readers } from './readers.mjs';
import { guest } from './guest.mjs';
import { jsonIn } from './build/json.mjs';
import { LEADS, planFrom, routeFor } from './route.mjs';
import { shield } from './shield.mjs';
import { trades } from './trades.mjs';
import { addressed, citations, seal, subjectOf, unmarked, withoutDisputed } from './text.mjs';
import { verify } from './verify.mjs';
import { write } from './write.mjs';

export { LEVELS };

const clamp = (v, min, max, def) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.max(min, Math.min(max, Number(v))) : def);

const RESERVE = 0.7;
const LATE = ['point', 'change', 'section', 'verify', 'changes', 'proof', 'cross', 'sheet', 'build', 'try', 'fix', 'hand', 'result'];
/** What the user adds is in the short parts of the report: those already written are written again. */
const REWRITTEN = (x) => (x.kind === 'section' && ['facts', 'brief'].includes(x.section) && !['waiting', 'running'].includes(x.state) ? { ...x, state: 'waiting' } : x);
/** Of the time left once the reserve is reached: checking must leave some to the summary, the summary to the rest. */
const SHARES = { verify: 0.35, brief: 0.6 };
/** No research goes further than this part of the time, however slow the models are. */
const WORK_UNTIL = 0.82;
/** Said once this part of a limit the user chose is gone, while there is still time to move it. */
const WARN = 0.5;
/** No limit is ever set by OpenLab: past this time, or twice what was announced, the user is only told. */
const LONG = 60 * 60_000;
/** A model that says nothing for so long is stuck: it is asked again, for less. A slow computer reads before it speaks. */
const SILENCE = { local: 15 * 60_000, online: 5 * 60_000 };

/** “From my documents only”: the web is then left alone. */
const ONLY_MINE =
  /\b(?:seulement|uniquement|exclusivement|only)\b[^.?!]{0,40}\b(?:mes|ces|nos|my|these|our) documents\b|\b(?:mes|ces|nos|my|these|our) documents[^.?!]{0,12}\b(?:seulement|uniquement|exclusivement|only)\b/i;

export class Research {
  /**
   * @param {object} deps
   * @param {(q:string, o:{signal:AbortSignal}) => Promise<{results:object[], costUsd?:number, error?:string}>} deps.search
   * @param {import('./sources/index.mjs').Bases} deps.bases where to search besides the web, which goes through `search`
   * @param {(url:string, o:{signal:AbortSignal}) => Promise<{title:string, text:string}>} deps.read
   */
  constructor({
    db,
    router,
    rag,
    context,
    agents,
    search,
    bases,
    read,
    extract,
    defaultModel,
    isLocal,
    secrets = () => [],
    onChange = () => {},
    afterUsage = () => {},
    tell = () => {},
    silence = SILENCE,
    /** Is the server of a local model answering? Asked after it cut off, before the next try. */
    alive = async () => true,
    /** 1 when a local model fills the memory of this computer: its members read and write less from the start. */
    tightOf = () => 0,
    /** What is known of a model: how much it reads at once, whether it calls tools. null: nobody can say (ai/ability.mjs). */
    modelInfo = async () => null,
    /** The public catalogues of skills and MCP servers: { skills, words, servers, tries }. `tries` calls a server found: only on a click of the user. null: not on this server. */
    catalogue = null,
    /** The web engines: { chosen, others, release }. How long a human check waits for the user: see human.mjs. */
    engines = null,
    checkPatience = PATIENCE,
    /** Between two looks at a local server that starts again. */
    breath = 2000,
    approvals = null,
    egressHost = () => '',
    /** How long an open screen has to try a prototype: see build/build.mjs. */
    screen = {},
  }) {
    Object.assign(this, {
      store: db,
      sql: db.db,
      router,
      rag,
      context,
      agents,
      search,
      bases,
      read,
      extract,
      defaultModel,
      isLocal,
      secrets,
      onChange,
      afterUsage,
      tell,
      silence,
      alive,
      tightOf,
      modelInfo,
      catalogue,
      engines,
      checkPatience,
      breath,
      /** Local models take turns, whatever the study: see _turn. */
      turn: Promise.resolve(),
      approvals,
      egressHost,
      screen,
    });
    /** The trials of a page that a screen is doing now, by study. */
    this.screens = new Map();
    /** What a member thought and did, until it writes something down. */
    this.traces = new Map();
    /** The sources in front of the team, and in which order: see _shown. */
    this.shown = new Map();
    this.running = new Map();
    /** The web searches under way, by study: a choice of the user stops them (human.mjs). */
    this.asking = new Map();
    /** The results whose documents are being updated: see living.mjs. */
    this.updating = new Map();
    /** Trials of specialists: their results until the card is kept, and those under way. */
    this.tried = new Map();
    this.trying = new Map();
    this.advising = null;
    /** The servers offered for a team: only these can be tried (advice.mjs). */
    this.offered = new Map();
    // Closed in the middle of a study: it waits for the user, it does not start again by itself.
    for (const { id } of this.sql.prepare("SELECT id FROM research WHERE status = 'running'").all()) {
      this._set(id, { status: 'paused', steps_json: JSON.stringify(this._row(id).steps.map((s) => (s.state === 'running' ? { ...s, state: 'waiting' } : s))) });
      this._event(id, 'status', {
        body: tr(
          'OpenLab a été fermé pendant l’étude. Elle reprendra où elle en était.',
          'OpenLab was closed during the study. It will go on from where it was.'
        ),
      });
    }
  }

  // --- Reading ------------------------------------------------------------------------------------------------

  _row(id) {
    const r = this.sql.prepare('SELECT * FROM research WHERE id = ?').get(String(id || ''));
    if (!r) throw fail(tr('Étude introuvable.', 'Study not found.'), 404);
    const { team_json, use_json, steps_json, report_json, freedom_json, ...rest } = r;
    return {
      ...rest,
      cost_unknown: Boolean(r.cost_unknown),
      team: JSON.parse(team_json),
      freedom: cleanFreedom(JSON.parse(freedom_json || 'null')),
      use: JSON.parse(use_json),
      steps: JSON.parse(steps_json),
      report: JSON.parse(report_json),
    };
  }

  list({ projectId } = {}) {
    return this.sql
      .prepare(
        `SELECT id, project_id, from_id, json_extract(use_json, '$.from.title') AS from_title, json_extract(use_json, '$.ticked') AS ticked, json_extract(use_json, '$.recipe.id') AS recipe, json_extract(use_json, '$.path') AS path, COALESCE(json_type(report_json, '$.living.due'), 'null') = 'object' AS due, title, status, awaiting, level, spent_usd, cost_unknown, cap_usd, elapsed_ms, created_at, finished_at, updated_at, team_json, steps_json LIKE '%"state":"skipped"%' OR steps_json LIKE '%"state":"failed"%' AS undone FROM research ${projectId ? 'WHERE project_id = ?' : ''} ORDER BY updated_at DESC LIMIT 200`
      )
      .all(...(projectId ? [projectId] : []))
      .map(({ team_json, ticked, recipe, path, ...r }) => ({ ...r, gives: [...new Set([...JSON.parse(ticked || '[]'), recipe, path && 'path'].filter(Boolean))], cost_unknown: Boolean(r.cost_unknown), undone: Boolean(r.undone), due: Boolean(r.due), team: JSON.parse(team_json).map((m) => m.name) }));
  }

  /** The whole thinking and the calls behind an event: read only when someone opens them. */
  trace(id, eventId) {
    const e = this.sql.prepare('SELECT data_json FROM research_events WHERE study_id = ? AND id = ?').get(id, Number(eventId));
    const t = e && JSON.parse(e.data_json || '{}').trace;
    if (!t) throw fail(tr('Trace introuvable.', 'Trace not found.'), 404);
    return t;
  }

  /** What decides how far it goes, read again at each action. */
  steer(id) {
    const r = this.sql.prepare('SELECT title, freedom_json, team_json FROM research WHERE id = ?').get(id);
    return r ? { title: r.title, freedom: JSON.parse(r.freedom_json || 'null'), team: JSON.parse(r.team_json) } : null;
  }
  events(id) {
    return this.sql
      .prepare('SELECT id, at, kind, author, target, body, data_json FROM research_events WHERE study_id = ? ORDER BY id')
      .all(id)
      .map(({ data_json, ...e }) => {
        const data = JSON.parse(data_json || '{}');
        if (data.trace)
          data.trace = {
            ms: data.trace.ms,
            model: data.trace.model,
            thinking: data.trace.thinking && { ms: data.trace.thinking.ms },
            actions: data.trace.tools.length,
          };
        // Written before the errors of models were put in plain words: said the same way as those of today.
        const old = e.kind === 'error' && !data.detail && /^(.{1,80}?) (?:n’a pas (?:pu répondre|répondu)|could not answer|did not answer) \(([^]*)\)\. ([^]*)$/.exec(e.body);
        if (old) {
          const { text, detail } = plainFault(old[2], { local: /127\.0\.0\.1|localhost|ollama/i.test(old[2]) });
          if (detail) return { ...e, body: `${old[1]}${tr(' :', ':')} ${text} ${old[3]}`, data: { ...data, detail } };
        }
        return { ...e, data };
      });
  }

  sources(id, { withText = false } = {}) {
    return this.sql
      .prepare(
        `SELECT n, kind, title, url, snippet, ${withText ? 'content' : "content != '' AS was_read"}, found_by, status, at, base, published, read_at, extent, doi, library_id FROM research_sources WHERE study_id = ? ORDER BY n`
      )
      .all(id);
  }

  /** What its models read and wrote, and how long it took. null: no call yet, or a study made before this was counted. */
  _measure(s, ms) {
    const led = s.use.results ? this.sql.prepare("SELECT id FROM research WHERE from_id = ? AND json_extract(use_json, '$.led') IS NOT NULL").all(s.id) : [];
    const ids = [s, ...led].map((x) => `study:${x.id}`);
    const { estimated, tokens_cached, ...m } = this.sql
      .prepare(
        `SELECT COUNT(*) AS calls, SUM(tokens_in + tokens_cache_read + tokens_cache_write) AS tokens_in, SUM(tokens_cache_read) AS tokens_cached,
           SUM(tokens_out) AS tokens_out, MAX(is_estimated) AS estimated FROM usage_logs WHERE created_at >= ? AND message_id IN (${ids.map(() => '?').join(', ')})`
      )
      .get(s.created_at, ...ids);
    // Zero is also what the log holds when a provider says nothing of its cache: then OpenLab says nothing either.
    return m.calls ? { ...m, tokens_cached: tokens_cached || null, estimated: Boolean(estimated), ms } : null;
  }

  get(id) {
    const s = this._row(id);
    const live = this.running.get(id);
    const elapsed_ms = s.elapsed_ms + (live ? Date.now() - live.since : 0);
    const marked = this.markdown(s, true);
    return {
      ...s,
      report: { ...s.report, sections: s.report.sections && this._checked(s) },
      elapsed_ms,
      measure: this._measure(s, elapsed_ms),
      spending: this._spending(s),
      path: this._path(s),
      bilan: this._bilan(s, this._measure(s, elapsed_ms)),
      events: this.events(id),
      sources: this.sources(id).map((x) => ({ ...x, was_read: Boolean(x.was_read), base: x.base && x.base !== 'web' ? this.bases.nameOf(x.base) : '' })),
      files: this.sql.prepare('SELECT name, author, length(content) AS size, at FROM research_files WHERE study_id = ? ORDER BY at').all(id),
      results: this.results(id),
      made_from: this._madeFrom(id),
      outcomes: this.outcomes(id),
      application: this._application(s),
      // Where a point it lacks is searched: the study it comes from, when it is still there.
      home: s.from_id ? this._homeOf(s) : null,
      markdown: unmarked(marked),
      ...(s.report.checks?.length ? { marked } : {}),
    };
  }

  /** The application it made, as the screen needs it. null: none. */
  _application(s) {
    const { app, sheet } = s.report.build || {};
    if (!app?.name) return null;
    return {
      title: sheet.name,
      version: app.version,
      done: Boolean(app.done),
      complete: Boolean(app.done && !app.missing.length),
      missing: app.missing || [],
      gaps: app.done && !app.closed ? gapsOf(sheet, app.real) : [],
      ...(app.beginner?.remarks?.length ? { beginner: app.beginner.remarks } : {}),
      ...(s.report.build.mended?.length ? { mended: s.report.build.mended.at(-1) } : {}),
      ready: Boolean(app.built && app.done),
      running: Boolean(this.apps?.running(s.id)),
      window: Boolean(this.apps?.window),
      folder: Boolean(this.apps?.openFolder),
    };
  }

  // --- Writing down -------------------------------------------------------------------------------------------

  _set(id, patch) {
    const row = { ...patch, updated_at: iso() };
    const cols = Object.keys(row);
    this.sql.prepare(`UPDATE research SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(row), id);
    this.onChange(id);
  }
  _steps(id, change) {
    const steps = change(this._row(id).steps);
    this._set(id, { steps_json: JSON.stringify(steps) });
  }
  _step(id, stepId, patch) {
    this._steps(id, (all) => all.map((s) => (s.id === stepId ? { ...s, ...patch } : s)));
  }
  _event(id, kind, { author = '', target = '', body = '', data = {} } = {}) {
    const clean = redactText(String(body), this.secrets()).slice(0, 20_000);
    const told = `${id}:${author}`;
    if (this.traces.has(told) && !['file', 'source'].includes(kind)) {
      data = { ...data, trace: this.traces.get(told) };
      this.traces.delete(told);
    }
    const { lastInsertRowid } = this.sql
      .prepare('INSERT INTO research_events (study_id, at, kind, author, target, body, data_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, iso(), kind, author, target, clean, JSON.stringify(data));
    this.onChange(id);
    return Number(lastInsertRowid);
  }
  _patchEvent(eventId, data) {
    const e = this.sql.prepare('SELECT study_id, data_json FROM research_events WHERE id = ?').get(eventId);
    this.sql.prepare('UPDATE research_events SET data_json = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(e.data_json), ...data }), eventId);
    this.onChange(e.study_id);
  }

  /** A source is written here only, from what OpenLab really received. The same address, or the same DOI, is one source. */
  _source(id, { kind = 'web', title, url = '', snippet = '', content = '', base = '', date = '', doi = '', full }, by) {
    const key = url && addressKey(url);
    doi ||= doiAt(url);
    const extent = content && typeof full === 'boolean' ? (full ? 'full' : 'summary') : '';
    const same = this.sql
      .prepare('SELECT n, title, url, doi, base, length(content) > 0 AS known FROM research_sources WHERE study_id = ? ORDER BY n')
      .all(id)
      .find((x) => (url ? x.url === url || (key && x.url && addressKey(x.url) === key) : !x.url && x.title === title) || (doi && x.doi === doi));
    if (same) {
      // A summary never takes the place of a page that was read.
      if (content && !(extent && same.known))
        this.sql
          .prepare('UPDATE research_sources SET content = ?, extent = ?, read_at = ?, base = ? WHERE study_id = ? AND n = ?')
          // A text that a source of the user gave stays marked as theirs: the library never keeps it.
          .run(content, extent, iso(), this._userBase(base) ? base : same.base, id, same.n);
      if (date || doi)
        this.sql
          .prepare("UPDATE research_sources SET published = COALESCE(NULLIF(published, ''), ?), doi = COALESCE(NULLIF(doi, ''), ?) WHERE study_id = ? AND n = ?")
          .run(date, doi, id, same.n);
      return { n: same.n, isNew: false };
    }
    const n = (this.sql.prepare('SELECT MAX(n) AS n FROM research_sources WHERE study_id = ?').get(id).n || 0) + 1;
    this.sql
      .prepare('INSERT INTO research_sources (study_id, n, kind, title, url, snippet, content, found_by, at, base, published, read_at, extent, doi) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, n, kind, text(title, 200) || url, url, text(snippet, 600), content, by, iso(), base, date, content ? iso() : '', extent, doi);
    this.onChange(id);
    return { n, isNew: true };
  }

  // --- Creating and steering ----------------------------------------------------------------------------------

  async create(p) {
    const question = text(p.question, 4000);
    if (question.length < 8) throw fail(tr('Écrivez votre sujet en une phrase.', 'Write your subject in one sentence.'));
    const project = p.project_id ? this.store.listProjects().find((x) => x.id === p.project_id) : null;
    if (p.project_id && !project) throw fail(tr('Projet introuvable.', 'Project not found.'), 404);
    const team = this._team(p.team);
    const id = crypto.randomUUID();
    const now = iso();
    const given = (Array.isArray(p.documents) && p.documents.length > 0) || Boolean(project);
    const use = { web: p.use?.web !== false && !(given && ONLY_MINE.test(String(p.question))), project: Boolean(project) && p.use?.project !== false, about: Math.round(clamp(p.about_minutes, 0, 6000, 0)) };
    // Two models, when the user wants it: a light one for the searches and the reading, the other to write and to judge.
    const light = text(p.use?.light, 300);
    if (light) use.light = light;
    for (const m of team) if (light && m.role === 'researcher' && !m.model) m.model = light;
    const precise = cleanPrecise(p.use?.precise);
    if (precise.length) use.precise = precise;
    // The report is read again with its sources by a model, even without a checker in the team.
    if (p.use?.check === true) use.check = true;
    const judge = text(p.use?.judge, 300);
    if (judge) use.judge = judge;
    // The beginner and the contradictor read what is made (readers.mjs).
    if (p.use?.readers === true) use.readers = true;
    // The lead gives the missions, and does not moderate: the choice of the screen, when the user made none.
    if (p.use?.plan_only === true) use.plan_only = true;
    // For the measures only: more pages in front of the writer.
    if (Number(p.use?.room) > 16_000) use.room = Math.min(60_000, Number(p.use.room));
    // Which setup, and why: decided in one place (route.mjs), kept with the study.
    use.route = routeFor({ question: String(p.question || ''), ticked: (Array.isArray(p.results) ? p.results : []).map((r) => String(r?.id ?? r)), team, minutes: Number(p.max_minutes) || 0, project: Boolean(p.use?.path?.length), judge: Boolean(p.use?.judge) });
    // One writer for the whole report, in one call (write.mjs).
    if (p.use?.solo === true) use.solo = true;
    // A project: what comes after the study, in order. Each step waits for a click (path.mjs).
    const path = this._pathFrom(p.use?.path);
    if (path.length) use.path = path;
    // For the measures only (tests/bench/run.mjs): the specialists do not search by themselves.
    if (p.use?.seek === false) use.seek = false;
    // Only those announced before the launch, never others: a client that says nothing gets the web alone.
    const bases = given && ONLY_MINE.test(String(p.question)) ? [] : await this.bases.clean(p.use?.bases);
    if (bases.length) use.bases = bases;
    // What it must give, when it is not the usual report.
    const ticks = this._ticksFrom(p);
    const recipe = ticks ? ticks.recipe : this._recipeFrom(p.recipe ?? p.use?.recipe);
    if (recipe) use.recipe = recipe;
    if (ticks) Object.assign(use, ticks.use);
    this.sql
      .prepare(
        `INSERT INTO research (id, project_id, parent_id, title, question, level, orchestrator, orchestrator_model, team_json, use_json, freedom_json, cap_usd, max_minutes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        project?.id || '',
        text(p.parent_id, 60),
        text(p.title, 120) || short(subjectOf(question).split(/[\n?!.]/)[0], 90),
        question,
        LEVELS[p.level] ? p.level : 'balanced',
        LEADS.includes(p.orchestrator) ? p.orchestrator : 'rules',
        text(p.orchestrator_model, 300),
        JSON.stringify(team),
        JSON.stringify(use),
        JSON.stringify(cleanFreedom(p.freedom)),
        clamp(p.cap_usd, 0, 1000, 0),
        Math.round(clamp(p.max_minutes, 0, 6000, 0)), // 0: no limit, the study goes to its end
        now,
        now
      );
    for (const d of (Array.isArray(p.documents) ? p.documents : []).slice(0, 10)) await this.addDocument(id, d, { quiet: true });
    this.onChange(id);
    return id;
  }

  async addDocument(id, { name, content, dataBase64 }, { quiet = false } = {}) {
    const s = this._row(id);
    const title = text(name, 160) || tr('Document', 'Document');
    const body = dataBase64 ? ((await this.extract({ filename: title, dataBase64 })).text ?? '') : String(content || '');
    if (!body.trim()) throw fail(tr(`« ${title} » ne contient pas de texte lisible.`, `“${title}” has no readable text.`));
    const { n } = this._source(id, { kind: 'document', title, content: redactText(body, this.secrets()).slice(0, 400_000) }, 'user');
    if (!quiet) this._event(id, 'source', { author: 'user', body: tr(`Document ajouté : ${title}`, `Document added: ${title}`), data: { sources: [n] } });
    if (!quiet && s.status !== 'draft' && s.team.some((m) => m.key === 'analyst'))
      this._insert(id, {
        kind: 'answer',
        member: 'analyst',
        from: 'user',
        ask: tr(
          `Un document vient d’être ajouté : « ${title} » [S${n}]. Dis ce qu’il apporte ou change.`,
          `A document was just added: “${title}” [S${n}]. Say what it brings or changes.`
        ),
      });
  }

  /** The work to do, in order. Simple rules: everyone knows what comes next, and it costs nothing. */
  _plan(s) {
    const own = this._recipePlan(s);
    if (own) return own.steps;
    const has = (k) => s.team.some((m) => m.key === k);
    const others = s.team.filter((m) => !BASE.includes(m.key));
    const step = (kind, member, more = {}) => ({ id: crypto.randomBytes(4).toString('hex'), kind, member, state: 'waiting', ...more });
    return [
      // Who advises speaks first, who reads again speaks last: neither writes nor decides.
      ...others.filter((m) => m.duty === 'advise').map((m) => step('work', m.key)),
      step('search', has('researcher') ? 'researcher' : 'openlab'),
      ...others.filter((m) => !m.duty).map((m) => step('work', m.key)),
      ...(has('analyst') ? [step('work', 'analyst')] : []),
      ...(this._computes(s) ? [step('calc', this._calculator(s))] : []),
      ...(has('critic') ? [step('critique', 'critic')] : []),
      ...others.filter((m) => m.duty === 'review').map((m) => step('critique', m.key)),
      step('verify', has('checker') ? 'checker' : 'openlab'),
      // The parts of the specialists first: the others all read the same file, one after the other.
      ...[...this._sections(s)].sort((a, b) => b.key.startsWith('by-') - a.key.startsWith('by-')).map((x) => step('section', has('writer') ? 'writer' : 'openlab', { section: x.key, title: x.title })),
    ];
  }

  _sections(s) {
    const planned = this._recipePlan(s);
    if (planned) return planned.sections;
    // One writer for the whole report: the specialists search, and look at what it says of their trade (trades.mjs).
    const own = s.use.solo ? [] : s.team.filter((m) => !BASE.includes(m.key)).slice(0, 5);
    return [
      { key: 'facts', title: tr('Ce qui est établi', 'What is established') },
      ...own.map((m) => ({ key: `by-${m.key}`, title: m.name })),
      { key: 'estimates', title: tr('Estimations et avis', 'Estimates and opinions') },
      { key: 'unknown', title: tr('Ce qu’on ne sait pas', 'What is not known') },
      ...(s.parent_id ? [{ key: 'changes', title: tr('Ce qui a changé', 'What changed') }] : []),
      { key: 'brief', title: tr('En bref', 'In short') },
    ];
  }

  start(id, said = '') {
    const s = this._row(id);
    if (this.running.has(id)) return;
    if (s.status === 'done' || s.status === 'stopped')
      throw fail(tr('Cette étude est terminée. Relancez-la pour voir ce qui a changé.', 'This study is finished. Run it again to see what changed.'), 409);
    if (s.team.some((m) => !this._model(s, m)))
      throw fail(
        tr(
          'Aucun modèle disponible : choisissez un modèle par défaut ou un modèle pour chaque membre.',
          'No model available: choose a default model, or a model for each member.'
        ),
        409
      );
    this.advising?.abort(); // the team is chosen: nobody waits for a proposal
    const fresh = !s.steps.length;
    if (fresh) {
      const steps = this._plan(s);
      this._set(id, {
        steps_json: JSON.stringify(steps),
        started_at: iso(),
        report_json: JSON.stringify({ ...s.report, sections: this._sections(s).map((x) => ({ ...x, state: 'waiting', body: '' })) }),
      });
      this._event(id, 'plan', { author: 'orchestrator', body: this._planText(s, steps) });
    } else {
      this._checkAgain(id);
      this._event(id, 'status', { author: 'user', body: said || tr('L’étude reprend.', 'The study goes on.') });
    }
    // What waited for a sheet is looked at again.
    if (s.steps.some((x) => x.held)) this._steps(id, (all) => all.map((x) => (x.held ? { ...x, held: false } : x)));
    this._set(id, { status: 'running', awaiting: '', note: '' });
    const live = { controller: new AbortController(), since: Date.now(), clocks: new Set(), steps: new Map() };
    live.point = this._row(id).steps.every((x) => x.state !== 'waiting' || x.kind === 'point') && s.steps.some((x) => x.kind === 'point' && x.state === 'waiting');
    this.running.set(id, live);
    live.done = this._drive(id, live, fresh)
      .then(() => void setImmediate(() => this._follow(id)))
      .catch((err) => this._end(id, 'paused', redactText(plainFault(err).text, this.secrets())))
      .finally(() => {
        this.running.delete(id);
        this.afterUsage();
        this.onChange(id);
      });
  }
  _planText(s, steps) {
    const by = (k) => (k === 'openlab' ? 'OpenLab' : s.team.find((m) => m.key === k)?.name);
    const what = {
      search: tr('cherche et lit les sources', 'searches and reads the sources'),
      work: tr('étudie le sujet sous son angle', 'studies the subject from its angle'),
      calc: tr('calcule les chiffres avec un programme, refait une seconde fois à part', 'works out the figures with a program, done a second time apart'),
      critique: tr('attaque les conclusions', 'attacks the conclusions'),
      verify: tr('compare les affirmations aux sources', 'compares the claims with the sources'),
      section: s.use.quiet
        ? tr('résume ce qui est établi, pour les résultats demandés', 'sums up what is established, for the results asked for')
        : tr('écrit le rapport', 'writes the report'),
      proof: tr('contrôle chaque partie dès qu’elle est écrite', 'checks each part as soon as it is written'),
      cross: tr('compare les parties entre elles', 'compares the parts with each other'),
      sheet: tr('écrit la fiche de construction, que vous validez', 'writes the construction sheet, that you validate'),
      build: tr('prépare le résultat demandé', 'prepares the result asked for'),
      try: tr('affiche la page et presse chaque bouton', 'shows the page and presses each button'),
      hand: tr('remet le rapport dès qu’il est prêt', 'hands the report over as soon as it is ready'),
    };
    const seen = new Set();
    const results = steps.filter((x) => x.kind === 'result').map((x) => x.title);
    const plan = [...steps
      .filter((x) => x.kind !== 'result')
      .filter((x) => !seen.has(`${x.kind}${x.member}`) && seen.add(`${x.kind}${x.member}`))
      .map((x) => `- **${by(x.member)}** ${what[x.kind]}`),
      results.length > 0 && tr(`- Puis, avec les mêmes faits : ${results.join(', ')}`, `- Then, with the same facts: ${results.join(', ')}`)]
      .filter(Boolean)
      .join('\n');
    const where = [s.use.web && tr('le web', 'the web'), ...(s.use.bases || []).map((b) => this.bases.nameOf(b))].filter(Boolean);
    return s.use.bases?.length ? `${plan}\n\n${tr('Les recherches peuvent aller chez', 'The searches may go to')} : ${where.join(', ')}.` : plan;
  }

  pause(id) {
    this.running.get(id)?.controller.abort('pause');
  }
  async stop(id) {
    const live = this.running.get(id);
    live?.controller.abort('stop');
    await live?.done;
    const s = this._row(id);
    if (['done', 'stopped'].includes(s.status)) return;
    // Only one point was searched: the report was already there.
    if (s.report.rest) return this._backToRest(id);
    const note = tr('Étude arrêtée par vous : le rapport ne contient que ce qui était fait.', 'Study stopped by you: the report only has what was done.');
    // As at a limit: what is done is given in Word and PDF too. OpenLab makes them, no model is asked.
    if (s.steps.some((x) => x.state === 'done')) {
      this._set(id, { status: 'stopped' });
      this._close(id, note);
      await this._deliver(id, AbortSignal.timeout(60_000), false).catch(() => {});
    }
    this._finish(id, 'stopped', note);
    void this._follow(id);
  }
  async close() {
    const all = [...this.running.values()];
    for (const l of [...all.map((x) => x.controller), ...this.trying.values(), ...this.updating.values(), ...(this.advising ? [this.advising] : [])]) l.abort('close');
    await Promise.allSettled(all.map((l) => l.done));
  }
  async remove(id) {
    this.running.get(id)?.controller.abort('stop');
    await this.running.get(id)?.done;
    const s = this._row(id);
    // The report, the prototypes and the files that were kept are the user's: they stay.
    this.store.tx(() => {
      this._libraryForget(s);
      this._leave(s);
      this.sql.prepare('DELETE FROM research WHERE id = ?').run(id);
    });
    for (const k of this.shown.keys()) if (k.startsWith(`${id}:`)) this.shown.delete(k);
    this.onRemoved?.(id, s.report.build?.app?.name || '');
    this.onChange(id);
    this.onProject?.(s.project_id);
  }

  /** What could not be done waits again, before the checking and the writing that must then be done again too. */
  _again(s, { late = true } = {}) {
    const left = (x) => ['skipped', 'failed'].includes(x.state) && (late || !LATE.includes(x.kind));
    // Only results are missing: the study itself is not done again.
    if (late && s.steps.some(left) && s.steps.filter(left).every((x) => x.kind === 'result'))
      return { names: [], steps: s.steps.map((x) => (left(x) ? { ...x, state: 'waiting', tries: 0, error: '' } : x)), sections: s.report.sections || [] };
    // A page made again is tried again; a report written again is read again and handed over again.
    const rebuilt = s.steps.some((x) => x.kind === 'build' && left(x));
    // A part left empty because its author had failed is written again too: its author has its turn.
    const empty = new Set((s.report.sections || []).filter((x) => x.missing).map((x) => x.key));
    const again = (x) => left(x) || (x.state === 'done' && ((rebuilt && x.kind === 'try') || (s.use.results && ((x.kind === 'proof' && x.all) || x.kind === 'hand')) || ['verify', 'cross'].includes(x.kind) || ['facts', 'unknown', 'brief'].includes(x.section) || empty.has(x.section)));
    const rank = (x) => (s.use.results && ((x.kind === 'proof' && x.all) || ['hand', 'result'].includes(x.kind)) ? (x.kind === 'result' ? 6 : x.kind === 'hand' ? 5 : 4) : x.section === 'brief' ? 3 : ['section', 'proof', 'cross', 'sheet', 'build', 'try', 'fix'].includes(x.kind) ? 2 : x.kind === 'verify' ? 1 : 0);
    const redone = new Set(s.steps.filter((x) => x.kind === 'section' && again(x)).map((x) => x.section));
    return {
      names: s.team.filter((m) => s.steps.some((x) => left(x) && x.kind !== 'section' && x.member === m.key)).map((m) => m.name),
      steps: s.steps.map((x) => (again(x) ? { ...x, state: 'waiting', tries: 0, error: '' } : x)).sort((a, b) => rank(a) - rank(b)),
      sections: (s.report.sections || []).map((x) => (redone.has(x.key) ? { ...x, state: 'waiting', body: '', missing: false, assembled: false } : x)),
    };
  }

  /**
   * After the end: those who could not work have their turn, and a new version of the report is written with what they
   * bring. What is done stays as it is. `minutes`: 0 for no limit; `usd`: for what is left, 0 for no limit; `model`: for
   * those who work again only.
   */
  goOn(id, { minutes = 0, usd, model = '' } = {}) {
    const s = this._row(id);
    if (!['done', 'stopped'].includes(s.status)) throw fail(tr('Cette étude n’est pas terminée.', 'This study is not finished.'), 409);
    if (!s.steps.some((x) => ['skipped', 'failed'].includes(x.state)))
      throw fail(tr('Toute l’équipe a travaillé : il ne reste rien à finir.', 'The whole team has worked: nothing is left to finish.'), 409);
    const given = usd === undefined || usd === null || usd === '' ? null : clamp(usd, 0, 1000, 0);
    const cap = given === null ? s.cap_usd : given && s.spent_usd + given;
    if (cap && s.spent_usd >= cap * 0.95)
      throw fail(tr('Le budget est dépensé : ajoutez un montant pour continuer.', 'The budget is spent: add an amount to go on.'), 409);
    const more = Math.round(clamp(minutes, 0, 6000, 0));
    const { names, steps, sections } = this._again(s);
    const turns = new Set(steps.filter((x) => x.state === 'waiting').map((x) => x.member));
    const other = text(model, 300);
    this._set(id, {
      status: 'paused',
      finished_at: '',
      cap_usd: cap,
      max_minutes: more && Math.ceil(s.elapsed_ms / 60_000) + more,
      steps_json: JSON.stringify(other ? steps.map((x) => (x.kind === 'result' && x.state === 'waiting' ? { ...x, model: other } : x)) : steps),
      ...(other ? { team_json: JSON.stringify(s.team.map((m) => (turns.has(m.key) ? { ...m, model: other } : m))) } : {}),
      report_json: JSON.stringify({ ...s.report, from: { ms: s.elapsed_ms, usd: s.spent_usd }, told: [], sections, only: false }),
    });
    const time = more ? tr(`${more} min au plus`, `${more} min at most`) : tr('sans limite de temps', 'with no time limit');
    this.start(
      id,
      names.length
        ? tr(`L’étude continue, ${time}. Ont leur tour : ${names.join(', ')}.`, `The study goes on, ${time}. Their turn: ${names.join(', ')}.`)
        : steps.some((x) => x.state === 'waiting' && x.kind !== 'result')
          ? tr(`L’étude continue, ${time}, pour finir le rapport.`, `The study goes on, ${time}, to finish the report.`)
          : tr(
              `Reprise de ce qui manque, ${time} : ${steps.filter((x) => x.state === 'waiting').map((x) => x.title).join(', ')}. Le reste est gardé.`,
              `Taking up what is missing, ${time}: ${steps.filter((x) => x.state === 'waiting').map((x) => x.title).join(', ')}. The rest is kept.`
            )
    );
  }

  /** A limit the user chose is moved, or taken away, while the study runs: those it had left out have their turn again. */
  extend(id, { minutes, usd, none } = {}) {
    const s = this._row(id);
    if (['done', 'stopped'].includes(s.status)) throw fail(tr('Cette étude est terminée.', 'This study is finished.'), 409);
    const live = this.running.get(id);
    const spent = s.elapsed_ms + (live ? Date.now() - live.since : 0);
    const more = Math.round(clamp(minutes, 0, 6000, 0));
    const money = clamp(usd, 0, 1000, 0);
    const patch = {};
    const said = [];
    if (none === 'time') {
      patch.max_minutes = 0;
      said.push(tr('Limite de temps retirée.', 'Time limit removed.'));
    } else if (more) {
      patch.max_minutes = Math.max(s.max_minutes, Math.ceil(spent / 60_000)) + more;
      said.push(tr(`${more} min de plus.`, `${more} more min.`));
    }
    if (none === 'budget') {
      patch.cap_usd = 0;
      said.push(tr('Limite de budget retirée.', 'Budget limit removed.'));
    } else if (money) {
      patch.cap_usd = Math.max(s.cap_usd, s.spent_usd) + money;
      said.push(tr('Budget augmenté.', 'Budget raised.'));
    }
    if (!said.length) throw fail(tr('Rien à prolonger.', 'Nothing to extend.'));
    patch.report_json = JSON.stringify({ ...s.report, told: (s.report.told || []).filter((x) => x === 'long') });
    this._set(id, patch);
    if (s.steps.some((x) => ['skipped', 'failed'].includes(x.state) && !LATE.includes(x.kind))) {
      // Being checked or written without them: that is done after them.
      for (const x of s.steps) if (x.state === 'running' && LATE.includes(x.kind)) live?.steps.get(x.id)?.abort('later');
      const now = this._row(id);
      const { names, steps, sections } = this._again(now, { late: false });
      this._set(id, { steps_json: JSON.stringify(steps), report_json: JSON.stringify({ ...now.report, sections }) });
      if (names.length) said.push(tr(`Retrouvent leur tour : ${names.join(', ')}.`, `Have their turn again: ${names.join(', ')}.`));
    }
    this._event(id, 'status', { author: 'user', body: said.join(' ') });
    for (const set of live?.clocks || []) set();
  }

  /** Too slow, or stuck: this member starts again what it is doing, for less, with the model it now has. */
  retry(id, { member, model }) {
    const s = this._row(id);
    const who = s.team.find((m) => m.key === member);
    if (!who) throw fail(tr('Membre introuvable.', 'Member not found.'), 404);
    if (model !== undefined) this.setModel(id, { member, model });
    const step = s.steps.find((x) => x.member === member && x.state === 'running');
    if (!step) return;
    this._step(id, step.id, { short: true });
    this._event(id, 'status', {
      author: 'user',
      target: member,
      body: tr(`${who.name} reprend son travail, avec une consigne plus courte.`, `${who.name} starts its work again, with a shorter instruction.`),
    });
    this.running.get(id)?.steps.get(step.id)?.abort('again');
  }

  /** The same question to the same team, later: the report says what changed. */
  async relaunch(id) {
    const s = this._row(id);
    // A result is made again from the facts as they are now.
    if (s.from_id) return this.makeResult(id, { recipe: s.use.recipe });
    const next = await this.create({ ...s, project_id: projectOfStudy(this.sql, id), title: s.title, parent_id: id, use: s.use });
    for (const d of this.sources(id, { withText: true }).filter((x) => x.kind === 'document' && x.found_by === 'user')) this._source(next, d, 'user');
    this.start(next);
    return next;
  }

  /** The user speaks to the team, or to one of its members. */
  say(id, { text: said, to }) {
    const s = this._row(id);
    const body = text(said, 2000);
    if (!body) throw fail(tr('Message vide.', 'Empty message.'));
    const named = addressed(`@${body.replace(/^@/, '')}`, s.team).asks[0];
    // A change in a part of a finished report: that part alone (write.mjs).
    const parts = ['done', 'stopped'].includes(s.status) && [undefined, '', 'writer'].includes(to || named?.to) ? this._aimed(s, body) : [];
    if (parts.length) {
      this._event(id, 'user', { author: 'user', target: 'writer', body });
      return this._changeParts(id, parts, body);
    }
    const target =
      s.team.find((m) => m.key === (to || named?.to)) || s.team.find((m) => m.key === 'analyst') || s.team.find((m) => m.key !== 'writer') || s.team[0];
    this._event(id, 'user', { author: 'user', target: target.key, body });
    if (['done', 'stopped'].includes(s.status)) this._reopen(id);
    // The study itself is over, its results are being made: they have the instruction, and the report stays as it is.
    else if (this._onlyResults(s)) this._saidToResults(id);
    // The report is being written: what was already written from the file is written again with the answer.
    else {
      this._steps(id, (all) => this._afterRewrite(s, all.map(REWRITTEN)));
      if (s.report.only) this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, only: false }) });
    }
    this._insert(id, { kind: 'answer', member: target.key, from: 'user', ask: body, search: target.key === 'researcher' });
  }
  /** After the end, one more question: only the answer and the report's short part are done again. */
  _reopen(id, rewrite = true) {
    // Without a report, there is no short part to write again.
    if (rewrite && !this._row(id).use.quiet) this._steps(id, (all) => this._afterRewrite(this._row(id), all.map(REWRITTEN)));
    const s = this._row(id);
    if (s.cap_usd > 0 && s.spent_usd >= s.cap_usd)
      throw fail(tr('Le budget de cette étude est dépensé.', 'The budget of this study is spent.'), 409);
    // The time chosen for the study was for the study: a question after it has its own.
    const max_minutes = s.max_minutes && Math.max(s.max_minutes, Math.ceil(s.elapsed_ms / 60_000) + 15);
    this._set(id, { status: 'paused', finished_at: '', max_minutes, report_json: JSON.stringify({ ...s.report, only: !rewrite, from: { ms: s.elapsed_ms, usd: s.spent_usd } }) });
  }
  /** Before what is left to do. */
  _insert(id, step, first = () => true) {
    this._steps(id, (all) => {
      const at = all.findIndex((x) => x.state === 'waiting' && first(x));
      const next = { id: crypto.randomBytes(4).toString('hex'), state: 'waiting', ...step };
      return at < 0 ? [...all, next] : [...all.slice(0, at), next, ...all.slice(at)];
    });
  }

  /** What the user asked during the study is never left without a word: not done, and why. `steps`: those that will not be done. */
  _refused(id, steps, why) {
    for (const x of steps.filter((x) => x.from === 'user'))
      this._event(id, 'answer', {
        author: 'orchestrator',
        target: 'user',
        body: tr(`Consigne non appliquée : « ${short(x.ask, 200)} » Raison : ${why}`, `Instruction not applied: “${short(x.ask, 200)}” Reason: ${why}`),
        data: { refused: true },
      });
  }

  /** The user settles a disagreement. */
  settle(id, { event, decision }) {
    const e = this.events(id).find((x) => x.id === Number(event) && x.kind === 'disagreement');
    if (!e) throw fail(tr('Désaccord introuvable.', 'Disagreement not found.'), 404);
    this._patchEvent(e.id, { status: 'settled', by: 'user', decision: text(decision, 500) || tr('Tranché par vous.', 'Settled by you.') });
  }

  // --- The run ------------------------------------------------------------------------------------------------

  _model(s, m) {
    return m?.model || this.defaultModel(m?.agent_id ? this.agents.raw(m.agent_id) : null);
  }

  async _drive(id, live, fresh) {
    const { signal } = live.controller;
    let s = this._row(id);
    if (fresh && s.orchestrator === 'hybrid') await this._hybridPlan(id, signal);
    if (fresh && s.orchestrator === 'model' && (await this._modelPlan(id, signal))) return this._end(id, 'paused', '', 'plan');
    for (;;) {
      if (signal.aborted) return this._aborted(id, live);
      s = this._row(id);
      const used = s.elapsed_ms + Date.now() - live.since;
      const limit = s.max_minutes > 0 ? s.max_minutes * 60_000 : Infinity;
      // A study that goes on after its end has its own time and money: what was used before is not counted again.
      const from = s.report.from || { ms: 0, usd: 0 };
      const until = (part) => from.ms + (limit - from.ms) * part;
      const money = s.cap_usd > 0 ? (s.spent_usd - from.usd) / (s.cap_usd - from.usd) : 0;
      const next = s.steps.filter((x) => x.state === 'waiting' && !x.held);
      // Only what the user must validate is left.
      if (!next.length && s.steps.some((x) => x.state === 'waiting')) return this._end(id, 'paused', '', 'sheet');
      if (next[0]?.gate && !s.report.build?.validated) {
        if (!this._agreesAlone(s)) return this._waitsForSheet(id);
        this._agreeAlone(id);
      }
      // Only the limits the user chose. They can be moved at any time: each clock then counts again.
      const clock = () => {
        const now = this._row(id);
        const spent = now.elapsed_ms + Date.now() - live.since;
        const end = now.max_minutes > 0 ? now.max_minutes * 60_000 : Infinity;
        return { spent, end, at: (part) => from.ms + (end - from.ms) * part - spent, money: now.cap_usd > 0 && now.spent_usd >= now.cap_usd };
      };
      if (this._moderatesNow(s)) {
        const late = new AbortController();
        const stop = this._clock(live, () => clock().at(WORK_UNTIL), () => late.abort('time'));
        try {
          await this._moderate(id, signal, late.signal);
        } finally {
          stop();
        }
        continue;
      }
      // All is written, nothing was handed over yet: the checks of each specialist (trades.mjs).
      if ((!next.length || ['hand', 'result'].includes(next[0].kind)) && !live.point && this._tradesDue(s).length) {
        const late = new AbortController();
        const stop = this._clock(live, () => clock().at(1), () => late.abort('time'));
        try {
          await this._trades(id, signal, late.signal, () => !clock().money);
        } finally {
          stop();
        }
        continue;
      }
      if (!next.length && !live.point && this._beginnerDue(s)) {
        const late = new AbortController();
        const stop = this._clock(live, () => clock().at(1), () => late.abort('time'));
        try {
          await this._beginner(id, AbortSignal.any([signal, late.signal]));
        } finally {
          stop();
        }
        if (signal.aborted || this._beginnerDue(this._row(id))) this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, beginner: [] }) });
        continue;
      }
      if (!next.length && live.point) return this._backToRest(id);
      if (!next.length && (s.use.results || (s.use.quiet && !this._reports(s)))) {
        // Its report, when there is one, was read again and handed over by its own steps.
        this._codeParts(id);
        return this._finish(id, 'done');
      }
      if (!next.length) {
        const room = () => clock().spent < clock().end && !clock().money;
        const late = new AbortController();
        const stop = this._clock(live, () => clock().at(1), () => late.abort('time'));
        try {
          // Only a part was changed: it was read again alone, and the others keep their verdicts.
          if (!s.report.only) await this._review(id, AbortSignal.any([signal, late.signal]), room);
        } finally {
          stop();
        }
        if (signal.aborted) return this._aborted(id, live);
        // The user spoke to the team while the report was read again.
        if (this._row(id).steps.some((x) => x.state === 'waiting')) continue;
        await this._deliver(id, signal, room());
        if (signal.aborted) return this._aborted(id, live);
        return this._finish(id, 'done');
      }
      if (used >= Math.max(LONG, 2 * (s.use.about || 0) * 60_000))
        this._tell(
          id,
          'long',
          tr(`L’étude dure depuis ${Math.round(used / 60_000)} min.`, `The study has been running for ${Math.round(used / 60_000)} min.`),
          tr(
            'Elle continue jusqu’au bout, rien n’est coupé. Vous pouvez la mettre en pause, changer un modèle ou l’arrêter : le travail fait est gardé.',
            'It goes on to its end, nothing is cut. You can pause it, change a model or stop it: the work done is kept.'
          )
        );
      // Time or money almost gone: what is left goes to checking and writing.
      const why =
        used >= until(RESERVE)
          ? tr('La durée maximum approche', 'The maximum time is close')
          : money >= RESERVE
            ? tr('Le budget maximum approche', 'The maximum budget is close')
            : '';
      if (why && next.some((x) => !LATE.includes(x.kind))) {
        this._refused(
          id,
          next.filter((x) => !LATE.includes(x.kind)),
          tr(`${why.toLowerCase()}. Prolongez l’étude pour lui donner son tour.`, `${why.toLowerCase()}. Extend the study to give it its turn.`)
        );
        // The summary first: if the time ends in the middle, the most useful part is written.
        this._steps(id, (all) => {
          const left = all.map((x) => (x.state === 'waiting' && !LATE.includes(x.kind) ? { ...x, state: 'skipped' } : x));
          const brief = left.find((x) => x.section === 'brief' && x.state === 'waiting');
          const at = left.findIndex((x) => x.kind === 'section' && x.state === 'waiting');
          return brief ? [...left.slice(0, at), brief, ...left.slice(at).filter((x) => x !== brief)] : left;
        });
        this._event(id, 'status', {
          author: 'orchestrator',
          body: tr(`${why} : l’équipe passe à la vérification et au rapport.`, `${why}: the team moves on to checking and writing.`),
        });
        continue;
      }
      if (used >= limit || money >= 1) {
        const over = used >= limit ? tr('Durée maximum atteinte', 'Maximum time reached') : tr('Budget maximum atteint', 'Maximum budget reached');
        const note = this._onlyResults(s)
          ? tr(`${over} : ce qui est fait est gardé, le reste attend votre accord.`, `${over}: what is made is kept, the rest waits for your agreement.`)
          : tr(
              `${over} : la fin du rapport a été assemblée par OpenLab, sans modèle.`,
              `${over}: the end of the report was put together by OpenLab, without a model.`
            );
        // The Word and the PDF of the report are given all the same: OpenLab makes them, no model is needed.
        this._close(id, note);
        await this._deliver(id, signal, false);
        if (signal.aborted) return this._aborted(id, live);
        return this._finish(id, 'done', note);
      }
      // Online models can work side by side; those of this computer take turns, they do not fit together in memory.
      const first = next[0];
      const online = (x) =>
        x.member !== 'openlab' &&
        !this.isLocal(
          this._model(
            s,
            s.team.find((m) => m.key === x.member)
          )
        );
      if (first.kind !== 'point' && live.point) {
        // The user asked for more meanwhile: this study now ends like any other.
        live.point = false;
        this._set(id, { report_json: JSON.stringify({ ...s.report, rest: undefined }) });
      }
      const group = first.kind === 'result' ? this._together(s, next) : first.kind === 'work' && online(first) ? next.slice(0, next.findIndex((x) => x.kind !== 'work' || !online(x)) >>> 0).slice(0, 3) : [first];
      const late = used >= until(RESERVE) && (SHARES[first.section] || SHARES[first.kind] || 0);
      const share = LATE.includes(first.kind) ? late && (() => (clock().end - clock().spent) * late) : () => clock().at(WORK_UNTIL);
      const stops = [
        this._clock(live, () => clock().at(1), () => live.controller.abort('time')),
        this._clock(live, () => clock().at(WARN), () => this._warn(id)),
      ];
      if (money >= WARN) this._warn(id);
      try {
        await Promise.all(group.map((x) => this._do(id, x, signal, share)));
      } finally {
        for (const stop of stops) stop();
      }
      if (signal.reason === 'time') {
        live.controller = new AbortController();
        return this._drive(id, live, false);
      }
    }
  }

  /** Rings once when `left()` ms are gone; set again each time the user moves a limit. No limit: it never rings. */
  _clock(live, left, ring) {
    let timer;
    const set = () => {
      clearTimeout(timer);
      const ms = left();
      if (Number.isFinite(ms)) timer = setTimeout(ring, Math.max(1000, ms));
    };
    live.clocks.add(set);
    set();
    return () => (clearTimeout(timer), live.clocks.delete(set));
  }
  /** Before a limit the user chose, while someone still has to work: said in the journal, and on the desktop. */
  _warn(id) {
    const s = this._row(id);
    const names = s.team.filter((m) => s.steps.some((x) => x.member === m.key && !LATE.includes(x.kind) && ['waiting', 'running'].includes(x.state))).map((m) => m.name);
    if (!names.length) return;
    this._tell(
      id,
      'limit',
      tr('La limite que vous avez choisie approche.', 'The limit you chose is getting close.'),
      tr(
        `Doivent encore travailler : ${names.join(', ')}. Prolongez l’étude pour leur laisser leur tour ; sinon, elle passera au rapport, et vous pourrez la continuer ensuite.`,
        `Still have to work: ${names.join(', ')}. Extend the study to give them their turn; otherwise it moves to the report, and you can go on with it later.`
      )
    );
  }
  /** Once by study and by subject: a notice is not repeated. */
  _tell(id, about, title, body, { silent = false } = {}) {
    const s = this._row(id);
    const told = s.report.told || [];
    if (told.includes(about)) return;
    this._set(id, { report_json: JSON.stringify({ ...s.report, told: [...told, about] }) });
    this._event(id, 'status', { author: 'orchestrator', body: `${title} ${body}` });
    // Said by the run that found it, which notifies once by itself.
    if (!silent) this.tell({ id, about, title, body: `${s.title}. ${body}` });
  }

  _aborted(id, live) {
    const why = live.controller.signal.reason;
    if (why === 'stop' || why === 'close') return this._end(id, 'paused');
    this._event(id, 'status', {
      author: 'user',
      body: tr('Étude interrompue. Elle reprendra où elle en est.', 'Study paused. It will go on from where it is.'),
    });
    return this._end(id, 'paused');
  }
  _end(id, status, note = '', awaiting = '') {
    const live = this.running.get(id);
    const s = this._row(id);
    if (note) this._event(id, 'error', { body: note });
    this._set(id, {
      status,
      note,
      awaiting,
      elapsed_ms: s.elapsed_ms + (live ? Date.now() - live.since : 0),
      steps_json: JSON.stringify(s.steps.map((x) => (x.state === 'running' ? { ...x, state: 'waiting' } : x))),
    });
    if (live) live.since = Date.now();
    this._libraryRead(id);
  }

  /** What it read goes to the library. Never a reason for a study to fail. */
  _libraryRead(id) {
    try {
      this._libraryKeep(id);
    } catch (err) {
      console.warn('[Étude]', err.message);
    }
  }

  /** @param {false | (() => number)} share how long it may still take, in ms; false for as long as the study */
  async _do(id, step, whole, share = false) {
    const live = this.running.get(id);
    const mine = new AbortController();
    live.steps.set(step.id, mine);
    this._step(id, step.id, { state: 'running', at: iso() });
    const stop = share ? this._clock(live, share, () => mine.abort('share')) : () => {};
    const signal = AbortSignal.any([whole, mine.signal]);
    const began = Date.now();
    try {
      const act = {
        search: this._search,
        work: this._work,
        answer: this._answer,
        calc: this._calc,
        critique: this._critique,
        reply: this._reply,
        verify: this._verify,
        section: this._writeSection,
        change: this._change,
        proof: this._proof,
        cross: this._cross,
        sheet: this._sheet,
        build: this._build,
        try: this._try,
        fix: this._fix,
        point: this._point,
        hand: this._hand,
        result: this._result,
      }[step.kind];
      if ((await act.call(this, id, step, signal)) === HELD) return this._step(id, step.id, { state: 'waiting', held: true });
      const row = this._row(id);
      const member = row.team.find((m) => m.key === step.member);
      this._step(id, step.id, { state: 'done', draft: undefined, short: undefined, tight: undefined, ...(member ? { ms: Date.now() - began, model: this._model(row, member) } : {}) });
    } catch (err) {
      if (whole.aborted || ['again', 'later'].includes(mine.signal.reason)) return this._step(id, step.id, { state: 'waiting' });
      if (step.kind === 'result') return this._resultFailed(id, step, err.message);
      const s = this._row(id);
      const who = s.team.find((m) => m.key === step.member)?.name || 'OpenLab';
      if (mine.signal.reason === 'share') {
        // Too slow for the time that is left: what OpenLab can do by itself is done, and the next step has its turn.
        if (step.kind === 'verify') await this._verify(id, { ...step, member: 'openlab' }, whole);
        if (step.kind === 'section') this._section(id, step.section, { state: 'done', body: this._assembled(id, step.section), assembled: true });
        this._step(id, step.id, { state: 'skipped' });
        this._refused(id, [step], tr(`${who} n’a pas fini dans le temps restant.`, `${who} did not finish in the time left.`));
        return this._event(id, 'status', {
          author: 'orchestrator',
          body: tr(`${who} n’a pas fini dans le temps restant : l’équipe passe à la suite.`, `${who} did not finish in the time left: the team moves on.`),
        });
      }
      const member = s.team.find((m) => m.key === step.member);
      const local = Boolean(member && this.isLocal(this._model(s, member)));
      const fault =
        mine.signal.reason === 'stuck'
          ? { kind: 'stuck', text: tr('Plus aucun mot depuis longtemps.', 'Not a word for a long time.'), detail: '' }
          : err.final
            ? { kind: 'other', text: err.message, detail: '' }
          : plainFault(err, { local });
      const said = /[.!?…]$/.test(fault.text) ? fault.text : `${fault.text.replace(/^./, (c) => c.toUpperCase())}.`;
      const about = { author: step.member, data: { fault: fault.kind, ...(fault.detail ? { detail: redactText(fault.detail, this.secrets()).slice(0, 600) } : {}) } };
      const tries = step.tries || 0;
      // Its server may be starting again: asked for before the next try, so that this one is not lost too.
      if (local && fault.kind !== 'stuck') await this._recovers(this._model(s, member), whole);
      // A local model that cut off gets a second chance, with half as much again to read: that is often what was missing.
      // `final`: it was already tried as often as it is worth.
      if (!err.final && tries < (local && worthLess(fault.kind) ? 2 : 1)) {
        this._step(id, step.id, { state: 'waiting', tries: tries + 1, short: true, tight: Math.min(2, (step.tight || 0) + (worthLess(fault.kind) ? 1 : 0)) });
        // What was too much for one is too much for the next: those who follow start with less.
        if (local && worthLess(fault.kind)) this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, tight: 1 }) });
        this._event(id, 'error', {
          ...about,
          body: tr(`${who} : ${said} Nouvel essai, avec une consigne plus courte.`, `${who}: ${said} Trying again, with a shorter instruction.`),
        });
      } else {
        this._step(id, step.id, { state: 'failed', error: said });
        this._refused(id, [step], tr(`${who} n’a pas pu répondre. ${said}`, `${who} could not answer. ${said}`));
        if (step.kind === 'section') this._section(id, step.section, { state: 'done', body: this._assembled(id, step.section) });
        // Nobody checked: OpenLab compares by itself what it can.
        if (step.kind === 'verify' && step.member !== 'openlab') await this._verify(id, { ...step, member: 'openlab' }, whole);
        this._event(id, 'error', {
          ...about,
          body: tr(
            `${who} : ${said} Sa partie est marquée « Non traité », et le rapport se fait avec le reste. « Continuer l’étude » lui redonnera son tour.`,
            `${who}: ${said} Its part is marked “Not covered”, and the report is made with the rest. “Continue the study” gives it its turn again.`
          ),
        });
      }
    } finally {
      stop();
      live.steps.delete(step.id);
    }
  }

  /** A note goes to the journal; what it says to someone else becomes a message to them. */
  _note(id, member, body, kind = 'note', { target = '', canAsk = true } = {}) {
    const s = this._row(id);
    const { asks, rest } = addressed(
      body,
      // Nobody asks who the lead left aside.
      s.team.filter((m) => m.key !== member.key && !s.report.aside?.includes(m.key))
    );
    this._event(id, kind, { author: member.key, target, body: rest || body, data: { sources: citations(rest) } });
    if (!canAsk) return;
    const all = this._row(id).steps.filter((x) => x.kind === 'answer' && x.from !== 'user');
    // A moderator says who answers: what they ask each other waits for its choice (moderate.mjs).
    const held = this._moderated(s);
    for (const a of asks) {
      const mine = all.filter((x) => x.from === member.key).length;
      if (all.length >= LEVELS[s.level].exchanges || mine >= 2 || ['writer', 'checker'].includes(a.to)) break;
      this._event(id, 'instruction', { author: member.key, target: a.to, body: a.text, ...(held ? { data: { held: true } } : {}) });
      const step = { kind: 'answer', member: a.to, from: member.key, ask: a.text, search: a.to === 'researcher' };
      all.push(step);
      if (held) continue;
      // Each specialist does its own work before anyone answers a colleague: if the time ends, nobody is left out.
      this._insert(id, step, (x) => x.kind !== 'work' || BASE.includes(x.member));
    }
  }

  // --- Steps --------------------------------------------------------------------------------------------------

  /**
   * Both: a model proposes, in a strict shape, how to split the subject, who does what, who could help and in which order the
   * results come; the code reads it (planFrom) and keeps the rest: rights, budgets, facts, the only author, the checks, the end.
   * One short call, and only when there is something to share out: with the usual team, the questions are already proposed by a
   * model and read by the code (search.mjs). Without a usable answer, the code leads alone.
   */
  async _hybridPlan(id, signal) {
    const s = this._row(id);
    const agents = s.team.filter((m) => !BASE.includes(m.key) && !m.duty);
    const results = s.steps.filter((x) => x.kind === 'result').map((x) => x.result);
    if (s.report.plan || (!agents.length && results.length < 2)) return;
    const { asks: most } = LEVELS[s.level];
    const cards = experts();
    const lead = { key: 'orchestrator', name: tr('Orchestrateur', 'Orchestrator'), does: '', mission: tr('Tu proposes un plan. Le code le vérifie et garde le dernier mot.', 'You propose a plan. The code checks it and has the last word.'), model: s.orchestrator_model, reasoning: '' };
    let plan = null;
    try {
      const answer = await this._ask(
        id,
        lead,
        tr(
          `Propose comment mener cette étude. Réponds avec un seul objet JSON, sans rien autour :
{"questions":[{"q":"sous-question","search":"recherche web de 3 à 7 mots"}],"missions":[{"agent":"nom exact","goal":"objectif","format":"format attendu","aim":"sources à viser","leave":"ce qu’il ne traite pas"}],"specialists":[{"id":"id du catalogue","why":"ce que l’étude raterait sans lui"}],"order":["id de résultat"]}
Règles : ${most} questions au plus, une seule chose chacune, dans les mots du sujet. Deux agents ne traitent jamais la même chose. Un agent inutile ici : {"agent":"nom","unneeded":true,"why":"raison"}. Spécialistes : aucun le plus souvent, trois au plus.
Agents : ${agents.map((m) => `${m.name} (${m.does})`).join(' ; ') || 'aucun'}
Résultats demandés : ${results.join(', ') || 'un rapport'}
Catalogue : ${Object.keys(cards).join(', ')}`,
          `Propose how to lead this study. Answer with one JSON object, nothing around it:
{"questions":[{"q":"sub-question","search":"web search of 3 to 7 words"}],"missions":[{"agent":"exact name","goal":"goal","format":"format expected","aim":"sources to aim at","leave":"what it leaves aside"}],"specialists":[{"id":"id of the catalogue","why":"what the study would miss without it"}],"order":["id of a result"]}
Rules: ${most} questions at most, one thing each, in the words of the subject. Two agents never deal with the same thing. An agent that is not needed here: {"agent":"name","unneeded":true,"why":"reason"}. Specialists: most often none, three at most.
Agents: ${agents.map((m) => `${m.name} (${m.does})`).join('; ') || 'none'}
Results asked for: ${results.join(', ') || 'a report'}
Catalogue: ${Object.keys(cards).join(', ')}`
        ),
        signal,
        { sources: false, notes: false, figures: false, judge: true, raw: true, maxTokens: WRITES.note }
      );
      plan = planFrom(jsonIn(answer), { question: s.question, most, agents, results, cardOf: (r) => (Object.hasOwn(cards, r) ? cards[r] : null), there: s.team.map((m) => m.role) });
    } catch (err) {
      if (signal.aborted) return;
    }
    if (!plan) {
      this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, plan: { failed: true } }) });
      this._event(id, 'status', { author: 'orchestrator', body: tr('Le modèle n’a pas proposé de plan utilisable : le code mène l’étude seul.', 'The model proposed no usable plan: the code leads the study alone.') });
      return;
    }
    const aside = plan.aside.map((a) => a.key);
    this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, plan, ...(aside.length ? { aside } : {}) }) });
    this._steps(id, (all) => {
      const kept = all.filter((x) => x.kind !== 'work' || !aside.includes(x.member)).map((x) => (x.kind === 'work' && plan.missions[x.member] ? { ...x, ask: plan.missions[x.member] } : x));
      const queue = plan.order.map((r) => kept.find((x) => x.kind === 'result' && x.result === r)).filter(Boolean);
      return kept.map((x) => (x.kind === 'result' ? queue.shift() || x : x));
    });
    for (const [key, body] of Object.entries(plan.missions)) this._event(id, 'instruction', { author: 'orchestrator', target: key, body });
    const name = (k) => s.team.find((m) => m.key === k)?.name || k;
    const told = [
      tr('Plan proposé par le modèle, vérifié par le code.', 'Plan proposed by the model, checked by the code.'),
      ...plan.aside.map((a) => tr(`${name(a.key)} n’est pas appelé : inutile ici${a.why ? `, ${a.why}` : ''}.`, `${name(a.key)} is not called: not needed here${a.why ? `, ${a.why}` : ''}.`)),
      plan.suggest.length && `${tr('Pourrait aider, si vous l’ajoutez', 'Could help, if you add it')}${tr(' : ', ': ')}${plan.suggest.map((x) => `${x.name} (${x.why})`).join(' ; ')}.`,
      plan.refused.length && `${tr('Refusé par le code', 'Refused by the code')}${tr(' : ', ': ')}${plan.refused.join(' ; ')}.`,
    ].filter(Boolean);
    this._event(id, 'status', { author: 'orchestrator', body: told.join('\n') });
  }

  /** The orchestrator is a model: it writes the plan, the user sees it before anything runs. */
  async _modelPlan(id, signal) {
    const s = this._row(id);
    const lead = {
      key: 'orchestrator',
      name: tr('Orchestrateur', 'Orchestrator'),
      does: '',
      mission: tr(
        'Tu diriges l’équipe : tu découpes le sujet et tu dis à chacun ce que tu attends de lui.',
        'You lead the team: you split the subject and tell each one what you expect.'
      ),
      model: s.orchestrator_model,
      reasoning: '',
    };
    const workers = s.team.filter((m) => !['writer', 'checker', 'critic'].includes(m.key));
    let plan = [];
    try {
      const line = (m) => tr(`@${m.name} : objectif | format attendu | sources ou outils à viser | ce qu’il ne traite pas`, `@${m.name}: goal | format expected | sources or tools to aim at | what it leaves aside`);
      const out = await this._ask(
        id,
        lead,
        tr(
          `Donne sa mission à chacun, une ligne par personne, quatre champs courts séparés par « | », sans rien d’autre. Deux personnes ne traitent jamais la même chose. Si quelqu’un n’apporterait rien à ce sujet, écris « @Nom : inutile ici, raison ».\n${workers.map(line).join('\n')}`,
          `Give each one its mission, one line per person, four short fields separated by “|”, nothing else. Two people never deal with the same thing. If someone would bring nothing to this subject, write “@Name: not needed here, reason”.\n${workers.map(line).join('\n')}`
        ),
        signal,
        { sources: false, notes: false }
      );
      plan = addressed(out, workers).asks.map((a) => ({ ...a, ...missionOf(a.text) }));
    } catch (err) {
      if (signal.aborted) throw err;
    }
    // Who searches first always does; a second line for the same person adds nothing.
    plan = plan.filter((a, i) => plan.findIndex((x) => x.to === a.to) === i && (a.text || (a.unneeded && a.to !== 'researcher')));
    if (!plan.some((a) => a.text)) {
      this._event(id, 'status', {
        author: 'orchestrator',
        body: tr(
          'Le modèle n’a pas donné de plan utilisable : l’étude suit l’ordre simple d’OpenLab.',
          'The model gave no usable plan: the study follows OpenLab’s simple order.'
        ),
      });
      return false;
    }
    const of = (x) => ['search', 'work'].includes(x.kind) && plan.find((a) => a.to === x.member);
    const aside = plan.filter((a) => !a.text).map((a) => a.to);
    if (aside.length) this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, aside }) });
    this._steps(id, (all) => all.filter((x) => !aside.includes(x.member) || x.kind !== 'work').map((x) => ({ ...x, ask: of(x)?.text || x.ask })));
    for (const a of plan)
      if (a.text) this._event(id, 'instruction', { author: 'orchestrator', target: a.to, body: a.text });
      else {
        const name = workers.find((m) => m.key === a.to).name;
        this._event(id, 'status', { author: 'orchestrator', body: tr(`${name} n’est pas appelé : inutile ici${a.why ? `, ${a.why}` : ''}.`, `${name} is not called: not needed here${a.why ? `, ${a.why}` : ''}.`) });
      }
    return true;
  }

  _memberOf(id, step) {
    const m = this._row(id).team.find((x) => x.key === step.member);
    return m ? { ...m, step } : { key: 'openlab', name: 'OpenLab' };
  }

  async _answer(id, step, signal) {
    const who = this._memberOf(id, step);
    const unable = step.search && !this._searches(this._row(id));
    if (step.search) await this._find(id, who, step.ask, 1, signal, '', { guard: step.from !== 'user' }).then(() => this._covers(id));
    await this._bring(id, who, step.ask, signal);
    const seek = await this._seeker(id, who, signal);
    const from =
      step.from === 'user' ? tr('L’utilisateur', 'The user') : step.from === 'orchestrator' ? tr('Le modérateur', 'The moderator') : this._row(id).team.find((m) => m.key === step.from)?.name || tr('L’équipe', 'The team');
    const body = await this._ask(
      id,
      who,
      [
        tr(
          `${from} te demande : ${step.ask}\nRéponds précisément et brièvement, avec les sources. Si le dossier ne permet pas de répondre, dis-le.`,
          `${from} asks you: ${step.ask}\nAnswer precisely and briefly, with the sources. If the file does not allow an answer, say so.`
        ),
        step.from === 'user' &&
          tr(
            'Si c’est une consigne et non une question, dis d’abord en une phrase si tu l’appliques, ou pourquoi tu ne le peux pas.',
            'If it is an instruction and not a question, first say in one sentence whether you apply it, or why you cannot.'
          ),
        unable && tr('Aucune recherche n’est possible : cette étude ne lit que les documents donnés. Dis-le.', 'No search is possible: this study only reads the documents given. Say so.'),
      ]
        .filter(Boolean)
        .join('\n'),
      signal,
      { box: true, keep: true, about: step.ask, shared: true, seek }
    );
    if (seek) this._covers(id);
    this._note(id, who, body, 'answer', { target: step.from, canAsk: false });
  }

  /** Nothing more is asked from a model: the parts of the report that are left are put together from the file. */
  _close(id, note) {
    const s = this._row(id);
    this._refused(
      id,
      s.steps.filter((x) => ['waiting', 'running'].includes(x.state)),
      note || tr('l’étude s’est terminée avant.', 'the study ended before.')
    );
    this._set(id, { steps_json: JSON.stringify(s.steps.map((x) => (['waiting', 'running'].includes(x.state) ? { ...x, state: 'skipped' } : x))), note });
    for (const x of s.report.sections || [])
      if (x.state !== 'done') this._section(id, x.key, { state: 'done', body: this._assembled(id, x.key), assembled: true });
    this._compare(id);
  }

  /** Its report in the Library. The files and the page of a result are what was asked for: no report beside them, unless it has words of its own. */
  _publish(id) {
    const s = this._row(id);
    if (!this.markdown(s) || !this._reports(s)) return 1;
    if (this._handed(id)) return this.store.getArtifact(s.artifact_id)?.current_version || 1;
    const art = this.store.upsertArtifact({
      id: s.artifact_id || crypto.randomUUID(),
      conversation_id: '',
      message_id: markOf(id), // its project is the one of the study
      title: s.title,
      type: 'html',
      content: this.html(id),
    });
    this._set(id, { artifact_id: art.id, ...(s.use.results ? { report_json: JSON.stringify({ ...s.report, handed: this._markOfReport(s) }) } : {}) });
    this.onProject?.(s.project_id);
    return art.current_version || 1;
  }

  _finish(id, status, note = '') {
    const live = this.running.get(id);
    let s = this._row(id);
    // Its report was written again, from what the sources say.
    if (s.report.living?.applied) this._living(id, { applied: {} });
    this._set(id, { status }); // over: what is missing is said to be missing, not on pause
    this._close(id, note);
    this._set(id, { awaiting: '', finished_at: iso(), elapsed_ms: s.elapsed_ms + (live ? Date.now() - live.since : 0) });
    if (live) live.since = Date.now();
    s = this._row(id);
    this._libraryRead(id);
    const version = this._publish(id);
    this._toldHome(id);
    const partial = status === 'stopped' || s.steps.some((x) => ['skipped', 'failed'].includes(x.state));
    // Its last message: the short answer of the report, with every file of the study under it.
    const brief = this._checked(s).find((x) => x.key === 'brief' && x.body && !x.inner);
    const find = finder(s.report.checks);
    const said =
      brief &&
      seal(
        withoutDisputed(brief.body, this.sources(id, { withText: true }), s.report.disputed || [], find),
        this.sources(id, { withText: true }),
        tr('non vérifié', 'not verified'),
        this._known(s),
        find
      ).replace(/\[\[(\d+)\]\](?:\([^)\s]*\))?/g, '[$1]')
        // Its own title is not said twice, and the table it announces is one of the files just below.
        .replace(/(?:^|\n)(?:\s*(?:\*\*[^\n*]+\*\*|#+[^\n]*)\s*\n)?\s*\*(?:Voir|See) [«“][^\n]*\*[ \t]*(?=\n|$)/g, '')
        .trim()
        .replace(/^\s*\**(?:en bref|in short|in brief)\**\s*[:,]\s*\**\s*/i, '')
        .replace(/\s*:\s*$/, '.')
        .replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    this._event(id, 'report', {
      author: 'orchestrator',
      body: [
        said,
        s.use.results
          ? this._toldResults(id)
          : !this._reports(s)
          ? partial
            ? tr('Ce résultat n’a pas pu être fini. « Continuer l’étude » le reprend.', 'This result could not be finished. “Continue the study” takes it up again.')
            : !s.from_id
              ? tr('Le résultat est prêt.', 'The result is ready.')
              : tr('Le résultat est prêt. Aucune recherche n’a été faite : tout vient des faits de l’étude.', 'The result is ready. No search was made: everything comes from the facts of the study.')
          : partial
            ? tr(
                'Rapport partiel : des étapes n’ont pas été faites. « Continuer l’étude » les fait, sans refaire le reste. Il est aussi dans la Bibliothèque.',
                'Partial report: some steps were not done. “Continue the study” does them, without doing the rest again. It is also in the Library.'
              )
            : version > 1
              ? tr(
                  `Le rapport est prêt, version ${version}. Les versions d’avant restent dans la Bibliothèque.`,
                  `The report is ready, version ${version}. The earlier ones stay in the Library.`
                )
              : tr('Le rapport est prêt. Il est aussi dans la Bibliothèque.', 'The report is ready. It is also in the Library.'),
      ]
        .filter(Boolean)
        .join('\n\n'),
      data: { files: this._allFiles(id) },
    });
  }

  file(id, name) {
    const f = this.sql.prepare('SELECT name, content FROM research_files WHERE study_id = ? AND name = ?').get(id, name);
    if (!f) throw fail(tr('Fichier introuvable.', 'File not found.'), 404);
    return f;
  }
}

Object.assign(Research.prototype, team, moderator, able, human, seek, guest, shield, trades, readers, bilan, pathOf, advice, mine, myRecipes, prompt, search, figures, verify, write, review, filing, facts, ticked, living, build, sourceLibrary, follow);

/** Routes under /api/research. Reading is for every client; the rest too, like a chat. */
export function createResearchRoutes(research, { journal = () => ({ spent: 0, actions: [] }), onTakenBack = () => {} } = {}) {
  return async function handle({ method, path, body }) {
    const [, id, action, extra] = path;
    const get = method === 'GET';
    if (!id) {
      if (get) return { studies: research.list() };
      if (method !== 'POST') return null;
      const p = await body(40 * 1024 * 1024);
      const made = await research.create(p);
      if (p.start !== false) {
        research.start(made);
        // Only once the study is really launched: a launch that fails leaves no empty project behind.
        if (!p.project_id) research.openProject(made, p.new_project);
      }
      return { study: research.get(made) };
    }
    if (id === 'roles' && get) return research.catalog();
    if (id === 'library') return libraryRoutes(research, { method, id: action, body });
    if (id === 'sources') {
      const { bases } = research;
      if (get && !action) return bases.list();
      if (method === 'DELETE' && action) return bases.remove(action);
      if (method !== 'POST') return null;
      const p = await body();
      if (!action) return bases.add(p);
      if (action === 'choice') return bases.propose(p);
      return extra === 'test' ? bases.test(action) : extra ? null : bases.save(action, p);
    }
    if (id === 'specialist' && method === 'POST') return { specialist: await research.describe(await body()) };
    if (id === 'advice' && method === 'POST') return action === 'extras' ? research.extras(await body()) : action === 'test' ? research.testServer(await body()) : action === 'more' ? research.askMore(await body()) : research.advise(await body());
    if (id === 'recipe' && method === 'POST') return research.proposeRecipe(await body());
    if (id === 'recipes') return recipeRoutes(research, { method, id: action, action: extra, body });
    if (id === 'outline' && method === 'POST') return research.outline(await body());
    if (id === 'agents' && method === 'POST') return research.lacking(await body());
    // The models that were tried, with what they did: nothing is said of the others.
    if (id === 'models' && get) return { models: research.probe?.list() || {} };
    if (id === 'specialists') return specialistRoutes(research, { method, id: action, action: extra, body });
    if (id === 'teams') {
      if (method === 'POST') return { teams: research.saveTeam(await body()) };
      if (method === 'DELETE' && action) return { teams: research.removeTeam(action) };
      return null;
    }
    if (get) {
      if (!action) return { study: research.get(id) };
      if (action === 'report') return { markdown: research.markdown(research._row(id)), html: research.html(id) };
      if (action === 'files' && extra) return research.file(id, extra);
      if (action === 'facts') return { facts: research.facts(id).map((f) => ({ ...f, shown: shownOf(f), was: f.before.length ? shownOf({ ...f, ...f.before.at(-1) }) : '' })) };
      if (action === 'update') return { difference: await research.difference(id) };
      if (action === 'page') return { page: research.pageMade(id) };
      if (action === 'journal') return journal('study', research._row(id).id);
      if (action === 'trace' && extra) return { trace: research.trace(id, extra) };
      return null;
    }
    if (method === 'DELETE' && !action) return (await research.remove(id), { ok: true });
    if (method !== 'POST') return null;
    if (action === 'relaunch') return { study: research.get(await research.relaunch(id)) };
    const p = await body(40 * 1024 * 1024);
    if (action === 'result') return { study: research.get(await research.makeResult(id, p)) };
    if (action === 'point') return { study: research.get(research.searchPoint(id, p)) };
    if (action === 'start') research.start(research._inHand(id, action));
    else if (action === 'continue') research.goOn(id, p);
    else if (action === 'extend') research.extend(id, p);
    else if (action === 'check') research.answerCheck(id, p);
    else if (action === 'retry') research.retry(id, p);
    else if (action === 'pause') research.pause(research._inHand(id, action));
    else if (action === 'stop') await research.stop(id);
    else if (action === 'say') {
      research.say(id, p);
      if (!research.running.has(id) && research._row(id).awaiting !== 'plan') research.start(id);
    } else if (action === 'member') research.addMember(id, p);
    else if (action === 'keep') await research.keepMember(id, p);
    else if (action === 'model') research.setModel(id, p);
    else if (action === 'freedom') research.setFreedom(id, p);
    else if (action === 'take-back') {
      research.takeBack(id);
      onTakenBack();
    } else if (action === 'sheet') research.validateSheet(id, p);
    else if (action === 'tried') research.onScreen(id, p);
    else if (action === 'application') await research.application(id, p);
    else if (action === 'project') research.setProject(id, p.project_id);
    else if (action === 'document') await research.addDocument(id, p);
    else if (action === 'settle') research.settle(id, p);
    else if (action === 'fact') await research.changeFact(id, p);
    else if (action === 'update') await research.updateResult(id, p);
    else if (action === 'keep-old') await research.keepOld(id);
    else return null;
    return { study: research.get(id) };
  };
}
