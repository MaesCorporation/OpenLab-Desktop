// Sorting without a model: how much a text speaks of a question (BM25), its date, and the kind of site it comes from.
// Nothing here knows of a study: texts in, scores out.

const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Words that say nothing of a subject, in the two languages of OpenLab. */
const EMPTY = new Set(
  (
    'le la les un une des du de et ou en au aux ce cet cette ces se sa son ses sur par pour avec sans dans que qui quoi dont est sont etre ont avoir il elle ils elles on nous vous je tu ' +
    'ne pas plus moins tres comment pourquoi combien quel quelle quels quelles quand leur leurs mon ma mes ton ta tes votre vos notre nos entre comme mais donc ' +
    'the an of and or in on at to for with without from by is are was were be been has have had it its this that these those how why what which when where who much many do does did not no more less very your our their'
  ).split(' ')
);

/** The words of a text that carry its subject, without accents nor plural. */
export const wordsOf = (s) =>
  (fold(s).match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => w.length > 1 && !EMPTY.has(w))
    .map((w) => (w.length > 4 && !/\d/.test(w) ? w.replace(/[sx]$/, '') : w));

const K = 1.2;
const B = 0.75;
/** BM25: a rare word counts more than a common one, a short text more than a long one. @returns one score for each text */
export function bm25(query, texts) {
  const terms = [...new Set(wordsOf(query))];
  const docs = texts.map((t) => {
    const words = wordsOf(t);
    const count = new Map();
    for (const w of words) count.set(w, (count.get(w) || 0) + 1);
    return { count, size: words.length };
  });
  const mean = docs.reduce((n, d) => n + d.size, 0) / (docs.length || 1) || 1;
  const rare = new Map(
    terms.map((t) => {
      const n = docs.filter((d) => d.count.has(t)).length;
      return [t, Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))];
    })
  );
  return docs.map((d) =>
    terms.reduce((sum, t) => {
      const f = d.count.get(t) || 0;
      return f ? sum + (rare.get(t) * f * (K + 1)) / (f + K * (1 - B + (B * d.size) / mean)) : sum;
    }, 0)
  );
}

const MONTHS = ['janv', 'fevr', 'mars', 'avri', 'mai', 'juin', 'juil', 'aout', 'sept', 'octo', 'nove', 'dece'];
const MONTHS_EN = ['janu', 'febr', 'marc', 'apri', 'may', 'june', 'july', 'augu', 'sept', 'octo', 'nove', 'dece'];
const NAMES =
  'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december';
const DATES = [
  [/(?<!\d)(20\d\d|19\d\d)[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])(?!\d)/, (m) => [m[1], m[2], m[3]]],
  [new RegExp(`(?<!\\d)(0?[1-9]|[12]\\d|3[01])(?:er|st|nd|rd|th)? (?:of )?(${NAMES}),? (20\\d\\d|19\\d\\d)(?!\\d)`), (m) => [m[3], m[2], m[1]]],
  [new RegExp(`(?<!\\p{L})(${NAMES}) (0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?,? (20\\d\\d|19\\d\\d)(?!\\d)`, 'u'), (m) => [m[3], m[1], m[2]]],
  [/(?<!\d)(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/(20\d\d|19\d\d)(?!\d)/, (m) => [m[3], m[2], m[1]]],
];
const monthOf = (m) => (/^\d/.test(m) ? Number(m) : Math.max(MONTHS.indexOf(m.slice(0, 4)), MONTHS_EN.indexOf(m.slice(0, 4))) + 1);

/** When a page says it was written: in its address, beside “published” or “updated”, else near its beginning. '' when it does not. */
export function dateOf({ url = '', title = '', content = '', snippet = '' }, now = new Date()) {
  // The day it is here, or already elsewhere: just after midnight, a page of today is not one of tomorrow.
  const here = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const today = [here, now.toISOString().slice(0, 10)].sort().at(-1);
  const first = (s) => {
    const found = DATES.map(([re, order]) => [re.exec(s), order])
      .filter(([m]) => m)
      .sort((a, b) => a[0].index - b[0].index);
    for (const [m, order] of found) {
      const [y, month, d] = order(m);
      const date = `${y}-${String(monthOf(month)).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (date <= today) return date;
    }
    return '';
  };
  const text = fold((content || snippet).slice(0, 6000));
  const said = /publie|mise? a jour|modifie|published|updated|posted/g;
  const beside = [...text.matchAll(said)].map((m) => first(text.slice(m.index, m.index + 60).split('\n')[0])).filter(Boolean);
  if (first(url) || beside.length) return first(url) || beside.sort().at(-1);
  const year = /(?<!\d)20\d\d(?!\d)/.exec(title)?.[0] || '';
  return first(text.slice(0, 800)) || (year && year <= today.slice(0, 4) ? year : '');
}

/** What the address tells of a site: a public body, a study, an encyclopedia, or a place where anyone writes. '' otherwise. */
export function kindOf(url = '') {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
  const is = (re) => re.test(host);
  if (
    is(/(?:^|\.)(?:gouv|gov|gob|govt|admin)(?:\.[a-z]{2,3})?$|\.(?:int|mil)$|(?:^|\.)europa\.eu$|(?:^|\.)(?:insee|service-public|has-sante|ameli|ademe)\.fr$/)
  )
    return 'official';
  if (is(/\.edu(?:\.[a-z]{2})?$|\.ac\.[a-z]{2}$|(?:^|\.)(?:doi|arxiv|openalex|cochrane|plos)\.org$|(?:^|\.)hal\.science$|(?:^|\.)nature\.com$/)) return 'study';
  if (is(/(?:^|\.)(?:wikipedia|wikidata)\.org$|(?:^|\.)britannica\.com$/)) return 'reference';
  if (is(/(?:^|\.)(?:reddit|quora|facebook|instagram|tiktok|pinterest|youtube|x|twitter|linkedin)\.com$|(?:^|\.)youtu\.be$|^forum\.|\.forum/)) return 'open';
  return '';
}
/**
 * How much of a page is kept, in characters. A text of law is kept whole: its article 22 is far beyond the first ones, and only
 * the passages that speak of the question are given to a model (cards.mjs).
 */
export const roomFor = (url) => (kindOf(url) === 'official' ? 1_500_000 : 60_000);
const KINDS = { official: 0.3, study: 0.3, reference: 0.15, open: -0.4 };

/**
 * The best first. What cannot be told apart keeps the order it came in.
 * @param {{url?:string, title?:string, snippet?:string, content?:string, prior?:number}[]} items
 *   prior: what is already known of it, usually from 0 to 1, such as its place in the answer of a search engine
 */
export function rank(items, query, { now = new Date() } = {}) {
  const words = bm25(
    query,
    items.map((x) => `${x.title || ''} ${x.title || ''} ${(x.content || x.snippet || '').slice(0, 6000)}`)
  );
  const top = Math.max(...words) || 1;
  // Asked about a year: the page that has it in its title or its address is about it.
  const years = String(query).match(/(?<!\d)(?:19|20)\d\d(?!\d)/g) || [];
  return items
    .map((x, i) => {
      const date = dateOf(x, now);
      const age = date ? now.getFullYear() - Number(date.slice(0, 4)) : null;
      const fresh = age === null ? 0 : age <= 1 ? 0.15 : age <= 3 ? 0.05 : age > 8 ? -0.1 : 0;
      const about = years.some((y) => `${x.title} ${x.url}`.includes(y)) ? 0.2 : 0;
      return { x, i, score: words[i] / top + (KINDS[kindOf(x.url)] || 0) + fresh + about + (x.prior || 0) * 0.4 };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ x }) => x);
}
