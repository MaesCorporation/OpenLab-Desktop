// A search engine asks to prove that one is human. OpenLab never passes the check, and never changes engine by itself: the
// study says it, and the user chooses (they did the check, another engine for this study, or no web). Nobody answers within
// the time given: the study goes on with what it has, and the report says it.
import { tr } from '../i18n.mjs';
import { fail } from './common.mjs';

/** The time the browser itself leaves the user in front of the page (electron/browser.cjs). */
export const PATIENCE = 5 * 60_000;
const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    const stop = () => (clearTimeout(t), reject(signal.reason));
    const t = setTimeout(() => (signal.removeEventListener('abort', stop), resolve()), ms);
    signal.addEventListener('abort', stop, { once: true });
  });
const race = (signal, work) =>
  new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });

/** Methods of Research (research.mjs). What happened is in `report.human`: { engine, name, others, at, end, to }. */
export const human = {
  /** The check still in force: open (no `end`), or whose answer holds for the searches that follow. */
  _check(s) {
    const last = (s.report.human || []).at(-1);
    return last && !last.over ? last : null;
  },
  _checkSet(id, patch) {
    const { report } = this._row(id);
    const all = report.human || [];
    this._set(id, { report_json: JSON.stringify({ ...report, human: [...all.slice(0, -1), { ...all.at(-1), ...patch }] }) });
  },
  /** The user takes the study up again: what nobody answered may be asked again, of the engine they chose. */
  _checkAgain(id) {
    const c = this._check(this._row(id));
    if (c && (!c.end || c.end === 'none')) this._checkSet(id, { over: true, end: 'none' });
  },

  /** The web search of one study: with the engine of the settings, or the one chosen for it. */
  _webOf(id) {
    const unsent = () =>
      Object.assign(new Error(tr('Recherche web non envoyée : le moteur attend une vérification humaine, ou vous avez choisi de continuer sans le web.', 'Web search not sent: the engine waits for a human check, or you chose to go on without the web.')), {
        status: 502,
        sent: false,
      });
    const ask = async (q, { signal }) => {
      signal.throwIfAborted();
      const s = this._row(id);
      const c = this._check(s);
      if (['none', 'without'].includes(c?.end)) throw unsent();
      if (c && !c.end) {
        if (['none', 'without'].includes(await this._decided(id, signal))) throw unsent();
        return ask(q, { signal });
      }
      const chosen = new AbortController();
      const mine = this.asking.get(id) || new Set();
      this.asking.set(id, mine.add(chosen));
      const both = AbortSignal.any([signal, chosen.signal]);
      try {
        return await race(both, this.search(q, { signal: both, instead: s.use.engine?.use || null }));
      } catch (err) {
        signal.throwIfAborted();
        // The user chose while the page was waiting for them.
        if (chosen.signal.aborted) return ask(q, { signal });
        if (err.code !== 'page_check') throw err;
        this._checkShown(id);
        const { name } = this._check(this._row(id));
        if (['none', 'without'].includes(await this._decided(id, signal)))
          throw Object.assign(new Error(tr(`${name} demande une vérification humaine.`, `${name} asks for a human check.`)), { status: 502, sent: true });
        return ask(q, { signal });
      } finally {
        mine.delete(chosen);
      }
    };
    return ask;
  },

  /** Waits for the choice of the user, the time that is left to them. @returns {Promise<'done'|'other'|'without'|'none'>} */
  async _decided(id, signal) {
    for (;;) {
      signal.throwIfAborted();
      const c = this._check(this._row(id));
      if (!c || c.end) return c?.end || 'done';
      if (Date.now() >= c.at + this.checkPatience) {
        this._checkSet(id, { end: 'none' });
        this._event(id, 'status', {
          author: 'orchestrator',
          body: tr(
            `Personne n’a répondu à la vérification de ${c.name} : l’étude continue avec ce qu’elle a, sans nouvelle recherche web.`,
            `Nobody answered the check of ${c.name}: the study goes on with what it has, without a new web search.`
          ),
        });
        return 'none';
      }
      await pause(Math.min(200, this.checkPatience), signal);
    }
  },

  /** The browser shows a check: said at once in the studies that are searching. */
  humanCheck() {
    for (const [id, asks] of this.asking) if (asks.size) this._checkShown(id);
  },

  _checkShown(id) {
    const s = this._row(id);
    const now = this._check(s);
    if (now && (!now.end || now.end === 'none')) return;
    const all = s.report.human || [];
    const at = s.use.engine || this.engines?.chosen() || { id: '', name: tr('Le moteur web', 'The web engine') };
    const met = new Set([at.id, ...all.map((x) => x.engine)]);
    const others = (this.engines?.others() || []).filter((x) => !met.has(x.id)).map(({ id: engine, name }) => ({ id: engine, name }));
    this._set(id, { report_json: JSON.stringify({ ...s.report, human: [...all, { engine: at.id, name: at.name, others, at: Date.now() }] }) });
    this._event(id, 'status', {
      author: 'orchestrator',
      body: tr(
        `${at.name} demande de prouver que vous êtes humain. OpenLab ne le fait pas à votre place et ne change pas de moteur sans vous : choisissez en haut de l’étude.`,
        `${at.name} asks to prove that you are human. OpenLab does not do it for you and does not change engine without you: choose at the top of the study.`
      ),
    });
  },

  /** What the user chose. @param {{choice:'done'|'other'|'without', engine?:string}} p */
  answerCheck(id, { choice, engine }) {
    const s = this._row(id);
    const c = this._check(s);
    if (!c || (c.end && c.end !== 'none')) throw fail(tr('Aucune vérification n’est attendue.', 'No check is expected.'), 409);
    const other = choice === 'other' && c.others.some((x) => x.id === engine) && this.engines?.others().find((x) => x.id === engine);
    if (!['done', 'without'].includes(choice) && !other) throw fail(tr('Choix inconnu.', 'Unknown choice.'));
    if (other) this._set(id, { use_json: JSON.stringify({ ...s.use, engine: { id: other.id, name: other.name, use: other.use } }) });
    this._checkSet(id, { end: choice, ...(other ? { to: other.name } : {}) });
    this._event(id, 'status', {
      author: 'user',
      body: {
        done: tr(`Vérification faite : les recherches reprennent avec ${c.name}.`, `Check done: the searches go on with ${c.name}.`),
        other: tr(`${other?.name} pour la suite de cette étude.`, `${other?.name} for the rest of this study.`),
        without: tr('La suite sans le web.', 'The rest without the web.'),
      }[choice],
    });
    // The page gives the hand back. When the check was done, the search under way reads it again by itself.
    this.engines?.release?.();
    if (choice !== 'done') for (const x of this.asking.get(id) || []) x.abort(new Error('chosen'));
  },

  /** For the limits of the report. */
  _humanLines: (s) =>
    (s.report.human || []).flatMap((c) => {
      const asked = tr(`${c.name} a demandé une vérification humaine`, `${c.name} asked for a human check`);
      return (
        {
          none: tr(`${asked} et personne n’a répondu : l’étude a continué avec ce qu’elle avait.`, `${asked} and nobody answered: the study went on with what it had.`),
          other: tr(`${asked} : vous avez choisi ${c.to} pour la suite de cette étude.`, `${asked}: you chose ${c.to} for the rest of this study.`),
          without: tr(`${asked} : vous avez choisi de continuer sans le web.`, `${asked}: you chose to go on without the web.`),
        }[c.end] || []
      );
    }),
};
