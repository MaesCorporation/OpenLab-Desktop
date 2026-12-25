// The facts of a study: one line for each figure and each sentence that was checked, with its value, its unit, its date, its
// passage and its state. The code makes them from the verdicts of the report and from the tables; no model is asked.
//
// Every other result of the study starts from them. A model writes the mark of a fact, {{fait:F12}}, and the code puts the
// value, the unit and the number of the source: the same figure is the same everywhere.
import { getServerLang, tr } from '../i18n.mjs';
import { numbersIn } from '../projects/studies.mjs';
import { fail, iso, short } from './common.mjs';
import { projectOfStudy } from './filing.mjs';
import { bm25, wordsOf } from './rank.mjs';
import { NO_FACTS, firstPass } from './review.mjs';
import { citations, figures, fold, mapSentences, plainOf, readings } from './text.mjs';

export const CHECKED = 'checked';
export const UNSURE = 'unverified';
export const GUESS = 'hypothesis';
export const statusName = (status) =>
  ({ [CHECKED]: tr('vérifié', 'checked'), [UNSURE]: tr('non vérifié', 'not verified'), [GUESS]: tr('hypothèse', 'hypothesis') })[status];

// --- A figure and its unit ----------------------------------------------------------------------------------------

export const NUMBER = /(?<![\p{L}\p{N}.,])[-−]?\d+(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:[.,]\d+)*/gu;
const PER =
  '(?:\\s?/\\s?|\\s+(?:par|per)\\s+)(?:m²|m2|mois|ans?|année|personnes?|habitants?|ménages?|jours?|semaines?|heures?|séances?|months?|years?|person|household|days?|weeks?|hours?|sessions?)';
