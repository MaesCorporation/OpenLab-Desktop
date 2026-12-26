// A specialist searches by itself, when something is missing after the first search made by the code (search.mjs, _work).
// It has two tools and nothing else: a search, which goes through the search of the studies with the engine and the bases
// the user chose, and the reading of a page that was found, by its number and never by its address. What it reads is
// written down as a numbered source, like the rest. The code holds the count, the budget and what may leave.
import { queryKey } from '../ai/toolguard.mjs';
import { tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';
import { ruleOf } from '../agents/freedom.mjs';
import { cardOf, cardText, passagesFor } from './cards.mjs';
import { iso } from './common.mjs';
import { answered } from './cover.mjs';
import { guardOf } from './private.mjs';
import { BASE, experts, roles } from './roles.mjs';
import { roomFor } from './rank.mjs';

/** The web search of an agent, as its permissions name it. */
export const WEB = 'connector_web_search';

export const SEARCH = 'study_search';
export const READ = 'study_read';

const TOOLS = () => [
  {
    name: SEARCH,
    description: tr(
      'Cherche une information publique qui manque au dossier. Rend des sources déjà numérotées.',
      'Searches for public information that is missing from the file. Gives sources that are already numbered.'
    ),
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: tr('3 à 8 mots, comme dans un moteur de recherche', '3 to 8 words, as in a search engine') } },
      required: ['query'],
    },
  },
  {
    name: READ,
    description: tr('Ouvre une page déjà trouvée, par le numéro de sa source.', 'Opens a page that was already found, by the number of its source.'),
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'integer', description: tr('le numéro : 12 pour [S12]', 'the number: 12 for [S12]') },
        about: { type: 'string', description: tr('ce que tu y cherches, en quelques mots', 'what you look for in it, in a few words') },
      },
      required: ['source'],
    },
  },
];

