// The parts of a report read together, by the code: what is said twice, the figures that do not agree from one part to
// another, and the references to a part that does not exist.
import { tr } from '../../i18n.mjs';
import { numbersIn } from '../../projects/studies.mjs';
import { wordsOf } from '../rank.mjs';
import { citations, fold, mapSentences, plainOf } from '../text.mjs';

const UNIT = /(\d[\d\s\u00a0\u202f.,]*)\s*(%|€|\$|£|[\p{L}²³]+)?/gu;
/** The figures of a sentence with what they count: “12 %” and “12 salles” are not one figure. */
const unitOf = (u = '') => (/[%€$£²³]/.test(u) ? u : wordsOf(u)[0]?.replace(/s$/, '') || '');
// “En 2024, 41 %”: two figures, not one.
const measured = (s) => [...plainOf(s).replace(/(\d)[,.]\s+(?=\d)/g, '$1 ; ').matchAll(UNIT)].flatMap((m) => numbersIn(m[1]).map((n) => ({ n, unit: unitOf(m[2]) })));
const isYear = ({ n, unit }) => Number.isInteger(n) && n >= 1900 && n <= 2100 && !unit;
const read = (part, raw) => {
  const text = plainOf(raw);
  const all = measured(raw);
  return {
    part,
    raw,
    text,
    words: new Set(wordsOf(text).filter((w) => !/\d/.test(w))),
    years: all.filter(isYear).map((x) => x.n),
    figures: all.filter((x) => !isYear(x)),
    cites: citations(raw),
  };
};
const common = (a, b) => [...a].filter((w) => b.has(w)).length;
/** The same thing, in almost the same words, with the same figures. */
const same = (a, b) => {
  const n = common(a.words, b.words);
  return n >= 5 && n / (a.words.size + b.words.size - n) >= 0.8 && String(a.figures.map((f) => f.n).sort()) === String(b.figures.map((f) => f.n).sort());
};
/** The same subject and the same year, the same unit, another figure. */
function apart(a, b) {
  const n = common(a.words, b.words);
  if (n < 4 || n / Math.min(a.words.size, b.words.size) < 0.7) return false;
  if (a.years.length && b.years.length && !a.years.some((y) => b.years.includes(y))) return false;
  return a.figures.some((f) => {
    const like = b.figures.filter((g) => g.unit === f.unit);
    return like.length > 0 && like.every((g) => g.n !== f.n) && !a.figures.some((h) => h.unit === f.unit && like.some((g) => g.n === h.n));
  });
}

/** Two passages on the same subject that do not give the same figure. */
export const disagree = (a, b) => apart(read(null, a), read(null, b));

const PART_NUMBER = /\s*(?:\(\s*)?(?:,\s*)?\b(?:voir|cf\.?|see)\s+(?:aussi\s+|also\s+)?(?:la\s+|the\s+)?(?:partie|part|section)\s+(?:n°\s*)?(\d{1,2})\s*\)?/giu;
const PART_NAME =
  /\s*(?:\(\s*)?(?:,\s*)?\b(?:voir|cf\.?|see)\s+(?:aussi\s+|also\s+)?(?:la\s+|the\s+)?(?:partie\s+|part\s+|section\s+)?[«“"]\s*([^»”"]{3,120}?)\s*[»”"]\s*\)?/giu;

/**
 * @param {{key:string, title:string, body:string}[]} parts  in the order they are read; only those that were written
 * @param {number} count  how many parts the report has
 * @param {string[]} titles  every title of the report
 * @returns {{parts:{key:string, body:string}[], repeats:number, references:number, conflicts:{a:object, b:object}[]}}
 */
export function crossCheck(parts, count, titles) {
  const before = [];
  const conflicts = [];
  const names = titles.map((t) => fold(t).replace(/^\d+\.\s*/, ''));
  let repeats = 0;
  let references = 0;
  const out = parts.map((p) => {
    const mine = [];
    const body = mapSentences(p.body, (raw) => {
      let s = raw
        .replace(PART_NUMBER, (all, n) => (Number(n) >= 1 && Number(n) <= count ? all : (references++, '')))
        .replace(PART_NAME, (all, name) => (names.some((t) => t === fold(name).replace(/^\d+\.\s*/, '')) ? all : (references++, '')));
      if (s !== raw) {
        s = s.replace(/\s+([.,])/g, '$1').trim();
        if (!/\p{L}{3}/u.test(s)) return '';
      }
      const now = read(p, s);
      const again = [...before, ...mine].find((x) => same(x, now));
      if (again) {
        repeats++;
        return '';
      }
      const other = before.find((x) => apart(x, now));
      if (other && conflicts.length < 12) conflicts.push({ a: { title: other.part.title, text: other.raw }, b: { title: p.title, text: s } });
      mine.push(now);
      return s;
    });
    before.push(...mine);
    // A part never ends with nothing: what it repeats is then all it had to say.
    return { key: p.key, body: body.trim() ? body.replace(/\n{3,}/g, '\n\n').trim() : p.body };
  });
  return { parts: out, repeats, references, conflicts };
}

export const conflictsText = (list) =>
  list
    .map(({ a, b }) =>
      tr(
        `- « ${a.title} » dit : ${a.text.trim()}\n  « ${b.title} » dit : ${b.text.trim()}`,
        `- “${a.title}” says: ${a.text.trim()}\n  “${b.title}” says: ${b.text.trim()}`
      )
    )
    .join('\n');

/** Three lines for the other parts: its best sentences, those with a source and a figure first. */
export function threeLines(body, max = 160) {
  const all = [];
  mapSentences(body, (raw) => {
    const text = plainOf(raw);
    if (text.length > 25 && !/[:：]$/.test(text))
      all.push({ i: all.length, raw: raw.replace(/\*\*/g, '').trim(), score: (citations(raw).length ? 2 : 0) + (numbersIn(text).length ? 1 : 0) });
    return raw;
  });
  return all
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 3)
    .sort((a, b) => a.i - b.i)
    .map((x) => (x.raw.length > max ? `${x.raw.slice(0, max).replace(/\s+\S*$/, '')}…` : x.raw));
}