const PERS = new RegExp(`^(?:${PER}){1,2}(?![\\p{L}\\p{N}])`, 'iu');
const UNIT = new RegExp(
  `^\\s?(?:((?:millions?|milliards?|billions?)(?:\\s?d['’]\\s?|\\s+(?:de|of)\\s+|\\s+)?)?(%|pour ?cents?|per ?cent|[kM]?€|Md ?€|\\$|£|euros?|dollars?|m²|m2|km²|km2|km|kg|tonnes?|[kMGT]?Wh|[kMG]W|litres?|°C|ans|années|mois|semaines?|jours?|heures?|minutes?|years?|months?|weeks?|days?|hours?|m|g|h|min)((?:${PER}){0,2})(\\s+(?:HT|TTC|net|brut))?|(millions?|milliards?|billions?))(?![\\p{L}\\p{N}])`,
  'iu'
);
const SAME = [
  [/^euros?/i, '€'],
  [/^dollars?/i, '$'],
  [/^(?:pour ?cents?|per ?cent)/i, '%'],
  [/^m2/, 'm²'],
  [/^km2/, 'km²'],
];
const tidy = (unit) => SAME.reduce((u, [re, to]) => u.replace(re, to), unit.replace(/\s+/g, ' ').trim());
const SCALE = [
  [/^(?:k)(?=€)/, 1e3],
  [/^(?:M)(?=€)|^millions?\s*(?:d['’]|de |of )?\s*/i, 1e6],
  [/^Md ?(?=€)|^(?:milliards?|billions?)\s*(?:d['’]|de |of )?\s*/i, 1e9],
];
/** “millions d’euros” and “M€” are one unit, a million times the euro. @returns {{scale:number, base:string, per:string}} */
export function unitOf(unit) {
  const s = String(unit || '').trim();
  const [re, scale] = SCALE.find(([r]) => r.test(s)) || [null, 1];
  const rest = tidy(re ? s.replace(re, '') : s);
  const [, base, per] = /^(\S*)\s*(.*)$/.exec(rest);
  const [name, ...by] = base.split('/');
  return {
    scale,
    base: name,
    per: [...by, per]
      .join(' ')
      .replace(/(?:^|\s)(?:par|per)\s+|\//gi, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  };
}
export const isMoney = (unit) => ['€', '$', '£'].includes(unitOf(unit).base);

/** Every figure of a sentence, where it is and its unit. A date, a rank or a number of source is none. */
export function figuresOf(sentence) {
  const s = String(sentence).replace(/\[[^\]\n]{0,60}\]/g, (c) => (/^\[[\sS\d,;]+\]$/i.test(c) ? ' '.repeat(c.length) : c));
  const worth = new Set(figures(s));
  const out = [];
  for (const m of s.matchAll(NUMBER)) {
    const mark = m[0].replace(/[.,]+$/, '');
    let [value] = numbersIn(mark);
    if (!worth.has(value)) continue;
    // “1,200” is a thousand and more in English.
    if (getServerLang() === 'en' && /^\d{1,3}(?:,\d{3})+$/.test(mark)) value = Number(mark.replace(/,/g, ''));
    // “for 10,000 people”: what the figure before it is counted in.
    if (value >= 100 && /^10*$/.test(String(value)) && /(?:(?:pour|per|par|for)\s|\/\s?)$/i.test(s.slice(0, m.index))) continue;
    let end = m.index + mark.length;
    let at = m.index;
    const [whole = '', times = '', name = '', per = '', tax = '', alone = ''] = UNIT.exec(s.slice(end)) || [];
    end += whole.length;
    let unit = alone ? alone.toLowerCase() : name && `${times}${times ? name : tidy(name)}${per}${tax}`.replace(/\s+/g, ' ').trim();
    const before = /([$£€])\s?$/.exec(s.slice(0, at));
    if (before && !isMoney(unit)) {
      at -= before[0].length;
      const by = PERS.exec(s.slice(end))?.[0] || '';
      end += by.length;
      unit = `${unit ? `${unit} ` : ''}${before[1]}${by}`;
    }
    // “Valenciennes (59300)”, “59300 Valenciennes”: a postal code.
    if (!unit && /^\d{5}$/.test(mark) && ((s[m.index - 1] === '(' && s[end] === ')') || /^ \p{Lu}/u.test(s.slice(end)))) continue;
    // “In 2024, 42 %…”: a year beside a share.
    if (!unit && /^(?:19|20)\d\d$/.test(mark)) continue;
    out.push({ value, unit: unit || '', at, end });
  }
  // “between 20 and 30 €”: both are in euros.
  for (let i = out.length - 2; i >= 0; i--)
    if (!out[i].unit && out[i + 1].unit && /^\s*(?:à|et|and|to|ou|or|[-–])\s*$/.test(s.slice(out[i].end, out[i + 1].at))) out[i].unit = out[i + 1].unit;
  return out;
}

/** A value as it is read in the language of OpenLab: “1 200 €”, “€1,200”. */
export function written(value, unit = '') {
  const en = getServerLang() === 'en';
  const { base, scale } = unitOf(unit);
  const cents = isMoney(unit) && scale === 1 && !Number.isInteger(value) ? 2 : 0;
  const n = Number(value)
    .toLocaleString(en ? 'en-US' : 'fr-FR', { minimumFractionDigits: cents, maximumFractionDigits: 6 })
    .replace(/\s/g, ' ');
  if (!unit) return n;
  if (en && isMoney(unit) && !/^[kM]|^Md/.test(unit))
    return `${base}${n}${unit
      .replace(base, '')
      .replace(/\s+/g, ' ')
      .trimEnd()
      .replace(/^(?=[^\s/])/, ' ')}`;
  return `${n}${en && unit.startsWith('%') ? '' : ' '}${unit}`;
}
export const shownOf = (f) => (f.value === null ? f.label : written(f.value, f.unit));

export const near = (a, b) => Math.abs(a - b) <= Math.abs(a) * 1e-9;
/** Is it the same quantity? A unit can be shorter in one of the two: “29 €” beside “29 € par mois”. */
export function alike(a, b) {
  const [x, y] = [unitOf(a.unit), unitOf(b.unit)];
  return near(a.value * x.scale, b.value * y.scale) && fold(x.base) === fold(y.base) && (!x.per || !y.per || fold(x.per) === fold(y.per));
}
/** The words two sentences share, from 0 to 1. */
export function shared(a, b) {
  const cut = (s) =>
    new Set(
      wordsOf(s)
        .filter((w) => !/^\d/.test(w))
        .map((w) => w.slice(0, 6))
    );
  const [p, q] = [cut(a), cut(b)];
  const n = [...p].filter((w) => q.has(w)).length;
  return n / (Math.min(p.size, q.size) || 1);
}
export const speaksOf = (a, b) => shared(a, b) > 0;

// --- Making the facts ---------------------------------------------------------------------------------------------

const yearNear = (text, at) =>
  [...String(text).matchAll(/(?<!\d)(?:19|20)\d\d(?!\d)/g)].map((m) => ({ y: m[0], d: Math.abs(m.index - at) })).sort((a, b) => a.d - b.d)[0]?.y || '';
const RANK = { [CHECKED]: 2, [UNSURE]: 1, [GUESS]: 0 };
const PASSAGE = 600;
const CELLS = 120;

/** The sentences that were compared with their source. What a source contradicts is no fact. */
export function fromChecks(checks, sources) {
  const by = new Map(sources.map((x) => [x.n, x]));
  const out = [];
  for (const c of checks) {
    if (c.verdict === 'contradicted' || c.why === 'computed') continue;
    const cites = c.cites.length ? c.cites : c.add ? [c.add] : [];
    // Written without a source: an estimate of the team, never more.
    const status = !cites.length ? GUESS : ['found', 'confirmed'].includes(c.verdict) ? CHECKED : UNSURE;
    const label = plainOf(c.text).slice(0, 400);
    const all = figuresOf(c.text);
    const proof = (value) => (value === null ? null : c.read.find((r) => readings(r.text).has(value))) || c.read[0];
    const one = (value, unit, at) => {
      const read = proof(value);
      const own = value === null ? cites : c.read.filter((r) => readings(r.text).has(value)).map((r) => r.n);
      const from = own.length ? own : cites;
      const x = by.get(from[0]);
      return {
        label,
        value,
        unit,
        date: yearNear(c.text, at) || String(x?.published || '').slice(0, 10),
        sources: from,
        passage: cites.length ? String(read?.text || '').slice(0, PASSAGE) : '',
        status,
        origin: 'report',
      };
    };
    if (all.length) out.push(...all.map((f) => one(f.value, f.unit, f.at)));
    else if (status === CHECKED && !c.general) out.push(one(null, '', 0));
  }
  return out;
}

/** The figures of a table: each has the names of its line and of its column. */
export function fromTable({ columns, rows }, { status = CHECKED, sure = () => status } = {}) {
  const out = [];
  for (const r of rows)
    columns.forEach((c, i) => {
      if (!i || out.length >= CELLS) return;
      const cell = r[i];
      const head = typeof r[0] === 'number' ? `${columns[0]} ${r[0]}` : String(r[0]);
      const label = plainOf(`${head}, ${c}`);
      const unit = [c, head].map((t) => /\(([^()]{1,20})\)\s*$/.exec(t)?.[1]).find((u) => u && UNIT.test(` ${u}`)) || '';
      const plain = { label, date: yearNear(label, 0), sources: citations(cell), passage: '', origin: 'table', key: `table:${fold(label)}` };
      if (typeof cell === 'number') out.push({ ...plain, value: cell, unit: tidy(unit), status });
      else for (const f of figuresOf(cell ?? '').slice(0, 1)) out.push({ ...plain, value: f.value, unit: f.unit || tidy(unit), status: sure(String(cell)) });
    });
  return out;
}

const PRICED = /\b(?:loyers?|prix|tarifs?|couts?|coute|montants?|budgets?|salaires?|rents?|prices?|costs?|fees?|salary)\b/;
/** What a search limited to one point brought: the exact passages the code found for it. */
export function fromPoints(coverage, sources) {
  const by = new Map(sources.map((x) => [x.n, x]));
  const cut = (s) => new Set(wordsOf(s).map((w) => w.slice(0, 6)));
  return (coverage?.asks || [])
    .filter((a) => String(a.part || '').startsWith('point-'))
    .flatMap((a) => {
      const asked = cut(a.q);
      // Asked for a price, only an amount answers.
      const money = PRICED.test(fold(a.q));
      return (a.said || []).flatMap((p) => {
        const said = [];
        mapSentences(p.text, (s) => (said.push(s), s));
        return said
          .filter((s) => [...cut(s)].filter((w) => asked.has(w)).length >= asked.size * 0.4)
          .flatMap((s) =>
            figuresOf(s)
              .filter((f) => !money || isMoney(f.unit))
              .slice(0, 3)
              .map((f) => ({
                label: short(plainOf(s), 300),
                value: f.value,
                unit: f.unit,
                date: yearNear(s, f.at) || String(by.get(p.n)?.published || '').slice(0, 10),
                sources: [p.n],
                passage: p.text,
                status: a.state === 'covered' ? CHECKED : UNSURE,
                origin: 'point',
                why: `${tr('Cherché :', 'Searched:')} ${a.q}`,
              }))
          );
      });
    });
}

/** The same figure of the same source, said twice, is one fact: the surest and shortest sentence stays. */
export function once(list) {
  const out = [];
  for (const f of list) {
    const same = out.find((g) =>
      f.value === null
        ? g.value === null && fold(g.label) === fold(f.label)
        : g.value !== null &&
          alike(f, g) &&
          (f.sources.some((n) => g.sources.includes(n)) || shared(f.label, g.label) >= 0.6) &&
          !(f.key && g.key && f.key !== g.key)
    );
    if (!same) {
      out.push({ ...f });
      continue;
    }
    const better = RANK[f.status] > RANK[same.status] || (f.status === same.status && !same.key && f.label.length < same.label.length);
    Object.assign(same, better ? { ...f, key: f.key || same.key } : {}, {
      sources: [...new Set([...(better ? f : same).sources, ...(better ? same : f).sources])],
    });
  }
  return out.map((f) => ({ ...f, key: f.key || '' }));
}

/** What made the version that follows: the user, or the code that added a total up again. The study itself says nothing. */
export const HAND = 'hand';
export const COUNT = 'count';
export const byHand = (f) => f.before.at(-1)?.next === HAND;
/** A fact as the report gave it, or as it was in one of its versions. */
export function asMade(f, version = 0) {
  if (version) return version === f.version ? f : { ...f, ...f.before.find((b) => b.version === version) };
  let i = f.before.length;
  while (i > 0 && f.before[i - 1].next) i--;
  return i < f.before.length ? { ...f, ...f.before[i] } : f;
}
const KEPT = ['version', 'value', 'unit', 'status', 'sources', 'date', 'at', 'label', 'why', 'passage'];
/** Another version of a fact, with the one before kept. */
export const changed = (f, patch, next, at) => ({
  ...f,
  ...patch,
  version: f.version + 1,
  at,
  before: [...f.before, { ...Object.fromEntries(KEPT.map((k) => [k, f[k]])), next }].slice(-20),
});

/**
 * The facts as they are now, with the numbers they had: the same fact keeps its own when the study goes on. Another value,
 * another unit or another state is another version, and the earlier ones are kept. A number is never given twice.
 */
export function merged(before, now, at = iso()) {
  const left = [...before];
  const bare = (s) => fold(plainOf(s).replace(NUMBER, ' ')).replace(/\s+/g, ' ');
  const take = (test) => {
    // What the user changed by hand is known again by what the report said, and stays as the user wants it.
    const i = left.findIndex((g) => test(asMade(g)));
    return i < 0 ? null : left.splice(i, 1)[0];
  };
  const kin = (f, g) => f.sources.some((n) => g.sources.includes(n)) || (!f.sources.length && !g.sources.length);
  // The surest resemblance first, for all of them, so that no fact takes the number of another one.
  const found = new Map();
  for (const like of [
    (f, g) => (f.key || g.key ? f.key === g.key : f.value === g.value && f.unit === g.unit && fold(f.label) === fold(g.label)),
    (f, g) => !f.key && !g.key && f.value !== null && g.value !== null && alike(f, g) && (kin(f, g) || shared(f.label, g.label) >= 0.6),
    (f, g) =>
      !f.key && !g.key && (f.value === null) === (g.value === null) && kin(f, g) && (bare(f.label) === bare(g.label) || shared(f.label, g.label) >= 0.85),
  ])
    for (const f of now) {
      const g = !found.has(f) && take((x) => like(f, x));
      if (g) found.set(f, g);
    }
  let last = Math.max(0, ...before.map((f) => f.n));
  const kept = now.map((f) => {
    const g = found.get(f);
    if (!g) return { ...f, n: ++last, version: 1, before: [], gone: false, at };
    if (byHand(g) && !f.given) return { ...g, gone: false };
    const other = g.value !== f.value || g.unit !== f.unit || g.status !== f.status;
    const { value, unit, status, version, sources, date } = g;
    return {
      ...g,
      ...f,
      n: g.n,
      gone: false,
      ...(other
        ? {
            version: version + 1,
            before: [...g.before, { version, value, unit, status, sources, date, at: g.at, ...(f.given ? { next: HAND } : {}) }].slice(-20),
            at,
          }
        : {}),
    };
  });
  // Out of the report now: not given any more, and its number stays its own.
  return [...kept, ...left.map((g) => ({ ...g, gone: g.gone || g.origin !== 'plan' }))].sort((a, b) => a.n - b.n);
}

// --- Their marks in a text ----------------------------------------------------------------------------------------

/** A mark while a text is worked on: no digit in it, nothing a sentence can hold. */
const OPEN = '\ue000';
const CLOSE = '\ue001';
const token = (n) => `${OPEN}${String.fromCharCode(0xe100 + n)}${CLOSE}`;
const TOKEN = /\ue000(.)\ue001/gu;
const DOUBLE = /\{\{+([^{}\n]{0,240})\}+\}/g;
const flagged = /^\s*\*?\((?:non vérifié|not verified|hypothèse|hypothesis)\)\*?/i;
/** The same, inside the brackets that hold the figure: “(1 500 €, hypothèse)”. */
const inside = /^(?:\s*\[S\d+\])*\s*,\s*(?:non vérifié|not verified|hypothèse|hypothesis)\)/i;
const lacks = /^\s*(?:manque|missing|à trouver|to find)\s*:?\s*(.{3,200}?)\s*$/iu;

/**
 * A text of a model, with its figures put by the code: the marks become values, a figure written by hand becomes its fact
 * when it is plainly one, and is said not verified otherwise. The same text can go through it twice.
 * @param {object[]} facts  as in the table: `n`, `value`, `unit`, `status`, `sources`, `label`
 * @param {{own?:Set<number>, bare?:boolean, loose?:boolean, cite?:boolean}} [o]
 *   own: figures the user gave; bare: “F12” alone is a mark too; loose: only the marks, a figure written by hand is left
 * @returns {{text:string, used:number[], unknown:string[], missing:string[], stray:string[], twins:string[]}} twins: “12|the sentence”
 */
export function settle(md, facts, { own = new Set(), bare = false, loose = false, cite = true } = {}) {
  const by = new Map(facts.map((f) => [f.n, f]));
  const out = { used: new Set(), unknown: new Set(), missing: new Set(), stray: new Set(), twins: new Set() };
  const numbers = facts.filter((f) => f.value !== null);
  const marks = (ids, all) =>
    ids
      .map((n) => {
        if (by.has(n)) return token(n);
        out.unknown.add(`F${n}`);
        return all;
      })
      .join(' ');
  const absent = () => tr('(chiffre introuvable)', '(figure not found)');
  let text = String(md ?? '')
    .replace(/[\ue000-\uf8ff]/g, '')
    .replace(DOUBLE, (_all, inside) => {
      const lost = lacks.exec(inside);
      if (lost) {
        out.missing.add(lost[1]);
        return `(${tr('à trouver :', 'to be found:')} ${lost[1]})`;
      }
      const ids = [...inside.matchAll(/F\s?(\d{1,4})\b/gi)].map((m) => Number(m[1]));
      const digits = !ids.length && /^\s*(?:faits?|facts?)\s*:?\s*(\d{1,4})\s*$/i.exec(inside);
      if (digits) ids.push(Number(digits[1]));
      if (ids.length) return marks(ids, absent());
      out.unknown.add(inside.trim());
      return absent();
    })
    .replace(/\{(?:(?:faits?|facts?)\s*:\s*)F?(\d{1,4})\}|\{F(\d{1,4})\}/gi, (_all, a, b) => marks([Number(a || b)], absent()))
    .replace(/[[(]((?:F\d{1,4}(?:\s*[,;]\s*|\s+(?:et|and)\s+)?)+)[\])]/g, (all, list) => (bare ? marks((list.match(/\d+/g) || []).map(Number), '') : all));
  if (bare)
    text = text
      .replace(/(?<![\p{L}\p{N}])(?:faits?|facts?)\s*:\s*F(\d{1,4})(?![\p{L}\p{N}])/giu, (_all, n) => marks([Number(n)], absent()))
      .replace(/(?<![\p{L}\p{N}])F(\d{1,4})(?![\p{L}\p{N}])/gu, (all, n) => (by.has(Number(n)) ? token(Number(n)) : all));

  const wordless = (s) =>
    !/\p{L}{3}/u.test(
      plainOf(s)
        .replace(TOKEN, ' ')
        .replace(/\((?:non vérifié|not verified|hypothèse|hypothesis)\)/gi, ' ')
    );
  const inIt = (s) => [...s.matchAll(TOKEN)].map((m) => by.get(m[1].charCodeAt(0) - 0xe100));
  /** A source a model cites is one of a fact this sentence speaks of. “[S12]” for the fact F12 is a slip of small models. */
  const sourced = (s) => {
    const there = inIt(s);
    const hand = figuresOf(s);
    // A cell that holds a source and nothing else keeps it.
    if (!bare || (wordless(s) && !hand.length && !there.length)) return s;
    return s.replace(/\s*\[S\d+(?:\s*,\s*S\d+)*\]/g, (all) => {
      const kept = [];
      for (const n of (all.match(/\d+/g) || []).map(Number)) {
        const about = (f) => there.includes(f) || (f.value !== null && hand.some((h) => alike(h, f))) || speaksOf(s, f.label);
        const f = by.get(n);
        if (facts.some((x) => x.sources.includes(n) && about(x))) kept.push(` [S${n}]`);
        else if (f && (f.value === null ? speaksOf(s, f.label) : hand.some((h) => alike(h, f)))) kept.push(` [${token(n)}]`);
      }
      return kept.join('');
    });
  };
  /** The figures of a sentence written by hand: each its fact, or a doubt. */
  const byHand = (whole) => {
    if (loose) return whole;
    const written = figuresOf(whole);
    const meant = new Set(inIt(whole));
    // Marks between brackets, as one cites a source: what the sentence already says is not said again.
    const s = whole.replace(/\s*[[(]\s*((?:\ue000.\ue001[\s,;]*(?:(?:et|and)\s+)?)+)[\])]/gu, (_all, list) => {
      const left = inIt(list).filter((f) => f.value === null || (!written.some((h) => alike(h, f)) && inIt(whole).filter((x) => x === f).length < 2));
      const values = left.filter((f) => f.value !== null).map((f) => token(f.n));
      return `${values.length ? ` (${values.join(' ; ')})` : ''}${left
        .filter((f) => f.value === null)
        .map((f) => ` ${token(f.n)}`)
        .join('')}`;
    });
    const cited = citations(s);
    const alone = wordless(s);
    let done = '';
    let from = 0;
    for (const f of figuresOf(s)) {
      const same = numbers.filter((x) => alike(f, x));
      const words = plainOf(s).replace(TOKEN, ' ');
      const sharing = (list) => [...list].sort((a, b) => shared(s, b.label) - shared(s, a.label) || RANK[b.status] - RANK[a.status])[0];
      const exact = same.filter((x) => fold(x.unit) === fold(f.unit));
      const best =
        sharing(same.filter((x) => meant.has(x))) ||
        sharing(same.filter((x) => x.sources.some((n) => cited.includes(n)) || speaksOf(words, x.label))) ||
        // An amount as large and precise as a total of the plan is that total, whatever it is called.
        same.find((x) => x.how === 'sum' && isMoney(x.unit) && Math.abs(x.value) >= 1000) ||
        // A cell with nothing but a figure: its fact, when no other one has it.
        (alone && exact.length === 1 && (f.unit || f.value >= 1000 || !Number.isInteger(f.value)) ? exact[0] : null);
      // “A loss of 500 €” for a result of -500 €: right in its words, and it keeps its state.
      const turned = !best && numbers.find((x) => x.value < 0 && alike(f, { ...x, value: -x.value }) && (meant.has(x) || x.how === 'sum'));
      const after = s.slice(f.end);
      const said = flagged.test(after) || inside.test(after);
      done += s.slice(from, f.at);
      from = f.end;
      if (best) done += token(best.n);
      else if (turned) {
        out.used.add(turned.n);
        done += `${s.slice(f.at, f.end)}${turned.status === CHECKED || said ? '' : ` (${statusName(turned.status)})`}`;
      } else if (own.has(f.value) || said) done += s.slice(f.at, f.end);
      else {
        out.stray.add(s.slice(f.at, f.end).trim());
        done += `${s.slice(f.at, f.end)} (${tr('non vérifié', 'not verified')})`;
      }
    }
    return done + s.slice(from);
  };

  /** The value in the place of its mark; what the sentence already says of it is not said twice. */
  const put = (s) => {
    if (!s.includes(OPEN)) return s;
    // Nothing else in it: a fact without a figure is given whole.
    const alone = !/\p{L}{2}/u.test(plainOf(s).replace(TOKEN, ' '));
    const cited = new Set(citations(s));
    let done = '';
    let rest = s;
    let end = -1;
    for (;;) {
      const at = rest.indexOf(OPEN);
      if (at < 0)
        return (done + rest)
          .replace(/ +([.,])(?=\s|$)/g, '$1')
          .replace(/\(\s*\)/g, '')
          .replace(/\(([^()]*) \((non vérifié|not verified|hypothèse|hypothesis)\)\)/g, '($1, $2)');
      done += rest.slice(0, at);
      const f = by.get(rest.charCodeAt(at + 1) - 0xe100);
      rest = rest.slice(at + 3);
      out.used.add(f.n);
      const fresh = cite ? f.sources.filter((n) => !cited.has(n)).slice(0, 2) : [];
      for (const n of fresh) cited.add(n);
      const source = fresh.map((n) => ` [S${n}]`).join('');
      if (f.value === null) {
        done = alone ? `${done}${f.label.replace(/[\s.]+$/, '')}${source}` : `${done.trimEnd()}${source}`;
        continue;
      }
      // Two marks side by side, or one stuck to a word.
      if (done.length === end) done += ', ';
      else if (/[\p{L}\p{N}]$/u.test(done)) done += ' ';
      const shown = shownOf(f);
      // “89 % ({{F12}})”: the value is there already.
      const said = done.replace(/[\s(]+$/, '');
      const last = figuresOf(said).at(-1);
      if (last && last.end === said.length && alike(last, f)) {
        done = said.slice(0, last.at);
        rest = rest.replace(/^\s*\)/, '');
      }
      const { base, per } = unitOf(f.unit);
      if (/[$£€]\s?$/.test(done) && isMoney(f.unit)) done = done.replace(/[$£€]\s?$/, '');
      // Its unit, said again after the mark.
      const again = UNIT.exec(rest);
      const other = unitOf(tidy(again?.[0] || ''));
      if (again && f.unit && fold(other.base) === fold(base)) rest = rest.slice(per || !other.per ? again[0].length : rest.indexOf(again[2]) + again[2].length);
      else if (per) rest = rest.replace(new RegExp(`^\\s?(?:/\\s?|(?:par|per)\\s+)${per}(?![\\p{L}\\p{N}])`, 'iu'), '');
      const doubt = f.status === CHECKED || inside.test(rest) ? '' : ` (${statusName(f.status)})`;
      const known = flagged.exec(rest)?.[0] || '';
      rest = rest.slice(known.length);
      // Its source is already beside it: the state comes after both.
      const [beside = ''] = /^(?:\s*\[S\d+\])+(?=\s*\*?\()/.exec(rest) || [];
      const late = beside && flagged.exec(rest.slice(beside.length))?.[0];
      if (late) rest = rest.slice(beside.length + late.length);
      done += `${shown}${source}${late ? beside : ''}${doubt}`;
      end = done.length;
    }
  };
  // “89 % ({{F4}})”: the same fact twice in a row is said once.
  const single = (s) => s.replace(/(\ue000.\ue001)((?:\s*\[S\d+\])*)(?:\s*\(\s*\1\s*\)|\s*\1)/gu, '$1$2');
  // At the end of a sentence that says it already, a mark is there as one cites a source.
  const last = (s) => s.replace(/(?<=\p{L}{3}) (\ue000.\ue001)(?=(?:\s*\[S\d+\])*[\s.!?]*$)/u, (all, mark, at) => (s.slice(0, at).includes(mark) ? '' : all));
  // “The rent is 800 € (hypothesis) {{F21}}, {{F22}}.”: marks lined up at the end, as one cites. What the sentence has said goes.
  const tail = (s) =>
    s.replace(/([)\]\d%€$£\ue001]\s*)((?:\ue000.\ue001(?:\s*\[S\d+\])*[\s,;]*)+)([\s.!?]*)$/u, (all, before, list, close, at) => {
      const said = s.slice(0, at + before.length);
      const marks = list.match(/\ue000.\ue001(?:\s*\[S\d+\])*/gu);
      const left = marks.filter((m, i) => !said.includes(m.slice(0, 3)) && marks.findIndex((x) => x.slice(0, 3) === m.slice(0, 3)) === i);
      return left.length === marks.length ? all : `${before.trimEnd()}${left.length ? ` ${left.join(' ')}` : ''}${close}`;
    });
  const each = (s) => {
    const ready = last(single(tail(byHand(sourced(s)))));
    const done = put(ready);
    // Two facts have the same figure: which one is said here is kept, for the day one of them changes (living.mjs).
    for (const f of inIt(ready)) if (f.value !== null && numbers.some((x) => x !== f && alike(x, f))) out.twins.add(`${f.n}|${plainOf(done).slice(0, 200)}`);
    return done;
  };
  let fence = false;
  const line = (l) => {
    if (/^\s*```/.test(l)) fence = !fence;
    if (/^\s*\|/.test(l))
      return l
        .split('|')
        .map((c) => (c.trim() ? each(c) : c))
        .join('|');
    if (fence || /^\s*```/.test(l) || !l.trim()) return l.includes(OPEN) ? put(l) : l;
    return each(l);
  };
  text = mapSentences(text, each, line).replace(TOKEN, '');
  return { text, ...Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]])) };
}

/** A mark written as such in JSON, without quotes, would break it. */
export const quotedMarks = (s) => String(s).replace(/"(?:[^"\\]|\\.)*"|\{\{[^{}"\n]*\}\}/g, (m) => (m[0] === '"' ? m : `"${m}"`));
/** Every word of an answer in JSON, changed; its numbers, its keys and its shape stay. */
export const mapWords = (v, change) =>
  typeof v === 'string'
    ? change(v)
    : Array.isArray(v)
      ? v.map((x) => mapWords(x, change))
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapWords(x, change)]))
        : v;

