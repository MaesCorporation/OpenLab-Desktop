// OECD: the datasets of the OECD Data Explorer. What is found is the description of a dataset and its page, not its figures.
// Documentation read on 2026-12-23: https://www.oecd.org/en/data/insights/data-explainers/2024/09/api.html and
// https://www.oecd.org/en/data/insights/data-explainers/2024/11/Api-best-practices-and-recommendations.html (no key; 60
// downloads an hour; not through a VPN). The list of datasets is heavy: it is read once a day and searched here.
import { attr, closest, plain, tags } from './_help.mjs';

const nameIn = (xml, what, lang) => {
  const all = tags(xml, what);
  return plain((all.find((n) => attr(n.attr, 'xml:lang') === lang) || all.find((n) => attr(n.attr, 'xml:lang') === 'en') || all[0])?.in);
};

export default {
  id: 'oecd',
  name: ['OCDE', 'OECD'],
  family: 'stats',
  about: ['Jeux de données internationaux de l’OCDE', 'International datasets of the OECD'],
  privacy: [
    'OpenLab lit la liste des jeux de données de l’OCDE et cherche dedans sur cet ordinateur.',
    'OpenLab reads the list of datasets of the OECD and looks in it on this computer.',
  ],
  every: 2000,
  wait: 60_000,
  rank: 6,
  good: [
    'ocde',
    'oecd',
    'comparaison internationale',
    'pays développés',
    'fiscalité',
    'productivité',
    'éducation',
    'international comparison',
    'productivity',
    'taxation',
  ],
  sample: 'productivité',
  async search(q, { get, limit, lang, keep }) {
    const all = await keep(`list-${lang}`, 24, async () =>
      tags(await get('https://sdmx.oecd.org/public/rest/dataflow/all', { as: 'text', max: 20_000_000, timeout: 40_000 }), 'Dataflow')
        .filter((d) => attr(d.attr, 'agencyID').startsWith('OECD'))
        .map((d) => ({
          id: attr(d.attr, 'id'),
          agency: attr(d.attr, 'agencyID'),
          name: nameIn(d.in, 'Name', lang),
          other: nameIn(d.in, 'Name', 'en'),
          about: nameIn(d.in, 'Description', lang),
        }))
    );
    return closest(all, q, (d) => ({ title: d.name, more: `${d.other} ${d.about}` }), limit).map((d) => ({
      title: d.name,
      url: `https://data-explorer.oecd.org/vis?${new URLSearchParams({ 'df[ds]': 'dsDisseminateFinalDMZ', 'df[id]': d.id, 'df[ag]': d.agency })}`,
      content: [d.name, d.about].filter(Boolean).join('\n'),
      authors: lang === 'en' ? 'OECD' : 'OCDE',
      type: 'jeu de données',
      lang,
    }));
  },
};
