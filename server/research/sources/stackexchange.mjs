// Stack Overflow, through the Stack Exchange API: technical questions that have an answer.
// Documentation read on 2026-12-23: https://api.stackexchange.com/docs/advanced-search and
// https://api.stackexchange.com/docs/throttle (no key for a light use, with a quota for each address; answers are always
// compressed; when it says « backoff », it must be left alone for so many seconds). Texts are under CC BY-SA.
import { tr } from '../../i18n.mjs';
import { list, plain } from './_help.mjs';

export default {
  id: 'stackexchange',
  name: 'Stack Overflow',
  family: 'code',
  about: ['Questions techniques et leurs réponses, en anglais', 'Technical questions and their answers'],
  privacy: ['La recherche part chez Stack Exchange.', 'The search is sent to Stack Exchange.'],
  every: 1000,
  rank: 2,
  good: ['erreur', 'bug', 'code', 'python', 'javascript', 'programmation', 'base de données', 'sql', 'algorithme', 'error', 'programming', 'database'],
  sample: 'sort a list',
  async search(q, { get, limit, keep }) {
    const until = await keep('backoff', 1, async () => ({ at: 0 }));
    if (until.at > Date.now())
      throw Object.assign(new Error(tr('Stack Overflow : trop de demandes pour l’instant.', 'Stack Overflow: too many requests for now.')), {
        status: 429,
        rest: until.at - Date.now(),
      });
    const { items, backoff } = await get(
      `https://api.stackexchange.com/2.3/search/advanced?${new URLSearchParams({ q: q.slice(0, 250), site: 'stackoverflow', order: 'desc', sort: 'relevance', answers: 1, pagesize: limit, filter: 'withbody' })}`
    );
    if (backoff) until.at = Date.now() + backoff * 1000;
    return items.map((x) => ({
      title: plain(x.title),
      url: x.link,
      read: x.link,
      content: `${plain(x.body)}\n\n${tr(`${x.answer_count} réponse(s)${x.accepted_answer_id ? ', dont une acceptée' : ''}`, `${x.answer_count} answer(s)${x.accepted_answer_id ? ', one accepted' : ''}`)}. ${list(x.tags).join(', ')}`,
      date: new Date(x.creation_date * 1000).toISOString(),
      type: 'question',
      lang: 'en',
    }));
  },
};
