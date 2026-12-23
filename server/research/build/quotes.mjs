// Quotes, invoices, price lists: their lines read and added up by the code. A total that is not the sum of its lines is said,
// and so is a work that one of them leaves out.
import { tr } from '../../i18n.mjs';
import { numbersIn } from '../../projects/studies.mjs';
import { wordsOf } from '../rank.mjs';
import { fold } from '../text.mjs';

const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
/** A cell that holds one amount, with or without its currency. */
const amountOf = (c) => {
  const t = String(c)
    .replace(/(?:€|\$|£|\beuros?\b|\beur\b|\bht\b|\bttc\b)/gi, ' ')
    .replace(/\u00a0|\u202f/g, ' ')
    .trim();
  if (!/^[-−]?\d[\d\s.,]*$/.test(t)) return NaN;
  // “1,250.00” and “1.250,00” are read by numbersIn; “1,250” alone would be 1.25: an amount with three figures after a comma is thousands.
  if (/^[-−]?\d{1,3}(?:[.,]\d{3})+$/.test(t)) return Number(t.replace('−', '-').replace(/[.,]/g, ''));
  return numbersIn(t)[0] ?? NaN;
};
const KINDS = [
  ['sub', /^sous[- ]total|^sub-?total|^total (?:lot|partie|intermediaire)/],
  ['ttc', /\bttc\b|toutes taxes|net a payer|total (?:a payer|due)|grand total|amount due|incl(?:uding|\.)? (?:vat|tax)/],
  ['ht', /\btotal (?:general )?(?:ht|h\.t)|\bht\b.*total|total hors taxe|total net|excl(?:uding|\.)? (?:vat|tax)|^total\b/],
  ['vat', /\btva\b|\bvat\b|\btaxes?\b/],
  ['less', /remise|rabais|discount|avoir\b/],
  ['aside', /acompte|deposit|solde|reste a|validite|devis n|siret|telephone|\btel\b/],
];

/** The cells of a line: a table, or words then an amount at the end. */
function cellsOf(line) {
  const t = line.trim();
  if (/^\|?[\s:|-]+\|?$/.test(t)) return [];
  if (t.includes('|'))
    return t
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
  if (/;|\t/.test(t)) return t.split(/;|\t/).map((c) => c.trim());
  // Words, dots, then an amount that has its currency or its cents.
  const m =
    /^(.*?\p{L}.*?)[\s.:…]*?(?<![\p{L}\d.,])([-−]?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?|[-−]?\d+(?:[.,]\d{1,3})*)\s*(€|\$|£|euros?|eur)?(?:\s*(?:ht|ttc))?\s*$/iu.exec(
      t
    );
  return m && (m[3] || /[.,]\d{2}$/.test(m[2])) ? [m[1].trim(), m[2]] : [];
}

/**
 * @param {string} text
 * @returns {{lines:{label:string, amount:number, qty?:number, unit?:number}[], ht:number|null, vat:number|null, ttc:number|null, rate:number|null, less:number}}
 */
export function quoteOf(text) {
  const out = { lines: [], ht: null, vat: null, ttc: null, rate: null, less: 0 };
  for (const raw of String(text).split(/\r?\n/)) {
    const cells = cellsOf(raw.replace(/\*\*/g, ''));
    const label = cells
      .find((c) => /\p{L}{2}/u.test(c) && Number.isNaN(amountOf(c)))
      ?.replace(/^[-*•\d.)\s]+(?=\p{L})/u, '')
      .trim();
    const numbers = cells
      .filter((c) => c !== label)
      .map(amountOf)
      .filter(Number.isFinite);
    if (!label || !numbers.length) continue;
    const amount = numbers.at(-1);
    const kind = KINDS.find(([, re]) => re.test(fold(label)))?.[0];
    if (kind === 'ht' || kind === 'ttc') out[kind] = amount;
    else if (kind === 'vat') {
      out.vat = (out.vat || 0) + amount;
      const rate = /(\d{1,2}(?:[.,]\d{1,2})?)\s*%/.exec(raw)?.[1];
      if (rate) out.rate = Number(rate.replace(',', '.'));
    } else if (kind === 'less') out.less += Math.abs(amount);
    else if (!kind) out.lines.push({ label, amount, ...(numbers.length >= 3 ? { qty: numbers.at(-3), unit: numbers.at(-2) } : {}) });
  }
  return out;
}
export const isQuote = (q) => q.lines.length >= 2 && (q.ht !== null || q.ttc !== null);

