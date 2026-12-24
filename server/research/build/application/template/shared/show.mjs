// A value in plain words, the same on every screen.
import { locale, words } from './words.mjs';

export function show(field, value, label = '') {
  if (value === null || value === undefined || value === '') return '';
  if (field.type === 'yesno') return value ? words.yes : words.no;
  if (field.type === 'link') return label || '';
  if (field.type === 'date') {
    const d = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  if (field.type === 'money') return Number(value).toLocaleString(locale, { style: 'currency', currency: 'EUR' });
  if (field.type === 'number') return Number(value).toLocaleString(locale, { maximumFractionDigits: 2 });
  return String(value);
}
