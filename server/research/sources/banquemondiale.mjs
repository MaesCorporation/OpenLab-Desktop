// World Bank: the development indicators, with the last years for France, the Union, the world, or the countries named.
// Documentation read on 2026-12-23: https://datahelpdesk.worldbank.org/knowledgebase/articles/889392 and
// https://datahelpdesk.worldbank.org/knowledgebase/articles/898599-indicator-api-queries (no key, no limit given).
// Its figures can take fifteen seconds to come: only the closest indicator is asked for.
// The lists of indicators and countries are read once a day and searched here.
import { closest, flat, number, plain } from './_help.mjs';

const API = 'https://api.worldbank.org/v2';

export default {
  id: 'banquemondiale',
  name: ['Banque mondiale', 'World Bank'],
  family: 'stats',
  about: ['Indicateurs économiques et sociaux, par pays', 'Economic and social indicators, by country'],
  privacy: [
    'OpenLab demande à la Banque mondiale les chiffres de l’indicateur trouvé et des pays nommés.',
    'OpenLab asks the World Bank for the figures of the indicator found and of the countries named.',
  ],
  every: 500,
  wait: 90_000,
  rank: 4,
  good: [
    'monde',
    'mondial',
    'pays',
    'pib',
    'pauvreté',
    'développement',
    'afrique',
    'asie',
    'amérique',
    'espérance de vie',
    'co2',
    'world',
    'country',
    'countries',
    'gdp',
    'poverty',
    'life expectancy',
  ],
  sample: 'population',
  async search(q, { get, lang, keep }) {
    const catalogue = (what) => keep(`${what}-${lang}`, 24, async () => (await get(`${API}/${lang}/${what}`, { max: 12_000_000 }))[1] || []);
    const all = await catalogue('indicator?source=2&format=json&per_page=2000');
    const found = closest(all, q, (d) => ({ title: d.name }), 1);
    if (!found.length) return [];
    const question = ` ${flat(q).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    const named = (await catalogue('country?format=json&per_page=400'))
      .filter((c) => flat(c.name).length > 3 && question.includes(` ${flat(c.name).replace(/[^\p{L}\p{N}]+/gu, ' ')} `))
      .map((c) => c.id);
    const where = named.length ? named.slice(0, 5) : ['FRA', 'EUU', 'WLD'];
    const out = [];
    for (const d of found) {
      const [about, rows] = await get(`${API}/${lang}/country/${where.join(';')}/indicator/${encodeURIComponent(d.id)}?format=json&mrv=5&per_page=60`, {
        timeout: 30_000,
      });
      const figures = (rows || []).filter((r) => r.value !== null).map((r) => `${r.country.value} · ${r.date} : ${number(r.value, lang)}`);
      if (!figures.length) continue;
      out.push({
        title: d.name,
        url: `https://data.worldbank.org/indicator/${d.id}?locations=${[...new Set(rows.map((r) => r.country.id))].join('-')}`,
        content: [d.name, ...figures, plain(d.sourceNote)].filter(Boolean).join('\n'),
        full: true,
        date: about?.lastupdated,
        authors: lang === 'en' ? 'World Bank' : 'Banque mondiale',
        type: 'statistiques',
        lang,
      });
    }
    return out;
  },
};
