// What changed between two texts, line by line (Myers, "An O(ND) Difference Algorithm", 1986): one line added at the top
// is one line added, not a whole file rewritten.

/** Above this many changes, the middle is said to be replaced whole: exact, only less fine. */
const MAX_D = 4000;

const linesOf = (text) => {
  const t = String(text ?? '');
  if (!t) return [];
  const lines = t.replace(/\r\n/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

/** @returns {{type:'context'|'remove'|'add', text:string}[]} */
function myers(a, b) {
  const [n, m] = [a.length, b.length];
  const whole = () => [...a.map((text) => ({ type: 'remove', text })), ...b.map((text) => ({ type: 'add', text }))];
  if (!n || !m) return whole();
  const limit = Math.min(n + m, MAX_D);
  const off = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const steps = [];
  for (let d = 0; d <= limit; d++) {
    // Only what this step can read again is kept: d + 1 on each side.
    steps.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) return back(a, b, steps, d);
    }
  }
  return whole();
}

function back(a, b, steps, last) {
  const out = [];
  let [x, y] = [a.length, b.length];
  for (let d = last; d >= 0; d--) {
    const v = steps[d];
    const at = (k) => v[k + d + 1];
    const k = x - y;
    const from = d === 0 ? 0 : k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = d === 0 ? 0 : at(from);
    const py = d === 0 ? 0 : px - from;
    while (x > px && y > py) {
      out.push({ type: 'context', text: a[--x] });
      y--;
    }
    if (d === 0) break;
    if (x === px) out.push({ type: 'add', text: b[--y] });
    else out.push({ type: 'remove', text: a[--x] });
  }
  return out.reverse();
}

/**
 * @returns {{type:'context'|'remove'|'add', text:string, old?:number, new?:number}[]} every line, numbered on its side
 */
export function lineDiff(oldText, newText) {
  const [a, b] = [linesOf(oldText), linesOf(newText)];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const same = (list) => list.map((text) => ({ type: 'context', text }));
  const lines = [...same(a.slice(0, start)), ...myers(a.slice(start, a.length - end), b.slice(start, b.length - end)), ...same(a.slice(a.length - end))];
  let [o, n] = [0, 0];
  return lines.map((l) => ({ ...l, ...(l.type === 'add' ? {} : { old: ++o }), ...(l.type === 'remove' ? {} : { new: ++n }) }));
}

/**
 * The same in short: what was added and removed, and only the lines around, for a person or for the trace.
 * @returns {{added:number, removed:number, hunks:{old:number, new:number, lines:object[]}[], cut:boolean}}
 */
export function shortDiff(oldText, newText, { around = 2, maxLines = 400 } = {}) {
  const all = lineDiff(oldText, newText);
  const near = new Uint8Array(all.length);
  let [added, removed] = [0, 0];
  all.forEach((l, i) => {
    if (l.type === 'context') return;
    if (l.type === 'add') added++;
    else removed++;
    near.fill(1, Math.max(0, i - around), i + around + 1);
  });
  const hunks = [];
  let shown = 0;
  let cut = false;
  for (let i = 0; i < all.length; i++) {
    if (!near[i]) continue;
    if (shown >= maxLines) {
      cut = true;
      break;
    }
    if (!i || !near[i - 1]) hunks.push({ old: all[i].old ?? 0, new: all[i].new ?? 0, lines: [] });
    hunks.at(-1).lines.push({ type: all[i].type, text: all[i].text.slice(0, 500) });
    shown++;
  }
  return { added, removed, hunks, cut };
}

/**
 * For the model: the lines around its change, as they are now. A small one forgets the line next to it (a name changed in
 * the import, not in the call). What it has just written is not said again when it is long.
 */
export function nowReads({ hunks }, max = 1200) {
  const out = hunks.map(({ lines }) => {
    const kept = lines.filter((l) => l.type !== 'remove');
    const added = kept.filter((l) => l.type === 'add').length;
    let told = false;
    return kept.flatMap((l) => (l.type !== 'add' || added <= 6 ? [l.text] : told ? [] : ((told = true), ['[…]']))).join('\n');
  });
  const text = out.filter((t) => t.trim()).join('\n--\n');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
