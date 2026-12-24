// The card of a source: its date, its limits, and the passages of its own text that speak most of the subject. The code makes it, so it
// costs no call to a model, and every passage is a piece of the page, word for word. It depends on the source and on the
// subject only: the same from one call to the next, and the provider can read it again from its cache.
import { tr } from '../i18n.mjs';
import { bm25, dateOf } from './rank.mjs';
import { figures } from './text.mjs';

const PIECE = 240;

/** A text cut between its sentences, in pieces of about `PIECE` characters. Each one is an exact part of the text. */
export function piecesOf(text) {
  const out = [];
  let from = 0;
  const cut = (to) => {
    const piece = text.slice(from, to);
    const at = from + (piece.length - piece.trimStart().length);
    if (piece.trim()) out.push({ at, text: piece.trim() });
    from = to;
  };
  for (const m of text.matchAll(/(?<=[.!?…])\s+|\n+/g)) {
    // A sentence longer than the room: cut between two words.
    while (m.index - from > PIECE * 2) cut(from + (text.slice(from, from + PIECE).search(/\s\S*$/) + 1 || PIECE));
    if (m.index - from >= PIECE * 0.6) cut(m.index);
  }
  while (text.length - from > PIECE * 2) cut(from + (text.slice(from, from + PIECE).search(/\s\S*$/) + 1 || PIECE));
  cut(text.length);
  return out;
}

const plain = (s) => s.replace(/\s+/g, ' ').trim();

/** In a text of law, the article a place belongs to: « within two working days » is nothing without it. '' elsewhere. */
export function articlesOf(text) {
  const heads = [...text.matchAll(/^[^\S\n]*(Article\s+(?:premier|[A-Z]?\.?\s?\d+[\d.-]*(?:\s(?:bis|ter|quater))?))[^\S\n]*$/gm)].map((m) => ({ at: m.index, name: plain(m[1]) }));
  if (heads.length < 5) return () => '';
  // A piece where another article begins already names it.
  return ({ at, text: words }) => (heads.some((h) => h.at > at && h.at < at + words.length) ? '' : heads.findLast((h) => h.at <= at)?.name || '');
}
const under = (name, words) => (name && !words.startsWith(name) ? `(${name}) ${words}` : words);
/** A piece cut in the middle of a sentence takes the next one with it. `take(i)`: false when it has no room. */
const whole = (pieces, i, take) => {
  for (let k = i; take(k) && k + 1 < pieces.length && k < i + 2 && !/[.!?…:;|»”]$/.test(pieces[k].text) && pieces[k + 1].n === pieces[k].n; ) k++;
};

/** The pieces that speak most of the subject, in the order of the page, within `size` characters. */
function chosen(pieces, subject, hint, size) {
  const said = bm25(
    subject,
    pieces.map((p) => p.text)
  );
  // The words of the title and of the search engine: they are in the language of the page, those of the question may not be.
  const near = bm25(
    hint,
    pieces.map((p) => p.text)
  );
  const [a, b] = [Math.max(...said) || 1, Math.max(...near) || 1];
  const seen = new Set();
  let left = size;
  const kept = new Set();
  const take = (i) => {
    const key = plain(pieces[i].text).toLowerCase();
    if (kept.has(i)) return true;
    if (seen.has(key) || pieces[i].text.length > left) return false;
    seen.add(key);
    kept.add(i);
    left -= pieces[i].text.length;
    return true;
  };
  pieces
    .map((p, i) => {
      const about = said[i] / a + (near[i] / b) * 0.6;
      // A figure where the subject is spoken of; a line of a menu has no end of sentence.
      return { i, at: p.at, score: (about + (about && figures(p.text).length ? 0.4 : 0)) * (/[.!?…:;|]/.test(p.text) ? 1 : 0.6) };
    })
    .sort((x, y) => y.score - x.score || x.at - y.at)
    .forEach((p) => whole(pieces, p.i, take));
  return [...kept].sort((x, y) => x - y).map((i) => pieces[i]);
}

/** @returns {{n:number, title:string, url:string, date:string, limits:string[], passages:string[]}} */
export function cardOf(source, subject, size = 600) {
  const { n, title, url = '', kind, content = '', snippet = '' } = source;
  const text = content || snippet;
  const article = articlesOf(text);
  const passages = text.length <= size ? [text].filter(Boolean) : chosen(piecesOf(text), subject, `${title} ${snippet}`, size).map((p) => under(article(p), p.text));
  return {
    n,
    title,
    url,
    date: source.published || (kind === 'document' ? '' : dateOf(source)),
    limits: [
      source.extent === 'summary' && tr('résumé seulement', 'summary only'),
      kind === 'web' && !content && tr('page non lue, extrait du moteur de recherche', 'page not read, extract of the search engine'),
      !text && tr('aucun texte', 'no text'),
    ].filter(Boolean),
    passages,
  };
}

export const cardText = (c) =>
  `[S${c.n}] ${c.title}${c.url ? ` — ${c.url}` : ''}${[c.date, ...c.limits]
    .filter(Boolean)
    .map((x) => ` (${x})`)
    .join('')}\n${c.passages.map(plain).join(' […] ')}`;

/**
 * What the sources say of one precise request, for the end of a message: only what is not in `shown` already.
 * @returns {string} '' when no source speaks of it
 */
export function passagesFor(sources, request, size, shown = '') {
  const there = plain(shown);
  const all = sources.flatMap((x) => {
    const article = articlesOf(x.content || '');
    return piecesOf(x.content || '').map((p) => ({ n: x.n, text: plain(p.text), of: article(p) }));
  });
  const scores = bm25(
    request,
    all.map((p) => p.text)
  );
  const top = Math.max(0, ...scores);
  if (!top) return '';
  let left = size;
  const kept = new Set();
  const take = (i) => {
    const { text } = all[i];
    if (kept.has(i)) return true;
    if (there.includes(text) || text.length > left) return false;
    kept.add(i);
    left -= text.length;
    return true;
  };
  scores
    .map((score, i) => ({ i, score }))
    .filter((p) => p.score >= top / 2)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .forEach((p) => whole(all, p.i, take));
  return [...kept]
    .sort((a, b) => a - b)
    .map((i) => `[S${all[i].n}] ${under(all[i].of, all[i].text)}`)
    .join('\n');
}
