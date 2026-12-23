// Légifrance: the French codes and laws in force, through the PISTE portal of the State.
// Documentation read on 2026-12-23: https://www.legifrance.gouv.fr/contenu/menu/pied-de-page/foire-aux-questions-api (how to
// ask for a token and to search) and https://www.legifrance.gouv.fr/contenu/pied-de-page/open-data-et-api (open licence 2.0,
// free account, quotas shown on PISTE). Not tried for real: it needs an account.
import { list, plain, plainQuery } from './_help.mjs';

const API = 'https://api.piste.gouv.fr/dila/legifrance/lf-engine-app';
const page = (id) =>
  id.startsWith('LEGIARTI')
    ? `https://www.legifrance.gouv.fr/codes/article_lc/${id}`
    : id.startsWith('JORF')
      ? `https://www.legifrance.gouv.fr/jorf/id/${id}`
      : id.startsWith('LEGITEXT')
        ? `https://www.legifrance.gouv.fr/loda/id/${id}`
        : 'https://www.legifrance.gouv.fr';

export default {
  id: 'legifrance',
  name: 'Légifrance',
  family: 'droit',
  about: ['Codes et lois français en vigueur', 'French codes and laws in force'],
  privacy: ['La recherche part chez Légifrance (portail PISTE de l’État).', 'The search is sent to Légifrance (PISTE portal of the French State).'],
  key: { name: ['Secret OAuth de votre application PISTE', 'OAuth secret of your PISTE application'], url: 'https://piste.gouv.fr/registration' },
  options: [{ id: 'client', label: ['Identifiant OAuth (client ID)', 'OAuth identifier (client ID)'], placeholder: '' }],
  tried: false,
  every: 1000,
  rank: 1,
  good: [
    'loi',
    'code du travail',
    'code civil',
    'article',
    'décret',
    'obligation',
    'légal',
    'réglementation',
    'droit',
    'licenciement',
    'bail',
    'contrat',
    'rgpd',
    'impôt',
    'association',
    'statuts',
    'permis',
  ],
  sample: 'bail commercial',
  async search(q, { get, limit, key, options, keep }) {
    const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: options.client, client_secret: key, scope: 'openid' });
    // A token lasts an hour.
    const { access_token } = await keep('token', 0.9, () =>
      get('https://oauth.piste.gouv.fr/api/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      })
    );
    const { results } = await get(`${API}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access_token}` },
      body: JSON.stringify({
        fond: 'CODE_DATE',
        recherche: {
          champs: [{ typeChamp: 'ALL', operateur: 'ET', criteres: [{ typeRecherche: 'UN_DES_MOTS', valeur: plainQuery(q), operateur: 'ET' }] }],
          filtres: [{ facette: 'DATE_VERSION', singleDate: new Date().setUTCHours(0, 0, 0, 0) }], // as it is in force today
          pageNumber: 1,
          pageSize: limit,
          operateur: 'ET',
          sort: 'PERTINENCE',
          typePagination: 'ARTICLE',
        },
      }),
    });
    return list(results)
      .flatMap((r) => {
        const text = plain(list(r.titles)[0]?.title);
        const articles = list(r.sections).flatMap((s) => list(s.extracts).map((x) => ({ ...x, section: plain(s.title) })));
        return articles.length
          ? articles.map((x) => ({
              title: `${text}${x.num || x.title ? `, article ${plain(x.num || x.title).replace(/^article\s+/i, '')}` : ''}`,
              url: page(String(x.id || '')),
              content: [x.section, ...list(x.values).map(plain)].filter(Boolean).join('\n'),
              date: x.dateDebut,
              type: 'loi',
              lang: 'fr',
            }))
          : [{ title: text, url: page(String(list(r.titles)[0]?.cid || list(r.titles)[0]?.id || '')), content: plain(r.text), type: 'loi', lang: 'fr' }];
      })
      .slice(0, limit);
  },
};
