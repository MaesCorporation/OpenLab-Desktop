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

/** Where each article of a text of law begins. */
const headsOf = (text) =>
  [...text.matchAll(/^[^\S\n]*(Article\s+(?:premier|[A-Z]?\.?\s?\d[\d.-]*(?:\s(?:bis|ter|quater))?))[^\S\n]*$/gm)].map((m) => ({
    at: m.index,
    name: plain(m[1]),
  }));
/** In a text of law, the article a place belongs to: « within two working days » is nothing without it. '' elsewhere. */
export function articlesOf(text) {
  const heads = headsOf(text);
  if (heads.length < 5) return () => '';
  // A piece where another article begins already names it.
  return ({ at, text: words }) => (heads.some((h) => h.at > at && h.at < at + words.length) ? '' : heads.findLast((h) => h.at <= at)?.name || '');
}
const under = (name, words) => (name && !words.startsWith(name) ? `(${name}) ${words}` : words);
/** A piece cut in the middle of a sentence takes the next one with it. `take(i)`: false when it has no room. */
const whole = (pieces, i, take) => {
  for (let k = i; take(k) && k + 1 < pieces.length && k < i + 2 && !/[.!?…:;|»”]$/.test(pieces[k].text) && pieces[k + 1].n === pieces[k].n;) k++;
};

const ASKS_WHEN =
  /\bdelais?\b|\bquand\b|\bcombien de (?:temps|jours|mois)\b|\becheances?\b|\bdeadlines?\b|\bhow (?:long|soon|fast)\b|\btime ?(?:limits?|frames?)\b|\bwhen\b/;
const A_TIME =
  /(?<![\p{L}\d])(?:\d{1,3}|une?|deux|trois|quatre|cinq|six|sept|huit|dix|quinze|trente|one|two|three|four|five|seven|eight|ten|fifteen|thirty)\s(?:heures?|jours?|semaines?|mois|ans?|annees?|hours?|(?:working |business |calendar )?days?|weeks?|months?|years?)(?!\p{L})/u;
const flat = (x) => plain(x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());
/**
 * A long text of law answers in one article, found by its title and its words; its introduction says the same words everywhere
 * and rules nothing. Asked for a time, the sentences of this article that give one come first. [] for any other text.
 */
export function lawPassages(text, subject, size) {
  const heads = headsOf(text);
  if (heads.length < 5) return [];
  // An amended or annexed text can repeat a number: only what has a body counts.
  const all = heads
    .map((h, i) => ({ ...h, body: text.slice(h.at, heads[i + 1]?.at ?? Math.min(text.length, h.at + 20_000)) }))
    .filter((a) => a.body.length > 120);
  if (!all.length) return [];
  const words = bm25(
    subject,
    all.map((a) => a.body)
  );
  const titles = bm25(
    subject,
    all.map((a) => a.body.split('\n').slice(1, 4).join(' ').slice(0, 250))
  );
  const [w, t] = [Math.max(...words) || 1, Math.max(...titles) || 1];
  if (w === 1 && t === 1 && !words.some(Boolean)) return [];
  const best = all.map((a, i) => ({ a, score: words[i] / w + titles[i] / t })).sort((x, y) => y.score - x.score || x.a.at - y.a.at)[0].a;
  const pieces = piecesOf(best.body);
  const said = bm25(
    subject,
    pieces.map((p) => p.text)
  );
  const top = Math.max(...said) || 1;
  const when = ASKS_WHEN.test(flat(subject));
  const kept = new Set();
  let left = size;
  const take = (i) => {
    if (kept.has(i)) return true;
    if (pieces[i].text.length > left) return false;
    kept.add(i);
    left -= pieces[i].text.length;
    return true;
  };
  pieces
    // A time can be cut from its number: the end of a piece is read with the start of the next one.
    .map((p, i) => ({ i, score: said[i] / top + (when && A_TIME.test(flat(`${p.text} ${pieces[i + 1]?.text.slice(0, 30) || ''}`)) ? 1 : 0) + (i ? 0 : 0.5) }))
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .forEach((p) => whole(pieces, p.i, take));
  return [...kept].sort((x, y) => x - y).map((i) => under(best.name, pieces[i].text));
}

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
  const law = text.length > 20_000 ? lawPassages(text, subject, size * 3) : [];
  const passages = law.length
    ? law
    : text.length <= size
      ? [text].filter(Boolean)
      : chosen(piecesOf(text), subject, `${title} ${snippet}`, size).map((p) => under(article(p), p.text));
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
