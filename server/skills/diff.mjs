// What changed between two versions of a skill, line by line, so that an update is read before it is accepted.
const MAX_LINES = 1500;
const AROUND = 2;

/** Every line of both texts, once, in order. */
function everyLine(before, after) {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  if (a.length > MAX_LINES || b.length > MAX_LINES) return null;
  // Longest common subsequence, from the end.
  const w = b.length + 1;
  const lcs = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  const all = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      all.push({ t: ' ', text: a[i] });
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) all.push({ t: '-', text: a[i++] });
    else all.push({ t: '+', text: b[j++] });
  }
  return all;
}

/** Both texts in one, nothing lost: what only one of them says stays, for the user to sort out. */
export const bothTexts = (mine, theirs) => everyLine(mine, theirs)?.map((l) => l.text).join('\n') ?? `${mine.trimEnd()}\n\n${theirs}`;

/** @returns {{t:'+'|'-'|' '|'…', text:string}[]|null} null when the files are too long to compare */
export function diffLines(before, after) {
  const all = everyLine(before, after);
  if (!all) return null;
  const near = new Set();
  all.forEach((l, n) => {
    if (l.t !== ' ') for (let k = n - AROUND; k <= n + AROUND; k++) near.add(k);
  });
  const out = [];
  all.forEach((l, n) => {
    if (near.has(n)) out.push({ t: l.t, text: l.text.slice(0, 500) });
    else if (out.at(-1)?.t !== '…') out.push({ t: '…', text: '' });
  });
  return out;
}

/**
 * @param {Map<string, Buffer>} before
 * @param {Map<string, Buffer>} after
 * @param {(name:string, buf:Buffer) => string} kindOf
 */
export function diffFiles(before, after, kindOf) {
  const changes = [];
  const text = (k) => ['skill', 'text', 'script', 'code'].includes(k);
  for (const [name, buf] of after) {
    const old = before.get(name);
    if (old?.equals(buf)) continue;
    const kind = kindOf(name, buf);
    const lines = text(kind) && (!old || text(kindOf(name, old))) ? diffLines(old ? old.toString('utf-8') : '', buf.toString('utf-8')) : null;
    changes.push({ path: name, kind, change: old ? 'changed' : 'added', lines: lines && !old ? lines.filter((l) => l.t === '+') : lines });
  }
  for (const [name, buf] of before) if (!after.has(name)) changes.push({ path: name, kind: kindOf(name, buf), change: 'removed', lines: null });
  // What runs, or steers the model, first.
  const weight = { script: 0, program: 0, code: 1, skill: 2 };
  changes.sort((a, b) => (weight[a.kind] ?? 3) - (weight[b.kind] ?? 3) || a.path.localeCompare(b.path));
  return { changes, sensitive: changes.some((c) => ['script', 'program', 'code'].includes(c.kind)) };
}
