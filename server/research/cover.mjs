// What is answered, and by what: the questions of a study beside the exact passages of the sources that were kept. The
// code decides alone: independent sites, official ones, the date, figures that do not agree. No model is ever asked
// whether a question is answered.
import { tr } from '../i18n.mjs';
import { numbersIn } from '../projects/studies.mjs';
import { disagree } from './build/cross.mjs';
import { piecesOf } from './cards.mjs';
import { dateOf, kindOf, wordsOf } from './rank.mjs';
import { fold } from './text.mjs';

/** A question without a year wants news of today: past these years, one source alone is not enough. */
const OLD = 6;
/** How much of a question its passage must speak of, alone, then with what is around it. */
const ALONE = 0.34;
const AROUND = 0.55;
const PASSAGE = 300;

const plain = (s) => String(s).replace(/\s+/g, ' ').trim();
const yearsIn = (s) => [...new Set(String(s).match(/(?<!\d)(?:19|20)\d\d(?!\d)/g) || [])];
/** The beginning of a word: “électricité” and “électrique”, “éolien” and “éolienne” are one. */
const stem = (w) => w.slice(0, 5);
/** Words of a question that say what kind of answer it wants, not what it is about. */
const ASKING = new Set(
  wordsOf(
    'part pourcentage proportion taux nombre chiffre combien cout prix tarif montant date annee question reponse principal principaux existe evolue evolution change depuis chaque document seulement uniquement apres resultat avaient avait etaient etait selon peut fait faire donne mene venait venu venue provient davantage compte comptent share percentage rate number figure cost price amount year main exist change evolve since result cent'
  ).map(stem)
);
const stems = (s) => [...new Set(wordsOf(s).map(stem))].filter((w) => !ASKING.has(w) && !/^\d+$/.test(w));

const GROWTH =
  /(?<!\p{L})(?:hausse|baisse|progress\p{L}*|augment\p{L}*|recul\p{L}*|croissance|diminu\p{L}*|chut\p{L}*|réduit\p{L}*|bond\p{L}*|increas\p{L}*|ris(?:e|es|en|ing)|rose|grew|growth|fell|drop\p{L}*|declin\p{L}*|up|down)(?!\p{L})[^.%\d]{0,25}[+-]?\d[\d\s.,]*%|(?<!\d\s?)[+−–-]\s?\d[\d\s.,]*%/giu;
/** What an answer must hold: a share, a price, a count, a date. */
const NEEDS = [
  [
    /\b(?:quelle part|parts? (?:de|du|des|d)\b|pourcentage|proportion|taux|share of|what share|percentage|rate of)/,
    (t) => /\d\s*(?:%|pour ?cent\b|per ?cent\b)/i.test(t.replace(GROWTH, ' ')),
  ],
  [/\b(?:cout|coute|prix|tarif|montant|budget|loyers?\b|salaires?\b|cost|price|rents?\b|salary\b|how much does)/, (t) => /\d\s*(?:€|\$|£|euros?\b|dollars?\b|k€)|(?:€|\$|£)\s*\d/i.test(t)],
  [/\b(?:combien|nombre (?:de|d)\b|quantite|how many|how much|number of)/, (t) => /\d/.test(t.replace(/(?<!\d)(?:19|20)\d\d(?!\d)/g, ' '))],
  [/\b(?:quand|quelle date|depuis quand|when)\b/, (t) => yearsIn(t).length > 0],
];
const needOf = (q) => NEEDS.find(([re]) => re.test(fold(q)))?.[1] || (() => true);

/** Two pages of one site are one witness: “fr.site.org” and “www.site.org” too. */
export function siteOf({ url = '', title = '' }) {
  try {
    const parts = new URL(url).hostname.toLowerCase().split('.');
    return parts.slice(/^(?:co|com|org|gov|gob|gouv|gov|ac|edu|net)$/.test(parts.at(-2)) && parts.at(-1).length === 2 ? -3 : -2).join('.');
  } catch {
    return title;
  }
}

