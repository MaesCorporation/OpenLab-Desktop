// Judilibre: the decisions of the Cour de cassation and of the courts of appeal, names taken out by the Court.
// Documentation read on 2026-12-23: https://github.com/Cour-de-cassation/judilibre-search and its description
// https://github.com/Cour-de-cassation/judilibre-search/blob/dev/public/JUDILIBRE-public.json (free PISTE account, header
// « KeyId », open licence 2.0). Not tried for real: it needs an account.
import { lines, list, plain, plainQuery } from './_help.mjs';

const COURT = { cc: 'Cour de cassation', ca: 'Cour d’appel', tj: 'Tribunal judiciaire', tcom: 'Tribunal de commerce' };

export default {
  id: 'judilibre',
  name: 'Judilibre',
  family: 'droit',
  about: ['Décisions de justice françaises', 'French court decisions'],
  privacy: [
    'La recherche part chez la Cour de cassation (portail PISTE de l’État).',
    'The search is sent to the Cour de cassation (PISTE portal of the French State).',
  ],
  key: { name: ['Clé API de votre application PISTE', 'API key of your PISTE application'], url: 'https://piste.gouv.fr/registration' },
  tried: false,
  every: 1000,
  rank: 2,
  good: ['jurisprudence', 'tribunal', 'cour de cassation', 'jugement', 'décision de justice', 'litige', 'prud’hommes', 'licenciement', 'préjudice', 'bail'],
  sample: 'bail commercial',
  async search(q, { get, limit, key }) {
    const { results } = await get(
      `https://api.piste.gouv.fr/cassation/judilibre/v1.0/search?${new URLSearchParams({ query: plainQuery(q), page_size: limit, operator: 'and', sort: 'score' })}`,
      {
        headers: { KeyId: key },
      }
    );
    return list(results)
      .filter((d) => d.id)
      .map((d) => ({
        title: [COURT[d.jurisdiction] || d.jurisdiction, d.decision_date, d.number && `n° ${d.number}`].filter(Boolean).join(', '),
        url: `https://www.courdecassation.fr/decision/${d.id}`,
        content: [
          plain(d.summary),
          lines([
            ['Solution', d.solution],
            ['Thèmes', list(d.themes).join(', ')],
            ['ECLI', d.ecli],
          ]),
          ...Object.values(d.highlights || {}).flatMap((h) => list(h).map((x) => `« ${plain(x)} »`)),
        ]
          .filter(Boolean)
          .join('\n'),
        date: d.decision_date,
        type: 'décision',
        lang: 'fr',
      }));
  },
};
