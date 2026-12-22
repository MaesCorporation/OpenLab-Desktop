// What the searches of an answer gave, and where it comes from. Built from what the tools really
// returned: the model neither writes nor chooses this list.
import { SEARCH_TOOL, searchOutcome } from '../ai/toolguard.mjs';
import { tr } from '../i18n.mjs';

export const MAX_SOURCES = 5;

function source({ title, url }) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  const domain = u.hostname.replace(/^www\./, '');
  // eslint-disable-next-line no-control-regex
  const clean = String(title || '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { title: clean.slice(0, 140) || domain, domain, url: u.href };
}

/**
 * @param {object[]} toolCalls  calls of the run, as the router recorded them
 * @returns {{status:'ok'|'empty'|'failed', engine:string, searches:number, message:string, sources:{title:string, domain:string, url:string}[]}|null}
 *   null when nothing was searched
 */
export function searchReport(toolCalls = []) {
  const done = toolCalls.map(searchOutcome).filter((o) => o && !o.denied);
  const lists = done.map((o) => o.results);
  // A helper searched for this answer: its sources come with its result.
  for (const t of toolCalls) {
    if (t.name !== 'delegate_task' || t.isError) continue;
    try {
      const out = JSON.parse(t.output);
      if (Array.isArray(out.sources) && out.sources.length) lists.push(out.sources);
    } catch {
      // no sources
    }
  }
  if (!done.length && !lists.length) return null;
  const sources = [];
  // One from each search in turn, so that each question of the model is represented.
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)) && sources.length < MAX_SOURCES; i++)
    for (const list of lists) {
      const s = list[i] && source(list[i]);
      if (s && sources.length < MAX_SOURCES && !sources.some((x) => x.url === s.url)) sources.push(s);
    }
  const last = done.at(-1);
  const status = sources.length ? 'ok' : done.some((o) => o.status === 'no_results') ? 'empty' : 'failed';
  return { status, engine: last?.engine || '', searches: done.length, message: status === 'failed' ? String(last?.message || '').split('\n')[0].slice(0, 300) : '', sources };
}

/** Said by OpenLab when a model ends its searches without a word. */
export const nothingSaid = (toolCalls) => {
  const searched = toolCalls.some((t) => t.name === SEARCH_TOOL);
  const r = searched ? searchReport(toolCalls) : null;
  if (r?.status === 'empty') return tr('Je n’ai rien trouvé sur le web pour cette question.', 'I found nothing on the web for this question.');
  if (r?.status === 'failed') return tr('La recherche sur le web n’a pas marché, et je préfère ne rien inventer.', 'The web search did not work, and I would rather not invent anything.');
  return tr('J’ai utilisé mes outils, mais je n’ai pas réussi à en tirer une réponse.', 'I used my tools, but could not draw an answer from them.');
};

/**
 * What was asked of the outside world and did not happen: a payment, a message. Said by OpenLab itself: a small model
 * sometimes announces as done what was refused to it.
 */
export function notDone(toolCalls) {
  const out = [];
  const add = (line) => out.includes(line) || out.push(line);
  toolCalls.forEach((t, i) => {
    const money = t.args?._risk?.money;
    if (!t.isError || t.guard || (!money && t.name !== 'channel_send')) return;
    const later = toolCalls.slice(i + 1).some((x) => x.name === t.name && !x.isError && !x.guard && (money ? x.args?._risk?.money?.payee === money.payee && x.args._risk.money.amount === money.amount : x.args?.to === t.args?.to));
    if (later) return;
    if (!money) return add(tr(`Le message à ${t.args?._to || 'ce destinataire'} n’est pas parti.`, `The message to ${t.args?._to || 'this recipient'} was not sent.`));
    const what = money.amount ? tr(`Aucun paiement de ${money.shown} n’a été fait à ${money.payee}.`, `No payment of ${money.shown} was made to ${money.payee}.`) : tr(`Aucun paiement n’a été fait à ${money.payee}.`, `No payment was made to ${money.payee}.`);
    add(what);
  });
  return out.length ? tr(`**Vérifié par OpenLab :** ${out.join(' ')}`, `**Checked by OpenLab:** ${out.join(' ')}`) : '';
}
