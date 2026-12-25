// Recherche d'entreprises: the public register of French companies.
// Documentation read on 2026-12-23: https://recherche-entreprises.api.gouv.fr/docs/ (no key, 7 requests a second at most).
// The names of the managers are left out: a study is given the company, not the people.
import { lines } from './_help.mjs';

const STATE = { A: 'en activité', C: 'cessée' };
const SIZE = {
  NN: 'non renseigné',
  '00': '0 salarié',
  '01': '1 ou 2 salariés',
  '02': '3 à 5 salariés',
  '03': '6 à 9 salariés',
  11: '10 à 19 salariés',
  12: '20 à 49 salariés',
  21: '50 à 99 salariés',
  22: '100 à 199 salariés',
  31: '200 à 249 salariés',
  32: '250 à 499 salariés',
  41: '500 à 999 salariés',
  42: '1 000 à 1 999 salariés',
  51: '2 000 à 4 999 salariés',
  52: '5 000 à 9 999 salariés',
  53: '10 000 salariés et plus',
};

export default {
  id: 'entreprises',
  name: ['Recherche d’entreprises', 'French company register'],
  family: 'entreprises',
  about: ['Registre public des entreprises françaises', 'Public register of French companies'],
  privacy: ['La recherche part chez l’État (api.gouv.fr).', 'The search is sent to the French State (api.gouv.fr).'],
  every: 300,
  rank: 3,
  good: ['entreprise', 'société', 'siren', 'siret', 'concurrent', 'fournisseur', 'prestataire', 'artisan', 'company'],
  sample: 'boulangerie',
  async search(q, { get, limit }) {
    const url = new URL('https://recherche-entreprises.api.gouv.fr/search');
    url.search = new URLSearchParams({ q: q.slice(0, 200), page: 1, per_page: limit });
    const { results } = await get(url);
    return results.map((e) => ({
      title: e.nom_complet,
      url: `https://annuaire-entreprises.data.gouv.fr/entreprise/${e.siren}`,
      content: lines([
        ['Entreprise', e.nom_complet],
        ['SIREN', e.siren],
        ['État', STATE[e.etat_administratif]],
        ['Activité principale (NAF)', e.activite_principale],
        ['Création', e.date_creation],
        [
          'Effectif',
          SIZE[e.tranche_effectif_salarie] &&
            `${SIZE[e.tranche_effectif_salarie]}${e.annee_tranche_effectif_salarie ? ` (${e.annee_tranche_effectif_salarie})` : ''}`,
        ],
        ['Catégorie', e.categorie_entreprise],
        ['Établissements ouverts', e.nombre_etablissements_ouverts],
        ['Siège', e.siege?.adresse],
        ...Object.entries(e.finances || {}).map(([y, f]) => [`Chiffre d’affaires ${y}`, f?.ca !== null && f?.ca !== undefined ? `${f.ca} €` : '']),
      ]),
      full: true,
      date: e.date_mise_a_jour,
      type: 'entreprise',
      lang: 'fr',
    }));
  },
};
