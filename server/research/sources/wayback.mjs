// Wayback Machine: the kept copy of a page that is gone. It only answers a question that holds the address of a page.
// Documentation read on 2026-12-23: https://archive.org/help/wayback_api.php (no key, no limit given: one every two seconds).
import { tr } from '../../i18n.mjs';

const ADDRESS = /\bhttps?:\/\/[^\s<>"'«»)\]]+|\b(?:[a-z0-9-]+\.)+(?:fr|com|org|net|eu|info|io|be|ch|ca|gouv\.fr)(?:\/[^\s<>"'«»)\]]*)?/gi;

export default {
  id: 'wayback',
  name: 'Wayback Machine',
  family: 'culture',
  about: ['Copies de pages web disparues, si la question donne leur adresse', 'Copies of web pages that are gone, when the question gives their address'],
  privacy: ['L’adresse de la page part chez Internet Archive.', 'The address of the page is sent to the Internet Archive.'],
  every: 2000,
  rank: 7,
  good: ['page disparue', 'site disparu', 'ancienne version', 'ancien site', 'page supprimée', 'wayback', 'old version', 'page is gone'],
  sample: 'https://example.com',
  async search(q, { get, limit, about }) {
    // The address is in what the user asked, seldom in the few words of a search.
    const out = [];
    for (const address of [...new Set(`${q} ${about}`.match(ADDRESS) || [])].slice(0, limit)) {
      const page = address.replace(/[.,;:!?]+$/, '');
      const { archived_snapshots: kept } = await get(`https://archive.org/wayback/available?${new URLSearchParams({ url: page })}`);
      const copy = kept?.closest;
      if (!copy?.available) continue;
      const at = String(copy.timestamp).slice(0, 8);
      const url = String(copy.url).replace(/^http:/, 'https:');
      out.push({
        title: `${page} (${tr('copie du', 'copy of')} ${at.slice(0, 4)}-${at.slice(4, 6)}-${at.slice(6)})`,
        url,
        read: url,
        date: at,
        type: 'copie de page',
      });
    }
    return out;
  },
};