/** The facts as a model reads them: those that speak most of what is asked, in the room there is. */
export function factLines(facts, query, room) {
  const scores = bm25(
    query,
    facts.map((f) => f.label)
  );
  const top = Math.max(...scores, 0) || 1;
  // What was added up, then what is checked, then a figure rather than a sentence.
  const worth = (f, i) =>
    scores[i] / top + (f.how === 'sum' ? 0.8 : 0) + (f.origin === 'plan' ? 0.2 : 0) + (f.status === CHECKED ? 0.3 : 0) + (f.value === null ? 0 : 0.3);
  const groups = new Map();
  facts.forEach((f, i) => {
    const g = groups.get(f.label) || { list: [], score: 0 };
    g.list.push(f);
    g.score = Math.max(g.score, worth(f, i));
    groups.set(f.label, g);
  });
  let left = room;
  return [...groups.entries()]
    .map(([label, { list, score }]) => {
      const [f] = list;
      const about = [f.date.slice(0, 4), f.status !== CHECKED && statusName(f.status)].filter(Boolean).join(', ');
      const values = list.map((x) => (x.value === null ? `F${x.n}` : `F${x.n} = ${shownOf(x)}`)).join(' ; ');
      const cites = [...new Set(list.flatMap((x) => x.sources))].slice(0, 3).map((n) => `[S${n}]`);
      return { n: f.n, score, line: `- ${values} · ${short(label, 260)}${about ? ` (${about})` : ''}${cites.length ? ` ${cites.join('')}` : ''}` };
    })
    .sort((a, b) => b.score - a.score || a.n - b.n)
    .filter((x) => x.line.length <= left && ((left -= x.line.length + 1), true))
    .sort((a, b) => a.n - b.n)
    .map((x) => x.line)
    .join('\n');
}

