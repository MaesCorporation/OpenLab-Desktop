// A passage to replace that is not in the file as it was given. Two mistakes of small models, seen on public projects, are
// understood instead of refused: refused, the same call came back until the work was stopped. Aider merges three versions
// for the same reason (search_replace.py, Apache-2.0); written again here, and stricter: in doubt, null, and it is refused.
import { lineDiff } from './diff.mjs';

const flat = (s) => s.replace(/\r\n/g, '\n');
const linesOf = (s) => flat(s).split('\n');
const back = (text, lines) => {
  const made = lines.join('\n');
  return made === flat(text) ? null : text.includes('\r\n') ? made.replace(/\n/g, '\r\n') : made;
};

/** Where the passage is, in whole lines numbered from 0 (`to` not included), and what they become. null: nowhere, or twice. */
function place(text, old, next, gaps = true) {
  const o = flat(old);
  const at = text.indexOf(o);
  if (at < 0) return gaps ? withGaps(text.split('\n'), old, next) : null;
  if (text.indexOf(o, at + 1) >= 0) return null;
  const line = (i) => text.slice(0, i).split('\n').length - 1;
  const [from, to] = [line(at), line(at + o.replace(/\n$/, '').length) + 1];
  if (!next && o.endsWith('\n')) return { from, to, lines: [] };
  const lines = text.split('\n').slice(from, to).join('\n').replace(o.replace(/\n$/, ''), () => flat(next).replace(/\n$/, '')).split('\n');
  return { from, to, lines };
}

/**
 * It copied the passage and left out some of its lines, or added one. Only what differs between `old` and `next` is done;
 * the lines it forgot stay. One place must begin and end like it and hold nearly all of it; what it removes must be there,
 * and what it adds must not be there already.
 */
function withGaps(file, old, next) {
  const trimmed = (s) => linesOf(s.replace(/^\s*\n|\n\s*$/g, '')).map((l) => l.trimEnd());
  const ends = file.map((l) => l.trimEnd());
  const [o, n] = [trimmed(old), trimmed(next)];
  const told = o.filter(Boolean).length;
  if (told < 4) return null;
  const places = [];
  for (let from = ends.indexOf(o[0]); from >= 0; from = ends.indexOf(o[0], from + 1)) {
    const to = ends.indexOf(o.at(-1), from + 1) + 1;
    if (!to || to - from > o.length * 2) continue;
    // Each line of the passage, by its place in the file.
    const at = new Map(lineDiff(o.join('\n'), ends.slice(from, to).join('\n')).flatMap((l) => (l.type === 'context' ? [[l.old, from + l.new - 1]] : [])));
    if ([...at.keys()].filter((k) => o[k - 1]).length >= told * 0.75) places.push({ from, to, at });
  }
  if (places.length !== 1) return null;
  const { from, to, at } = places[0];
  const known = new Set(at.values());
  const forgotten = new Set(ends.slice(from, to).filter((l, i) => l && !known.has(from + i)));
  const gone = new Set();
  const added = new Map(); // by the line of the file they follow
  let k = 0;
  for (const l of lineDiff(o.join('\n'), n.join('\n'))) {
    if (l.type !== 'add') k = l.old;
    if (l.type === 'context') continue;
    const here = k ? at.get(k) : from - 1;
    if (here === undefined) return null;
    if (l.type === 'remove') {
      // Two lines to remove, with one it forgot between them: what becomes of that one is not known.
      if (gone.has(at.get(k - 1)) && here !== at.get(k - 1) + 1) return null;
      gone.add(here);
    } else {
      if (forgotten.has(l.text)) return null;
      added.set(here, [...(added.get(here) || []), l.text]);
    }
  }
  const lines = [...(added.get(from - 1) || [])];
  for (let i = from; i < to; i++) lines.push(...(gone.has(i) ? [] : [file[i]]), ...(added.get(i) || []));
  return { from, to, lines };
}

/** @returns {string|null} the file, once changed */
export function nearlyThere(text, old, next) {
  const p = place(flat(text), old, next);
  if (!p) return null;
  const file = linesOf(text);
  const lines = [...file.slice(0, p.from), ...p.lines, ...file.slice(p.to)];
  // Its last line gone, one that had no ending: the empty line above it is a line, not the ending of the file.
  if (p.to === file.length && file.at(-1) !== '' && lines.length > 1 && lines.at(-1) === '') lines.push('');
  return back(text, lines);
}

/**
 * A small model that corrects its own change often gives as `old` the text from before it: it means "the original, become
 * this". Done when what changed since is wholly inside this passage or wholly outside, and by it alone.
 * @param {{now:string, past:string[]}} [known] what the file holds since its last change, and held before each one
 * @returns {string|null} the file, once changed; the same text when this change is already made
 */
export function overOwn(known, text, old, next) {
  if (!known || known.now !== text || !old.trim()) return null;
  const now = linesOf(text);
  for (const before of known.past.toReversed().map(flat)) {
    const whole = place(before, old, next, false);
    const p = whole || place(before, old, next);
    if (!p) continue;
    // Where its first and last lines are now. Changed themselves: next to the line before, and the line after.
    const still = new Map(lineDiff(before, now.join('\n')).flatMap((l) => (l.type === 'context' ? [[l.old - 1, l.new - 1]] : [])));
    const size = (lines) => lines.length - (lines.at(-1) === '' ? 1 : 0);
    const from = still.get(p.from) ?? (p.from === 0 ? 0 : still.get(p.from - 1) + 1);
    const to = still.has(p.to - 1) ? still.get(p.to - 1) + 1 : p.to === size(before.split('\n')) ? size(now) : still.get(p.to);
    // Not `from > to`: one of them may not be known.
    if (!(from <= to)) continue;
    // It left some lines out too: if one of them changed since, it would come back over that change.
    const left = before.split('\n').slice(p.from, p.to).filter((l) => l.trim() && !linesOf(old).some((o) => o.trimEnd() === l.trimEnd()));
    if (!whole && left.some((l) => !now.slice(from, to).includes(l))) continue;
    return back(text, [...now.slice(0, from), ...p.lines, ...now.slice(to)]) ?? text;
  }
  return null;
}