/** Methods of Research (research.mjs). */
export const seek = {
  /**
   * Does this search hold something of the user? The subject they wrote, what they said to the team, the public pages and
   * the cards of the specialists may be searched; their documents may not.
   * @returns {(query:string) => boolean}
   */
  _guard(id) {
    const s = this._row(id);
    const all = this.sources(id, { withText: true });
    const theirs = (x) => x.kind === 'document' || this._userBase(x.base || '');
    // Its documents, and what the agents of the user know or read of theirs.
    const own = [...all.filter(theirs).map((x) => `${x.title}\n${x.content || x.snippet}`), ...(this.privates?.get(id) || [])];
    const secrets = this.secrets();
    const hidden = (q) => redactText(q, secrets) !== q;
    if (!own.length) return hidden;
    const open = [
      s.question,
      s.title,
      s.use.asked,
      ...this.events(id)
        .filter((e) => e.author === 'user' && e.kind === 'user')
        .map((e) => e.body),
      ...all.filter((x) => !theirs(x)).map((x) => `${x.title}\n${x.content || x.snippet}`),
      JSON.stringify([roles(), experts()]),
      ...s.team.map((m) => `${m.name} ${m.does || ''}`),
    ];
    const carried = guardOf(own, open);
    return (q) => hidden(q) || carried(q);
  },

  /** The searches that may leave. Those that may not are said, without their words. */
  _public(id, queries, by = '') {
    if (!queries.length) return queries;
    const guard = this._guard(id);
    const kept = queries.filter((q) => !guard(q));
    if (kept.length < queries.length)
      this._event(id, 'status', {
        author: by,
        body: tr(
          `${queries.length - kept.length} recherche(s) non envoyée(s) : elles reprenaient un nom, un chiffre ou une phrase de vos documents.`,
          `${queries.length - kept.length} search(es) not sent: they held a name, a figure or a sentence of your documents.`
        ),
      });
    return kept;
  },

  _soughtSet(id, member, patch) {
    const { report } = this._row(id);
    const mine = report.sought?.[member.key] || { name: member.name, searches: 0, reads: 0, fell: '' };
    this._set(id, { report_json: JSON.stringify({ ...report, sought: { ...report.sought, [member.key]: { ...mine, ...patch(mine) } } }) });
  },

  /** What the code searches in the place of a specialist who could not: a question still open, else the subject. */
  async _lookFor(id, member, step, signal) {
    const done = new Set(this.events(id).flatMap((e) => (e.kind === 'search' ? e.data.queries || [] : [])));
    const open = (this._coverage(id)?.asks || []).filter((a) => !answered(a)).map((a) => a.q.replace(/\s*\?+$/, ''));
    const next = [...open, step?.ask, this._row(id).question].find((q) => q && !done.has(q.slice(0, 200).toLowerCase()));
    if (!next) return [];
    const o = { queries: [next], pages: 1, guard: next === step?.ask };
    await this._find(id, member, next, 1, signal, '', o);
    return o.found || [];
  },

  /** May this member look outside? An agent of the user only with its right to search the web; the others follow the study. */
  _mayLook(member, asking = false) {
    if (!member.agent_id) return true;
    const agent = this.agents.raw(member.agent_id);
    // “Ask me first”: it can ask, the code that searches in its place cannot.
    return !this.agents.blockedReason(agent, WEB) && (asking || ruleOf(agent.perms, WEB).rule !== 'ask');
  },

  /**
   * The tools of one specialist for one call. null: it does not search by itself.
   * @returns {Promise<{tools:object[], told:string, own:object, after:(out:object) => void} | null>}
   */
  async _seeker(id, member, signal) {
    const s = this._row(id);
    if (BASE.includes(member.key) || member.key === 'openlab' || !this._mayLook(member, true) || s.use.recipe?.shared || s.use.seek === false) return null;
    // Nothing leaves in local-only mode, and nothing is searched in a study of documents alone.
    if (!(s.use.web || s.use.bases?.length) || this.bases.localOnly?.()) return null;
    const can = { ...(await this._able(id, member)) };
    // An agent of the user keeps its own limit too.
    const own_most = member.agent_id ? Number(this.agents.raw(member.agent_id)?.max_searches) : 0;
    if (own_most > 0) can.searches = Math.min(can.searches, own_most);
    const used = () => this._row(id).report.sought?.[member.key] || { searches: 0, reads: 0 };
    if (can.tools === false) {
      this._soughtSet(id, member, () => ({ fell: 'tools' }));
      return null;
    }
    if (used().fell || used().searches >= can.searches || this._hurried(id)) return null;
    let bad = 0;
    let same = 0;
    let kept = 0;
    let over = false;
    const enough = tr(
      'Ne cherche plus : réponds avec le dossier, et dis ce qui manque.',
      'Do not search any more: answer with the file, and say what is missing.'
    );
    const shown = (list, about) => {
      const all = this.sources(id, { withText: true });
      const size = Math.max(400, Math.floor(can.size / (list.length || 1)));
      return list
        .map((n) => all.find((x) => x.n === n))
        .filter(Boolean)
        .map((x) => cardText(cardOf(x, about, size)))
        .join('\n\n');
    };
    /** The budget, the time and the stop of the study come first. */
    const closed = () => {
      signal.throwIfAborted();
      const now = this._row(id);
      if (over) return enough;
      if (this._hurried(id) || (now.cap_usd > 0 && now.spent_usd >= now.cap_usd))
        return `${tr('La limite de l’étude approche.', 'The limit of the study is close.')} ${enough}`;
      return '';
    };
    /** It does not know how, or goes round in circles: the code searches in its place, once, and it is said in the report. */
    const instead = async (why) => {
      over = true;
      this._strained(id, member, why);
      this._soughtSet(id, member, () => ({ fell: why }));
      const found = await this._lookFor(id, member, member.step, signal);
      return `${tr('OpenLab a cherché à ta place :', 'OpenLab searched in your place:')}\n${shown(found, member.step?.ask || s.question) || tr('rien de nouveau.', 'nothing new.')}\n\n${enough}`;
    };
    const wrong = (said) => (++bad >= 2 ? instead('call') : said);
    const own = {
      [SEARCH]: async (args) => {
        const no = closed();
        if (no) return no;
        const q = typeof args?.query === 'string' ? args.query.replace(/\s+/g, ' ').trim() : '';
        if (q.length < 3 || q.length > 200 || !queryKey(q))
          return wrong(tr('Recherche illisible : donne quelques mots dans « query ».', 'Unreadable search: give a few words in “query”.'));
        const key = queryKey(q);
        if (this.events(id).some((e) => e.kind === 'search' && (e.data.queries || []).some((x) => queryKey(x) === key))) {
          if (++same >= 2) return instead('repeat');
          return `${tr('Déjà cherché dans cette étude. Ce que le dossier en dit :', 'Already searched in this study. What the file says of it:')}\n${passagesFor(this.sources(id, { withText: true }), q, can.size) || tr('rien.', 'nothing.')}`;
        }
        if (used().searches >= can.searches) {
          over = true;
          return `${tr(`Tes ${can.searches} recherche(s) sont faites.`, `Your ${can.searches} search(es) are done.`)} ${enough}`;
        }
        if (!this._public(id, [q], member.key).length) {
          over = ++kept >= 3;
          return tr(
            'Recherche non envoyée : elle reprend un nom, un chiffre ou une phrase des documents de l’utilisateur. Cherche la règle ou la notion générale.',
            'Search not sent: it holds a name, a figure or a sentence of the user’s documents. Search for the rule or the general notion.'
          );
        }
        this._soughtSet(id, member, (m) => ({ searches: m.searches + 1 }));
        const o = { queries: [q], pages: 1 };
        await this._find(id, member, q, 1, signal, '', o);
        const list = [...new Set(o.found || [])].slice(-6);
        const left = can.searches - used().searches;
        return list.length
          ? `${shown(list, q)}\n\n${tr(`Recherches restantes : ${left}. Une page « non lue » s’ouvre avec ${READ}.`, `Searches left: ${left}. A page “not read” opens with ${READ}.`)}`
          : `${tr('Aucun résultat.', 'No result.')} ${o.error || ''} ${tr(`Recherches restantes : ${left}.`, `Searches left: ${left}.`)}`;
      },
      [READ]: async (args) => {
        const no = closed();
        if (no) return no;
        const n = Number(/\d+/.exec(String(args?.source ?? ''))?.[0]);
        const page = this.sources(id, { withText: true }).find((x) => x.n === n);
        if (!page) return wrong(tr('Aucune source n’a ce numéro : cherche d’abord.', 'No source has this number: search first.'));
        const about = typeof args.about === 'string' && args.about.trim() ? args.about.slice(0, 200) : member.step?.ask || s.question;
        if (!page.content && page.url) {
          if (used().reads >= can.searches) return `${tr('Tu as ouvert toutes les pages permises.', 'You opened all the pages allowed.')} ${enough}`;
          this._soughtSet(id, member, (m) => ({ reads: m.reads + 1 }));
          const text = await this.read(page.url, { signal }).then(
            (r) => redactText(r.text, this.secrets()).slice(0, roomFor(page.url)),
            () => ''
          );
          signal.throwIfAborted();
          if (text.length <= 200)
            return tr(`La page [S${n}] ne se lit pas : seul son extrait est au dossier.`, `The page [S${n}] cannot be read: only its extract is in the file.`);
          this.sql.prepare("UPDATE research_sources SET content = ?, extent = 'read', read_at = ? WHERE study_id = ? AND n = ?").run(text, iso(), id, n);
        }
        return shown([n], about);
      },
    };
    const left = can.searches - used().searches;
    return {
      tools: TOOLS(),
      own,
      left: () => (over ? 0 : Math.max(0, can.searches - used().searches)),
      told: tr(
        `S’il te manque une information publique précise, cherche-la avec ${SEARCH} (${left} fois au plus), et ouvre une page trouvée avec ${READ}. Si le dossier suffit, ne cherche pas. N’écris jamais dans une recherche ce qui vient des documents de l’utilisateur : ni nom, ni chiffre, ni phrase. Cite ce que tu trouves par son numéro.`,
        `If a precise piece of public information is missing, search for it with ${SEARCH} (${left} times at most), and open a page that was found with ${READ}. If the file is enough, do not search. Never write in a search what comes from the user’s documents: no name, figure or sentence. Cite what you find by its number.`
      ),
      // Its server refused the tools: what the code searched before is what it has.
      after: (out) => {
        if (out.toolsDisabled) this._soughtSet(id, member, () => ({ fell: 'tools' }));
      },
    };
  },

  /** For the limits of the report: those for whom the code searched. */
  _soughtTexts(s) {
    const all = Object.values(s.report.sought || {}).filter((x) => x.fell);
    const names = (list) => list.map((x) => x.name).join(', ');
    const [without, failed] = [all.filter((x) => x.fell === 'tools'), all.filter((x) => x.fell !== 'tools')];
    return [
      without.length &&
        tr(
          `N’ont pas pu chercher par eux-mêmes, leur modèle n’appelant pas d’outil : ${names(without)}. Ils ont travaillé avec les recherches d’OpenLab.`,
          `Could not search by themselves, their model calling no tool: ${names(without)}. They worked with the searches of OpenLab.`
        ),
      failed.length &&
        tr(
          `Recherches mal demandées ou répétées par : ${names(failed)}. OpenLab a cherché à leur place.`,
          `Searches badly asked or repeated by: ${names(failed)}. OpenLab searched in their place.`
        ),
    ].filter(Boolean);
  },
};