// --- Kept with the study ------------------------------------------------------------------------------------------

const read = ({ sources_json, before_json, deps_json, gone, study_id: _s, ...r }) => ({
  ...r,
  gone: Boolean(gone),
  sources: JSON.parse(sources_json),
  before: JSON.parse(before_json),
  from: JSON.parse(deps_json),
});

/** Methods of Research (research.mjs). */
export const facts = {
  _kept(id) {
    return this.sql.prepare('SELECT * FROM research_facts WHERE study_id = ? ORDER BY n').all(id).map(read);
  },
  _keepFacts(id, list) {
    const put = this.sql.prepare(
      `INSERT INTO research_facts (study_id, n, key, label, value, unit, date, sources_json, passage, status, origin, how, why, deps_json, version, before_json, gone, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(study_id, n) DO UPDATE SET key = excluded.key, label = excluded.label, value = excluded.value, unit = excluded.unit, date = excluded.date,
         sources_json = excluded.sources_json, passage = excluded.passage, status = excluded.status, origin = excluded.origin, how = excluded.how, why = excluded.why,
         deps_json = excluded.deps_json, version = excluded.version, before_json = excluded.before_json, gone = excluded.gone, at = excluded.at`
    );
    this.store.tx(() => {
      for (const f of list)
        put.run(
          id,
          f.n,
          f.key || '',
          f.label,
          f.value,
          f.unit,
          f.date,
          JSON.stringify(f.sources),
          f.passage,
          f.status,
          f.origin,
          f.how || '',
          f.why || '',
          JSON.stringify(f.from || []),
          f.version,
          JSON.stringify(f.before),
          f.gone ? 1 : 0,
          f.at
        );
    });
  },

  /** The facts of a study. Made at the first request, for the studies of before too, then followed when it goes on. */
  facts(id) {
    const s = this._row(id);
    const before = this._kept(id);
    // A result has those of its study, as they were when it was made.
    if (s.from_id) return before.filter((f) => !f.gone);
    const sources = this.sources(id, { withText: true });
    const { figures: worked, table, coverage } = s.report;
    const found = [
      ...fromChecks(s.use.quiet && !s.report.checks?.length ? this._claimed(s, sources) : s.report.checks || this._oldChecks(s, sources), sources),
      ...(worked ? fromTable(worked, { status: worked.status === 'differs' || worked.copied ? UNSURE : worked.assumed?.length ? GUESS : CHECKED }) : []),
      ...(table ? fromTable(table, { sure: (cell) => (/non vérifié|not verified/.test(cell) ? UNSURE : CHECKED) }) : []),
      ...fromPoints(coverage, sources),
    ];
    const now = merged(before, once(found));
    if (JSON.stringify(now) !== JSON.stringify(before)) this._keepFacts(id, now);
    return this._kept(id).filter((f) => !f.gone);
  },
  /** One result without a report: no sentence was written, what the team found and the check compared stands for them. */
  _claimed(s, sources) {
    const file = { sources, known: this._known(s), own: new Set(numbersIn(s.question)), lang: getServerLang() };
    return (s.report.claims || [])
      .filter((c) => c.status !== 'contradicted')
      .map((c) => firstPass(`${c.text} ${c.cites.map((n) => `[S${n}]`).join('')}`, file))
      .filter(Boolean);
  },
  /** A report written before each sentence had its verdict: compared now, by the code, and nothing in it changes. */
  _oldChecks(s, sources) {
    const file = { sources, known: this._known(s), own: new Set(numbersIn(s.question)), lang: getServerLang() };
    const out = [];
    for (const x of (s.report.sections || []).filter(
      (x) => x.body && !x.missing && !x.code && x.key !== 'unknown' && !Object.values(NO_FACTS()).includes(x.body)
    ))
      mapSentences(x.body, (raw) => {
        const c = firstPass(raw, file);
        if (c) out.push(c);
        return raw;
      });
    return out;
  },

  /**
   * What a plan supposes, and what the code added up from it: kept with the study, so that the next result says the same.
   * `whole`: what the plan before supposed, and this one does not, is not given any more.
   */
  _assume(id, list, whole = false) {
    const s = this._row(id);
    const home = s.from_id && this.sql.prepare('SELECT 1 FROM research WHERE id = ?').get(s.from_id) ? s.from_id : id;
    if (home !== id) this.facts(home);
    const all = this._kept(home);
    const others = all.filter((f) => f.origin !== 'plan');
    const plain = { date: '', sources: [], passage: '', status: GUESS, origin: 'plan', how: '', why: '', from: [] };
    const next = merged(
      all.filter((f) => f.origin === 'plan'),
      list.map((f) => ({ ...plain, ...f }))
    );
    // The numbers go on after those of all the facts.
    let last = Math.max(0, ...all.map((f) => f.n), ...this._kept(id).map((f) => f.n));
    const known = new Set(all.filter((f) => f.origin === 'plan').map((f) => f.n));
    const keys = new Set(list.map((f) => f.key));
    const taken = next.map((f) => ({ ...f, n: known.has(f.n) ? f.n : ++last, gone: whole && !keys.has(f.key) }));
    for (const x of new Set([home, id])) this._keepFacts(x, x === home ? [...others, ...taken] : taken.filter((f) => keys.has(f.key)));
    return this._kept(id).filter((f) => keys.has(f.key));
  },

  /** Does this step work from the facts, and never from the sources? */
  _byFacts(s, step) {
    return Boolean(s.from_id) || Boolean(step?.kind === 'build' && this._recipe(s)?.facts);
  },
  /** What a member writes from the facts: the code puts the figures, and keeps what was used, missing or unknown. */
  _factual(id, words, o = {}) {
    const s = this._row(id);
    const own = new Set([s.question, s.use.asked, ...(s.use.precise || []).filter((x) => !x.assumed).map((x) => x.a), ...Object.values(s.use.recipe?.answers || {})].flatMap((t) => numbersIn(t)));
    const { text, ...seen } = settle(words, this.facts(id), { own, ...o });
    const b = s.report.build || {};
    // Read a second time, its figure is written: the mark of the model, the first time, said better which fact it was.
    const told = new Set((b.twins || []).map((t) => t.slice(t.indexOf('|'))));
    seen.twins = seen.twins.filter((t) => !told.has(t.slice(t.indexOf('|'))));
    const add = Object.fromEntries(
      Object.entries(seen)
        .map(([k, list]) => [k, [...new Set([...(b[k] || []), ...list])]])
        .filter(([k, list]) => list.length !== (b[k] || []).length)
    );
    if (Object.keys(add).length) this._keep(id, add);
    return text;
  },

  /** What a result says of its own limits: the points it lacks, and the figures that come from no fact. */
  _factLimits(s) {
    const { missing = [], stray = [] } = (this._byFacts(s, { kind: 'build' }) && s.report.build) || {};
    return [
      missing.length > 0 && tr(`Il manque : ${missing.join(' ; ')}.`, `Missing: ${missing.join('; ')}.`),
      stray.length > 0 &&
        tr(
          `Chiffres écrits par le modèle sans fait derrière eux, marqués « non vérifié » : ${stray.slice(0, 12).join(', ')}.`,
          `Figures written by the model with no fact behind them, marked “not verified”: ${stray.slice(0, 12).join(', ')}.`
        ),
    ];
  },
  /** The study a result comes from, for its screen. null: it was deleted. */
  _homeOf(s) {
    const home = this._home(s.id);
    if (home === s.id) return null;
    const h = this._row(home);
    return { id: h.id, title: h.title, status: h.status, searches: this._searches(h), points: h.report.points || [] };
  },

  // --- Another result of a finished study ---

  /** The study a result comes from, or the result itself when that study was deleted. */
  _home(id) {
    const { from_id } = this._row(id);
    return from_id && this.sql.prepare('SELECT 1 FROM research WHERE id = ?').get(from_id) ? from_id : id;
  },
  /** One more result, from the facts: its own small study, without a search. @returns {Promise<string>} its id */
  async makeResult(asked, { recipe } = {}) {
    const id = this._home(asked);
    const s = this._row(id);
    const r = this._resultRecipe(recipe?.id);
    if (!r) throw fail(tr('Ce résultat ne peut pas être fait à partir d’une étude.', 'This result cannot be made from a study.'));
    if (this.running.has(id) || !['done', 'stopped'].includes(s.status))
      throw fail(
        tr('L’étude doit être terminée avant d’en tirer un autre résultat.', 'The study must be finished before another result is made from it.'),
        409
      );
    if (!this.facts(id).length)
      throw fail(
        tr(
          'Cette étude n’a aucun fait à réutiliser : son rapport ne contient rien qui ait été comparé à une source.',
          'This study has no fact to use again: its report has nothing that was compared with a source.'
        ),
        409
      );
    const next = await this._newResult(asked, recipe);
    this.start(next);
    return next;
  },
  /** Its small study, ready to be started. `use`: what the study that leads it says of it (ticked.mjs). */
  async _newResult(asked, recipe, use = {}) {
    const id = this._home(asked);
    const s = this._row(id);
    const r = this._resultRecipe(recipe.id);
    const base = this.facts(id);
    const lead = s.team.find((m) => m.key === 'writer') || s.team[0];
    const next = await this.create({
      question: s.question,
      title: `${r.name[getServerLang() === 'en' ? 1 : 0]}${tr(' : ', ': ')}${s.from_id ? s.use.from.title : s.title}`,
      level: 'quick',
      // The agents of the user who write or code go on with it: they are not lost from one step to the next.
      team: [...new Set(['writer', ...(r.specialists || []), ...s.team.filter((m) => m.agent_id && m.role === 'developer').map((m) => m.role)])].map((role) => {
        const his = s.team.find((m) => m.agent_id && m.role === role && this.agents.raw(m.agent_id));
        return his ? { role, agent_id: his.agent_id, model: his.model } : { role, model: lead.agent_id ? '' : lead.model };
      }),
      use: { web: false, project: false, precise: s.use.precise, readers: s.use.readers },
      project_id: projectOfStudy(this.sql, id),
      freedom: s.freedom,
      recipe,
    });
    const now = this._row(next);
    const summary = s.from_id ? s.use.from.summary : (this._checked(s).find((x) => x.key === 'brief')?.body || '').slice(0, 3000);
    this._set(next, {
      from_id: id,
      use_json: JSON.stringify({ ...now.use, ...use, from: { title: s.from_id ? s.use.from.title : s.title, summary } }),
      report_json: JSON.stringify(s.report.figures ? { figures: s.report.figures } : {}),
    });
    this.store.tx(() => {
      // Its sources keep their numbers, with the passages of the facts only. The user's own documents are read again by the code.
      const passages = (n) => [...new Set(base.filter((f) => f.sources.includes(n) && f.passage).map((f) => f.passage))].join('\n');
      const put = this.sql.prepare(
        `INSERT INTO research_sources (study_id, n, kind, title, url, snippet, content, found_by, status, at, base, published, read_at, extent, doi)
         SELECT ?, n, kind, title, url, '', ?, found_by, status, at, base, published, read_at, extent, doi FROM research_sources WHERE study_id = ? AND n = ?`
      );
      for (const x of this.sources(id, { withText: true })) put.run(next, x.kind === 'document' && x.found_by === 'user' ? x.content : passages(x.n), id, x.n);
      this._keepFacts(next, base);
    });
    return next;
  },
  /** The results made from a study, for its screen. */
  _madeFrom(id) {
    return this.sql
      .prepare('SELECT id FROM research WHERE from_id = ? ORDER BY created_at')
      .all(id)
      .map((r) => {
        const s = this._row(r.id);
        return {
          id: s.id,
          title: s.title,
          recipe: s.use.recipe?.id || '',
          status: s.status,
          awaiting: s.awaiting,
          at: s.finished_at || s.created_at,
          missing: s.report.build?.missing || [],
          due: Boolean(s.report.living?.due),
        };
      });
  },

  // --- One point only ---

  /** A search for one thing that is missing: its questions, its pages, and nothing else is done again. */
  searchPoint(asked, { ask } = {}) {
    const id = this._home(asked);
    const s = this._row(id);
    const q = short(ask, 200);
    if (q.length < 5) throw fail(tr('Dites en quelques mots ce qu’il faut chercher.', 'Say in a few words what to search for.'));
    if (this.running.has(id) || !['done', 'stopped'].includes(s.status)) throw fail(tr('L’étude est déjà au travail.', 'The study is already at work.'), 409);
    // Made from a study that was deleted: it has no search of its own.
    if (s.from_id)
      throw fail(
        tr(
          'L’étude d’origine a été supprimée : ce point ne peut plus être cherché ici.',
          'The first study was deleted: this point can no longer be searched here.'
        ),
        409
      );
    if (!this._searches(s))
      throw fail(
        tr(
          'Cette étude ne cherche nulle part : ni web, ni base. Ajoutez un document, ou lancez une autre étude.',
          'This study searches nowhere: no web, no base. Add a document, or start another study.'
        ),
        409
      );
    if (s.cap_usd > 0 && s.spent_usd >= s.cap_usd) throw fail(tr('Le budget de cette étude est dépensé.', 'The budget of this study is spent.'), 409);
    const step = { kind: 'point', member: s.team.find((m) => m.key === 'researcher')?.key || 'openlab', ask: q };
    this._insert(id, step);
    const now = this._row(id);
    const put = now.steps.findLast((x) => x.kind === 'point' && x.state === 'waiting');
    this._set(id, {
      status: 'paused',
      max_minutes: s.max_minutes && Math.max(s.max_minutes, Math.ceil(s.elapsed_ms / 60_000) + 15),
      report_json: JSON.stringify({
        ...s.report,
        from: { ms: s.elapsed_ms, usd: s.spent_usd },
        points: [...(s.report.points || []), { id: put.id, ask: q, facts: [] }].slice(-30),
        rest: { status: s.status, note: s.note, finished_at: s.finished_at },
      }),
    });
    this.start(id, tr(`Recherche limitée à un point : ${q}`, `Search limited to one point: ${q}`));
    return id;
  },
  async _point(id, step, signal) {
    const before = new Set(this.facts(id).map((f) => f.n));
    const part = `point-${step.id}`;
    const c = await this._rounds(id, this._memberOf(id, step), {
      part,
      asks: [{ q: step.ask, searches: [] }],
      subject: step.ask,
      topic: short(this._row(id).question, 120),
      count: 2,
      rounds: 2,
      signal,
    });
    const found = this.facts(id).filter((f) => !before.has(f.n));
    const mine = c.asks.find((a) => a.part === part);
    const { report } = this._row(id);
    this._set(id, {
      report_json: JSON.stringify({
        ...report,
        points: (report.points || []).map((p) =>
          p.id === step.id ? { ...p, done: true, state: mine?.state || 'none', why: mine?.why || '', facts: found.map((f) => f.n) } : p
        ),
      }),
    });
    this._event(id, 'check', {
      author: 'openlab',
      body: found.length
        ? `${tr(`${found.length} fait(s) ajouté(s) :`, `${found.length} fact(s) added:`)}\n${found.map((f) => `- F${f.n} : ${shownOf(f)} (${statusName(f.status)}) ${f.sources.map((n) => `[S${n}]`).join('')}`).join('\n')}`
        : tr(`« ${step.ask} » : aucun chiffre retrouvé dans un passage exact.`, `“${step.ask}”: no figure was found in an exact passage.`),
      data: { sources: mine?.cites || [] },
    });
  },
  /** Nothing else was asked: the study is over again, and its report is not written again. */
  _backToRest(id) {
    const { report, steps } = this._row(id);
    const { rest, ...left } = report;
    this._end(id, rest?.status || 'done');
    this._set(id, {
      note: rest?.note || '',
      finished_at: rest?.finished_at || iso(),
      report_json: JSON.stringify({
        ...left,
        points: (left.points || []).map((p) => (p.done ? p : { ...p, done: true, state: 'none', why: tr('recherche arrêtée', 'search stopped') })),
      }),
      steps_json: JSON.stringify(steps.filter((x) => x.kind !== 'point' || x.state === 'done')),
    });
  },
};
