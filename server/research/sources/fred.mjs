// FRED: the economic series of the Federal Reserve Bank of St. Louis, with their last figures.
// Documentation read on 2026-12-23: https://fred.stlouisfed.org/docs/api/fred/series_search.html,
// https://fred.stlouisfed.org/docs/api/fred/series_observations.html and
// https://fred.stlouisfed.org/docs/api/terms_of_use.html (free key; some series keep their own copyright, said in their
// notes). Not tried for real: it needs an account.
import { tr } from '../../i18n.mjs';
import { lines, plain } from './_help.mjs';

const API = 'https://api.stlouisfed.org/fred';

export default {
  id: 'fred',
  name: 'FRED',
  family: 'stats',
  about: ['Économie américaine : séries et derniers chiffres', 'American economy: series and last figures'],
  privacy: [
    'La recherche part chez la Réserve fédérale de St. Louis (États-Unis).',
    'The search is sent to the Federal Reserve Bank of St. Louis (United States).',
  ],
  key: { name: ['Clé FRED', 'FRED key'], url: 'https://fredaccount.stlouisfed.org/apikeys' },
  tried: false,
  every: 600,
  rank: 5,
  good: [
    'états-unis',
    'américain',
    'réserve fédérale',
    'fed',
    'taux d’intérêt',
    'united states',
    'american',
    'federal reserve',
    'interest rate',
    'inflation',
    'unemployment',
  ],
  sample: 'unemployment rate',
  async search(q, { get, limit, key }) {
    const ask = (what, params) => get(`${API}/${what}?${new URLSearchParams({ ...params, api_key: key, file_type: 'json' })}`);
    const { seriess } = await ask('series/search', { search_text: q.slice(0, 200), limit });
    const out = [];
    for (const [i, s] of seriess.entries()) {
      // The last figures of the closest one only.
      const { observations = [] } = i ? {} : await ask('series/observations', { series_id: s.id, sort_order: 'desc', limit: 12 });
      const figures = observations.filter((o) => o.value !== '.').map((o) => `${o.date} : ${o.value}`);
      out.push({
        title: s.title,
        url: `https://fred.stlouisfed.org/series/${s.id}`,
        content: [
          lines([
            [tr('Série', 'Series'), s.id],
            [tr('Unité', 'Unit'), s.units],
            [tr('Fréquence', 'Frequency'), s.frequency],
            [tr('Correction', 'Adjustment'), s.seasonal_adjustment],
          ]),
          ...figures,
          plain(s.notes),
        ]
          .filter(Boolean)
          .join('\n'),
        full: figures.length > 0,
        date: s.last_updated,
        authors: 'FRED',
        type: 'statistiques',
        lang: 'en',
      });
    }
    return out;
  },
};
