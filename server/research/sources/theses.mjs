// theses.fr: the doctoral theses defended or prepared in France.
// Documentation read on 2026-12-23: https://documentation.abes.fr/aidethesespro/co/PrincipeAPI.html and
// https://theses.fr/api/v1/recherche/openapi.yaml (no key, open licence; no rate is given: one request a second here).
import { list, plainQuery } from './_help.mjs';

const API = 'https://theses.fr/api/v1/theses';

export default {
  id: 'theses',
  name: 'theses.fr',
  family: 'science',
  about: ['Thèses de doctorat françaises', 'French doctoral theses'],
  privacy: ['La recherche part chez theses.fr.', 'The search is sent to theses.fr.'],
  every: 1000,
  rank: 6,
  good: ['thèse', 'doctorat', 'doctorant', 'recherche', 'histoire', 'sociologie', 'droit', 'thesis'],
  async search(q, { get, limit }) {
    const { theses } = await get(`${API}/recherche/?${new URLSearchParams({ q: plainQuery(q), nombre: limit })}`);
    const out = [];
    for (const t of theses) {
      // Its summary is in the record of the thesis, not in the list.
      const more = (await get(`${API}/these/${encodeURIComponent(t.id)}`, { none: [400, 404] }).catch(() => null)) || {};
      const [d, m, y] = String(t.dateSoutenance || t.datePremiereInscriptionDoctorat || '').split('/');
      out.push({
        title: t.titrePrincipal,
        url: `https://theses.fr/${t.id}`,
        content: more.resumes?.fr || more.resumes?.en || Object.values(more.resumes || {})[0] || '',
        snippet: [t.discipline, t.etabSoutenanceN, t.status === 'enCours' ? 'thèse en préparation' : ''].filter(Boolean).join(', '),
        date: y ? `${y}-${m}-${d}` : '',
        authors: list(t.auteurs).map((a) => [a.prenom, a.nom].filter(Boolean).join(' ')),
        type: 'thèse',
        lang: 'fr',
      });
    }
    return out;
  },
};
