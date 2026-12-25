// BOAMP: the public contracts of France, as published by the DILA.
// Documentation read on 2026-12-23: https://boamp-datadila.opendatasoft.com/explore/dataset/boamp/api/ and
// https://help.opendatasoft.com/apis/ods-explore-v2/ (open data, no key; no limit is given: one request a second here).
import { lines, list, plainQuery } from './_help.mjs';

export default {
  id: 'boamp',
  name: 'BOAMP',
  family: 'entreprises',
  about: ['Annonces de marchés publics français', 'French public contract notices'],
  privacy: ['La recherche part chez la DILA (données du BOAMP).', 'The search is sent to the DILA (BOAMP data).'],
  every: 1000,
  rank: 6,
  good: ['marché public', 'marchés publics', 'appel d’offres', 'appels d’offres', 'commande publique', 'attribution', 'public contract', 'tender'],
  sample: 'travaux',
  async search(q, { get, limit }) {
    const { results } = await get(
      `https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records?${new URLSearchParams({
        where: `search(objet, "${plainQuery(q)}")`,
        order_by: 'dateparution desc',
        limit,
        select: 'idweb,objet,dateparution,datelimitereponse,nomacheteur,nature_libelle,type_marche,code_departement,titulaire,url_avis',
      })}`
    );
    return results.map((r) => ({
      title: r.objet,
      url: r.url_avis || `https://www.boamp.fr/pages/avis/?q=idweb:%22${r.idweb}%22`,
      content: lines([
        ['Objet', r.objet],
        ['Acheteur', r.nomacheteur],
        ['Avis', r.nature_libelle],
        ['Type', list(r.type_marche).join(', ')],
        ['Départements', list(r.code_departement).join(', ')],
        ['Date limite de réponse', String(r.datelimitereponse || '').slice(0, 10)],
        ['Titulaire', list(r.titulaire).join(', ')],
      ]),
      date: r.dateparution,
      authors: r.nomacheteur,
      type: 'marché public',
      lang: 'fr',
    }));
  },
};
