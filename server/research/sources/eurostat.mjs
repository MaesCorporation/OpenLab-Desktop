// Eurostat: the statistics of the European Union, with the last figures for France and the Union when they are few.
// Documentation read on 2026-12-23: https://ec.europa.eu/eurostat/web/user-guides/data-browser/api-data-access (table of
// contents, then statistics API; no key, « fair use »). The table of contents is read once a day and searched here.
import { tr } from '../../i18n.mjs';
import { closest, day, lines, number } from './_help.mjs';

const API = 'https://ec.europa.eu/eurostat/api/dissemination';

/** « "title" TAB "code" TAB "type" TAB last update … » */
const contents = (txt) =>
  txt
    .split('\n')
    .slice(1)
    .map((l) =>
      l
        .trim()
        .split('\t')
        .map((c) => c.replace(/^"|"$/g, '').trim())
    )
    .filter((c) => c[2] === 'dataset' || c[2] === 'table')
    .map(([title, code, , updated, , from, to]) => ({ title, code, updated: updated?.split('.').reverse().join('-'), from, to }));

/** JSON-stat, one line for each figure. */
export function figures(data, lang, most = 40) {
  const dims = data.id.map((id) => {
    const { index, label } = data.dimension[id].category;
    const codes = Array.isArray(index) ? index : Object.keys(index).sort((a, b) => index[a] - index[b]);
    return { id, size: codes.length, names: codes.map((c) => label?.[c] || c) };
  });
  const out = [];
  for (const [at, value] of Object.entries(data.value)) {
    if (out.length >= most) break;
    if (value === null) continue;
    let rest = Number(at);
    const names = [];
    for (const d of [...dims].reverse()) {
      names.unshift(d.size > 1 || ['time', 'geo', 'unit'].includes(d.id) ? d.names[rest % d.size] : '');
      rest = Math.floor(rest / d.size);
    }
    out.push(`${names.filter(Boolean).join(' · ')} : ${number(value, lang)}`);
  }
  return out;
}

export default {
  id: 'eurostat',
  name: 'Eurostat',
  family: 'stats',
  about: ['Statistiques de l’Union européenne', 'Statistics of the European Union'],
  privacy: [
    'OpenLab lit la table des matières d’Eurostat, puis demande les chiffres du jeu trouvé.',
    'OpenLab reads the table of contents of Eurostat, then asks for the figures of the dataset found.',
  ],
  every: 1000,
  wait: 60_000,
  rank: 3,
  good: [
    'europe',
    'européen',
    'union européenne',
    'pays',
    'eurostat',
    'comparaison',
    'chômage',
    'emploi',
    'énergie',
    'tourisme',
    'inflation',
    'pib',
    'european',
    'unemployment',
    'gdp',
  ],
  sample: 'chômage',
  async search(q, { get, limit, lang, keep }) {
    const all = await keep(`contents-${lang}`, 24, async () => contents(await get(`${API}/catalogue/toc/txt?lang=${lang}`, { as: 'text', max: 12_000_000 })));
    const seen = new Set();
    const found = closest(all, q, (d) => ({ title: d.title }), limit * 3)
      .filter((d) => !seen.has(d.code) && seen.add(d.code))
      .slice(0, limit);
    const out = [];
    for (const [i, d] of found.entries()) {
      let rows = [];
      // The figures of the closest one only. Too large, or without France: its description is enough.
      if (!i)
        rows = await get(`${API}/statistics/1.0/data/${encodeURIComponent(d.code)}?format=JSON&lang=${lang}&geo=FR&geo=EU27_2020&lastTimePeriod=1`, {
          none: [400, 404, 413],
        }).then(
          (r) => (r?.value ? figures(r, lang) : []),
          () => []
        );
      out.push({
        title: d.title,
        url: `https://ec.europa.eu/eurostat/databrowser/view/${d.code}/default/table?lang=${lang}`,
        content: [
          lines([
            ['Eurostat', d.title],
            ['Code', d.code],
            [tr('Période', 'Period'), [d.from, d.to].filter(Boolean).join(' – ')],
          ]),
          ...rows,
        ].join('\n'),
        date: day(d.updated),
        authors: 'Eurostat',
        type: 'statistiques',
        lang,
      });
    }
    return out;
  },
};
