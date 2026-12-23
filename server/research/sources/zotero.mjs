// Zotero: the references of the user, in their own library on zotero.org.
// Documentation read on 2026-12-23: https://www.zotero.org/support/dev/web_api/v3/basics (key made by the user, reading is
// enough; header « Zotero-API-Key »). Not tried for real: it needs an account.
import { list, plain } from './_help.mjs';

export default {
  id: 'zotero',
  name: 'Zotero',
  family: 'science',
  about: ['Vos références enregistrées dans Zotero', 'Your references saved in Zotero'],
  privacy: [
    'La recherche part sur votre compte Zotero. Ce qui est trouvé est lu par les modèles de l’étude.',
    'The search is sent to your Zotero account. What is found is read by the models of the study.',
  ],
  key: { name: ['Clé Zotero, en lecture seule', 'Zotero key, read-only'], url: 'https://www.zotero.org/settings/keys' },
  options: [{ id: 'user', label: ['Votre numéro d’utilisateur Zotero (page des clés)', 'Your Zotero user number (page of the keys)'], placeholder: '1234567' }],
  tried: false,
  every: 500,
  rank: 1,
  good: ['zotero', 'mes références', 'ma bibliographie', 'recherche', 'étude', 'thèse', 'my references'],
  async search(q, { get, limit, key, options }) {
    const out = await get(
      `https://api.zotero.org/users/${encodeURIComponent(options.user)}/items/top?${new URLSearchParams({ q: q.slice(0, 200), qmode: 'everything', limit, format: 'json' })}`,
      {
        headers: { 'Zotero-API-Version': '3', 'Zotero-API-Key': key },
      }
    );
    return list(out).map(({ key: id, data: d }) => ({
      title: d.title || d.shortTitle || id,
      url: d.url || (d.DOI ? `https://doi.org/${d.DOI}` : ''),
      doi: d.DOI,
      content: plain(d.abstractNote || d.note),
      date: d.date,
      authors: list(d.creators).map((c) => c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')),
      type: d.itemType,
      lang: d.language,
    }));
  },
};
