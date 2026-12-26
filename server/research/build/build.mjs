// What a recipe adds to a study: its own parts and steps, the outline or the sheet the user agrees with, then the files or the
// artifact, made at the end of the same search and the same check. A study without a recipe never comes here.
import { faultsOf } from '../../files/check.mjs';
import crypto from 'node:crypto';
import { wantedFiles, wantedResult } from '../../files/wanted.mjs';
import { makeFile } from '../../files/write.mjs';
import { getServerLang, tr } from '../../i18n.mjs';
import { numbersIn } from '../../projects/studies.mjs';
import { fail, iso, short, text } from '../common.mjs';
import { markOf } from '../filing.mjs';
import { bm25, rank, wordsOf } from '../rank.mjs';
import { recipeOf, RECIPES, said } from '../recipes/index.mjs';
import { mapWords, quotedMarks } from '../facts.mjs';
import { finder, firstPass } from '../review.mjs';
import { citations, mapSentences, subjectOf } from '../text.mjs';
import { cleanTrial, plainFill, pageOf, repair, staticProblems, trialProblems } from './app.mjs';
import { missingOf } from './application/docs.mjs';
import { markOfSheet } from './application/make.mjs';
import { crossCheck } from './cross.mjs';
import { jsonIn } from './json.mjs';
import { outlineFor, outlines } from './outline.mjs';
import { cleanSheet, sheetText } from './sheet.mjs';

/** The construction sheet of a prototype; a recipe can have its own. */
const SHEETS = { clean: cleanSheet, text: sheetText };

/** How long a screen may take to say that it is there, then to try everything. Nobody looking: the study goes on. */
const SCREEN = { there: 15_000, done: 60_000 };
const TRIES = 3;
const REREAD = () => tr('Vos phrases sont relues : leurs exemples vous seront montrés avant la construction.', 'Your sentences are being read again: their examples will be shown to you before anything is built.');
/** The searches of one part. */
/** Each part of a very detailed report searches until it has its answers, whatever the level. */
const PART_ROUNDS = 3;
const QUERIES = { quick: 1, balanced: 2, deep: 3 };
/** The words that carry the subject of a part, found in a source: fewer than this, it is about something else. */
const NEAR = 2;

/** The work of a study that a result made from its facts never does again. */
const SEARCHED = ['search', 'work', 'calc', 'critique', 'verify', 'proof'];
/** A plan without its searches, nor the usual parts of a report: the result, and what is written of it. */
function fromFacts({ sections, steps }) {
  const left = steps.filter((x) => !SEARCHED.includes(x.kind) && (x.kind !== 'section' || x.part));
  return { steps: left, sections: sections.filter((x) => x.code || left.some((y) => y.section === x.key)) };
}

