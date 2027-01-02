// A file of the user is written back as it was, but for what changes. Read as UTF-8, an older file (Windows-1252, common
// for French programs and texts) lost every accent at the first small edit, and a file with two kinds of line endings was
// rewritten whole. Other agents have the same failure (OpenCode, issues 45924 and 57308; Claude Code, issue 117271).
import { isUtf8 } from 'node:buffer';
import { tr } from '../i18n.mjs';
import { lineDiff } from './diff.mjs';

/** From 0x80 to 0x9F; elsewhere a byte is its own character. Five have none, and keep their number: nothing is lost. */
const HIGH = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';
const CHARS = Array.from({ length: 256 }, (_, b) => (b >= 0x80 && b <= 0x9f ? HIGH[b - 0x80] : String.fromCharCode(b)));
const BYTES = new Map(CHARS.map((c, b) => [c, b]));

export const decodeText = (data) => (isUtf8(data) ? data.toString('utf-8') : Array.from(data, (b) => CHARS[b]).join(''));

/** @returns {Buffer|null} null: a character of this text does not exist in Windows-1252 */
function oldBytes(text) {
  const out = Buffer.alloc(text.length);
  for (let i = 0; i < text.length; i++) {
    const b = BYTES.get(text[i]);
    if (b === undefined) return null;
    out[i] = b;
  }
  return out;
}

/** The text with the line endings the file had: only for a file that has both kinds, the lines that did not change keep theirs. */
export function sameEndings(before, after) {
  const all = before.match(/\r?\n/g) || [];
  if (new Set(all).size < 2) return after;
  const breaks = after.split('\n').length - 1;
  const ends = before.split(/\r?\n/).map((_, i) => all[i]);
  let out = '';
  let last = all[0];
  // A line in place of another one ends like it; one that is added, like the one before. The last line may have no ending.
  for (const l of lineDiff(before, after)) {
    if (l.old) last = ends[l.old - 1] || last;
    if (l.new) out += l.text + (l.new <= breaks ? last : '');
  }
  return out;
}

/**
 * What to write for a file that held `data`.
 * @param {boolean} [whole] the text replaces everything: UTF-8 when its characters need it. If not, it is refused.
 */
export function encodeLike(data, text, { shown = '', whole = false } = {}) {
  if (!data?.length || isUtf8(data)) return Buffer.from(text);
  const bytes = oldBytes(text);
  if (bytes || whole) return bytes || Buffer.from(text);
  const odd = [...text].find((c) => !BYTES.has(c));
  throw new Error(
    tr(
      `Rien n’a changé : ${shown} est écrit dans un ancien format (Windows-1252), où « ${odd} » n’existe pas. Écris-le autrement, ou convertis d’abord le fichier en UTF-8.`,
      `Nothing changed: ${shown} is written in an old format (Windows-1252), where "${odd}" does not exist. Write it otherwise, or convert the file to UTF-8 first.`
    )
  );
}
