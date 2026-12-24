// Reading a source found by a search: one page, as text, through the same network guard as every other request.
import { guardedRequest } from '../security/netguard.mjs';
import { extractDocumentText } from '../rag/extract.mjs';
import { tr } from '../i18n.mjs';
import { pageText } from './text.mjs';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; OpenLab)',
  Accept: 'text/html,application/pdf;q=0.9,text/plain;q=0.8',
  'Accept-Language': 'fr,en;q=0.7',
};

/**
 * EUR-Lex shows its pages only to a browser. The Publications Office of the Union gives the same texts to programs, whole, by
 * their CELEX number. null: this address is not one of them.
 * @returns {null | {url:string, lang:string}}
 */
export function unionText(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(?:^|\.)eur-lex\.europa\.eu$/.test(u.hostname)) return null;
  const path = decodeURIComponent(u.pathname);
  const eli = /\/eli\/(reg|dir|dec)[a-z_]*\/(\d{4})\/(\d{1,4})(?:\/|$)/.exec(path);
  const celex = /CELEX[:/]?\s*(\d{5}[A-Z]{1,2}\d{4}(?:\(\d+\))?(?:-\d{8})?)/i.exec(`${path} ${u.searchParams.get('uri') || ''}`)?.[1] || (eli && `3${eli[2]}${{ reg: 'R', dir: 'L', dec: 'D' }[eli[1]]}${eli[3].padStart(4, '0')}`);
  if (!celex) return null;
  const lang = (/\/(?:legal-content|eli)\/.*?\b([A-Z]{2})(?:\/|$)/.exec(path)?.[1] || u.searchParams.get('locale') || '').toLowerCase();
  return { url: `https://publications.europa.eu/resource/celex/${celex.toUpperCase()}`, lang };
}

/** @returns {Promise<{title:string, text:string}>} */
export async function readPage(url, { signal } = {}) {
  const same = unionText(url);
  if (same) {
    const got = await open(same.url, { signal, headers: { ...HEADERS, 'Accept-Language': [same.lang, 'fr', 'en;q=0.7'].filter((x, i, all) => x && all.indexOf(x) === i).join(',') } }).catch(() => (signal?.throwIfAborted(), null));
    if (got?.text.length > 200) return got;
  }
  return open(url, { signal, headers: HEADERS });
}

async function open(url, { signal, headers }) {
  let at = url;
  // Redirections are followed by hand: each address is checked before it is asked.
  for (let hop = 0; hop < 5; hop++) {
    signal?.throwIfAborted();
    const res = await guardedRequest(at, { headers, timeoutMs: 12_000, maxBytes: 4_000_000 });
    const to = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && to) {
      at = new URL(to, at).href;
      continue;
    }
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') || '';
    if (/pdf/i.test(type)) {
      const { text } = await extractDocumentText({
        filename: 'source.pdf',
        mimeType: 'application/pdf',
        dataBase64: Buffer.from(await res.bytes()).toString('base64'),
      });
      return { title: '', text };
    }
    if (type && !/html|text|xml|json/i.test(type)) throw new Error(tr('type de page non lisible', 'unreadable type of page'));
    const body = await res.text();
    return /html|xml/i.test(type) || /^\s*</.test(body) ? pageText(body) : { title: '', text: body.slice(0, 1_500_000) };
  }
  throw new Error(tr('trop de redirections', 'too many redirections'));
}