/** Methods of Research (research.mjs). */
export const build = {
  ...outlines,

  // --- Before the launch ---

  /** What the request seems to want, read by the code: proposed on the launch screen, never imposed. */
  proposeRecipe({ question }) {
    const q = text(question, 4000);
    return { wanted: wantedResult(q, RECIPES), files: wantedFiles(q).map((f) => f.ext) };
  },

  /** What the client chose, cleaned. null: the usual report. */
  _recipeFrom(p) {
    if (!p?.id) return null;
    if (String(p.id).startsWith('shared:')) return this._sharedChoice(p);
    const r = recipeOf(String(p.id));
    if (!r) throw fail(tr('Cette sorte de résultat n’existe pas.', 'This kind of result does not exist.'));
    return {
      id: r.id,
      answers: Object.fromEntries((r.ask || []).map((q) => [q.id, text(p.answers?.[q.id], 300)]).filter(([, v]) => v)),
      ...(r.outline ? { outline: outlineFor(p.outline) } : {}),
    };
  },
  _recipe(s) {
    // A recipe of the user or from a file is data: the one builder of OpenLab runs the copy the study keeps.
    return s.use.recipe?.shared ? this._builder(s) : recipeOf(s.use.recipe?.id);
  },

  // --- Its parts and its steps ---

  /** What a recipe works with. */
  _kit(s) {
    const usual = { ...s, use: { ...s.use, recipe: undefined, results: undefined, quiet: undefined } };
    const has = (k) => s.team.some((m) => m.key === k);
    const step = (kind, member, more = {}) => ({ id: crypto.randomBytes(4).toString('hex'), kind, member, state: 'waiting', ...more });
    const writer = has('writer') ? 'writer' : 'openlab';
    const id = s.id;
    const sources = () => this.sources(id, { withText: true });
    const kit = {
      step,
      /** The first of these roles who is in the team, else OpenLab. */
      member: (...roles) => roles.map((r) => s.team.find((m) => m.role === r || m.key === r)).find(Boolean)?.key || (roles.length > 1 ? s.team[0].key : 'openlab'),
      write: (section, title, more = {}) => step('section', writer, { section, title, ...more }),
      /** The steps of the team before the report, and the parts of its specialists. */
      team: this._plan(usual).filter((x) => x.kind !== 'section'),
      own: this._sections(usual).filter((x) => x.key.startsWith('by-')),
      /** One result, then the usual report. */
      simple: (title, more = []) => ({
        sections: [{ key: 'result', title, code: true }, ...this._sections(usual)],
        steps: [...kit.team, step('build', kit.member('writer', 'analyst')), ...more, ...this._plan(usual).filter((x) => x.kind === 'section')],
      }),
      answer: (key) => s.use.recipe.answers?.[key] || '',
      local: this.isLocal(this._model(s, s.team.find((m) => m.key === 'writer') || s.team[0])),
      events: () => this.events(id),
      sources,
      notDone: () => this._notDone(id),
      assembledBrief: () => this._assembledBrief(id),
      /** The parts without what their sources contradict, nor what was not verified. */
      standing: (study) => {
        const find = finder(study.report.checks);
        return this._checked(study).map((x) => ({ ...x, body: x.body && mapSentences(x.body, (raw) => (find(raw)?.verdict === 'unverified' ? '' : raw)) }));
      },
      /**
       * The sources of a part: those its own search found, and those of the others that speak of it. null: it was not searched,
       * and nothing there speaks of it.
       */
      foundFor: (key, query) => {
        const mine = (this._row(id).report.sections || []).find((x) => x.key === key)?.found;
        const all = sources();
        const near = this._near(all, query);
        const list = all.filter((x) => mine?.includes(x.n) || near.has(x.n));
        if (!list.length) return mine ? [] : null;
        return rank(list, query)
          .slice(0, 14)
          .map((x) => x.n);
      },
      notesOn: (query, room) => {
        const notes = this.events(id).filter((e) => ['note', 'answer'].includes(e.kind) && e.author !== 'orchestrator' && e.body.trim());
        const scores = bm25(
          query,
          notes.map((e) => e.body)
        );
        let left = room;
        return notes
          .map((e, i) => ({ body: e.body.slice(0, Math.floor(room / 2)), score: scores[i] }))
          .filter((e) => e.score > 0)
          .sort((a, b) => b.score - a.score)
          .filter((e) => e.body.length <= left && ((left -= e.body.length), true))
          .map((e) => e.body)
          .join('\n\n');
      },
      proofsOf: (key) => {
        const now = this._row(id);
        const body = now.report.sections.find((x) => x.key === key)?.body || '';
        const find = finder(now.report.checks);
        let checks = 0;
        mapSentences(body, (raw) => (find(raw) && checks++, raw));
        return { sources: citations(body).length, checks };
      },
    };
    return kit;
  },

  /** The sources that share enough words with a request, by number. */
  _near(sources, query) {
    const words = [...new Set(wordsOf(query))];
    const need = Math.min(NEAR, Math.max(1, words.length));
    return new Set(
      sources
        .filter((x) => {
          const there = new Set(wordsOf(`${x.title} ${(x.content || x.snippet || '').slice(0, 20_000)}`));
          return words.filter((w) => there.has(w)).length >= need;
        })
        .map((x) => x.n)
    );
  },

  /** null for a study without a recipe: it then goes exactly as it always did. */
  _recipePlan(s) {
    const recipe = this._recipe(s);
    if (recipe && s.from_id) return fromFacts(recipe.plan(s, this._kit(s)));
    if (recipe) return this._withTicks(s, recipe.plan(s, this._kit(s)));
    if (!s.use.results) return null;
    const usual = { ...s, use: { ...s.use, results: undefined, quiet: undefined } };
    return this._withTicks(s, { sections: this._sections(usual), steps: this._plan(usual) });
  },
  /** The recipes that can start from the facts of a study: not a report whose every part has its own searches. */
  _resultRecipe(id) {
    const r = recipeOf(String(id || ''));
    return r && !r.outline ? r : null;
  },
  /** A result with words of its own beside its files is given as a report too. */
  _reports(s) {
    return (!s.from_id && !s.use.quiet) || (s.report.sections || []).some((x) => !x.code && !x.inner);
  },

  /** A part that a recipe makes by the code, or puts together. undefined: not one of its own. */
  _recipePart(id, key) {
    const s = this._row(id);
    const recipe = this._recipe(s);
    if (!recipe) return undefined;
    if (recipe.code?.[key]) {
      const body = recipe.code[key](s, this._kit(s));
      return body || (key === 'unknown' ? undefined : '');
    }
    if (!recipe.writes || !(s.report.sections || []).some((x) => x.key === key) || !s.steps.some((x) => x.section === key && x.part)) return undefined;
    // Nobody could write it: what is known without a model.
    return key === 'brief' ? this._assembledBrief(id) : this._notDone(id);
  },
  _assembledBrief(id) {
    return this._assembled(id, 'brief', true);
  },

  /** The parts written by the code, as they are now: said again before the report is handed over. */
  _codeParts(id) {
    const s = this._row(id);
    const recipe = this._recipe(s);
    if (!recipe) return;
    for (const x of s.report.sections || [])
      if (x.code) this._section(id, x.key, { state: 'done', body: recipe.code[x.key](this._row(id), this._kit(s)) || '', assembled: true });
  },

  /** What a member is asked for a part of a recipe. */
  async _partText(id, step, signal) {
    const s = this._row(id);
    const asked = this._recipe(s).writes(step.part, s, this._kit(s));
    if (typeof asked === 'string') return asked;
    const none = () => (this._section(id, step.section, { unsourced: true }), asked.otherwise);
    this._section(id, step.section, { unsourced: false });
    if (!asked.task) return none();
    const body = await this._ask(id, this._memberOf(id, step), asked.task, signal, asked.options);
    const real = new Set(this.sources(id).map((x) => x.n));
    return asked.otherwise && !citations(body).some((n) => real.has(n)) ? none() : body;
  },

  /** The searches of one part: its own questions, its own pages. The cards are made by the code when it is written. */
  async _partSearch(id, step, signal) {
    const s = this._row(id);
    const part = s.use.recipe.outline[Number(step.part.slice(1)) - 1];
    const query = `${part.title}. ${part.asks.join(' ')}`;
    const before = this.sources(id).at(-1)?.n || 0;
    const topic = subjectOf(s.question);
    const asks = (part.asks.length ? part.asks : [part.title]).map((q) => ({ q, ...(wordsOf(q).length < 3 ? { about: `${part.title} ${short(topic, 60)}` } : {}) }));
    await this._rounds(id, this._memberOf(id, step), {
      part: step.part,
      asks,
      subject: `${part.title} (${short(topic, 120)}). ${part.asks.join(' ')}`,
      topic,
      count: QUERIES[s.level] || 1,
      rounds: PART_ROUNDS,
      signal,
    });
    const all = this.sources(id, { withText: true });
    const near = this._near(all, query);
    const own = (x) => x.kind === 'document' && x.found_by === 'user';
    const found = all.filter((x) => (x.content || x.snippet) && (x.n > before || near.has(x.n) || own(x))).map((x) => x.n);
    this._section(id, step.part, { found });
    if (!found.length)
      this._event(id, 'status', {
        author: 'orchestrator',
        body: tr(
          `« ${part.title} » : aucune source trouvée. La partie le dira, sans remplissage.`,
          `“${part.title}”: no source found. The part will say so, without padding.`
        ),
      });
  },

  /** A part just written, sentence by sentence with its sources. */
  async _proof(id, step, signal) {
    // The whole report, before something is made from its facts.
    if (step.all) return this._review(id, signal);
    const x = this._row(id).report.sections.find((p) => p.key === step.part);
    if (!x?.body || x.missing || x.unsourced) return;
    await this._review(id, signal, () => true, step.part);
  },

  /** All the parts read together by the code. */
  async _cross(id) {
    const s = this._row(id);
    const parts = s.report.sections.filter((x) => /^p\d+$/.test(x.key));
    const out = crossCheck(
      parts.filter((x) => x.body && !x.missing && !x.unsourced),
      parts.length,
      s.report.sections.map((x) => x.title)
    );
    for (const p of out.parts) if (p.body !== parts.find((x) => x.key === p.key).body) this._section(id, p.key, { body: p.body });
    this._set(id, {
      report_json: JSON.stringify({ ...this._row(id).report, cross: { repeats: out.repeats, references: out.references, conflicts: out.conflicts } }),
    });
    this._compare(id);
    this._event(id, 'check', {
      author: 'openlab',
      body: tr(
        `Les parties lues ensemble : ${out.repeats} répétition(s) retirée(s), ${out.references} renvoi(s) faux retiré(s), ${out.conflicts.length} chiffre(s) qui ne s’accordent pas d’une partie à l’autre.`,
        `The parts read together: ${out.repeats} repeat(s) taken out, ${out.references} wrong reference(s) taken out, ${out.conflicts.length} figure(s) that do not agree from one part to another.`
      ),
    });
  },

  // --- Making the result ---

  _keep(id, patch) {
    const { report } = this._row(id);
    this._set(id, { report_json: JSON.stringify({ ...report, build: { ...report.build, ...patch } }) });
  },

  _ctx(id, step, signal) {
    const s = this._row(id);
    const who = this._memberOf(id, step);
    const owner = `study:${id}`;
    const kit = this._kit(s);
    const row = () => this._row(id);
    const mark = tr('non vérifié', 'not verified');
    // From the facts: the code puts the figures, in the words, in the files and in the pages.
    const byFacts = this._byFacts(s, step);
    const ctx = {
      byFacts,
      facts: () => (byFacts ? this.facts(id) : []),
      /** Made with other results of the same launch. */
      led: Boolean(s.use.led),
      /** What the results of one study have in common, beside its facts: a plain value by name. */
      common: () => this._row(this._home(id)).report.common || {},
      share: (patch) => {
        const home = this._home(id);
        const { report } = this._row(home);
        this._set(home, { report_json: JSON.stringify({ ...report, common: { ...report.common, ...patch } }) });
      },
      /** The marks of a text, and its figures. `loose`: invented examples, where only the marks count. */
      settle: (words, o) => (byFacts ? this._factual(id, String(words ?? ''), o) : String(words ?? '')),
      assume: (list, whole) => this._assume(id, list, whole),
      get study() {
        return row();
      },
      get build() {
        return row().report.build || {};
      },
      signal,
      /** Its model, to know when two members think with the same one. */
      model: this._model(s, who),
      /** The same work seen by another member, with its own model. Nobody of this role in the team: this one goes on. */
      as: (role) => {
        const other = s.team.find((m) => m.key === role || m.role === role);
        return other && other.key !== who.key ? this._ctx(id, { ...step, member: other.key }, signal) : ctx;
      },
      /** One short line of the journal, under the name of this member. */
      say: (body, kind = 'status') => this._event(id, kind, { author: who.key, body }),
      apps: this.apps || null,
      secrets: () => this.secrets(),
      /** One line of the journal, while something long is made. */
      tell: (body, kind = 'status') => this._event(id, kind, { author: 'openlab', body }),
      local: this.isLocal(this._model(s, who)),
      /** What is known of its model: what it reads at once, and whether it calls tools. null: nobody can say. */
      /** Was this member given a skill or a server of tools by the person? */
      helped: () => Boolean(who.skills?.length || who.mcp) && row().freedom.level !== 'read',
      power: () => Promise.resolve(this.modelInfo?.(this._model(row(), who))).catch(() => null),
      answer: kit.answer,
      sources: kit.sources,
      ask: (task, o = {}) => this._ask(id, who, task, signal, o),
      /** One request, and once more when nothing could be read in the answer. `read`: null refuses it. */
      json: async (task, given, o = {}) => {
        // `marks`: the recipe reads them itself.
        const read = byFacts && !o.marks ? (v) => given(mapWords(v, (t) => ctx.settle(t, { bare: true, loose: o.loose, cite: o.cite }))) : given;
        let more = '';
        for (let n = 0; n < 2; n++) {
          const out = read(jsonIn(quotedMarks(await this._ask(id, who, `${task}${more}`, signal, { judge: ctx.local, ...o, raw: true }))));
          if (out) return out;
          more = tr(
            '\n\nTa réponse précédente n’a pas pu être lue. Donne seulement le JSON demandé, complet, sans rien autour.',
            '\n\nYour previous answer could not be read. Give only the JSON asked for, whole, with nothing around it.'
          );
        }
        return null;
      },
      keep: (patch) => this._keep(id, patch),
      table: (table) => this._set(id, { report_json: JSON.stringify({ ...row().report, table }) }),
      artifact: ({ title, type, content }) => {
        const art = this.store.upsertArtifact({
          id: ctx.build.artifact_id || crypto.randomUUID(),
          conversation_id: '',
          message_id: markOf(id), // its project is the one of the study
          title: short(title, 120),
          type,
          content,
        });
        ctx.keep({ artifact_id: art.id, version: art.current_version || 1 });
      },
      /** A file handed over. @returns {Promise<Buffer>} */
      give: async (name, words, options) => {
        // The last look: no mark ever leaves in a file.
        const content = words.includes('{{') ? ctx.settle(words, { cite: false }) : words;
        const { data } = await makeFile(name, content, options);
        ctx.data(name, data);
        return data;
      },
      data: (name, data) => {
        this.made?.note(owner, { name, data, author: 'OpenLab' });
        ctx.keep({ files: [...new Set([...(ctx.build.files || []), name])] });
      },
      /** A program in the closed box; null when it is not there, or would need a consent. */
      run: async (code) => {
        if (!this.made?.sandbox || row().freedom.level === 'read') return null;
        const where = { conversationId: '', run: { box: owner } };
        const args = await this.made.sandbox.prepare({ language: 'javascript', code }, where);
        if (args._risk?.consent === 'ask') return null;
        const r = await this.made.sandbox.run(args, { ...where, author: 'OpenLab', model: '', signal });
        signal.throwIfAborted();
        this._event(id, 'run', { author: 'openlab', data: { run_id: r.run_id } });
        return r;
      },
      confirmed: () => {
        const ok = (row().report.claims || []).filter((c) => c.status === 'verified');
        return ok.length
          ? `${tr('Affirmations confirmées par leur source, à préférer :', 'Claims confirmed by their source, to be preferred:')}\n${ok.map((c) => `- ${c.text} ${c.cites.map((n) => `[S${n}]`).join('')}`).join('\n')}`
          : '';
      },
      /** A figure that its source does not hold is marked, a source that does not exist is taken out. */
      checked: (md) => {
        if (byFacts) return ctx.settle(md);
        const now = row();
        const sources = kit.sources();
        const real = new Set(sources.map((x) => x.n));
        const file = { sources, known: this._known(now), own: new Set(numbersIn(now.question)), lang: getServerLang() };
        return mapSentences(
          md.replace(/\[\s*S\s?(\d+)\s*\]/gi, (all, n) => (real.has(Number(n)) ? all : '')),
          (raw) => {
            const c = firstPass(raw, file);
            return c?.verdict === 'unverified' && ['figure', 'none', 'unread'].includes(c.why) ? `${raw} *(${mark})*` : raw;
          }
        );
      },
      /** For a file: the numbers of the sources, and which ones they are at the end. */
      plain: (md, { list = true } = {}) => {
        const cited = kit.sources().filter((x) => citations(md).includes(x.n));
        const body = md.replace(/\[\s*S\s?(\d+)\s*\]/gi, '[$1]');
        return list && cited.length
          ? `${body}\n\nSources${tr(' :', ':')} ${cited
              .slice(0, 12)
              .map((x) => `[${x.n}] ${short(x.title, 60)}`)
              .join(' ; ')}`
          : body;
      },
    };
    return ctx;
  },

  /** The files made in a step, joined to its line of the journal. */
  async _handOver(id, since, body, wrong = []) {
    // Opened again by the code before it is handed over: what is wrong is told with the file, and the result is not “verified”.
    const bad = [];
    for (const f of (await this.made?.sofar?.(`study:${id}`, since)) || []) for (const x of await faultsOf(f.name, f.data)) bad.push(`${f.name}${tr(' : ', ': ')}${x}`);
    if (bad.length) {
      wrong = [...wrong, ...bad];
      this._keep(id, { faults: bad });
    }
    const files = (await this.made?.collect({ owner: `study:${id}`, since, messageId: id, by: 'OpenLab', author: 'OpenLab' })) || [];
    this._event(id, wrong.length ? 'error' : files.length ? 'file' : 'status', { author: 'openlab', body: [body, ...wrong].join('\n'), data: { files } });
  },

  async _sheet(id, step, signal) {
    const ctx = this._ctx(id, step, signal);
    const sheet = await this._recipe(ctx.study).sheet(ctx);
    ctx.keep({ sheet, validated: false, reread: false, want: null });
    const { text: words } = this._sheets(ctx.study);
    this._section(id, 'sheet', { state: 'done', body: words(sheet), assembled: true });
    this._event(id, 'note', { author: step.member, body: words(sheet) });
  },
  _sheets(s) {
    return this._recipe(s)?.sheets || SHEETS;
  },
  /** Total freedom was chosen for this study: what is on the sheet is agreed to, and said. A sheet that holds nothing is still shown. */
  _agreesAlone(s) {
    return s.freedom.level === 'free' && Boolean(s.report.build?.sheet) && !s.report.build.sheet.plain;
  },
  _agreeAlone(id) {
    const { sheet } = this._row(id).report.build;
    this._keep(id, { validated: true, auto: true });
    this._section(id, 'sheet', { state: 'done', body: this._sheets(this._row(id)).text(sheet, { validated: true, auto: true }), assembled: true });
    this._event(id, 'status', {
      author: 'orchestrator',
      body: tr(
        'Fiche acceptée sans attendre : vous avez choisi la liberté totale pour cette étude. La construction commence.',
        'Sheet accepted without waiting: you chose total freedom for this study. The construction begins.'
      ),
    });
  },

  /** The sheet is there and nobody has validated it: the study waits, without counting the time. */
  _waitsForSheet(id) {
    const s = this._row(id);
    if (!s.report.build?.sheet) {
      // The member who had to write it gave nothing: a simple one, to be changed.
      const { clean, text: words } = this._sheets(s);
      const sheet = clean(null, s.question);
      this._keep(id, { sheet, validated: false });
      this._section(id, 'sheet', { state: 'done', body: words(sheet), assembled: true });
    }
    this._tell(
      id,
      'sheet',
      tr('La fiche de construction est prête.', 'The construction sheet is ready.'),
      tr(
        'Lisez-la, changez ce que vous voulez, puis validez : rien n’est construit avant.',
        'Read it, change what you want, then validate: nothing is built before.'
      )
    );
    return this._end(id, 'paused', '', 'sheet');
  },
  /** `network`: may its packages be downloaded? Only a complete application asks. */
  validateSheet(id, { sheet, network } = {}) {
    const s = this._row(id);
    const now = s.report.build?.sheet;
    if (!now || s.awaiting !== 'sheet') throw fail(tr('Aucune fiche n’attend votre accord.', 'No sheet is waiting for you.'), 409);
    if (!this._agreeOn(id, sheet, { network })) return this._sheetAgreed(id, REREAD());
    this._sheetAgreed(id, tr('Fiche validée : la construction commence.', 'Sheet validated: the construction begins.'));
  },

  _agreeOn(id, sheet, more = {}) {
    const s = this._row(id);
    const now = s.report.build.sheet;
    const { clean, text: words } = this._sheets(s);
    const agreed = sheet && typeof sheet === 'object' ? clean({ ...now, ...sheet }, s.question, this.sources(id).at(-1)?.n || 0, now) : now;
    this._keep(id, { sheet: agreed, validated: true, auto: false, ...(typeof more.network === 'boolean' ? { network: more.network } : {}) });
    this._section(id, 'sheet', { state: 'done', body: words(agreed, { validated: true }), assembled: true });
    // A sentence of the user that nobody has read yet: its examples are made and shown before anything is built.
    if (!this._sheets(s).changed?.(agreed, now)) return true;
    this._keep(id, { validated: false, reread: true });
    this._steps(id, (all) => all.map((x) => (x.kind === 'sheet' ? { ...x, state: 'waiting', tries: 0, error: '' } : x)));
    return false;
  },

  async _build(id, step, signal) {
    const ctx = this._ctx(id, step, signal);
    const recipe = this._recipe(ctx.study);
    const since = iso();
    // What was agreed may have been corrected on the way.
    const agreed = () => recipe.sheets && ctx.build.sheet && this._section(id, 'sheet', { state: 'done', body: recipe.sheets.text(ctx.build.sheet, { validated: true, auto: ctx.build.auto }), assembled: true });
    try {
      await recipe.build(ctx);
      agreed();
    } catch (err) {
      agreed();
      // What it made is handed over all the same: the reason goes with it.
      if (err.final) {
        if (recipe.code?.result) this._section(id, 'result', { state: 'done', body: recipe.code.result(ctx.study, this._kit(ctx.study)) || '', assembled: true });
        await this._handOver(id, since, tr(`${said(recipe.name)} : ce qui est fait est gardé.`, `${said(recipe.name)}: what is made is kept.`));
      }
      throw err;
    }
    signal.throwIfAborted();
    const wrong = [];
    for (const check of recipe.checks || []) wrong.push(...((await check(ctx)) || []));
    if (ctx.build.unknown?.length)
      wrong.push(
        tr(
          `Chiffre(s) demandé(s) par le modèle et absent(s) de l’étude : ${ctx.build.unknown.join(', ')}. L’endroit le dit.`,
          `Figure(s) the model asked for that the study does not have: ${ctx.build.unknown.join(', ')}. The place says so.`
        )
      );
    if (wrong.length) ctx.keep({ wrong: [...(ctx.build.wrong || []), ...wrong] });
    if (recipe.code?.result) this._section(id, 'result', { state: 'done', body: recipe.code.result(ctx.study, this._kit(ctx.study)) || '', assembled: true });
    await this._handOver(id, since, tr(`${said(recipe.name)} : fait.`, `${said(recipe.name)}: made.`), wrong);
  },

  // --- A page, really shown and tried ---

  /** Waits for a screen of the application: it shows the page, presses its buttons and says what it saw. null: nobody looks. */
  _screen(id, signal) {
    return new Promise((resolve, reject) => {
      const wait = { ...SCREEN, ...this.screen };
      let timer;
      const end = (v) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        this.screens.delete(id);
        resolve(v);
      };
      const stop = () => {
        clearTimeout(timer);
        this.screens.delete(id);
        reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
      };
      timer = setTimeout(() => end(null), wait.there);
      signal.addEventListener('abort', stop, { once: true });
      this.screens.set(id, {
        there: () => {
          clearTimeout(timer);
          timer = setTimeout(() => end(null), wait.done);
        },
        end,
      });
    });
  },

  async _try(id, _step, signal) {
    const { build: b } = this._row(id).report;
    if (!b?.artifact_id) return;
    const n = (b.tries || 0) + 1;
    this._keep(id, { trial: { state: 'wait', n } });
    const seen = await this._screen(id, signal);
    if (!seen) {
      this._keep(id, { trial: { state: 'late', n } });
      this._codeParts(id);
      return this._event(id, 'status', {
        author: 'openlab',
        body: tr(
          'Aucun écran ouvert pour essayer la page : OpenLab l’essaiera quand vous ouvrirez cette étude.',
          'No screen open to try the page: OpenLab will try it when you open this study.'
        ),
      });
    }
    this._tried(id, seen, n);
    if (this._toFix(id)) this._mend(id);
  },

  /** What a trial says, kept and told. */
  _tried(id, seen, n) {
    const b = this._row(id).report.build;
    const { broken, problems } = trialProblems(seen, b.sheet || { screens: b.screens || [] });
    const all = [...problems, ...(b.by === 'model' ? b.wrong || [] : [])];
    this._keep(id, { tries: n, trial: { state: 'done', n, broken, problems: all, screens: seen.screens.length, buttons: seen.buttons } });
    this._codeParts(id);
    this._event(id, 'check', {
      author: 'openlab',
      body: all.length
        ? `${tr(`Essai ${n} sur ${TRIES} : la page a été affichée et ses boutons pressés.`, `Try ${n} of ${TRIES}: the page was shown and its buttons pressed.`)}\n${all.map((p) => `- ${p}`).join('\n')}`
        : tr(
            `Essai ${n} : la page s’affiche sans erreur. ${seen.screens.length} écran(s) ouverts, ${seen.buttons} bouton(s) pressés, tous agissent ; rien ne dépasse d’un téléphone.`,
            `Try ${n}: the page is shown without an error. ${seen.screens.length} screen(s) opened, ${seen.buttons} button(s) pressed, all of them act; nothing is wider than a phone.`
          ),
    });
  },
  /** Is there something to correct, and a way to do it? */
  _toFix(id) {
    const b = this._row(id).report.build;
    if (!b.trial?.problems?.length || b.page) return false;
    // After three tries, only a page that cannot be shown is still replaced, once, by the template.
    return b.tries < TRIES ? !b.plain : b.by === 'model' && b.trial.broken;
  },
  /** A correction, then another trial, before what is left to do. */
  _mend(id) {
    this._insert(id, { kind: 'try', member: 'openlab' });
    const b = this._row(id).report.build;
    const s = this._row(id);
    this._insert(id, { kind: 'fix', member: b.by === 'model' && b.tries < TRIES ? this._kit(s).member('developer', 'writer', 'analyst') : 'openlab' });
  },

  async _fix(id, step, signal) {
    const ctx = this._ctx(id, step, signal);
    const { sheet, by, trial, tries, artifact_id } = ctx.build;
    if (by === 'model' && tries < TRIES) {
      const now = this.store.getArtifact(artifact_id).versions.at(-1).content;
      const code = await repair(ctx, now, trial.problems);
      if (code !== now) ctx.artifact({ title: sheet.name, type: ctx.build.kind, content: code });
      return ctx.keep({ wrong: staticProblems(code, sheet) });
    }
    // The words of the model are left out, or its whole interface: what is then shown comes from OpenLab alone.
    const filled = plainFill(sheet, ctx.study.question);
    ctx.artifact({
      title: sheet.name,
      type: 'html',
      content: pageOf(sheet, filled.texts, by === 'model' ? filled.records : ctx.build.records || filled.records),
    });
    ctx.keep({ by: 'template', kind: 'html', plain: true, wrong: [], ...(by === 'model' ? { fallback: true } : {}) });
  },

  /** The page a recipe made, as it is now. */
  pageMade(id) {
    const b = this._row(id).report.build;
    const art = b?.artifact_id && this.store.getArtifact(b.artifact_id);
    if (!art) throw fail(tr('Cette étude n’a pas de page à montrer, ou elle a été supprimée.', 'This study has no page to show, or it was deleted.'), 404);
    return { title: art.title, kind: art.type, content: art.versions.at(-1).content, version: b.version };
  },

  /** A screen says that it is there, or what it saw. */
  onScreen(id, { version, started, report }) {
    const s = this._row(id);
    const b = s.report.build;
    if (!b?.artifact_id || Number(version) !== b.version) return;
    const waiting = this.screens.get(id);
    if (started) return waiting?.there();
    const seen = cleanTrial(report);
    if (waiting) return waiting.end(seen);
    // Opened later: tried now, and corrected if need be and if money and time allow it.
    if (b.trial?.state !== 'late' || this.running.has(id)) return;
    this._tried(id, seen, b.trial.n);
    if (s.status !== 'done' || !this._toFix(id) || (s.cap_usd > 0 && s.spent_usd >= s.cap_usd)) return;
    this._mend(id);
    this._set(id, {
      status: 'paused',
      finished_at: '',
      max_minutes: s.max_minutes && Math.max(s.max_minutes, Math.ceil(s.elapsed_ms / 60_000) + 15),
      report_json: JSON.stringify({ ...this._row(id).report, from: { ms: s.elapsed_ms, usd: s.spent_usd } }),
    });
    this.start(id, tr('La page vient d’être essayée : elle est corrigée.', 'The page was just tried: it is being corrected.'));
  },

  // --- An application that was made ---

  /** What the user does with it: open it, stop it, see its folder, or change its sheet for a new version. */
  async application(id, { do: what, sheet, network, said: which, text: wish } = {}) {
    const s = this._row(id);
    const { app, sheet: now } = s.report.build || {};
    if (['mend', 'meant', 'ask'].includes(what) && now?.form === 'application') return this._regard(id, what, { sheet, which, wish: text(wish, 600) });
    if (!this.apps || !app?.name) throw fail(tr('Cette étude n’a pas d’application.', 'This study has no application.'), 404);
    if (what === 'stop') return this.apps.stop(id);
    if (what === 'folder') return this.apps.show(app.name);
    if (this.running.has(id) || this.running.has(this._leader(id)))
      throw fail(tr('L’application est en train d’être construite : attendez la fin.', 'The application is being made: wait until it is done.'), 409);
    if (what === 'open') {
      if (!app.built) throw fail(tr('Ses écrans ne sont pas construits : rien à ouvrir encore.', 'Its screens are not built: nothing to open yet.'), 409);
      return this.apps.open(id, { name: app.name, title: now.name });
    }
    if (what !== 'change') throw fail(tr('Demande inconnue.', 'Unknown request.'));
    if (!['done', 'stopped'].includes(s.status)) throw fail(tr('Cette étude n’est pas terminée.', 'This study is not finished.'), 409);
    const agreed = this._agreeOn(id, sheet, { network });
    this._holdApp(id, s);
    this._remakeSteps(id, ['build']);
    if (!agreed) return this.start(id, REREAD());
    return this.start(id, tr('Fiche changée : une nouvelle version se construit. Vos données sont gardées.', 'Sheet changed: a new version is being made. Your data are kept.'));
  },

  /** The version in use, kept as it is until the next one is proved. */
  _holdApp(id, s) {
    const { app, sheet, guard } = s.report.build;
    if (app?.done && !guard) this._keep(id, { guard: { sheet, app } });
  },
  /** These steps are done again, with the time and the budget they need. */
  _remakeSteps(id, kinds) {
    const s = this._row(id);
    this._steps(id, (all) => all.map((x) => (kinds.includes(x.kind) ? { ...x, state: 'waiting', tries: 0, error: '' } : x)));
    this._set(id, {
      status: 'paused',
      finished_at: '',
      max_minutes: s.max_minutes && Math.max(s.max_minutes, Math.ceil(s.elapsed_ms / 60_000) + 60),
      report_json: JSON.stringify({ ...this._row(id).report, from: { ms: s.elapsed_ms, usd: s.spent_usd } }),
    });
  },

  /** What the person says of a case that does not go as it must (`mend`, `meant`), or the change they ask for (`ask`). Nothing is corrected without it. */
  _regard(id, what, { sheet, which, wish }) {
    const s = this._row(id);
    const waiting = s.awaiting === 'sheet';
    if (this.running.has(id) || this.running.has(this._leader(id)))
      throw fail(tr('L’application est en train d’être construite : attendez la fin.', 'The application is being made: wait until it is done.'), 409);
    if (!waiting && !['done', 'stopped'].includes(s.status)) throw fail(tr('Cette étude n’est pas terminée.', 'This study is not finished.'), 409);
    const { clean, text: words } = this._sheets(s);
    const last = this.sources(id).at(-1)?.n || 0;
    const { app, sheet: kept } = s.report.build;
    // On the sheet that waits, what the person has just changed counts too.
    const now = waiting && sheet && typeof sheet === 'object' ? clean({ ...kept, ...sheet }, s.question, last, kept) : kept;
    const c = now.real?.find((x) => x.said === which);
    if (what !== 'ask' && !c) throw fail(tr('Ce cas n’est plus sur la fiche.', 'This case is no longer on the sheet.'), 404);
    if (what === 'ask' && wish.length < 4) throw fail(tr('Dites en une phrase ce que vous voulez changer.', 'Say in one sentence what you want to change.'));
    if (what === 'meant') {
      const next = { ...now, real: now.real.map((x) => (x === c ? { ...x, meant: true } : x)) };
      const missing = app?.done ? missingOf(app, next) : null;
      this._keep(id, { sheet: next, ...(missing ? { app: { ...app, missing, mark: markOfSheet(next) } } : {}) });
      this._section(id, 'sheet', { state: 'done', body: words(next, { validated: !waiting }), assembled: true });
      this._event(id, 'status', { author: 'user', body: tr(`C’est voulu : ${c.said}`, `It is meant: ${c.said}`) });
      if (missing && !missing.length) this._steps(id, (all) => all.map((x) => (x.kind === 'build' && x.state === 'failed' ? { ...x, state: 'done', error: '' } : x)));
      if (missing) this._codeParts(id);
      return undefined;
    }
    const wide = what === 'ask' || c.cannot;
    // What no field can say needs a new field: it is a change like another, shown again before it is built.
    const want = what === 'ask' ? { text: wish } : c.cannot ? { text: `${c.said}${tr(' : à refuser. Il manque : ', ': to be refused. Missing: ')}${c.cannot}` } : { said: c.said };
    const said = what === 'ask' ? tr(`Changement demandé : ${wish}`, `Change asked for: ${wish}`) : tr(`À corriger : ${c.said}`, `To be corrected: ${c.said}`);
    if (!waiting) this._holdApp(id, s);
    if (waiting || wide) {
      this._keep(id, { sheet: now, want, validated: false, changed: [], note: '' });
      if (waiting) {
        this._steps(id, (all) => all.map((x) => (x.kind === 'sheet' ? { ...x, state: 'waiting', tries: 0, error: '' } : x)));
        return this._sheetAgreed(id, said);
      }
      this._remakeSteps(id, ['sheet', 'build']);
      return this.start(id, said);
    }
    this._keep(id, { want });
    this._remakeSteps(id, ['build']);
    return this.start(id, said);
  },

  /** What a recipe always says of its limits. */
  _recipeLimit(s) {
    return said(this._recipe(s)?.limits);
  },
};