/** What does not add up in one quote, in plain words. A cent for each line is rounding. */
export function errorsOf(q, name, money = (n) => String(round(n))) {
  const out = [];
  const gap = 0.011 * Math.max(3, q.lines.length);
  const far = (a, b) => Math.abs(a - b) > gap;
  const sum = round(q.lines.reduce((n, l) => n + l.amount, 0) - q.less);
  for (const l of q.lines)
    if (l.qty !== undefined && far(l.qty * l.unit, l.amount))
      out.push(
        tr(
          `${name}, « ${l.label} » : ${l.qty} × ${money(l.unit)} font ${money(l.qty * l.unit)}, pas ${money(l.amount)}.`,
          `${name}, “${l.label}”: ${l.qty} × ${money(l.unit)} make ${money(l.qty * l.unit)}, not ${money(l.amount)}.`
        )
      );
  const written = q.ht ?? q.ttc;
  // Lines without tax under a total with it: right as well, when the rate says so.
  const taxed = q.ht === null && q.rate ? round(sum * (1 + q.rate / 100)) : null;
  if (written !== null && far(sum, written) && (taxed === null || far(taxed, written)))
    out.push(
      tr(
        `${name} : le total écrit est ${money(written)}, mais ses ${q.lines.length} lignes font ${money(sum)}, soit ${money(Math.abs(written - sum))} de ${written > sum ? 'trop' : 'moins'}.`,
        `${name}: the total written is ${money(written)}, but its ${q.lines.length} lines make ${money(sum)}, ${money(Math.abs(written - sum))} too ${written > sum ? 'much' : 'little'}.`
      )
    );
  if (q.ht !== null && q.ttc !== null && q.vat !== null && far(q.ht + q.vat, q.ttc))
    out.push(
      tr(
        `${name} : ${money(q.ht)} hors taxes et ${money(q.vat)} de TVA font ${money(q.ht + q.vat)}, pas ${money(q.ttc)}.`,
        `${name}: ${money(q.ht)} without tax and ${money(q.vat)} of tax make ${money(q.ht + q.vat)}, not ${money(q.ttc)}.`
      )
    );
  if (q.ht !== null && q.vat !== null && q.rate && Math.abs((q.ht * q.rate) / 100 - q.vat) > Math.max(1, gap))
    out.push(
      tr(
        `${name} : ${q.rate} % de ${money(q.ht)} font ${money((q.ht * q.rate) / 100)} de TVA, pas ${money(q.vat)}.`,
        `${name}: ${q.rate}% of ${money(q.ht)} make ${money((q.ht * q.rate) / 100)} of tax, not ${money(q.vat)}.`
      )
    );
  return out;
}

const alike = (a, b) => {
  const [x, y] = [new Set(wordsOf(a)), new Set(wordsOf(b))];
  const n = [...x].filter((w) => y.has(w)).length;
  return n > 0 && n / Math.min(x.size, y.size) >= 0.5;
};
/**
 * The lines of several quotes that speak of the same work. `given`: how a model groups them, by their marks (A1, B2…); a mark
 * that does not exist, or used twice, is left out, and what it forgot is grouped by its words.
 * @returns {{name:string, amounts:(number|null)[]}[]}  null: this quote does not have it
 */
export function groupLines(quotes, given = null) {
  const marks = new Map(quotes.flatMap((q, k) => q.lines.map((l, i) => [`${String.fromCharCode(65 + k)}${i + 1}`, { ...l, k }])));
  const groups = [];
  const put = (name, list) => groups.push({ name, lines: list });
  for (const g of Array.isArray(given) ? given : []) {
    const list = (Array.isArray(g?.lines) ? g.lines : [])
      .map((m) => String(m).trim().toUpperCase())
      .filter((m) => marks.has(m))
      .map((m) => {
        const l = marks.get(m);
        marks.delete(m);
        return l;
      });
    if (list.length) put(typeof g.name === 'string' && g.name.trim() ? g.name.trim().slice(0, 80) : list[0].label, list);
  }
  for (const l of marks.values()) {
    const there = groups.find((g) => !g.lines.some((x) => x.k === l.k) && g.lines.some((x) => alike(x.label, l.label)));
    if (there) there.lines.push(l);
    else put(l.label, [l]);
  }
  return groups.map((g) => ({
    name: g.name,
    amounts: quotes.map((_q, k) => {
      const mine = g.lines.filter((l) => l.k === k);
      return mine.length ? round(mine.reduce((n, l) => n + l.amount, 0)) : null;
    }),
  }));
}
export const marked = (quotes, names) =>
  quotes.map((q, k) => `${names[k]}\n${q.lines.map((l, i) => `${String.fromCharCode(65 + k)}${i + 1} : ${l.label}`).join('\n')}`).join('\n\n');
