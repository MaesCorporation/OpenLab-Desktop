// Reading a source found by a search: one page, as text, through the same network guard as every other request.
import { guardedRequest } from '../security/netguard.mjs';
import { extractDocumentText } from '../rag/extract.mjs';
import { tr } from '../i18n.mjs';

// --- A web page as text: a scan of its tags, never shown as a page ---

const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'template', 'nav', 'footer', 'form', 'iframe', 'button', 'select']);
const BLOCK = new Set([
  'p',
  'div',
  'br',
  'li',
  'ul',
  'ol',
  'tr',
  'table',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'section',
  'article',
  'header',
  'main',
  'aside',
  'dt',
  'dd',
  'blockquote',
  'pre',
  'title',
]);
const ENTITY = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  euro: '€',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ecirc: 'ê',
  ccedil: 'ç',
  ugrave: 'ù',
  ocirc: 'ô',
  icirc: 'î',
  acirc: 'â',
  rsquo: '’',
  lsquo: '‘',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  deg: '°',
  middot: '·',
};
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e) => {
    if (e[0] !== '#') return ENTITY[e.toLowerCase()] ?? all;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
  });

export function pageText(html) {
  const s = String(html || '');
  let out = '';
  let title = '';
  let inTitle = false;
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const piece = lt < 0 ? s.slice(i) : s.slice(i, lt);
    if (inTitle) title += piece;
    else out += piece;
    if (lt < 0) break;
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      i = end < 0 ? s.length : end + 3;
      continue;
    }
    const gt = s.indexOf('>', lt);
    if (gt < 0) break;
    const closing = s[lt + 1] === '/';
    const name = /^[a-z][a-z0-9]*/i.exec(s.slice(lt + (closing ? 2 : 1), lt + 14))?.[0].toLowerCase() || '';
    i = gt + 1;
    if (name === 'title') inTitle = !closing;
    if (BLOCK.has(name)) out += '\n';
    if (!closing && SKIP.has(name) && s[gt - 1] !== '/') {
      const end = s.toLowerCase().indexOf(`</${name}`, i);
      i = end < 0 ? s.length : s.indexOf('>', end) + 1 || s.length;
    }
  }
  const tidy = (t) =>
    decode(t)
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  return { title: tidy(title).slice(0, 200), text: tidy(out) };
}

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
