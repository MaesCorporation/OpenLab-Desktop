// What a search may not carry away: the documents of the user. The code compares each search with them before it leaves.
// It sees what is copied: a name, a figure, an address, a piece of sentence. It cannot see an idea said in other words.
import { numbersIn } from '../projects/studies.mjs';
import { flat } from './sources/_help.mjs';

const RUN = 4;
const tokens = (s) => String(s ?? '').match(/[\p{L}\p{N}]+(?:[@._+-][\p{L}\p{N}]+)*/gu) || [];
const line = (s) => ` ${(flat(s).match(/[\p{L}\p{N}]+/gu) || []).join(' ')} `;
/** A year, or a small count, tells nothing of anybody. */
const plainNumber = (n) => Number.isInteger(n) && (Math.abs(n) <= 12 || (n >= 1900 && n <= 2100));

/** Read once for a set of searches: a long document is not read again for each of them. */
export function guardOf(own, open) {
  const mine = own.filter(Boolean);
  if (!mine.length) return () => false;
  const known = new Set(open.flatMap((t) => tokens(t).map(flat)));
  const openLine = open.map(line).join('|');
  const ownLine = mine.map(line).join('|');
  // Always written with a capital: a name. Seen once in small letters, it is a word like another.
  const names = new Map();
  for (const t of mine)
    for (const w of tokens(t)) {
      if (/\d|@/.test(w)) names.set(flat(w), true);
      else if (w.length > 2) names.set(flat(w), (names.get(flat(w)) ?? true) && /^\p{Lu}/u.test(w));
    }
  const figures = new Set(mine.flatMap(numbersIn));
  const said = new Set(open.flatMap(numbersIn));
  /** @returns {boolean} this search holds something that is only in the documents of the user */
  return (query) => {
    if (tokens(query).some((w) => names.get(flat(w)) === true && !known.has(flat(w)) && !(/^\d+$/.test(w) && plainNumber(Number(w))))) return true;
    if (numbersIn(query).some((n) => figures.has(n) && !said.has(n) && !plainNumber(n))) return true;
    const words = line(query).trim().split(' ');
    for (let i = 0; i + RUN <= words.length; i++) {
      const run = ` ${words.slice(i, i + RUN).join(' ')} `;
      if (ownLine.includes(run) && !openLine.includes(run)) return true;
    }
    return false;
  };
}
