// What the code can say of the words of a model: what it thought is taken out, a figure that comes from nowhere is seen.
import { numbersIn } from '../verify/numbers.mjs';

/** Without the thinking some models leave in their answer. */
export const spoken = (s) => {
  const t = String(s || '');
  const end = t.lastIndexOf('</think>');
  return (end >= 0 ? t.slice(end + 8) : t).trim();
};

const CITE = /\[\s*(?:S\s*)?\d+(?:\s*[,;]\s*(?:S\s*)?\d+)*\s*\]/gi;
const sentences = (s) =>
  String(s)
    .split(/(?<=[.!?…](?:\s*\[[^\]]*\])*)\s+(?=[\p{Lu}«"(\d*-])|\n+/u)
    .map((x) => x.trim())
    .filter(Boolean);

/** Figures worth a source: a share, a price, a count. Not a year, a rank, a week of a plan or a size of company. */
const figures = (s) => {
  const t = String(s)
    .replace(CITE, ' ')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/(?:[≤≥<>]\s*|\b(?:semaines?|weeks?|jours?|days?|étapes?|steps?)\s+)\d+(?:\s*[-–‑]\s*\d+)?/gi, ' ')
    .replace(/\d+\s*[-–‑]\s*\d+\s*(?:salariés|employees|jours|days|semaines|weeks|mois|months)/gi, ' ');
  const strong = new Set([...t.matchAll(/([-−]?\d[\d\s.,]*)\s*(?:%|€|\$|euros?|dollars?|millions?|milliards?|billions?)/gi)].flatMap((m) => numbersIn(m[1])));
  return numbersIn(t).filter((n) => strong.has(n) || !Number.isInteger(n) || (Math.abs(n) > 12 && !(n >= 1900 && n <= 2100)));
};

/** The figures of an answer that are in nothing that was read or asked: worked out, or made up. */
export function strayFigures(answer, texts) {
  const there = new Set(texts.flatMap((t) => numbersIn(String(t))));
  return [...new Set(sentences(String(answer).replace(/https?:\/\/\S+/g, ' ')).flatMap(figures))].filter((n) => !there.has(n));
}

const ASKS =
  /calcul|chiffr(?:e|age)|tableau|budget|co[uû]te?|combien|mensualit|rentab|pr[ée]vision|projection|simul|estime|total|excel|xlsx?|csv|marge|amorti|int[ée]r[êe]ts|pourcent|par mois|par an|comput|forecast|how much|table|spreadsheet|per month|per year|margin|instal?ment|break.?even/i;
const TABLES = /\b(xlsx?|excel|csv)\b/i;

/** Is there something to compute, with something to compute it from? */
export const toCompute = (question, documents = '') =>
  ASKS.test(question) && (numbersIn(question).length >= 2 || (TABLES.test(question) && (numbersIn(question).length > 0 || numbersIn(documents).length > 3)));
