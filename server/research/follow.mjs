// Following a subject: a scheduled task wakes a finished study. The code alone looks first: the searches of the study are
// made again without a model, and the pages it read are read again. What matters in a page is the sentences that speak of
// the subject, without their dates: an advertisement or a date line that moves is not a change. Nothing new: no call to a
// model. Something new: only the parts that stand on what changed are written again, and « What changed » comes first.
import { getServerLang, tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';
import { speaksOfIt } from './library.mjs';
import { piecesOf } from './cards.mjs';
import { dateOf, roomFor, wordsOf } from './rank.mjs';
import { citations, figures } from './text.mjs';
import { addressKey } from './sources/index.mjs';
import { fail } from './common.mjs';

const MOST_QUERIES = 8;
const MOST_PAGES = 30;
const MOST_NEW = 5;
/** How many sentences of one source are said before and after. */
const MOST_SAID = 4;

const MONTHS =
  'janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december';
const DATES = new RegExp(
  `\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}[/.]\\d{1,2}[/.]\\d{2,4}\\b|\\b(?:\\d{1,2}(?:er)?\\s+)?(?:${MONTHS})\\.?(?:\\s+\\d{1,2}\\b,?)?\\s+\\d{4}\\b|\\b\\d{1,2}\\s?(?:h|:)\\s?\\d{2}\\b`,
  'giu'
);

/** The sentences of a page that say something of the subject, each one under the form in which two readings are compared. */
export function mattersIn(text, subject) {
  const terms = new Set(wordsOf(subject));
  const out = new Map();
  for (const line of String(text).split(/(?<=[.!?…])\s+|\n+/)) {
    for (const { text: said } of piecesOf(line)) {
      const bare = said.replace(DATES, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (bare.length < 25) continue;
      const hits = new Set(wordsOf(bare).filter((w) => terms.has(w))).size;
      if (hits && (hits > 1 || figures(bare).length)) out.set(bare, said.replace(/\s+/g, ' ').trim());
    }
  }
  return out;
}

/** What left a page and what came to it, among what matters. null: nothing did. */
export function difference(before, after, subject) {
  const was = mattersIn(before, subject);
  const is = mattersIn(after, subject);
  const gone = [...was].filter(([k]) => !is.has(k)).map(([, v]) => v);
  const came = [...is].filter(([k]) => !was.has(k)).map(([, v]) => v);
  return gone.length || came.length ? { gone, came } : null;
}

/** A sentence of a page is data: none of its marks does anything in the report. */
const quoted = (s) => `« ${s.replace(/[[\]<>`*_#|]/g, ' ').replace(/https?:\/\/\S+/g, '…').replace(/\s+/g, ' ').trim().slice(0, 240)} »`;

const day = () => new Date().toLocaleDateString(getServerLang() === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** « What changed », written by the code. */
function said(diffs, added) {
  const lines = diffs.map((d) =>
    [
      `- [S${d.n}] ${quoted(d.title)}`,
      d.gone.length && `  - ${tr('Disait :', 'Said:')} ${d.gone.slice(0, MOST_SAID).map(quoted).join(' ')}`,
      d.came.length && `  - ${tr('Dit maintenant :', 'Now says:')} ${d.came.slice(0, MOST_SAID).map(quoted).join(' ')}`,
    ]
      .filter(Boolean)
      .join('\n')
  );
  lines.push(...added.map((x) => `- ${tr('Nouvelle source', 'New source')} [S${x.n}] ${quoted(x.title)}`));
  return `${tr(`Vu le ${day()}.`, `Seen on ${day()}.`)}\n\n${lines.join('\n')}`;
}

/** Why this study cannot be followed, or ''. */
export function cannotFollow(s) {
  if (s.from_id || s.use.recipe || s.use.quiet) return tr('Seul un rapport d’étude se suit, pas un résultat fait à partir d’elle.', 'Only the report of a study can be followed, not a result made from it.');
  if (!(s.use.web || s.use.bases?.length)) return tr('Cette étude ne lit que les documents donnés : il n’y a rien à surveiller.', 'This study only reads the documents given: there is nothing to watch.');
  if (!['done', 'stopped'].includes(s.status)) return tr('Finissez d’abord l’étude.', 'Finish the study first.');
  return '';
}

/** Methods of Research (research.mjs). */
export const follow = {
  /**
   * One wake of a followed study.
   * @param {object} o
   * @param {AbortSignal} [o.signal]
   * @param {number} [o.minutes]  the time the user chose, 0 for none
   * @param {number} [o.maxCostUsd]  the money the user chose, 0 for none
   * @returns {Promise<{text:string, nothingNew:boolean, costUsd:number}>}
   */
  async followStudy(id, { signal = new AbortController().signal, minutes = 0, maxCostUsd = 0 } = {}) {
    if (!this.sql.prepare('SELECT 1 FROM research WHERE id = ?').get(id))
      throw new Error(tr('L’étude suivie n’existe plus.', 'The followed study no longer exists.'));
    const s = this._row(id);
    const nothing = (text) => ({ text, nothingNew: true, costUsd: 0 });
    if (this.running.has(id) || this.updating.has(id)) return nothing(tr('L’étude est au travail : elle sera revue la prochaine fois.', 'The study is at work: it will be looked at next time.'));
    const why = cannotFollow(s);
    if (why) throw new Error(why);
    const controller = new AbortController();
    const spent = s.spent_usd;
    const limit = minutes > 0 ? AbortSignal.timeout(minutes * 60_000) : null;
    const whole = AbortSignal.any([signal, controller.signal, ...(limit ? [limit] : [])]);
    let finish;
    controller.done = new Promise((r) => (finish = r));
    this.updating.set(id, controller);
    const cost = () => Math.max(0, this._row(id).spent_usd - spent);
    try {
      const seen = await this._look(id, whole);
      if (seen.blocked) return nothing(this._followSays(id, tr(`Impossible de vérifier : ${seen.blocked}`, `It could not be checked: ${seen.blocked}`)));
      const { report } = this._row(id);
      const before = report.follow || {};
      // What was opened once is not opened again, and the next look starts from today.
      const follow = { ...before, at: new Date().toISOString(), seen: [...(before.seen || []), ...seen.looked].slice(-300) };
      this._set(id, { report_json: JSON.stringify({ ...report, follow }) });
      if (!seen.diffs.length && !seen.added.length && !before.pending) {
        const aside = seen.old ? tr(`, ${seen.old} résultat(s) sans date récente laissé(s) de côté`, `, ${seen.old} result(s) with no recent date left aside`) : '';
        const out = tr(
          `Suivi : rien de nouveau (${seen.searches} recherche(s), ${seen.pages} page(s) relue(s)${aside}).`,
          `Followed: nothing new (${seen.searches} search(es), ${seen.pages} page(s) read again${aside}).`
        );
        return nothing(this._followSays(id, out));
      }
      if (seen.diffs.length || seen.added.length) this._followFound(id, seen);
      return await this._followRewrite(id, { signal: whole, stop: signal, maxCostUsd, cost });
    } catch (err) {
      // Its own time is over while only looking: said, and nothing is lost.
      if (limit?.aborted && !signal.aborted) return nothing(this._followSays(id, tr('Temps choisi atteint avant la fin de la vérification.', 'Chosen time reached before the check was over.')));
      err.partial = { costUsd: cost() };
      throw err;
    } finally {
      this.updating.delete(id);
      finish();
      this.afterUsage();
      this.onChange(id);
    }
  },

  /** Refuses to follow what cannot be, before the task is saved. */
  followable(id) {
    const why = cannotFollow(this._row(id));
    if (why) throw fail(why);
  },

  _followSays(id, body) {
    this._event(id, 'status', { author: 'orchestrator', body });
    return body;
  },

  /** By the code alone: the searches of the study once more, and its pages once more. */
  async _look(id, signal) {
    const s = this._row(id);
    const subject = `${s.question}\n${s.title}`;
    const queries = [
      ...new Set(
        this.events(id)
          .filter((e) => e.kind === 'search')
          .flatMap((e) => e.body.split('\n'))
          .filter(Boolean)
      ),
    ].slice(0, MOST_QUERIES);
    if (!queries.length) queries.push(s.question.slice(0, 200));
    const sources = this.sources(id, { withText: true });
    const known = new Set([...sources.map((x) => x.url && (addressKey(x.url) || x.url)), ...(s.report.follow?.seen || [])]);
    const found = [];
    let searches = 0;
    let error = '';
    for (const base of this.bases.choose({ question: s.question, prefer: [], among: s.use.bases || [], web: s.use.web }))
      for (const q of base === 'web' ? queries : queries.slice(0, 2)) {
        signal.throwIfAborted();
        const r = await this.bases.search(base, q, { signal, limit: base === 'web' ? 5 : 3, about: s.question, web: (words, o) => this.search(words, { ...o, instead: s.use.engine?.use || null }) });
        if (r.costUsd) this.sql.prepare('UPDATE research SET spent_usd = spent_usd + ? WHERE id = ?').run(r.costUsd, id);
        searches++;
        error ||= r.error;
        for (const x of r.results) {
          const key = x.url && (addressKey(x.url) || x.url);
          if (!key || known.has(key)) continue;
          known.add(key);
          found.push({ ...x, key, base });
        }
      }
    const read = async (url) => {
      try {
        return redactText((await this.read(url, { signal })).text, this.secrets()).slice(0, roomFor(url));
      } catch (err) {
        signal.throwIfAborted();
        error ||= err.message;
        return '';
      }
    };
    const diffs = [];
    let pages = 0;
    // A page that was only summed up by a base was not read at its address.
    for (const x of sources.filter((x) => x.kind === 'web' && x.url && x.content && ['', 'read'].includes(x.extent || '')).slice(0, MOST_PAGES)) {
      signal.throwIfAborted();
      const text = await read(x.url);
      if (text.length < 200) continue;
      const d = difference(x.content, text, subject);
      // Nothing left of what it said, and nothing in its place: a wall or an error page, not a change.
      if (d && !mattersIn(text, subject).size) continue;
      pages++;
      if (d) diffs.push({ n: x.n, title: x.title, ...d, text });
    }
    const added = [];
    const looked = [];
    // A search engine does not answer twice alike: what it had not shown yet is not news by itself. News is what is
    // dated since the last look.
    const since = (s.report.follow?.at || s.finished_at || s.created_at).slice(0, 10);
    let old = 0;
    for (const x of found.slice(0, MOST_NEW)) {
      signal.throwIfAborted();
      const text = x.content || (await read(x.url));
      if (!text) continue;
      looked.push(x.key);
      if (!speaksOfIt({ title: x.title, content: text }, s.question)) continue;
      const date = String(x.date || dateOf({ url: x.url, title: x.title, content: text })).slice(0, 10);
      if (date >= since) added.push({ ...x, date, content: text });
      else old++;
    }
    // No page could be read again and nothing new could be: that is not « nothing new ».
    const blocked = error && !pages && !added.length ? error : '';
    return { diffs, added, looked, old, searches, pages, blocked };
  },

  /** What was found is written down before any model is asked: a model that fails loses nothing. */
  _followFound(id, { diffs, added }) {
    const put = this.sql.prepare("UPDATE research_sources SET content = ?, extent = 'read', read_at = ?, library_id = 0 WHERE study_id = ? AND n = ?");
    const now = new Date().toISOString();
    for (const d of diffs) put.run(d.text, now, id, d.n);
    const fresh = added.map((x) => {
      const clean = (t) => redactText(String(t || ''), this.secrets());
      const { n } = this._source(id, { kind: 'web', title: x.title, url: x.url, snippet: clean(x.snippet), content: clean(x.content), base: x.base, date: x.date }, 'openlab');
      return { n, title: x.title };
    });
    const report = this._row(id).report;
    const before = report.follow?.pending || { diffs: [], added: [] };
    const all = {
      diffs: [...before.diffs.filter((d) => !diffs.some((x) => x.n === d.n)), ...diffs.map(({ text: _text, ...d }) => d)],
      added: [...before.added, ...fresh],
    };
    const changed = new Set(all.diffs.map((d) => d.n));
    // Only what stands on a changed page; a new source goes to what is established. The short answer follows the rest.
    const parts = (report.sections || [])
      .filter((x) => !['changes', 'brief', 'unknown'].includes(x.key) && !x.code && x.body)
      .filter((x) => citations(x.body).some((n) => changed.has(n)) || (x.key === 'facts' && all.added.length))
      .map((x) => x.key);
    const brief = (report.sections || []).find((x) => x.key === 'brief');
    if (brief && (parts.length || citations(brief.body).some((n) => changed.has(n)))) parts.push('brief');
    const rest = (report.sections || []).filter((x) => x.key !== 'changes');
    const changes = { key: 'changes', title: tr('Ce qui a changé', 'What changed'), state: 'done', code: true, body: said(all.diffs, all.added) };
    const stale = new Set(all.diffs.flatMap((d) => d.gone));
    this._set(id, {
      report_json: JSON.stringify({
        ...report,
        sections: [changes, ...rest],
        // A claim of a page that changed is not given to a writer as confirmed any more.
        claims: (report.claims || []).filter((c) => !(stale.size && c.cites?.some((n) => changed.has(n)))),
        follow: { ...report.follow, pending: { ...all, parts } },
      }),
    });
  },

  /** Each touched part is written again from what it said and what changed, one after the other. */
  async _followRewrite(id, { signal, stop, maxCostUsd, cost }) {
    const s = this._row(id);
    const { diffs, added, parts } = s.report.follow.pending;
    const writer = s.team.find((m) => m.key === 'writer') || { key: 'openlab', name: 'OpenLab' };
    const sources = this.sources(id, { withText: true });
    const changed = [
      ...diffs.map((d) => `[S${d.n}]\n${tr('Disait :', 'Said:')} ${d.gone.slice(0, MOST_SAID).join(' ') || '—'}\n${tr('Dit maintenant :', 'Now says:')} ${d.came.slice(0, MOST_SAID).join(' ') || '—'}`),
      ...added.map((x) => `[S${x.n}] ${tr('nouvelle source :', 'new source:')} ${[...mattersIn(sources.find((y) => y.n === x.n)?.content || '', s.question).values()].slice(0, MOST_SAID).join(' ')}`),
    ].join('\n\n');
    const done = [];
    let left = [...parts];
    let reached = '';
    for (const key of parts) {
      if (maxCostUsd > 0 && cost() >= maxCostUsd) reached = tr('la dépense choisie', 'the money chosen');
      if (signal.aborted && !stop.aborted) reached = tr('le temps choisi', 'the time chosen');
      stop.throwIfAborted();
      if (reached) break;
      const x = this._row(id).report.sections.find((y) => y.key === key);
      let body;
      try {
        body = await this._ask(
          id,
          writer,
          tr(
            `Des sources ont changé. Réécris la partie « ${x.title} » en ne changeant que ce que ces changements touchent, avec les numéros des sources. Sans titre, sans introduction.`,
            `Some sources changed. Write the part “${x.title}” again, changing only what these changes touch, with the numbers of the sources. No title, no introduction.`
          ),
          signal,
          {
            sources: false,
            notes: false,
            figures: false,
            judge: true,
            maxTokens: 1500,
            passages: () => `## ${tr('La partie telle qu’elle est', 'The part as it is')}\n${x.body.slice(0, 5000)}\n\n## ${tr('Ce qui a changé', 'What changed')}\n${changed.slice(0, 4000)}`,
          }
        );
      } catch (err) {
        if (!signal.aborted || stop.aborted) throw err;
        reached = tr('le temps choisi', 'the time chosen');
        break;
      }
      const clean = this._settled(id, String(body).replace(/^\s*(?:#{1,4}\s.*|\*\*[^*\n]{2,60}\*\*\s*:?\s*)\n+/, ''), key === 'facts').trim();
      // An answer with nothing to stand on does not take the place of a part that had its sources.
      if (clean && (citations(clean).length || !citations(x.body).length)) {
        this._section(id, key, { body: clean, assembled: false });
        done.push(x.title);
      }
      left = left.filter((k) => k !== key);
      const report = this._row(id).report;
      this._set(id, { report_json: JSON.stringify({ ...report, follow: { ...report.follow, pending: { diffs, added, parts: left } } }) });
    }
    const titles = left.map((k) => s.report.sections.find((y) => y.key === k)?.title).filter(Boolean);
    const report = this._row(id).report;
    const note = reached && tr(`Non refait, ${reached} étant atteint : ${titles.join(', ')}.`, `Not done again, as ${reached} was reached: ${titles.join(', ')}.`);
    this._set(id, {
      report_json: JSON.stringify({
        ...report,
        sections: report.sections.map((x) => (x.key === 'changes' && note ? { ...x, body: `${x.body}\n\n${note}` } : x)),
        // What was reached is said once; what is left is not asked for again at each wake.
        follow: { ...report.follow, pending: undefined },
      }),
    });
    this._compare(id);
    this._followPage(id);
    this._libraryRead(id);
    await this._follow(id, { quiet: true });
    const due = [id, ...this.sql.prepare('SELECT id FROM research WHERE from_id = ?').all(id).map((r) => r.id)]
      .map((x) => this._row(x))
      .filter((x) => x.report.living?.due)
      .map((x) => x.title);
    const text = [
      tr(`Du nouveau : ${diffs.length} page(s) changée(s), ${added.length} nouvelle(s) source(s).`, `Something new: ${diffs.length} page(s) changed, ${added.length} new source(s).`),
      done.length && tr(`Parties refaites : ${done.join(', ')}.`, `Parts done again: ${done.join(', ')}.`),
      note,
      due.length && tr(`À mettre à jour, si vous le voulez : ${due.join(' ; ')}.`, `To be updated, if you want to: ${due.join('; ')}.`),
    ]
      .filter(Boolean)
      .join(' ');
    this._followSays(id, text);
    return { text, nothingNew: false, costUsd: cost() };
  },

  /** A new version of the page of the report; the one before stays in the Library. */
  _followPage(id) {
    const s = this._row(id);
    if (!s.artifact_id || !this.markdown(s)) return;
    this.store.upsertArtifact({ id: s.artifact_id, conversation_id: '', message_id: `study:${id}`, title: s.title, type: 'html', content: this.html(id) });
    this.onProject?.(s.project_id);
  },
};
