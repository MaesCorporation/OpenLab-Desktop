// What a small model writes when it is asked for JSON: read as far as it can be, then checked piece by piece by the code.
import { short } from '../common.mjs';

const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};
/** Lines written as such inside a text, a comma too many: not JSON, and easy to read. */
const mended = (s) => s.replace(/"(?:[^"\\]|\\.)*"/g, (q) => q.replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t')).replace(/,(\s*[}\]])/g, '$1');

/** An answer cut in the middle: up to its last complete piece, then closed. */
function closed(s) {
  const stack = [];
  let quoted = false;
  let best = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') {
      if (stack.pop() !== c) return best;
      if (!stack.length) return s.slice(0, i + 1);
      best = s.slice(0, i + 1) + [...stack].reverse().join('');
    }
  }
  return best;
}

/** @returns {object | any[] | null} the first object or list of an answer */
export function jsonIn(answer) {
  const text = String(answer ?? '');
  const from = text.search(/[{[]/);
  if (from < 0) return null;
  const to = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  const whole = text.slice(from, to + 1);
  const rest = mended(text.slice(from));
  for (const s of [whole, mended(whole), closed(rest)]) {
    const out = s && parse(s);
    if (out && typeof out === 'object') return out;
  }
  return null;
}

/** Words that hold the place of others. Never shown to anybody. */
const PROVISIONAL =
  /lorem ipsum|\bTODO\b|\bTBD\b|\bxxx+\b|\b(?:texte|contenu|titre|description) (?:à|a) (?:remplacer|compl[ée]ter|venir|d[ée]finir)|\bà compléter\b|\b(?:your|insert) [\w ]{0,20}here\b|\bvotre (?:texte|titre|contenu) ici\b|\bplaceholder text\b|\[(?:nom|name|titre|title|texte|text|date|prix|price|ville|city)\b[^\]]*\]|^\s*(?:\.{3}|…)\s*$/i;
export const provisional = (s) => PROVISIONAL.test(String(s ?? ''));

/** One line of plain words: no tag, no Markdown, nothing provisional. '' when there is nothing to keep. */
export function say(v, max = 160) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const t = String(v)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[*_`#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return provisional(t) ? '' : short(t, max);
}
/** The numbers of the sources an answer gives: 3, "S3", "[S3]"… */
export const citesOf = (v, max = 999) =>
  [...new Set((Array.isArray(v) ? v.join(' ') : String(v ?? '')).match(/\d+/g) || [])]
    .map(Number)
    .filter((n) => n > 0 && n <= max)
    .slice(0, 6);
