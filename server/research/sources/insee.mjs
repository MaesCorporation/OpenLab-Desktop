// Insee, through its Melodi catalogue: what each dataset measures, over which years, and the page that gives it.
// Documentation read on 2026-12-23: https://portail-api.insee.fr/catalog/api/a890b735-159c-4c91-90b7-35159c7c9126/doc and
// https://www.insee.fr/fr/information/8184173 (no key, 30 requests a minute). The catalogue has no search: OpenLab reads
// it once a day and looks in it here, so the question itself does not leave.
import { tr } from '../../i18n.mjs';
import { closest, lines, list, plain } from './_help.mjs';

const said = (v, lang) => {
  const all = list(v);
  return plain((all.find((x) => x?.lang === lang) || all.find((x) => x?.lang === 'fr') || all[0])?.content || '');
};

export default {
  id: 'insee',
  name: 'Insee',
  family: 'stats',
  about: ['Statistiques françaises : jeux de données de l’Insee', 'French statistics: datasets of Insee'],
  privacy: [
    'OpenLab lit le catalogue de l’Insee et cherche dedans sur cet ordinateur.',
    'OpenLab reads the catalogue of Insee and looks in it on this computer.',
  ],
  every: 2000,
  wait: 45_000,
  rank: 2,
  good: [
    'france',
    'population',
    'chômage',
    'emploi',
    'salaire',
    'logement',
    'ménage',
    'naissance',
    'décès',
    'inflation',
    'prix à la consommation',
    'recensement',
    'commune',
    'région',
    'insee',
    'pauvreté',
    'revenu',
  ],
  sample: 'population',
  async search(q, { get, limit, lang, keep }) {
    const all = await keep('catalogue', 24, () => get('https://api.insee.fr/melodi/catalog/all', { max: 12_000_000 }));
    return closest(
      all,
      q,
      (d) => ({ title: said(d.title, lang), more: `${said(d.subtitle, lang)} ${said(d.abstract, lang)} ${said(d.description, lang)}` }),
      limit
    ).map((d) => ({
      title: said(d.title, lang),
      url: `https://catalogue-donnees.insee.fr/${lang === 'en' ? 'en' : 'fr'}/catalogue/recherche/${d.identifier}`,
      content: `${said(d.description, lang) || said(d.abstract, lang)}\n\n${lines([
        [tr('Jeu de données', 'Dataset'), d.identifier],
        [
          tr('Période', 'Period'),
          [d.temporal?.startPeriod, d.temporal?.endPeriod]
            .filter(Boolean)
            .map((x) => String(x).slice(0, 10))
            .join(' – '),
        ],
        ['Observations', d.numObservations],
      ])}`,
      date: d.modified || d.issued,
      authors: 'Insee',
      type: 'jeu de données',
      lang,
    }));
  },
};
