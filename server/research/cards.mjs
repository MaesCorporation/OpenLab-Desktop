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
  return pieces
    .map((p, i) => {
      const about = said[i] / a + (near[i] / b) * 0.6;
      // A figure where the subject is spoken of; a line of a menu has no end of sentence.
      return { ...p, score: (about + (about && figures(p.text).length ? 0.4 : 0)) * (/[.!?…:;|]/.test(p.text) ? 1 : 0.6) };
    })
    .sort((x, y) => y.score - x.score || x.at - y.at)
    .filter((p) => {
      const key = plain(p.text).toLowerCase();
      if (seen.has(key) || p.text.length > left) return false;
      seen.add(key);
      left -= p.text.length;
      return true;
    })
    .sort((x, y) => x.at - y.at)
    .map((p) => p.text);
}

/** @returns {{n:number, title:string, url:string, date:string, limits:string[], passages:string[]}} */
export function cardOf(source, subject, size = 600) {
  const { n, title, url = '', kind, content = '', snippet = '' } = source;
  const text = content || snippet;
  const passages = text.length <= size ? [text].filter(Boolean) : chosen(piecesOf(text), subject, `${title} ${snippet}`, size);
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
  const all = sources.flatMap((x) => piecesOf(x.content || '').map((p) => ({ n: x.n, text: plain(p.text) })));
  const scores = bm25(
    request,
    all.map((p) => p.text)
  );
  const top = Math.max(0, ...scores);
  if (!top) return '';
  let left = size;
  const kept = all
    .map((p, i) => ({ ...p, i, score: scores[i] }))
    .filter((p) => p.score >= top / 2)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .filter((p) => !there.includes(p.text) && p.text.length <= left && ((left -= p.text.length), true))
    .sort((a, b) => a.i - b.i);
  return kept.map((p) => `[S${p.n}] ${p.text}`).join('\n');
}
