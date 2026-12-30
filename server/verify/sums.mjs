// The calculations written in a text, done again: « 12 × 3,5 = 42 € », "120 - 20% = 96".
import { numbersIn } from './numbers.mjs';

const NUMBER = String.raw`[-−]?\d(?:[\d\s\u00a0\u202f]*\d)?(?:[.,]\d+)*`;
const UNIT = String.raw`(?:\s?(?:€|\$|£|%|euros?|k€|kg|g|m²|m³|km|m|h|min|l|unités?|units?|pièces?|pcs|mois|months|jours|days|ans|years))?`;
const TERM = `${NUMBER}${UNIT}`;
const SUM = new RegExp(`(?<![\\d.,/])(${TERM}(?:\\s*[×x*·÷/+−–-]\\s*${TERM}){1,8})\\s*(=|≈)\\s*(${TERM})`, 'gi');
const read = (s) => numbersIn(s.replace(/−/g, '-'))[0];

/** @returns {{text:string, said:number, is:number, ok:boolean}[]} */
export function sumsIn(text) {
  const out = [];
  for (const [whole, left, sign, right] of String(text).replace(/\*\*/g, '').matchAll(SUM)) {
    const parts = left.split(/\s*([×x*·÷/+]|(?<=[\d%€$\w²³])\s*[−–-](?=\s*\d))\s*/i).filter((x) => x?.trim());
    if (parts.length < 3 || parts.length % 2 === 0) continue;
    const values = [];
    const ops = [];
    let bad = false;
    parts.forEach((p, i) => {
      if (i % 2) return ops.push({ '×': '*', x: '*', X: '*', '*': '*', '·': '*', '÷': '/', '/': '/', '+': '+' }[p.trim()] || '-');
      const n = read(p);
      if (!Number.isFinite(n)) bad = true;
      // « 120 − 20 % »: a share of what comes before; « 120 × 20 % »: a rate.
      values.push(/%/.test(p) ? { share: n / 100 } : n);
    });
    if (bad) continue;
    // Products first, then sums.
    const stack = [values[0]?.share ?? values[0]];
    const signs = [];
    for (let i = 0; i < ops.length; i++) {
      const v = values[i + 1];
      if (ops[i] === '*') stack[stack.length - 1] *= v?.share ?? v;
      else if (ops[i] === '/') stack[stack.length - 1] /= v?.share ?? v;
      else {
        signs.push(ops[i]);
        stack.push(v?.share !== undefined ? { of: v.share } : v);
      }
    }
    let is = stack[0];
    signs.forEach((o, i) => {
      const v = typeof stack[i + 1] === 'object' ? is * stack[i + 1].of : stack[i + 1];
      is = o === '+' ? is + v : is - v;
    });
    let said = read(right);
    if (!Number.isFinite(is) || !Number.isFinite(said)) continue;
    // « 30 / 120 = 25 % »
    if (/%/.test(right) && !/%/.test(left)) said /= 100;
    const digits = /[.,](\d+)\D*$/.exec(right)?.[1].length || 0;
    const slack = Math.max(0.5 * 10 ** -digits * (/%/.test(right) && !/%/.test(left) ? 0.01 : 1), Math.abs(is) * (sign === '≈' ? 0.02 : 1e-9));
    out.push({ text: whole.trim(), said, is: Math.round(is * 1e6) / 1e6, ok: Math.abs(is - said) <= slack + 1e-9 });
  }
  return out;
}
