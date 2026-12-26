// The search of a study: OpenLab searches and opens the pages itself, then a member says what they hold.
import { getServerLang, tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';
import { missedSteps, stepsAsk } from './card.mjs';
import { bestState, iso, LEVELS, noteAsk, short, unsourced, WRITES } from './common.mjs';
import { answered, asksIn, coverageOf, documentGaps, gapText, passagesText, plainAsks, searchesFor, stopOf } from './cover.mjs';
import { kindOf, rank, roomFor, wordsOf } from './rank.mjs';
import { firstPass } from './review.mjs';
import { missionsOf } from './route.mjs';
import { BASE } from './roles.mjs';
import { citations, mapSentences } from './text.mjs';

/** « [S1] », « [S2, S3] », « (S4) »: numbers of the file, which mean nothing outside of it. */
const uncited = (q) =>
  q.replace(/\[\s*(?:S\s*)?\d+(?:\s*[,;–-]\s*(?:S\s*)?\d+)*\s*\]|\(\s*S\d+(?:\s*[,;]\s*S\d+)*\s*\)/gi, ' ').replace(/\s+([.,;:?!])/g, '$1');
/** What each base gives for one question: a small model reads few sources. */
const EACH = { quick: 2, balanced: 2, deep: 3 };

/** Past this part of a limit the user chose, no more round: checking and writing need the rest. */
const ROUNDS_UNTIL = 0.5;
/** The most searches of one more round, and how many go at once with a model online. */
const MORE = 6;
const LANES = 3;

/** In their order, `lanes` at a time. */
async function each(list, lanes, work) {
  const out = [];
  for (let i = 0; i < list.length; i += lanes) out.push(...(await Promise.all(list.slice(i, i + lanes).map(work))));
  return out;
}

/** A model believes it is still the year it was trained: “population of Lille” became “population of Lille in 2024” in 2026. */
const dated = (now = new Date()) =>
  tr(
    `Nous sommes en ${now.getFullYear()} : n’ajoute aucune année que le sujet ne donne pas.`,
    `It is ${now.getFullYear()}: add no year that the subject does not give.`
  );

/** Methods of Research (research.mjs). */
export const search = {
  /**
   * Searches run by OpenLab. The model only suggests the words.
   * @param {object} [o]
   * @param {string[]} [o.queries]  already chosen: no model is asked. They are given back in `o.done`
   * @param {string[]} [o.prefer]  the bases to ask first
   * @param {number[]} [o.retry]  sources found before and not read yet, that can be opened now
   * @param {number} [o.pages]  how many pages to open, whatever was read before
   * @param {boolean} [o.guard]  the request comes from a model that read the file: see `_public`
   * Given back too: `o.found`, the numbers of what was found, and `o.error`, why the web gave nothing.
   */
  async _find(id, member, subject, count, signal, topic = '', o = {}) {
    const s = this._row(id);
    const found = [];
    if (s.use.project && s.project_id)
      for (const h of await this.rag.queryProject(s.project_id, subject.slice(0, 1000), 4))
        found.push(this._source(id, { kind: 'document', title: h.filename, content: h.content }, member.key));
    // What was read before and speaks of the question, before going to the web.
    const reused = await this._fromLibrary(id, subject, member.key);
    found.push(...reused);
    const spared = reused.filter((x) => x.kind === 'web').length;
    const out = this._mayLook(member);
    const bases = this.bases.choose({
      question: `${subject}\n${s.question}`,
      prefer: [...(member.sources || []), ...(o.prefer || [])],
      among: (out && s.use.bases) || [],
      web: s.use.web && out,
    });
    const several = bases.some((b) => b !== 'web');
    let ahead = false;
    if (bases.length) {
      let queries = o.queries || [];
      if (!o.queries && member.key !== 'openlab')
        try {
          const out = await this._ask(
            id,
            member,
            tr(
              `Écris ${count} recherches web courtes (3 à 7 mots chacune) pour : ${subject}\n${dated()}\nUne par ligne, rien d’autre.`,
              `Write ${count} short web searches (3 to 7 words each) for: ${subject}\n${dated()}\nOne per line, nothing else.`
            ),
            signal,
            { sources: false, notes: false, figures: false, judge: true, light: true, maxTokens: WRITES.queries }
          );
          queries = out
            .split('\n')
            .map((l) => l.replace(/^[\s\-*•\d.)"«]+|["»*\s]+$/g, '').trim())
            .filter((l) => l.length > 5 && !l.endsWith(':') && l.length < 120 && !l.startsWith('@'));
        } catch (err) {
          if (signal.aborted) throw err;
        }
      const done = new Set(
        this.events(id)
          .filter((e) => e.kind === 'search')
          .flatMap((e) => e.data.queries || [])
      );
      const fresh = (list) => [...new Set(list.map((q) => uncited(q).replace(/\s+/g, ' ').trim().slice(0, 200)))].filter((q) => !done.has(q.toLowerCase()));
      // “Definitions and scope”, searched alone, finds a dictionary: the subject goes with it.
      const about = new Set(wordsOf(topic));
      const main = topic
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => wordsOf(w).length)
        .slice(0, 5)
        .join(' ');
      if (main) queries = queries.map((q) => (wordsOf(q).some((w) => about.has(w)) ? q : `${q} ${main}`));
      // The same searches again would teach nothing: what was asked is searched as it is.
      queries = fresh(queries).slice(0, count);
      // In one more round, nothing new to ask is nothing to search.
      if (!queries.length && !o.queries?.length) queries = fresh([subject]);
      // Asked by somebody who read the documents of the user: nothing of them leaves with it (private.mjs).
      if (o.guard || member.agent_id) queries = this._public(id, queries, member.key);
      const errors = [];
      let results = 0;
      o.done = queries;
      // The reference sites of a specialist before the rest of the web (trades.mjs).
      const led = o.queries ? { results: [], bases: [] } : await this._firstSources(id, member, queries, signal);
      ahead = led.results.length > 0;
      const general = bases.filter((b) => !led.bases.includes(b));
      const local = member.key !== 'openlab' && this.isLocal(this._model(s, member));
      const most = local ? 1 : EACH[s.level];
      // Each base goes at its own pace: one that is slow or down holds back none of the others.
      const asked = await Promise.all(
        general.map(async (base) => {
          const all = [];
          const states = [];
          let error = '';
          const mine = base === 'web' ? queries : queries.slice(0, s.level === 'quick' ? 1 : 2);
          await each(mine, local || base !== 'web' ? 1 : LANES, async (q) => {
            signal.throwIfAborted();
            const r = await this.bases.search(base, q, { signal, limit: base === 'web' ? 5 : most, about: s.question, web: this._webOf(id) });
            if (r.costUsd) this.sql.prepare('UPDATE research SET spent_usd = spent_usd + ? WHERE id = ?').run(r.costUsd, id);
            return { q, r };
          }).then((done) => {
            for (const { q, r } of done) {
              all.push(...r.results.map((x, i) => ({ ...x, rank: i, for: q })));
              error ||= r.error;
              states.push(r.state);
            }
          });
          return { base, all, error, state: bestState(states) };
        })
      );
      // The best of each base last: that is what a member with little room is given to read.
      const got = asked.flatMap((a) => a.all);
      if (several) got.sort((a, b) => b.rank - a.rank);
      for (const { snippet, content, ...x } of [...led.results, ...got]) {
        const clean = (t) => redactText(t, this.secrets());
        found.push({
          ...this._source(id, { ...x, kind: x.url ? 'web' : 'document', snippet: clean(snippet), content: clean(content) }, member.key),
          ...x,
          has: Boolean(content),
          snippet: snippet || content || '',
          prior: Math.max(0, 1 - x.rank / 5) + (x.first ? 1 : 0),
        });
      }
      results = got.length;
      errors.push(...asked.filter((a) => a.base === 'web' && a.error).map((a) => a.error));
      o.error = errors[0] || '';
      // Nothing left: these words were not searched, and may be later.
      const state = bestState([...asked.map((a) => a.state), ...(led.state ? [led.state] : [])]);
      if (state === 'unsent') o.done = [];
      if (queries.length)
        this._event(id, 'search', {
          author: member.key,
          body: queries.join('\n'),
          data: {
            state,
            queries: state === 'unsent' ? [] : queries.map((q) => q.toLowerCase()),
            results,
            error: errors[0] || '',
            // Where the question went, and what each one answered.
            ...(several ? { bases: asked.map((a) => ({ id: a.base, name: this.bases.nameOf(a.base), results: a.all.length, error: a.error, state: a.state })) } : {}),
          },
        });
    }
    const fresh = found.filter((f) => f.isNew);
    if (o.retry?.length)
      for (const x of this.sources(id, { withText: true }))
        if (o.retry.includes(x.n) && !x.content && !fresh.some((f) => f.n === x.n)) fresh.push({ ...x, again: true });
    // Which ones to open: the code says it, from their words, their date and their kind. The search engine had its say too.
    const asked = [subject, ...new Set(fresh.map((f) => f.for).filter(Boolean))].join(' ');
    const budget =
      LEVELS[s.level].pages -
      this.sql.prepare("SELECT COUNT(*) AS n FROM research_sources WHERE study_id = ? AND kind = 'web' AND content != '' AND extent IN ('', 'read')").get(id).n;
    // First the pages of which nothing is known but an extract, then the whole text of what a base only summed up.
    const order = (f) => (f.has ? 2 : (f.base || 'web') === 'web' ? 0 : 1);
    // Found by several searches at once: it speaks of the whole subject.
    const hits = (f) => found.filter((x) => x.n === f.n).length || 1;
    const open = rank(
      fresh.filter((f) => f.url && !f.full && (!f.has || f.read)).map((f) => ({ ...f, prior: (f.prior || 0) + Math.min(3, hits(f) - 1) * 0.5 })),
      asked
    ).sort((a, b) => order(a) - order(b));
    // A page taken from the library is one less to open.
    const size = o.pages
      ? Math.max(1, o.pages - spared)
      : Math.max(
          member.key === 'researcher' || member.key === 'openlab' ? Math.max(1, 2 - spared) : Math.max(0, 1 - spared),
          Math.min(budget, count + 1 + (ahead ? 1 : 0) - spared)
        );
    if (o.queries) {
      // The best ones of all, then the best one of each search: one question does not take all the room.
      const best = new Set(open.slice(0, Math.ceil(size / 2)));
      const served = new Set([...best].map((f) => f.for));
      const place = (f) => (best.has(f) ? 0 : served.has(f.for) ? 2 : (served.add(f.for), 1));
      const places = new Map(open.map((f) => [f, place(f)]));
      open.sort((a, b) => order(a) - order(b) || places.get(a) - places.get(b));
    }
    o.opened = [];
    // A page that cannot be read leaves its place to the next one, once.
    for (let left = size, wave = 0; left > 0 && wave < 2 && o.opened.length < open.length; wave++) {
      const pages = open.slice(o.opened.length, o.opened.length + left);
      o.opened.push(...pages.map((f) => f.n));
      const read = await Promise.allSettled(pages.map(async (f) => ({ n: f.n, had: f.has, ...(await this.read(f.read || f.url, { signal })) })));
      signal.throwIfAborted();
      for (const [i, r] of read.entries())
        if (r.status === 'fulfilled' && r.value.text.length > (r.value.had ? 2000 : 200)) {
          this.sql
            .prepare("UPDATE research_sources SET content = ?, extent = 'read', read_at = ? WHERE study_id = ? AND n = ?")
            .run(redactText(r.value.text, this.secrets()).slice(0, roomFor(pages[i].url)), iso(), id, r.value.n);
          left--;
        } else if (!pages[i].has && kindOf(pages[i].url) === 'official') {
          // Said at the head of the report, as long as nothing else gave its text (write.mjs).
          const { report } = this._row(id);
          this._set(id, { report_json: JSON.stringify({ ...report, unread: [...new Set([...(report.unread || []), pages[i].n])] }) });
        }
    }
    o.found = [...new Set(found.map((f) => f.n))];
    const added = fresh.filter((f) => !f.again);
    if (added.length) this._event(id, 'source', { author: member.key, body: '', data: { sources: added.map((f) => f.n) } });
    return found.length;
  },

  /** The questions of a study and what answers them. null: a study made before there were any. */
  _coverage(id) {
    return this._row(id).report.coverage || null;
  },
  /** The table once more, by the code, from the sources there are now. `change`: what to write in it before. */
  _covers(id, change = (c) => c) {
    const before = this._coverage(id);
    const c = change(before || { asks: [], rounds: {}, opened: [] });
    if (!c.asks.length) return c;
    const s = this._row(id);
    const sources = this.sources(id, { withText: true });
    const own = !this._searches(s);
    const file = { sources, known: new Set(), own: new Set(), lang: getServerLang() };
    const told = [];
    if (c.asks.some((a) => !a.part))
      for (const e of this.events(id).filter((e) => ['note', 'answer'].includes(e.kind) && e.data.sources?.length))
        mapSentences(e.body, (raw) => {
          const seen = citations(raw).length ? firstPass(raw, file) : null;
          if (seen?.verdict === 'found' && seen.read.length) told.push({ text: seen.text, read: seen.read });
          return raw;
        });
    // The questions of one part are told apart from each other, not from those of another part.
    for (const part of new Set(c.asks.map((a) => a.part || ''))) {
      const mine = c.asks.filter((a) => (a.part || '') === part);
      coverageOf(mine, sources, { own, told: part ? [] : told }).forEach((v, i) => Object.assign(mine[i], v));
    }
    const gaps = documentGaps(sources);
    this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, coverage: { ...c, gaps } }) });
    return { ...c, gaps };
  },
  /** Can it search anywhere, or does it only read what the user gave? */
  _searches: (s) => Boolean(s.use.web || s.use.bases?.length || (s.use.project && s.project_id)),

  /** The questions a subject is made of, each with its first search: one short call, the one that wrote the searches before. */
  async _split(id, who, subject, signal) {
    const s = this._row(id);
    const most = LEVELS[s.level].asks;
    const own = plainAsks(subject, most);
    if (who.key === 'openlab' || !this._searches(s)) return { asks: own, searches: [] };
    // Already proposed with the plan, and read by the code: not asked twice. The questions of the user come before.
    const planned = own.length > 1 ? [] : s.report.plan?.asks || [];
    if (planned.length > 1) return { asks: planned, searches: planned.map((a) => a.searches[0]) };
    const ask = (task) =>
      this._ask(id, who, task, signal, { sources: false, notes: false, figures: false, judge: true, light: true, maxTokens: WRITES.queries });
    try {
      // Several questions in the words of the user: those are the ones, and only the searches are missing.
      if (own.length > 1) {
        const found = searchesFor(
          await ask(
            tr(
              `Écris des recherches web courtes (3 à 7 mots chacune), comme on les tape dans un moteur : une par question. ${dated()}\nUne ligne par question, rien d’autre, ainsi :\nle numéro de la question | les mots à chercher\n\n${own.map((a, i) => `${i + 1}. ${a.q}`).join('\n')}`,
              `Write short web searches (3 to 7 words each), as one types them in an engine: one per question. ${dated()}\nOne line per question, nothing else, like this:\nthe number of the question | the words to search\n\n${own.map((a, i) => `${i + 1}. ${a.q}`).join('\n')}`
            )
          ),
          own
        );
        const asks = own.map((a) => ({
          ...a,
          searches: found
            .filter((x) => x.ask === a)
            .map((x) => uncited(x.q).trim())
            .slice(0, 1),
        }));
        return { asks, searches: asks.map((a) => a.searches[0] || a.q.replace(/\s*\?$/, '')) };
      }
      const many = most > 3 ? tr(`3 à ${most} questions`, `3 to ${most} questions`) : tr('3 questions', '3 questions');
      const { asks, searches } = asksIn(
        await ask(
          tr(
            `Découpe ce sujet en ${many} : ensemble, leurs réponses répondent au sujet, et à rien d’autre. Une seule chose par question. Reprends les mots du sujet, son lieu et son année s’il en donne une. ${dated()} Pour chaque question, des recherches web courtes (3 à 7 mots), comme on les tape dans un moteur : une seule.\nUne ligne par question, rien d’autre, ainsi :\nla question ? | les mots à chercher\n\nLe sujet : ${subject}`,
            `Split this subject into ${many}: together, their answers answer the subject, and nothing else. One thing only in each question. Use the words of the subject, its place and its year if it gives one. ${dated()} For each question, short web searches (3 to 7 words), as one types them in an engine: only one.\nOne line per question, nothing else, like this:\nthe question? | the words to search\n\nThe subject: ${subject}`
          )
        ),
        most,
        subject
      );
      return { asks: asks.length ? asks : own.map((a) => ({ ...a, searches })), searches };
    } catch (err) {
      if (signal.aborted) throw err;
      return { asks: own, searches: [] };
    }
  },

  /** Other words, and English, for the questions still open: one short call for all of them. */
  async _otherWords(id, who, open, signal) {
    if (who.key === 'openlab') return [];
    const list = open.map((a, i) => `${i + 1}. ${a.q} (${tr('déjà cherché :', 'already searched:')} ${a.searches.join(' ; ') || '—'})`).join('\n');
    try {
      const out = await this._ask(
        id,
        who,
        tr(
          `Ces questions n’ont pas encore de réponse sûre :\n${list}\n\nPour chacune, écris deux nouvelles recherches web courtes (3 à 7 mots) : une avec d’autres mots, une en anglais. ${dated()}\nUne ligne par recherche, rien d’autre, ainsi :\nle numéro de la question | la recherche`,
          `These questions have no sure answer yet:\n${list}\n\nFor each, write two new short web searches (3 to 7 words): one with other words, one in the language of the country it is about, or with other words again. ${dated()}\nOne line per search, nothing else, like this:\nthe number of the question | the search`
        ),
        signal,
        { sources: false, notes: false, figures: false, judge: true, light: true, maxTokens: WRITES.queries }
      );
      return searchesFor(out, open).map((x) => ({ ...x, q: uncited(x.q).trim() }));
    } catch (err) {
      if (signal.aborted) throw err;
      return [];
    }
  },

  /** A limit the user chose is half used: what is left is for checking and writing. */
  _hurried(id) {
    const s = this._row(id);
    const from = s.report.from || { ms: 0, usd: 0 };
    const ms = s.elapsed_ms + Date.now() - (this.running.get(id)?.since || Date.now());
    const over = (used, max) => max > 0 && used > max * ROUNDS_UNTIL;
    return over(ms - from.ms, s.max_minutes * 60_000 - from.ms) || over(s.spent_usd - from.usd, s.cap_usd - from.usd);
  },

  /**
   * Searches until each question has its answer: a round, the table made by the code, then a new round for what is still
   * open only. It stops when all is answered, after two rounds that brought nothing, or at the rounds of the level. A
   * study on pause goes on from its last round.
   * @param {object} o
   * @param {string} [o.part]  the part of a very detailed report
   * @param {object[]} [o.asks]  its questions, already known; without them, a model proposes them
   */
  async _rounds(id, who, { part = '', asks = null, subject, topic = '', count, rounds, signal }) {
    const s = this._row(id);
    const mineOf = (c) => c.asks.filter((a) => (a.part || '') === part);
    const keep = (round, find, change = (c) => c) => {
      const made = this._covers(id, (c) => {
        const next = change(c);
        return { ...next, rounds: { ...next.rounds, [part || 'all']: round }, opened: [...new Set([...(next.opened || []), ...(find.opened || [])])] };
      });
      // How many had their answer after the first round: what the others brought is known.
      if (round === 1)
        this._set(id, {
          report_json: JSON.stringify({ ...this._row(id).report, coverage: { ...made, first: (made.first || 0) + mineOf(made).filter(answered).length } }),
        });
      return this._coverage(id);
    };
    let c = this._coverage(id);
    if (!c?.rounds?.[part || 'all']) {
      const split = asks ? { asks } : await this._split(id, who, subject, signal);
      const find = split.searches ? { queries: split.searches } : {};
      await this._find(id, who, subject, Math.max(count, split.asks.length), signal, topic, find);
      const said = (a) => (a.searches?.length ? a.searches : find.done || []);
      c = keep(1, find, (c) => ({ ...c, asks: [...c.asks, ...split.asks.map((a) => ({ ...a, searches: said(a), ...(part ? { part } : {}) }))] }));
    }
    for (let idle = 0; this._searches(s);) {
      const round = c.rounds[part || 'all'];
      const stop = stopOf({ asks: mineOf(c), round, rounds, idle }) || (this._hurried(id) ? 'limit' : '');
      if (!part || stop) this._sayRound(id, mineOf(c), round, stop, part);
      if (stop) break;
      const open = mineOf(c).filter((a) => !answered(a));
      const known = this.sources(id).length;
      // In a part, first the question as it is, elsewhere if it can be: it costs no call. Nor does a search that finds nothing at all.
      const did = new Set(c.asks.flatMap((a) => a.searches).map((q) => q.toLowerCase()));
      const more = !known || (part && round === 1) ? [] : (await this._otherWords(id, who, open, signal)).filter((x) => !did.has(x.q.toLowerCase()));
      const fallback = open.filter((a) => !more.some((m) => m.ask === a)).map((ask) => ({ ask, q: ask.q.replace(/\s*\?+$/, '') }));
      // One for each question first, then their second one.
      const turn = (x) => more.filter((m) => m.ask === x.ask).indexOf(x);
      const next = [...more, ...fallback].sort((a, b) => turn(a) - turn(b)).slice(0, MORE);
      const before = JSON.stringify(mineOf(c).map((a) => [a.state, a.cites]));
      const searched = new Set(this.events(id).flatMap((e) => (e.data.bases || []).filter((b) => b.state !== 'unsent').map((b) => b.id)));
      const find = {
        queries: next.map((x) => x.q),
        prefer: (s.use.bases || []).filter((b) => !searched.has(b)),
        retry: this.sources(id)
          .filter((x) => x.url && !x.was_read && !(c.opened || []).includes(x.n))
          .map((x) => x.n),
        pages: Math.min(MORE, open.length * 2),
      };
      await this._find(id, who, open.map((a) => a.q).join(' '), next.length, signal, topic, find);
      const ran = (a) => next.filter((x) => x.ask.q === a.q).flatMap((x) => (find.done || []).find((d) => d.startsWith(x.q.slice(0, 60))) || []);
      c = keep(round + 1, find, (now) => ({
        ...now,
        asks: now.asks.map((a) => ((a.part || '') === part && !answered(a) ? { ...a, searches: [...a.searches, ...ran(a)] } : a)),
      }));
      idle = this.sources(id).length === known && JSON.stringify(mineOf(c).map((a) => [a.state, a.cites])) === before ? idle + 1 : 0;
    }
    return c;
  },

  _sayRound(id, asks, round, stop, part) {
    const open = asks.filter((a) => !answered(a));
    const title = part && this._row(id).report.sections?.find((x) => x.key === part)?.title;
    const why = {
      idle: tr('Deux tours n’ont rien apporté de nouveau : OpenLab s’arrête là.', 'Two rounds brought nothing new: OpenLab stops there.'),
      rounds: tr('OpenLab a fait tous les tours de ce niveau.', 'OpenLab did all the rounds of this level.'),
      limit: tr('La limite que vous avez choisie est à moitié utilisée : pas d’autre tour.', 'Half of the limit you chose is used: no other round.'),
    }[stop];
    this._event(id, 'status', {
      author: 'orchestrator',
      body: [
        `${title ? `« ${title} ». ` : ''}${tr(`Tour de recherche ${round} : ${asks.length - open.length} question(s) sur ${asks.length} ont leur réponse.`, `Search round ${round}: ${asks.length - open.length} question(s) out of ${asks.length} have their answer.`)}`,
        open.length > 0 && why,
        open.length > 0 &&
          !stop &&
          tr(`OpenLab cherche encore : ${open.map((a) => a.q).join(' ')}`, `OpenLab searches again: ${open.map((a) => a.q).join(' ')}`),
      ]
        .filter(Boolean)
        .join(' '),
    });
  },

  async _search(id, step, signal) {
    if (step.part) return this._partSearch(id, step, signal);
    const s = this._row(id);
    const who = this._memberOf(id, step);
    const c = await this._rounds(id, who, { subject: step.ask || s.question, count: LEVELS[s.level].queries, rounds: LEVELS[s.level].rounds, signal });
    if (who.key === 'openlab') return;
    const none = !this.sources(id).length;
    const body = await this._ask(
      id,
      who,
      [
        step.ask,
        none
          ? tr(
              'Aucune source n’a été trouvée. Dis-le, et dis ce qu’il faudrait chercher. N’affirme aucun chiffre.',
              'No source was found. Say so, and say what should be searched. State no figure.'
            )
          : tr(
              'Réponds aux questions numérotées ci-dessus, une par une, en une à trois phrases chacune, avec les chiffres et leurs numéros de source. Sers-toi d’abord des passages donnés sous chaque question. Ajoute en un ou deux points ce qui compte d’autre pour le sujet. Termine par ce que tu n’as pas trouvé.',
              'Answer the numbered questions above, one by one, in one to three sentences each, with the figures and their source numbers. Use first the passages given under each question. Add in one or two points what else matters for the subject. End with what you did not find.'
            ),
        ...(c.gaps || []).map((g) => `${tr('À signaler.', 'To be reported.')} ${gapText(g)}`),
      ]
        .filter(Boolean)
        .join('\n\n'),
      signal,
      { about: step.ask || '', passages: none ? null : (size) => passagesText(c.asks, size), light: !who.model, maxTokens: WRITES.note }
    );
    this._note(id, who, body, 'note', { canAsk: false });
  },

  /** An application is asked for: its agents give examples, that the code can play. */
  _makesApp(s) {
    return s.use.recipe?.id === 'application-complete' || Boolean(s.use.ticked?.includes('application-complete'));
  },

  /** The mission of this agent, by the code. Shown in the thread once. '' for a study without questions of its own. */
  _mission(id, who) {
    const s = this._row(id);
    const asks = (s.report.coverage?.asks || []).map((a) => ({ q: a.q, open: !answered(a) }));
    const ask = missionsOf(asks, s.team.filter((m) => !BASE.includes(m.key) && !m.duty))[who.key] || '';
    if (ask) this._event(id, 'instruction', { author: 'orchestrator', target: who.key, body: ask });
    return ask;
  },

  /** An opinion for the others before they start: it writes nothing of the result, and searches nothing. */
  async _advise(id, who, signal) {
    const body = await this._ask(
      id,
      who,
      tr(
        'Donne ton avis avant que l’équipe commence. Trois points au plus, une ligne chacun : ce qu’il faut vérifier, un piège, une hypothèse à écarter. Ce sont des conseils, pas des faits : n’affirme aucun chiffre et ne réponds pas à la question.',
        'Give your opinion before the team starts. Three points at most, one line each: what has to be checked, a trap, a hypothesis to drop. These are pieces of advice, not facts: state no figure and do not answer the question.'
      ),
      signal,
      { sources: false, keep: true, maxTokens: WRITES.note }
    );
    this._note(id, who, body, 'note', { canAsk: false });
  },

  async _work(id, step, signal) {
    const s = this._row(id);
    const who = this._memberOf(id, step);
    if (who.duty === 'advise') return this._advise(id, who, signal);
    // Without a lead chosen by the user, the code gives the missions: the questions of the study, shared (route.mjs).
    if (!step.ask && !BASE.includes(who.key)) step = { ...step, ask: this._mission(id, who) };
    // What it finds can answer a question too.
      await this._find(id, who, `${who.name} : ${step.ask || s.question}`, LEVELS[s.level].expertQueries, signal).then(() => this._covers(id));
    await this._bring(id, who, `${step.ask || ''} ${s.question}`, signal);
    const others = s.team.filter((m) => !['writer', 'checker', who.key].includes(m.key));
    const ask =
      others[0] &&
      tr(
        `Si une information précise te manque, demande-la à la bonne personne sur une ligne à part : @${others[0].name} : ta demande.`,
        `If a precise piece of information is missing, ask the right person on a separate line: @${others[0].name}: your request.`
      );
    const files = tr(
      'Si un tableau de données ou un script aide vraiment, écris-le dans un bloc ```csv fichier=nom.csv.',
      'If a data table or a script really helps, write it in a ```csv file=name.csv block.'
    );
    const seek = await this._seeker(id, who, signal);
    // An agent of the user with blocks plays them; a recipe from a file gives nobody a tool, hence no blocks either.
    const mine = who.agent_id && !s.use.recipe?.shared ? this.agents.raw(who.agent_id) : null;
    const speak = (task, o) => (mine?.flow.length ? this._play(id, who, mine, task, signal, o) : this._ask(id, who, task, signal, o));
    const body = await speak(
      [
        step.ask,
        who.method?.length && stepsAsk(),
        noteAsk(this._makesApp(s)),
        ask,
        this._row(id).steps.some((x) => x.kind === 'calc')
          ? tr(
              'Ne calcule pas de tête et n’écris pas de tableau de résultats : un programme fera les calculs juste après. Donne la méthode, les données et leur source.',
              'Do not compute in your head and write no table of results: a program will do the calculations right after. Give the method, the data and their source.'
            )
          : ['finance', 'technology', 'developer', 'statistician', 'buyer', 'custom', 'agent', 'analyst'].includes(who.role) && files,
      ]
        .filter(Boolean)
        .join('\n'),
      { box: true, keep: true, shared: true, seek, about: BASE.includes(who.key) ? step.ask || '' : `${who.name} ${who.does} ${step.ask || ''}` }
    );
    // What it found by itself can answer a question too.
    if (seek) this._covers(id);
    this._note(id, who, body);
    const bare = unsourced(body);
    if (bare.length)
      this._event(id, 'status', {
        author: who.key,
        body: tr(
          `${who.name} : ${bare.length} fait(s) sans source dans sa note, à prendre avec prudence. ${bare.map((x) => `« ${short(x, 120)} »`).join(' ')}`,
          `${who.name}: ${bare.length} fact(s) without a source in its note, to be taken with care. ${bare.map((x) => `“${short(x, 120)}”`).join(' ')}`
        ),
      });
    const missed = who.method?.length ? missedSteps(who.method, body) : [];
    if (missed.length)
      this._event(id, 'status', {
        author: who.key,
        body: tr(
          `${who.name} n’a pas traité toute sa méthode. Il manque : ${missed.join(' ; ')}.`,
          `${who.name} did not cover all of its method. Missing: ${missed.join('; ')}.`
        ),
      });
  },
};
