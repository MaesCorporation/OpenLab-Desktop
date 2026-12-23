// What differs between two versions of a table, said the way it is read: which line, which column, before, after. A line
// put in the middle is one line added, not a change of all the lines below it.
import { columnName } from './formulas.mjs';

const MOST = 200;
const value = (s, r, c) => s.shown?.[`${r},${c}`] ?? s.rows[r]?.[c] ?? '';
const words = (v) => typeof v !== 'number' && v !== '' && !/^[-+]?[\d\s.,\u00a0\u202f]+[%€$£]?$/.test(v);
/** The first line names the columns: words only, above something else. */
const headed = (s) => s.rows.length > 1 && s.rows[0].some((v) => v !== '') && s.rows[0].every((v) => v === '' || words(v));

/**
 * Pairs the places of two lists: the same ones first, then between them those with the same name, then in order when as many
 * are left. The others were added or removed.
 * @returns {{a:number, b:number}[]|null} -1: it is not in this list; null: too long to compare
 */
export function align(a, b, nameA = a, nameB = b) {
  const pairs = [];
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) pairs.push({ a: from, b: from++ });
  let [endA, endB] = [a.length, b.length];
  const tail = [];
  while (endA > from && endB > from && a[endA - 1] === b[endB - 1]) tail.unshift({ a: --endA, b: --endB });
  const [n, m] = [endA - from, endB - from];
  if (n * m > 9e6) return null;
  // Longest common subsequence of what is left, from the end.
  const w = m + 1;
  const lcs = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i * w + j] = a[from + i] === b[from + j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  let hole = { a: [], b: [] };
  const inOrder = (x, y) => {
    if (x.length === y.length) x.forEach((p, k) => pairs.push({ a: p, b: y[k] }));
    else pairs.push(...x.map((p) => ({ a: p, b: -1 })), ...y.map((q) => ({ a: -1, b: q })));
  };
  const close = () => {
    let [left, right] = [hole.a, hole.b];
    for (let k = 0; k < left.length; k++) {
      const name = nameA[left[k]];
      const at = name === '' ? -1 : right.findIndex((q) => nameB[q] === name);
      if (at < 0) continue;
      inOrder(left.slice(0, k), right.slice(0, at));
      pairs.push({ a: left[k], b: right[at] });
      [left, right, k] = [left.slice(k + 1), right.slice(at + 1), -1];
    }
    inOrder(left, right);
    hole = { a: [], b: [] };
  };
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && a[from + i] === b[from + j]) {
      close();
      pairs.push({ a: from + i++, b: from + j++ });
    } else if (j >= m || (i < n && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) hole.a.push(from + i++);
    else hole.b.push(from + j++);
  }
  close();
  return [...pairs, ...tail];
}

/** The same formula, wherever its lines went. */
const shape = (f) => f && f.replace(/\$?[A-Z]{1,3}\$?\d+/g, '#');
const widthOf = (s) => s.rows.reduce((n, r) => Math.max(n, r.length), 0);
const listed = (n) => Array.from({ length: n }, (_, i) => i);

function sheetChanges(old, now, sheet) {
  const head = headed(old) && headed(now);
  const columns = head
    ? align(
        listed(widthOf(old)).map((c) => String(value(old, 0, c))),
        listed(widthOf(now)).map((c) => String(value(now, 0, c)))
      )
    : listed(Math.max(widthOf(old), widthOf(now))).map((c) => ({ a: c, b: c }));
  const both = columns.filter((c) => c.a >= 0 && c.b >= 0);
  const text = (s, side) => s.rows.map((_, r) => both.map((c) => value(s, r, c[side])).join('\u0001'));
  const name = (s, side) => s.rows.map((_, r) => String(both.map((c) => value(s, r, c[side])).find((v) => words(v)) ?? ''));
  const names = { a: name(old, 'a'), b: name(now, 'b') };
  const lines = align(text(old, 'a'), text(now, 'b'), names.a, names.b);
  if (!lines) return null;
  const title = (c) => (head && c.b >= 0 ? String(value(now, 0, c.b)) : '');
  const whole = (s, r) => s.rows[r].map((_, c) => value(s, r, c)).filter((v) => v !== '');
  const out = [];
  for (const c of columns) {
    if (c.a < 0) out.push({ kind: 'column+', sheet, where: columnName(c.b), column: String(value(now, 0, c.b)) });
    if (c.b < 0) out.push({ kind: 'column-', sheet, where: columnName(c.a), column: String(value(old, 0, c.a)) });
  }
  for (const l of lines) {
    if (l.a < 0) out.push({ kind: 'row+', sheet, where: String(l.b + 1), values: whole(now, l.b) });
    else if (l.b < 0) out.push({ kind: 'row-', sheet, where: String(l.a + 1), values: whole(old, l.a) });
    else
      for (const c of both) {
        const [before, after] = [value(old, l.a, c.a), value(now, l.b, c.b)];
        if (String(before) === String(after)) continue;
        const formula = shape(now.f?.[`${l.b},${c.b}`]);
        out.push({
          kind: 'cell',
          sheet,
          where: `${columnName(c.b)}${l.b + 1}`,
          // The name of the line, unless it is what changed.
          row: names.a[l.a] === names.b[l.b] && names.b[l.b] !== String(after) ? names.b[l.b] : '',
          column: title(c),
          before,
          after,
          // Nobody wrote it: its formula gives something else.
          ...(formula && formula === shape(old.f?.[`${l.a},${c.a}`]) ? { computed: true } : {}),
        });
      }
  }
  return out;
}

/**
 * @param {{sheets:{name:string, rows:(string|number)[][], shown?:object, f?:object, cut?:boolean}[]}} before
 * @returns {{changes:object[], more:number, cut:boolean}|null} null: not two tables, or too long to compare
 */
export function compareTables(before, after) {
  if (!before.sheets || !after.sheets) return null;
  const changes = [];
  const many = before.sheets.length > 1 || after.sheets.length > 1;
  // By name; a sheet that only changed its name is still the same one when it kept its place.
  const alike = before.sheets.length === after.sheets.length;
  const left = new Set(before.sheets);
  for (const [at, now] of after.sheets.entries()) {
    const renamed = alike && !after.sheets.some((s) => s.name === before.sheets[at].name) ? before.sheets[at] : null;
    const old = before.sheets.find((s) => s.name === now.name) || renamed;
    if (!old) {
      changes.push({ kind: 'sheet+', sheet: now.name, where: now.name });
      continue;
    }
    left.delete(old);
    const found = sheetChanges(old, now, many ? now.name : '');
    if (!found) return null;
    changes.push(...found);
  }
  for (const s of left) changes.push({ kind: 'sheet-', sheet: s.name, where: s.name });
  return { changes: changes.slice(0, MOST), more: Math.max(0, changes.length - MOST), cut: [...before.sheets, ...after.sheets].some((s) => s.cut) };
}
