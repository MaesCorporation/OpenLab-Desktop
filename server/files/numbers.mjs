// A number of a workbook as its author wants it read: "1,234.50 €", not "1234.5". Dates and percentages are written
// where the cells are read (preview.mjs).
import { tr } from '../i18n.mjs';

/** The formats Excel does not write in the file. */
const BUILT_IN = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  37: '#,##0;(#,##0)',
  38: '#,##0;(#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;(#,##0.00)',
};
export const codeOf = (id, codes) => codes[id] || BUILT_IN[id] || '';

/** Its parts: words kept as they are, and the drawing of the number. Null when it is not a plain number. */
const read = new Map();
function parts(code) {
  if (read.has(code)) return read.get(code);
  const out = [];
  let part = { before: '', digits: '', after: '' };
  let odd = false;
  for (const [t] of code.matchAll(/"[^"]*"|\[[^\]]*\]|\\.|_.|\*.|;|[#0?][#0?,]*(?:\.[#0?]+)?,*|\.[#0?]+|[^"[\\_*;#0?]/g)) {
    if (t === ';') {
      out.push(part);
      part = { before: '', digits: '', after: '' };
    } else if (/^[#0?.]/.test(t)) {
      odd ||= Boolean(part.digits);
      part.digits = t;
    } else {
      const money = /^\[\$([^\]-]*)/.exec(t);
      // Colours, conditions and gaps are not written; a letter outside quotes is a date, an exponent or General.
      const word = money ? money[1] : /^[[*]/.test(t) ? '' : t[0] === '_' ? '' : t[0] === '\\' ? t[1] : t[0] === '"' ? t.slice(1, -1) : t;
      odd ||= !money && t.length === 1 && /[a-z@/%?]/i.test(t);
      part[part.digits ? 'after' : 'before'] += word;
    }
  }
  out.push(part);
  const good = !odd && out[0].digits && !/^\[[<>=]/.test(code) ? out : null;
  if (read.size > 2000) read.clear();
  read.set(code, good);
  return good;
}

/** @returns {string} '' when the format says nothing more than the number itself */
export function writtenAs(n, code) {
  const all = code && Number.isFinite(n) ? parts(code) : null;
  if (!all) return '';
  const minus = n < 0;
  const own = minus && all.length > 1;
  const part = own ? all[1] : n === 0 && all.length > 2 ? all[2] : all[0];
  const { before, digits, after } = part;
  if (!digits) return `${before}${after}`;
  const [whole, decimals = ''] = digits.replace(/,+$/, '').split('.');
  const value = Math.abs(n) / 1000 ** /,*$/.exec(digits)[0].length;
  const text = value.toLocaleString(tr('fr-FR', 'en-US'), {
    minimumIntegerDigits: Math.min(20, Math.max(1, (whole.match(/0/g) || []).length)),
    minimumFractionDigits: Math.min(20, (decimals.match(/0/g) || []).length),
    maximumFractionDigits: Math.min(20, decimals.length),
    useGrouping: whole.includes(','),
  });
  return `${minus && !own ? '-' : ''}${before}${text}${after}`.trim();
}
