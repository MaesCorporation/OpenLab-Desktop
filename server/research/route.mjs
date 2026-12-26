// Who works on what, decided in one place and by the code: the smallest team able to do it. One table, with a number that grows
// when a line changes: a study keeps the one it was made with (use.route). No model leads, and nothing here is chosen from the
// name of a model. A line becomes the usual one only when it did better at the same cost (tests/bench/RESULTS.md).
import { tr } from '../i18n.mjs';
import { short } from './common.mjs';
import { asksIn } from './cover.mjs';
import { wordsOf } from './rank.mjs';
import { BASE, roleOf } from './roles.mjs';

export const ROUTES = 1;
/** What is built, rather than read. */
const BUILDS = ['application-complete', 'prototype-app', 'site'];
/** A subject that is cut in parts that do not depend on each other. */
const WIDE = /(?<!\p{L})(?:étude de marché|état de l[’']art|bibliographie|panorama|tour d[’']horizon|compar\p{L}*|concurrents?|marché|market study|state of the art|bibliography|overview|compar\p{L}+|competitors?|versus|vs)(?!\p{L})/iu;

/** The parts of a question that can be looked for apart: its question marks, or a list. */
export function partsOf(question) {
  const q = String(question || '');
  const asked = (q.match(/\?/g) || []).length;
  const listed = Math.max(0, ...q.split(/[.?!\n]/).map((s) => (s.includes(':') ? s.split(':').slice(1).join(':') : s).split(/,|;|\s(?:et|ainsi que|and)\s/).filter((x) => wordsOf(x).length > 0).length));
  return Math.max(asked, listed);
}

/**
 * @param {object} p
 * @param {string} p.question
 * @param {string[]} [p.ticked]   the results asked for
 * @param {{role:string, agent_id?:string, duty?:string}[]} [p.team]
 * @param {number} [p.minutes]    the longest time, 0: none
 * @param {boolean} [p.project]   the steps of a project follow
 * @param {boolean} [p.judge]     the user chose a judge
 * @returns {{v:number, way:'builder'|'project'|'alone'|'one'|'searchers', searchers:number, more:number, judge:boolean, why:string}}
 *   `more`: how many searchers could be added; it is offered, never decided
 */
export function routeFor({ question, ticked = [], team = [], minutes = 0, project = false, judge = false }) {
  const helpers = team.filter((m) => !BASE.includes(m.role) && !['review', 'advise', 'produce'].includes(m.duty)).length;
  const out = (way, why, more = 0) => ({ v: ROUTES, way, searchers: 1 + helpers, more, judge, why });
  if (ticked.length && ticked.every((id) => BUILDS.includes(id))) return out('builder', tr('quelque chose à construire : un seul codeur, et des essais faits par le code', 'something to build: one coder, and trials done by the code'));
  const parts = partsOf(question);
  const wide = parts >= 3 || (WIDE.test(question) && parts >= 2);
  // Little time: more searchers would only be cut.
  const more = wide && !(minutes > 0 && minutes < 10) ? Math.max(0, Math.min(4, Math.max(2, parts)) - 1 - helpers) : 0;
  if (project) return out('project', tr('plusieurs résultats à partir des mêmes faits : un seul auteur pour chacun', 'several results from the same facts: one author for each'), more);
  if (helpers > 1) return out('searchers', tr(`${1 + helpers} chercheurs, chacun sa part, et un seul rédacteur`, `${1 + helpers} searchers, each its part, and one writer`));
  if (helpers === 1) return out('one', tr('un agent en plus pour son domaine, et un seul rédacteur', 'one more agent for its field, and one writer'), more);
  return out('alone', wide ? tr('question large : un seul rédacteur suffit, des chercheurs en plus sont possibles', 'wide question: one writer is enough, more searchers are possible') : tr('question simple : le plus petit montage', 'simple question: the smallest setup'), more);
}

const sites = (m) => (roleOf(m.role)?.first || []).map((f) => f.name).slice(0, 3);
/**
 * The mission of each agent, written by the code: the questions of the study shared between them, each one to who speaks of it most,
 * and what the others deal with. Nothing is given twice, and nobody is left without something to do.
 * @param {{q:string, open?:boolean}[]} asks
 * @param {{key:string, name:string, does?:string, mission?:string, role:string, words?:string[]}[]} agents
 * @returns {Record<string, string>} by key
 */
export function missionsOf(asks, agents) {
  if (!agents.length || !asks.length) return {};
  const mine = Object.fromEntries(agents.map((m) => [m.key, []]));
  const known = agents.map((m) => new Set(wordsOf([m.name, m.does, m.mission, ...(m.words || [])].join(' ')).map((w) => w.slice(0, 5))));
  // Those that have no answer yet first: that is what an agent is for.
  for (const a of [...asks].sort((x, y) => Number(y.open !== false) - Number(x.open !== false))) {
    const words = wordsOf(a.q).map((w) => w.slice(0, 5));
    const ranked = agents
      .map((m, i) => ({ m, i, score: words.filter((w) => known[i].has(w)).length - mine[m.key].length * 0.75 }))
      .sort((x, y) => y.score - x.score || mine[x.m.key].length - mine[y.m.key].length || x.i - y.i);
    mine[ranked[0].m.key].push(a.q);
  }
  const colon = tr(' :', ':');
  return Object.fromEntries(
    agents.map((m) => {
      const others = agents.filter((o) => o !== m && mine[o.key].length).map((o) => `${o.name} (${short(mine[o.key][0], 80)})`);
      const at = sites(m);
      return [
        m.key,
        [
          `${tr('Objectif', 'Goal')}${colon} ${mine[m.key].length ? mine[m.key].map((q) => short(q, 200)).join(' ; ') : tr('ce que ton domaine ajoute aux réponses déjà trouvées', 'what your field adds to the answers already found')}`,
          at.length && `${tr('À viser', 'Aim at')}${colon} ${at.join(', ')}`,
          others.length && `${tr('Ne traite pas, un autre s’en charge', 'Leave aside, someone else has it')}${colon} ${others.join(' ; ')}`,
        ]
          .filter(Boolean)
          .join('\n'),
      ];
    })
  );
}

