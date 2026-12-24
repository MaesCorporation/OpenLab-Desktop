// What a document says, line by line, and how one line of it is changed without touching the others: a paragraph of Word, a
// line of a slide, a row of a table, a line of a page. The changes themselves are done in place by server/files/change.mjs.
import { change } from '../files/change.mjs';
import { Book } from '../files/book.mjs';
import { decode, extOf, readCsv } from '../files/preview.mjs';
import { Deck, Doc } from '../files/words.mjs';

/**
 * @typedef {{text:string, at:object, col?:number, fixed?:boolean}} Cell `at`: where it is; `fixed`: a formula, never written over
 * @typedef {{cells:Cell[], title:string, head?:string[]}} Line `head`: the names of the columns, in a table
 */

const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const isRule = (l) => /^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(l);

/** The lines of a text: Markdown, or a page. */
export function textLines(text) {
  const out = [];
  let head = null;
  let title = '';
  String(text)
    .split('\n')
    .forEach((l, i) => {
      if (!isRow(l)) {
        head = null;
        if (/^\s*#{1,6}\s/.test(l)) title = l.replace(/^[\s#]+/, '');
        out.push({ cells: [{ text: l, at: { i } }], title });
        return;
      }
      if (isRule(l)) return;
      const cells = l.split('|');
      const named = head;
      head ||= cells.map((c) => c.trim());
      out.push({ cells: cells.map((c, col) => ({ text: c, at: { i, col }, col })), title, head: named || [] });
    });
  return out;
}
/** @param {{at:object, text:string}[]} edits */
export function withLines(text, edits) {
  const lines = String(text).split('\n');
  for (const { at, text: now } of edits)
    lines[at.i] =
      at.col === undefined
        ? now
        : lines[at.i]
            .split('|')
            .map((c, col) => (col === at.col ? now : c))
            .join('|');
  return lines.join('\n');
}

const rowsOf = (rows, at, title, fixed = () => false) =>
  rows.map((r, i) => ({
    cells: r.map((v, col) => ({ text: String(v ?? ''), at: at(i, col), col, ...(fixed(i, col) ? { fixed: true } : {}) })),
    title,
    head: i ? rows[0].map((c) => String(c ?? '')) : [],
  }));

/** The lines of a file; null: a kind that is not read here. @returns {Promise<Line[] | null>} */
export async function fileLines(data, name) {
  const ext = extOf(name);
  if (ext === 'docx') {
    const out = [];
    let title = '';
    const words = (b) => b.runs.map((r) => r.t).join('');
    for (const b of (await (await Doc.open(data)).model()).blocks) {
      if (b.kind !== 'table') {
        const text = words(b);
        if (b.kind === 'title') title = text;
        out.push({ cells: [{ text, at: { n: b.n } }], title });
        continue;
      }
      const heads = (b.rows[0] || []).map((c) => c.map((x) => (x.runs ? words(x) : '')).join(' '));
      b.rows.forEach((r, i) =>
        out.push({ cells: r.flatMap((c, col) => c.filter((x) => x.runs).map((x) => ({ text: words(x), at: { n: x.n }, col }))), title, head: i ? heads : [] })
      );
    }
    return out;
  }
  if (ext === 'pptx') {
    const out = [];
    (await Deck.open(data)).model().slides.forEach((s, slide) => {
      const title = s.boxes.find((b) => b.title)?.text.replace(/\n/g, ' ') || '';
      for (const b of s.boxes) b.text.split('\n').forEach((text, i) => out.push({ cells: [{ text, at: { slide, n: b.n, i } }], title }));
      (s.notes || '').split('\n').forEach((text, i) => out.push({ cells: [{ text, at: { slide, notes: true, i } }], title }));
    });
    return out;
  }
  if (/^xls[xm]$/.test(ext)) {
    const book = await Book.open(data);
    return book.sheets.flatMap((s, sheet) => {
      const made = book.formulas(sheet);
      return rowsOf(
        book.values(sheet),
        (r, c) => ({ sheet, r, c }),
        s.name,
        (r, c) => `${r},${c}` in made
      );
    });
  }
  if (ext === 'csv' || ext === 'tsv') return rowsOf(readCsv(decode(data), 1_000_000).rows, (r, c) => ({ r, c }), '');
  return null;
}

/**
 * The same file with these lines changed, and nothing else. `steps`: the text after each of its changes, so that what is
 * between two of them keeps its look.
 * @param {{at:object, text:string, steps?:string[]}[]} edits
 */
export async function withEdits(data, name, edits) {
  const ext = extOf(name);
  if (ext === 'docx')
    return (
      await change(
        data,
        name,
        edits.flatMap(({ at, text, steps = [text] }) => steps.map((t) => ({ op: 'words', n: at.n, text: t })))
      )
    ).data;
  if (ext === 'pptx') {
    const deck = (await Deck.open(data)).model();
    const boxes = new Map();
    const ops = edits.flatMap(({ at, text, steps = [text] }) => {
      const key = `${at.slide}:${at.notes ? 'notes' : at.n}`;
      const s = deck.slides[at.slide];
      if (!boxes.has(key)) boxes.set(key, (at.notes ? s.notes : s.boxes[at.n].text).split('\n'));
      const lines = boxes.get(key);
      return steps.map((t) => {
        lines[at.i] = t;
        return { op: at.notes ? 'notes' : 'box', slide: at.slide, n: at.n, text: lines.join('\n') };
      });
    });
    return (await change(data, name, ops)).data;
  }
  return (
    await change(
      data,
      name,
      edits.map(({ at, text }) => ({ op: 'cell', ...at, v: text }))
    )
  ).data;
}

// --- What the user changed ------------------------------------------------------------------------------------------

const same = (l) => `${l.head ? 'row' : 'line'}\n${l.cells.map((c) => c.text.trim()).join('\n')}`;
const wordsOf = (l) => new Set(l.cells.flatMap((c) => c.text.toLowerCase().match(/\p{L}{3,}/gu) || []));
/** How much two lines look alike, their figures left out. */
function likeness(a, b) {
  const [p, q] = [wordsOf(a), wordsOf(b)];
  if (!p.size || !q.size) return p.size === q.size ? 0.5 : 0;
  return [...p].filter((w) => q.has(w)).length / Math.max(p.size, q.size);
}
const MOST = 4_000_000;

/**
 * Each line of the document as it is now, with the line of the version OpenLab made that it comes from: the same one, or the
 * one the user changed. undefined: the user added it.
 * @returns {Map<Line, Line>}
 */
export function paired(made, now) {
  const [a, b] = [made.map(same), now.map(same)];
  const out = new Map();
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) out.set(now[start], made[start++]);
  let [m, n] = [a.length, b.length];
  while (m > start && n > start && a[m - 1] === b[n - 1]) out.set(now[--n], made[--m]);
  // What is left in the middle: the longest common part, then what changed between two lines that did not.
  const [h, w] = [m - start, n - start];
  const kept = [];
  if (h * w > 0 && h * w <= MOST) {
    const t = Array.from({ length: h + 1 }, () => new Uint32Array(w + 1));
    for (let i = h - 1; i >= 0; i--)
      for (let j = w - 1; j >= 0; j--) t[i][j] = a[start + i] === b[start + j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    for (let i = 0, j = 0; i < h && j < w;)
      if (a[start + i] === b[start + j]) kept.push([start + i++, start + j++]);
      else if (t[i + 1][j] >= t[i][j + 1]) i++;
      else j++;
  }
  let [i, j] = [start, start];
  for (const [x, y] of [...kept, [m, n]]) {
    const left = made.slice(i, x);
    for (const line of now.slice(j, y)) {
      const best = left.map((l, k) => ({ l, k, score: likeness(l, line) })).sort((p, q) => q.score - p.score || p.k - q.k)[0];
      if (!best || best.score < 0.4) continue;
      out.set(line, best.l);
      left.splice(best.k, 1);
    }
    if (x < m) out.set(now[y], made[x]);
    [i, j] = [x + 1, y + 1];
  }
  return out;
}
