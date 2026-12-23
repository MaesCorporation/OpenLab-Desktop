// Gallica: the books, newspapers and archives put online by the BnF.
// Documentation read on 2026-12-23: https://api.bnf.fr/fr/api-gallica-de-recherche (no key; stop when it answers 429).
// What is found is the record of a document: its text is on Gallica.
import { tr } from '../../i18n.mjs';
import { lines, plain, plainQuery, tag, tags } from './_help.mjs';

export default {
  id: 'gallica',
  name: 'Gallica (BnF)',
  family: 'culture',
  about: ['Livres, presse et archives anciennes de la BnF', 'Old books, newspapers and archives of the BnF'],
  privacy: ['La recherche part chez la BnF.', 'The search is sent to the BnF.'],
  every: 1500,
  wait: 45_000,
  rank: 3,
  good: ['presse ancienne', 'archive', 'manuscrit', 'siècle', 'gravure', 'journal ancien', 'histoire', 'patrimoine', 'carte postale', 'gallica'],
  sample: 'moulin',
  async search(q, { get, limit }) {
    const url = `https://openapi.bnf.fr/recherche/sru/gallica/1.0.0/sru?${new URLSearchParams({ version: '1.2', operation: 'searchRetrieve', query: `gallica all "${plainQuery(q)}"`, startRecord: 1, maximumRecords: limit })}`;
    const xml = await get(url, { as: 'text', timeout: 25_000 });
    return tags(xml, 'record').map(({ in: r }) => ({
      title: tag(r, 'title'),
      url: tags(r, 'identifier')
        .map((x) => plain(x.in))
        .find((x) => /^https?:/.test(x)),
      content: lines([
        [tr('Titre', 'Title'), tag(r, 'title')],
        [
          tr('Auteur', 'Author'),
          tags(r, 'creator')
            .map((x) => plain(x.in))
            .join(' ; '),
        ],
        [tr('Éditeur', 'Publisher'), tag(r, 'publisher')],
        ['Date', tag(r, 'date')],
        [
          'Type',
          tags(r, 'type')
            .map((x) => plain(x.in))
            .join(', '),
        ],
        [
          'Description',
          tags(r, 'description')
            .map((x) => plain(x.in))
            .join(' '),
        ],
        [
          tr('Sujet', 'Subject'),
          tags(r, 'subject')
            .map((x) => plain(x.in))
            .join(', '),
        ],
      ]),
      date: tag(r, 'date'),
      type: tag(r, 'type'),
      lang: /^(?!san)[a-z]{3}/i.exec(tag(r, 'language'))?.[0].toLowerCase(),
    }));
  },
};
