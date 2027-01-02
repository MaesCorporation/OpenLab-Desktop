// The numbers of a text, and the check of one answer against what was expected. No model decides anything here.

const plain = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const letter = (c) => Boolean(c && /[\p{L}\p{N}]/u.test(c));

/** As whole words: « 6 » is not in « 16 », but « Sunday » is in « closed on Sundays ». */
function hasWords(answer, wanted) {
  const a = plain(answer);
  const w = plain(wanted);
  if (!w) return false;
  const plural = /\p{L}{4}$/u.test(w) && !/[sx]$/.test(w);
  const ends = (at) => !letter(a[at]) || (plural && /[sx]/.test(a[at]) && !letter(a[at + 1]));
  for (let i = a.indexOf(w); i >= 0; i = a.indexOf(w, i + 1)) if (!(letter(w[0]) && letter(a[i - 1])) && (!letter(w.at(-1)) || ends(i + w.length))) return true;
  return false;
}

/** Numbers written in French or in English: 1 234,5 · 1,234.5 · 3.14 · -2 */
export function numbersIn(s) {
  const out = [];
  for (const m of String(s ?? '').matchAll(/(?<![\p{L}\p{N}.,])[-−]?\d+(?:[   ]\d{3}(?!\d))*(?:[.,]\d+)*/gu)) {
    let t = m[0].replace(/[   ]/g, '').replace('−', '-');
    const marks = t.match(/[.,]/g) || [];
    if (new Set(marks).size === 2) {
      const decimal = marks.at(-1);
      t = t.split(decimal === '.' ? ',' : '.').join('').replace(decimal, '.');
    } else if (marks.length > 1) t = t.replace(/[.,]/g, '');
    else t = t.replace(',', '.');
    out.push(Number(t));
  }
  return out.filter(Number.isFinite);
}

/** Expected texts are separated by « | »: one is enough. @returns {boolean|null} null: for a person to judge */
export function checkAnswer(c, answer) {
  const options = String(c.expected || '')
    .split('|')
    .map((x) => x.trim())
    .filter(Boolean);
  if (c.check === 'human') return null;
  if (c.check === 'contains') return options.some((o) => hasWords(answer, o));
  if (c.check === 'absent') return Boolean(plain(answer)) && !options.some((o) => hasWords(answer, o));
  if (c.check === 'equals') {
    const bare = (s) => plain(s).replace(/^[\s"'«»“”*.]+|[\s"'«»“”*.!]+$/g, '');
    return options.some((o) => bare(o) === bare(answer));
  }
  const [target] = numbersIn(c.expected);
  return numbersIn(answer).some((n) => Math.abs(n - target) <= (Number(c.tolerance) || 0) + 1e-9);
}
