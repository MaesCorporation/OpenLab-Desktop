// openFDA: the leaflets of the medicines sold in the United States, in English.
// Documentation read on 2026-12-23: https://open.fda.gov/apis/authentication/ and
// https://open.fda.gov/apis/drug/label/how-to-use-the-endpoint/ (without a key: 240 requests a minute, 1,000 a day).
import { list, words } from './_help.mjs';

const PARTS = [
  ['indications_and_usage', 'Uses'],
  ['purpose', 'Purpose'],
  ['active_ingredient', 'Active ingredient'],
  ['warnings', 'Warnings'],
  ['contraindications', 'Contraindications'],
  ['drug_interactions', 'Interactions'],
  ['adverse_reactions', 'Adverse reactions'],
];

export default {
  id: 'openfda',
  name: 'openFDA',
  family: 'science',
  about: ['Notices de médicaments vendus aux États-Unis, en anglais', 'Leaflets of medicines sold in the United States'],
  privacy: ['La recherche part chez la FDA (États-Unis).', 'The search is sent to the FDA (United States).'],
  key: { name: ['Clé openFDA', 'openFDA key'], url: 'https://open.fda.gov/apis/authentication/', optional: true },
  every: 500,
  rank: 7,
  good: [
    'médicament',
    'posologie',
    'effet secondaire',
    'effets secondaires',
    'notice',
    'ibuprofène',
    'paracétamol',
    'aspirine',
    'drug',
    'side effect',
    'side effects',
    'dosage',
    'medication',
    'ibuprofen',
    'aspirin',
  ],
  sample: 'ibuprofen',
  async search(q, { get, limit, key }) {
    // The name of the medicine is one of the words: the leaflets that carry one of them.
    const asked = words(q)
      .slice(0, 6)
      .map((w) => encodeURIComponent(w))
      .join('+');
    if (!asked) return [];
    const out = await get(
      `https://api.fda.gov/drug/label.json?${key ? `api_key=${encodeURIComponent(key)}&` : ''}search=openfda.generic_name:(${asked})+openfda.brand_name:(${asked})&limit=${limit}`,
      { none: 404 }
    );
    return (out?.results || []).map((r) => ({
      title: `${list(r.openfda?.brand_name)[0] || list(r.openfda?.generic_name)[0]} (${list(r.openfda?.generic_name)[0] || 'drug'})`,
      url: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${r.set_id || r.id}`,
      content: PARTS.map(([k, name]) => r[k] && `${name}: ${list(r[k]).join(' ').slice(0, 3000)}`)
        .filter(Boolean)
        .join('\n\n'),
      date: r.effective_time,
      authors: list(r.openfda?.manufacturer_name)[0],
      type: 'notice',
      lang: 'en',
    }));
  },
};
