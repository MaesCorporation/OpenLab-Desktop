// Paperless-ngx: the documents of the user, on their own server.
// Documentation read on 2026-12-23: https://docs.paperless-ngx.com/api/ (header « Authorization: Token … »; `query` searches
// the text of the documents). Not tried for real: it needs a server.
import { list } from './_help.mjs';

export default {
  id: 'paperless',
  name: 'Paperless-ngx',
  family: 'culture',
  about: ['Vos documents numérisés, sur votre serveur Paperless-ngx', 'Your scanned documents, on your Paperless-ngx server'],
  privacy: [
    'La recherche part à votre serveur. Ce qui est trouvé est lu par les modèles de l’étude.',
    'The search is sent to your server. What is found is read by the models of the study.',
  ],
  key: { name: ['Jeton Paperless-ngx', 'Paperless-ngx token'], url: 'https://docs.paperless-ngx.com/api/' },
  options: [{ id: 'address', label: ['Adresse de votre serveur', 'Address of your server'], placeholder: 'http://192.168.1.10:8000', address: true }],
  home: true,
  tried: false,
  every: 200,
  rank: 1,
  good: ['paperless', 'mes documents', 'mes factures', 'facture', 'contrat', 'courrier', 'my documents', 'invoice'],
  sample: 'facture',
  async search(q, { get, limit, key, options }) {
    const base = options.address.replace(/\/+$/, '');
    const { results } = await get(`${base}/api/documents/?${new URLSearchParams({ query: q.slice(0, 200), page_size: limit })}`, {
      headers: { Authorization: `Token ${key}`, Accept: 'application/json' },
    });
    return list(results).map((d) => ({ title: d.title, content: d.content, full: true, date: d.created_date || d.created, type: 'document', url: '' }));
  },
};