/** What a card really brings of its own: at least two make an agent of a trade, one alone is only an angle to search from. */
export function bringsOf(card) {
  if (!card) return [];
  return [
    card.first?.length && 'sources',
    (card.first?.some((f) => f.base) || card.mcp) && 'tools',
    (card.method?.length || card.review?.length) && 'method',
    (card.proofs?.length || card.tests?.length) && 'checks',
    (card.documents?.length || card.refs?.length) && 'documents',
  ].filter(Boolean);
}
export const admitted = (card) => bringsOf(card).length >= 2;

/** Three ways to lead, chosen by the user: the code alone, a model whose plan is shown first, or both. */
export const LEADS = ['rules', 'model', 'hybrid'];

/**
 * What a model proposed, read by the code: only what the code can check is kept, and what is refused is said. It gives nobody a
 * right, a tool, a source or a budget, adds nobody to the team, and says of nothing that it is verified.
 * @param {object} said  the JSON of the model
 * @param {object} p
 * @param {string} p.question
 * @param {number} p.most      questions at most for this level
 * @param {{key:string, name:string}[]} p.agents  those who search
 * @param {string[]} p.results the results that are led one after the other
 * @param {(roles:string) => object|null} p.cardOf  a card of the catalogue, by its id
 * @param {string[]} p.there   the roles already in the team
 * @returns {{asks:{q:string, searches:string[]}[], missions:Record<string,string>, aside:{key:string, why:string}[], order:string[], suggest:{role:string, name:string, why:string}[], refused:string[]}|null}
 */
export function planFrom(said, { question, most, agents, results, cardOf, there }) {
  if (!said || typeof said !== 'object' || Array.isArray(said)) return null;
  const list = (v, n) => (Array.isArray(v) ? v : []).slice(0, n);
  const plain = (v, n = 200) => (typeof v === 'string' ? short(v.replace(/[|\s]+/g, ' ').trim(), n) : '');
  const bare = (v) => String(v ?? '').trim().replace(/^@/, '').toLowerCase();
  const same = (a, b) => bare(a) === bare(b);
  const refused = [];
  // The same reading as for the questions the code asks for: about the subject, one thing each, with a search.
  const lines = list(said.questions, 12).map((x) => `${plain(x?.q)} | ${plain(x?.search, 110)}`);
  const { asks } = asksIn(lines.join('\n'), most, question);
  if (lines.length > asks.length) refused.push(tr(`${lines.length - asks.length} sous-question(s) hors sujet, en double ou en trop`, `${lines.length - asks.length} sub-question(s) off the subject, twice or too many`));
  const missions = {};
  const aside = [];
  for (const m of list(said.missions, 12)) {
    const who = agents.find((a) => same(a.name, m?.agent) || a.key === m?.agent);
    if (!who) {
      if (plain(m?.agent)) refused.push(tr(`« ${plain(m.agent, 40)} » n’est pas dans l’équipe`, `“${plain(m.agent, 40)}” is not in the team`));
      continue;
    }
    if (missions[who.key] || aside.some((a) => a.key === who.key)) continue;
    if (m.unneeded === true) {
      aside.push({ key: who.key, why: plain(m.why, 160) });
      continue;
    }
    const colon = tr(' :', ':');
    const text = [
      [tr('Objectif', 'Goal'), m.goal],
      [tr('Format attendu', 'Format expected'), m.format],
      [tr('À viser', 'Aim at'), m.aim],
      [tr('Ne traite pas', 'Leave aside'), m.leave],
    ].flatMap(([n, v]) => (plain(v) ? [`${n}${colon} ${plain(v)}`] : []));
    if (plain(m.goal)) missions[who.key] = text.join('\n');
  }
  // Every result that was asked stays, once: an order can move them, never drop one nor add one.
  const wanted = list(said.order, 20).filter((id, i, all) => results.includes(id) && all.indexOf(id) === i);
  if (list(said.order, 20).some((id) => !results.includes(id))) refused.push(tr('un résultat que vous n’avez pas demandé', 'a result you did not ask for'));
  const suggest = list(said.specialists, 6)
    .map((x) => ({ role: plain(x?.id, 40), why: plain(x?.why, 160) }))
    .filter((x, i, all) => cardOf(x.role) && !there.includes(x.role) && x.why && all.findIndex((y) => y.role === x.role) === i)
    .map((x) => ({ ...x, name: cardOf(x.role).name }))
    .slice(0, 3);
  if (!asks.length && !Object.keys(missions).length && !wanted.length) return null;
  return { asks, missions, aside, order: wanted.length ? [...wanted, ...results.filter((id) => !wanted.includes(id))] : results, suggest, refused };
}