/** The questions of a subject without a model: its own ones, else the subject itself. */
export function plainAsks(subject, max) {
  const said = plain(subject).replace(
    /^(?:d['’]après|selon|à partir de|avec|from|according to|using|with) (?:mes|ces|nos|les|my|these|our|the) documents[^,]{0,30},\s*/i,
    ''
  );
  const every = /\b(?:chaque|toutes les|par) an(?:nee)?s?\b|\b(?:each|every|per) year\b/.test(fold(said)) ? yearsIn(said) : [];
  const own = (said.match(/[^?!.;]+\?/g) || [])
    .flatMap((q) => {
      // “This or that for an old house: advantages, limits and costs?”: one question for each, with what it is about.
      const [, lead, list] = /^(.{12,}?)\s*:\s*([^:]+?)\s*\?$/.exec(q.trim()) || [];
      const items = (list || '').split(/\s*,\s*(?:et |and )?|\s+(?:et|and)\s+/).filter(Boolean);
      if (items.length > 1 && items.every((x) => x.split(' ').length < 6)) return items.map((x) => `${x} : ${lead}`);
      // “How did it change, and how many…”: two questions in one sentence.
      return q.split(/,?\s+(?:et|and)\s+(?=(?:combien|comment|pourquoi|quand|qui|où|quel(?:le)?s?|how|why|when|who|where|what|which)\b)/i);
    })
    .map((q) => `${q.replace(/\s*\?$/, '').trim()}${tr(' ?', '?')}`.replace(/^\p{Ll}/u, (c) => c.toUpperCase()))
    .filter((q) => wordsOf(q).length > 1);
  // “And why does it have more?” leans on what comes before: the words of the subject go with it.
  const leans = (q) => (own.length > 1 && stems(q).length < 3 ? { about: said.slice(0, 300) } : {});
  return (own.length ? own : [said.slice(0, 300)])
    .slice(0, max)
    .map((q) => ({ q, searches: [], ...leans(q), ...(every.length && !yearsIn(q).length ? { years: every } : {}) }));
}

/** The words of a search as a model wrote them: no number of its line, no quotes, no “search:” before them. */
const typed = (s) =>
  s
    .replace(/^[\s\-*•\d.)"«“]+|["»”*\s.]+$/g, '')
    .replace(/^(?:recherche|search)(?: web)?\s*:?\s+(?=["«“]|\p{L}+ \p{L})/iu, '')
    .replace(/["«»“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What a model proposed, one line each: “the question ? | the search”. A line without the two is a search only. A question
 * that says almost nothing of the subject is not one of it: small models drift.
 * @returns {{asks:{q:string, searches:string[]}[], searches:string[]}}
 */
export function asksIn(answer, max, subject = '') {
  const about = new Set(stems(subject));
  const near = (q) => !about.size || stems(q).filter((w) => about.has(w)).length >= stems(q).length * 0.4;
  // “Population of Lille in 2026?” when the subject gives no year: a passage without that year would no longer answer.
  const given = new Set(yearsIn(subject));
  const undated = (q) => (subject ? q.replace(/\s+(?:en|in)\s+((?:19|20)\d\d)(?!\d|\s*(?:€|\$|%|euros?\b))/gi, (m, y) => (given.has(y) ? m : '')) : q);
  const asks = [];
  const searches = [];
  for (const line of String(answer || '').split('\n')) {
    const [said, search = ''] = line
      .split('|')
      .map((x) => x.replace(/^[\s\-*•\d.)"«]+|["»*\s]+$/g, '').trim())
      .filter(Boolean);
    const q = said && undated(said);
    if (!q || q.endsWith(':') || q.startsWith('@') || q.length < 6 || q.length > 220 || search.length > 120) continue;
    if (!search) {
      if (q.length < 120) searches.push(typed(q));
    } else if (wordsOf(q).length && near(q) && asks.length < max && !asks.some((a) => fold(a.q) === fold(q))) {
      asks.push({ q, searches: [typed(search)] });
      searches.push(typed(search));
    }
  }
  return { asks, searches };
}

/** The lines “2 | words to search”, each with its question. */
export const searchesFor = (answer, asks) =>
  String(answer || '')
    .split('\n')
    .flatMap((l) => {
      const m = /^\D{0,12}(\d{1,2})\s*[|:.)–-]+\s*(.{6,120})$/.exec(l.trim());
      const ask = m && asks[Number(m[1]) - 1];
      const q = m && typed(m[2].split('|').at(-1));
      return ask && q ? [{ ask, q }] : [];
    });

/**
 * How much of a question a text speaks of; 0 when it is not enough. `there`: its own words, `near`: with what is around it.
 * What makes this question another one than its neighbours must be in the text itself, or it answers a neighbour.
 */
function speaksOf(ask, there, near) {
  let best = 0;
  for (const words of ask.words) {
    const part = (list, has) => list.reduce((n, w) => n + (has(w) ? ask.weight(w) : 0), 0) / (list.reduce((n, w) => n + ask.weight(w), 0) || 1);
    const inside = (w) => there.has(w);
    const mine = words.filter((w) => ask.mine.includes(w));
    if (ask.mine.length && part(mine, inside) < 0.5) continue;
    if (words.length > 2 && words.filter(inside).length < 2) continue;
    const [alone, around] = [part(words, inside), part(words, near)];
    if (alone >= ALONE && around >= AROUND) best = Math.max(best, alone + around);
  }
  return best;
}

/** The best passage of each source for a question. */
function passagesOf(file, ask) {
  const out = [];
  for (const { x, title, pieces } of file) {
    let best = null;
    const years = new Set();
    pieces.forEach((p, i) => {
      // The words of a menu are not a passage.
      if (x.content && !/[.!?…:;%€]/.test(p.text)) return;
      if (!ask.need(p.text) || !ask.numbers.every((n) => p.text.includes(n))) return;
      const when = ask.years.filter((y) => `${pieces[i - 1]?.text || ''} ${p.text} ${x.title} ${x.url}`.includes(y));
      if (ask.years.length && !when.length) return;
      const score = speaksOf(ask, p.stems, (w) => p.stems.has(w) || title.has(w) || pieces[i - 1]?.stems.has(w) || pieces[i + 1]?.stems.has(w));
      if (!score) return;
      for (const y of when) years.add(y);
      if (!best || score > best.score) best = { score, text: p.text };
    });
    if (best) out.push({ x, score: best.score, text: plain(best.text).slice(0, PASSAGE), years });
  }
  return out;
}

/**
 * The same, by way of a sentence of the team that cites its source: “babies” in the page, “newborns” in the question. The
 * sentence must speak of the question, and the code must have found it in its source, words and figures: it is the
 * passage that counts, never the sentence.
 * @param {{text:string, read:{n:number, text:string}[]}[]} told
 */
function throughOf(told, sources, ask) {
  return told.flatMap(({ text, read }) => {
    const there = new Set(stems(text));
    if (!ask.need(text) || !ask.numbers.every((n) => text.includes(n)) || !speaksOf(ask, there, (w) => there.has(w))) return [];
    return read.flatMap((r) => {
      const x = sources.find((s) => s.n === r.n);
      const when = ask.years.filter((y) => `${text} ${r.text} ${x?.title} ${x?.url}`.includes(y));
      if (!x || (ask.years.length && !when.length)) return [];
      const [best] = piecesOf(r.text)
        .map((p) => ({ p, n: stems(p.text).filter((w) => there.has(w)).length + (ask.need(p.text) ? 1 : 0) }))
        .sort((a, b) => b.n - a.n);
      return best ? [{ x, score: 1, told: true, text: plain(best.p.text).slice(0, PASSAGE), years: new Set(when) }] : [];
    });
  });
}

/** The same words published by two sites are one witness. */
const copied = (a, b) => {
  const [p, q] = [new Set(wordsOf(a)), new Set(wordsOf(b))];
  const n = [...p].filter((w) => q.has(w)).length;
  return n / (p.size + q.size - n || 1) > 0.8;
};

/**
 * @param {{q:string, searches?:string[], about?:string, years?:string[]}[]} asks
 *   about: more words, for a question that says little by itself; years: those it asks about without naming them
 * @param {object[]} sources  with their text
 * @param {{own?:boolean, now?:Date}} [o]  own: the study reads the documents of the user only, they are the reference.
 *   told: sentences of the team that the code found in their source
 * @returns {{state:'none'|'partial'|'covered'|'disputed', why:string, cites:number[], said:{n:number, text:string}[]}[]}
 */
export function coverageOf(asks, sources, { own = false, told = [], now = new Date() } = {}) {
  const file = sources
    .filter((x) => x.content || x.snippet)
    .map((x) => ({
      x,
      title: new Set(stems(x.title)),
      pieces: piecesOf(x.content || x.snippet).map((p) => ({ text: p.text, stems: new Set(stems(p.text)) })),
    }));
  const count = new Map();
  let total = 0;
  for (const { pieces } of file)
    for (const p of pieces) {
      total++;
      for (const w of p.stems) count.set(w, (count.get(w) || 0) + 1);
    }
  // A rare word tells more than a common one.
  const weight = (w) => Math.log(1 + (total + 1) / ((count.get(w) || 0) + 1));
  const words = asks.map((a) => stems(`${a.q} ${a.about || ''}`));
  return asks.map((a, i) => {
    const others = new Set(words.filter((_w, k) => k !== i).flat());
    const mine = words[i].filter((w) => !others.has(w));
    const searched = (a.searches || []).map(stems).filter((w) => w.length > 1);
    // The words of its searches are its own too: in another language, they are the only ones.
    const theirs = new Set(asks.filter((b) => b !== a).flatMap((b) => [b.q, ...(b.searches || [])].flatMap(stems)));
    const ask = {
      need: needOf(a.q),
      years: yearsOf(a),
      // In the user's own documents, “under 18” is under 18: another figure answers another question.
      numbers: own ? String(a.q).match(/(?<![\d.,])\d{1,3}(?![\d.,])/g) || [] : [],
      words: [words[i], ...searched].filter((w) => w.length),
      mine: mine.length ? [...new Set([...mine, ...searched.flat().filter((w) => !theirs.has(w))])] : [],
      weight,
    };
    const found = passagesOf(file, ask);
    for (const t of throughOf(told, sources, ask)) if (!found.some((f) => f.x.n === t.x.n)) found.push(t);
    found.sort((p, q) => q.score - p.score || p.x.n - q.x.n);
    return verdict(a, found, { own, now });
  });
}

const COUNTED = /(?:(\p{L}{4,})[^\S\n]*[:=][^\S\n]*)?(?<![\d.,])(\d[\d\u00a0\u202f .,]*\d)(?:[^\S\n]+(\p{L}{4,}))?/gu;
/** One figure is only the other one, rounded. */
const rounded = (a, b) => [1, 2, 3, 4].some((n) => Number(a.toPrecision(n)) === b || Number(b.toPrecision(n)) === a);

/**
 * The documents of the user that do not give the same count of the same thing for the same year: “12 480 visits” here,
 * “12 840 visits” there. Close figures only: two that are far apart rarely speak of one thing.
 * @returns {{a:{n:number, text:string}, b:{n:number, text:string}}[]}
 */
export function documentGaps(sources) {
  const all = sources
    .filter((x) => x.kind === 'document' && x.found_by === 'user' && x.content)
    .flatMap((x) =>
      x.content
        .slice(0, 60_000)
        .split(/\n+|(?<=[.!?])\s+/)
        .flatMap((line) =>
          [...line.matchAll(COUNTED)].flatMap(([, label, figure, unit]) =>
            [unit, label].filter(Boolean).flatMap((w) =>
              numbersIn(figure)
                .filter((v) => v >= 100 && !(Number.isInteger(v) && v >= 1900 && v <= 2100 && !/\s/.test(figure)))
                .map((v) => ({
                  n: x.n,
                  v,
                  unit: stem(wordsOf(w)[0] || ''),
                  years: yearsIn(line).length ? yearsIn(line) : yearsIn(x.title),
                  text: plain(line)
                    .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
                    .replace(/«\s*|\s*»|[“”]/g, '')
                    .slice(0, PASSAGE),
                }))
            )
          )
        )
    );
  const out = [];
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1)) {
      const far = Math.abs(a.v - b.v) / Math.max(a.v, b.v);
      if (a.n === b.n || !a.unit || a.unit !== b.unit || !a.years.some((y) => b.years.includes(y)) || far < 0.01 || far > 0.1 || rounded(a.v, b.v)) continue;
      // Said elsewhere as the other document says it: nothing to report.
      if (out.length < 5 && !out.some((g) => g.a.n === a.n && g.b.n === b.n && g.a.text === a.text))
        out.push({ a: { n: a.n, text: a.text }, b: { n: b.n, text: b.text } });
    }
  return out;
}

const yearsOf = (a) => (a.years?.length ? a.years : yearsIn(a.q));

function verdict(ask, found, { own, now }) {
  const years = yearsOf(ask);
  const all = found.map((f) => {
    const date = f.x.published || (f.x.kind === 'document' ? '' : dateOf(f.x, now));
    const age = date ? now.getFullYear() - Number(date.slice(0, 4)) : 0;
    // A passage about the year asked is never too old for it.
    const old = !years.length && age > OLD;
    return {
      ...f,
      date,
      old,
      read: Boolean(f.x.content),
      first: kindOf(f.x.url) === 'official' || (own && f.x.kind === 'document' && f.x.found_by === 'user'),
    };
  });
  // Beside a passage that says it well, one that hardly speaks of it is not a witness, official or not.
  const top = Math.max(...all.map((f) => f.score));
  const sure = all.filter((f) => f.read && !f.old && (f.told || f.score >= top * 0.7));
  const alone = [];
  for (const f of sure) if (!alone.some((g) => siteOf(g.x) === siteOf(f.x) || copied(g.text, f.text))) alone.push(f);
  const shown = [...new Map([...alone, ...sure.filter((f) => f.first), ...sure, ...all].map((f) => [f.x.n, f])).values()].slice(0, 3);
  const out = (state, why, list = shown) => ({
    state,
    why,
    cites: list.map((f) => f.x.n),
    said: list.map((f) => ({ n: f.x.n, text: f.text })),
  });
  for (const [k, a] of sure.entries()) {
    const b = sure.slice(k + 1).find((f) => siteOf(f.x) !== siteOf(a.x) && disagree(a.text, f.text));
    if (b) return out('disputed', tr('les sources ne donnent pas le même chiffre', 'the sources do not give the same figure'), [a, b]);
  }
  if (!all.length) return out('none', tr('aucun passage exact retrouvé', 'no exact passage was found'));
  const without = years.filter((y) => !all.some((f) => f.years.has(y)));
  if (without.length) return out('partial', tr(`rien pour ${without.join(', ')}`, `nothing for ${without.join(', ')}`));
  if (sure.some((f) => f.first))
    return out('covered', own ? tr('vos documents le disent', 'your documents say it') : tr('une source officielle', 'an official source'));
  if (alone.length > 1) return out('covered', tr(`${alone.length} sites indépendants`, `${alone.length} independent sites`));
  if (alone.length) return out('partial', tr('une seule source', 'one source only'));
  const [f] = all;
  return out(
    'partial',
    f.old && f.read
      ? tr(`source ancienne (${f.date.slice(0, 4)})`, `old source (${f.date.slice(0, 4)})`)
      : tr('page non lue, extrait de recherche seulement', 'page not read, search extract only')
  );
}

export const answered = (a) => a.state === 'covered';
export const stateName = (state) =>
  ({
    none: tr('sans réponse', 'no answer'),
    partial: tr('réponse à confirmer', 'answer to confirm'),
    covered: tr('réponse trouvée', 'answer found'),
    disputed: tr('sources en désaccord', 'sources disagree'),
  })[state];

/** The exact passages of each question, for whoever answers them: what a small model would not find by itself. */
export function passagesText(asks, size) {
  const each = Math.floor(size / (asks.length || 1));
  return asks
    .map((a, i) => {
      let left = each;
      const said = a.said.filter((p) => p.text.length <= left && ((left -= p.text.length), true));
      if (!said.length && a.said.length) said.push({ ...a.said[0], text: a.said[0].text.slice(0, each).replace(/\s+\S*$/, '') });
      return `${i + 1}. ${a.q}${a.state === 'covered' ? '' : ` (${stateName(a.state)})`}\n${said.map((p) => `[S${p.n}] ${p.text}`).join('\n')}`.trim();
    })
    .join('\n');
}

/** What was looked for and not surely found, with the searches made: never “we do not know” without it. */
export const openText = ({ asks = [], gaps = [] }) =>
  [
    ...asks
      .filter((a) => a.state && !answered(a))
      .map((a) => {
        const cites = a.cites.map((n) => ` [S${n}]`).join('');
        const tried = [...new Set(a.searches)].map((q) => tr(`«\u00a0${q}\u00a0»`, `“${q}”`)).join(', ');
        const why =
          a.state === 'none'
            ? tr('Aucun passage exact retrouvé dans les sources', 'No exact passage was found in the sources')
            : `${stateName(a.state).replace(/^./, (c) => c.toUpperCase())}${tr(' :', ':')} ${a.why}`;
        return `- ${a.q}${/[?!.:]$/.test(a.q) ? '' : tr(' :', ':')} ${why}${cites}.${tried ? ` ${tr('Cherché :', 'Searched:')} ${tried}.` : ''}`;
      }),
    ...gaps.map(gapText).map((l) => `- ${l}`),
  ].join('\n');
export const gapText = ({ a, b }) =>
  tr(
    `Vos documents ne donnent pas le même chiffre : « ${a.text} » [S${a.n}], « ${b.text} » [S${b.n}].`,
    `Your documents do not give the same figure: “${a.text}” [S${a.n}], “${b.text}” [S${b.n}].`
  );

/** Two rounds that brought nothing new, no question left, or the rounds of the level: @returns {string} '' to go on */
export function stopOf({ asks, round, rounds, idle }) {
  if (asks.every(answered)) return 'covered';
  if (idle >= 2) return 'idle';
  return round >= rounds ? 'rounds' : '';
}
