// What a record must be, from app.json alone: the form and the server both use this file, so both refuse the same things.
import { words } from './words.mjs';

export const MAX = { text: 200, long: 5000 };
export const isDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const empty = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());

/** @returns {{value?:any, error?:string}} */
export function check(field, given) {
  if (field.type === 'yesno') {
    if (empty(given)) return { value: false };
    if ([true, 1, 'true', '1'].includes(given)) return { value: true };
    return [false, 0, 'false', '0'].includes(given) ? { value: false } : { error: words.badChoice };
  }
  if (empty(given)) return field.required ? { error: words.needed } : { value: null };
  if (typeof given === 'object') return { error: words.badChoice };
  const text = String(given).trim();
  if (field.type === 'number' || field.type === 'money') {
    const n = Number(text.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
    if (!Number.isFinite(n) || Math.abs(n) > 1e12) return { error: words.badNumber };
    if (field.min !== undefined && n < field.min) return { error: words.atLeast(field.min) };
    if (field.max !== undefined && n > field.max) return { error: words.atMost(field.max) };
    return { value: field.type === 'money' ? Math.round(n * 100) / 100 : n };
  }
  if (field.type === 'date') return isDate(text) ? { value: text } : { error: words.badDate };
  if (field.type === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? { value: text } : { error: words.badTime };
  if (field.type === 'choice') return field.choices.includes(text) ? { value: text } : { error: words.badChoice };
  if (field.type === 'link') return /^[1-9]\d{0,14}$/.test(text) ? { value: Number(text) } : { error: words.badChoice };
  const most = MAX[field.type] || MAX.text;
  return text.length > most ? { error: words.tooLong(most) } : { value: text };
}

/** Every field of a table, and only those. @returns {{record:object, errors:Record<string,string>}} */
export function validate(table, input) {
  const record = {};
  const errors = {};
  for (const f of table.fields) {
    const { value, error } = check(f, input?.[f.key]);
    if (error) errors[f.key] = error;
    else record[f.key] = value;
  }
  return { record, errors };
}
