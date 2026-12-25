// Wikidata: the facts behind Wikipedia (people, places, organisations), with the date of each figure.
// Documentation read on 2026-12-23: https://www.wikidata.org/wiki/Wikidata:Data_access and
// https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits (no key, same limit as Wikipedia).
import { lines, number } from './_help.mjs';

/** The facts that can be read without asking for the name of another entity. */
const FACTS = {
  P1082: ['Population', 'Population'],
  P2046: ['Superficie', 'Area'],
  P571: ['Création', 'Founded'],
  P576: ['Fin', 'Ended'],
  P569: ['Naissance', 'Born'],
  P570: ['Décès', 'Died'],
  P1128: ['Employés', 'Employees'],
  P1098: ['Locuteurs', 'Speakers'],
  P856: ['Site officiel', 'Official website'],
};
const time = (t) => {
  const [, sign, y, m, d] = /^([+-])(\d+)-(\d\d)-(\d\d)/.exec(t?.time || '') || [];
  if (!y) return '';
  return `${sign === '-' ? '-' : ''}${Number(y)}${m !== '00' && t.precision > 9 ? `-${m}` : ''}${d !== '00' && t.precision > 10 ? `-${d}` : ''}`;
};
const valueOf = (v, lang) => (v?.amount !== undefined ? number(v.amount, lang) : v?.time ? time(v) : typeof v === 'string' ? v : '');

export default {
  id: 'wikidata',
  name: 'Wikidata',
  family: 'culture',
  about: ['Faits datés sur des lieux, des personnes, des organisations', 'Dated facts on places, people, organisations'],
  privacy: ['La recherche part chez Wikidata.', 'The search is sent to Wikidata.'],
  every: 6000,
  wait: 45_000,
  rank: 6,
  good: ['population', 'habitants', 'superficie', 'date de naissance', 'fondation', 'créé en', 'inhabitants', 'area', 'founded'],
  async search(q, { get, limit, lang }) {
    const ask = (params) => {
      const url = new URL('https://www.wikidata.org/w/api.php');
      url.search = new URLSearchParams({ format: 'json', formatversion: 2, maxlag: 5, ...params });
      return get(url);
    };
    const found = (await ask({ action: 'query', list: 'search', srsearch: q.slice(0, 300), srnamespace: 0, srlimit: limit })).query?.search || [];
    if (!found.length) return [];
    const { entities = {} } = await ask({
      action: 'wbgetentities',
      ids: found.map((f) => f.title).join('|'),
      props: 'labels|descriptions|claims',
      languages: `${lang}|en|mul`,
      languagefallback: 1,
    });
    return found
      .map((f) => entities[f.title])
      .filter((e) => e && !('missing' in e))
      .map((e) => {
        const label = e.labels?.[lang]?.value || e.labels?.en?.value || e.labels?.mul?.value || e.id;
        const about = e.descriptions?.[lang]?.value || e.descriptions?.en?.value || '';
        const facts = Object.entries(FACTS).map(([p, [fr, en]]) => {
          // The one marked as preferred, or the most recent.
          const all = (e.claims?.[p] || []).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue);
          const at = (c) => time(c.qualifiers?.P585?.[0]?.datavalue?.value);
          const best = all.find((c) => c.rank === 'preferred') || all.sort((a, b) => at(b).localeCompare(at(a)))[0];
          const value = valueOf(best?.mainsnak.datavalue.value, lang);
          return [
            lang === 'en' ? en : fr,
            value &&
              `${value}${p === 'P2046' && String(best.mainsnak.datavalue.value.unit).endsWith('Q712226') ? ' km²' : ''}${at(best) ? ` (${at(best)})` : ''}`,
          ];
        });
        return {
          title: about ? `${label} (${about})` : label,
          url: `https://www.wikidata.org/wiki/${e.id}`,
          content: `${label}${about ? ` : ${about}` : ''}\n${lines(facts)}`.trim(),
          full: true,
          type: 'données',
          lang,
        };
      });
  },
};
