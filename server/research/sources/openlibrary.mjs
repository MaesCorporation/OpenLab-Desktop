// Open Library: books, with their authors and their first year.
// Documentation read on 2026-12-23: https://openlibrary.org/dev/docs/api/search and https://openlibrary.org/developers/api
// (no key; one request a second for who gives no address).
import { tr } from '../../i18n.mjs';
import { lines, list } from './_help.mjs';

export default {
  id: 'openlibrary',
  name: 'Open Library',
  family: 'culture',
  about: ['Livres : titres, auteurs, éditions', 'Books: titles, authors, editions'],
  privacy: ['La recherche part chez Open Library (Internet Archive).', 'The search is sent to Open Library (Internet Archive).'],
  every: 1100,
  rank: 5,
  good: ['livre', 'roman', 'auteur', 'écrivain', 'bibliographie', 'ouvrage', 'édition', 'book', 'novel', 'author'],
  sample: 'beekeeping',
  async search(q, { get, limit, lang }) {
    const { docs } = await get(
      `https://openlibrary.org/search.json?${new URLSearchParams({ q: q.slice(0, 250), limit, lang, fields: 'key,title,author_name,first_publish_year,edition_count,publisher,subject,first_sentence' })}`
    );
    return docs.map((d) => ({
      title: d.title,
      url: `https://openlibrary.org${d.key}`,
      content: lines([
        [tr('Livre', 'Book'), d.title],
        [tr('Auteur', 'Author'), list(d.author_name).slice(0, 5).join(', ')],
        [tr('Première parution', 'First published'), d.first_publish_year],
        [tr('Éditions', 'Editions'), d.edition_count],
        [tr('Éditeurs', 'Publishers'), list(d.publisher).slice(0, 3).join(', ')],
        [tr('Sujets', 'Subjects'), list(d.subject).slice(0, 8).join(', ')],
        [tr('Première phrase', 'First sentence'), list(d.first_sentence)[0]],
      ]),
      full: true,
      date: d.first_publish_year,
      authors: d.author_name,
      type: 'livre',
    }));
  },
};
