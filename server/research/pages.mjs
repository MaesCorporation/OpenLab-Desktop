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

/** @returns {Promise<{title:string, text:string}>} */
export async function readPage(url, { signal } = {}) {
  let at = url;
  // Redirections are followed by hand: each address is checked before it is asked.
  for (let hop = 0; hop < 5; hop++) {
    signal?.throwIfAborted();
    const res = await guardedRequest(at, { headers: HEADERS, timeoutMs: 12_000, maxBytes: 4_000_000 });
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
    return /html|xml/i.test(type) || /^\s*</.test(body) ? pageText(body) : { title: '', text: body.slice(0, 200_000) };
  }
  throw new Error(tr('trop de redirections', 'too many redirections'));
}
