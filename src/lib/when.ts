// A schedule chosen with a frequency and an hour, and the sentence it makes. Anything finer stays a sentence of the user.
import { tx } from '../i18n';

export type Every = 'day' | 'workdays' | 'week' | 'month' | 'hour' | 'other';
export interface When {
  every: Every;
  /** 'HH:MM' */
  at: string;
  /** 0 is Sunday, as in cron. */
  day: number;
}
const FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const EN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const dayName = (d: number) => tx(FR[d], EN[d].replace(/^./, (c) => c.toUpperCase()));
export const everyLabel = (e: Every) =>
  ({
    day: tx('Chaque jour', 'Every day'),
    workdays: tx('Du lundi au vendredi', 'Monday to Friday'),
    week: tx('Chaque semaine', 'Every week'),
    month: tx('Chaque mois', 'Every month'),
    hour: tx('Chaque heure', 'Every hour'),
    other: tx('Autre, avec vos mots', 'Another one, in your words'),
  })[e];

const pad = (n: number) => String(n).padStart(2, '0');
const flat = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** What OpenLab understands on its side, in the language of the user. */
export function toSentence({ every, at, day }: When): string {
  const [h, m] = at.split(':').map(Number);
  const fr = `à ${h}h${m ? pad(m) : ''}`;
  const en = `at ${h}:${pad(m)}`;
  return {
    day: tx(`tous les jours ${fr}`, `every day ${en}`),
    workdays: tx(`du lundi au vendredi ${fr}`, `monday to friday ${en}`),
    week: tx(`chaque ${FR[day]} ${fr}`, `every ${EN[day]} ${en}`),
    month: tx(`le 1er de chaque mois ${fr}`, `every month on the 1st ${en}`),
    hour: tx('toutes les heures', 'every hour'),
    other: '',
  }[every];
}

/** The same the other way round. What is not one of the simple choices is 'other': its words are kept as they are. */
export function fromSentence(text: string): When {
  const t = flat(text);
  const w: When = { every: 'other', at: '08:00', day: 1 };
  const cron = /^(\d{1,2}) (\d{1,2}) (\*|1) \* (\*|[0-6]|1-5)$/.exec(t);
  if (cron) {
    w.at = `${pad(+cron[2])}:${pad(+cron[1])}`;
    if (cron[3] === '1') return cron[4] === '*' ? { ...w, every: 'month' } : w;
    if (cron[4] === '*') return { ...w, every: 'day' };
    if (cron[4] === '1-5') return { ...w, every: 'workdays' };
    return { ...w, every: 'week', day: Number(cron[4]) };
  }
  if (t === '0 * * * *' || /^(toutes les heures|chaque heure|every hour)$/.test(t)) return { ...w, every: 'hour' };
  const hour = /(?:a|at) (\d{1,2})\s?(?:h|:)?\s?(\d{2})?\s?(am|pm)?$/.exec(t);
  if (!hour) return w;
  const h = (Number(hour[1]) % (hour[3] ? 12 : 24)) + (hour[3] === 'pm' ? 12 : 0);
  w.at = `${pad(h)}:${hour[2] || '00'}`;
  const rest = t.slice(0, hour.index).trim();
  if (/^(tous les jours|chaque jour|every day)$/.test(rest)) return { ...w, every: 'day' };
  if (/^(du lundi au vendredi|en semaine|monday to friday|weekdays)$/.test(rest)) return { ...w, every: 'workdays' };
  if (/^(le 1er de chaque mois|chaque mois|every month on the 1st|every month)$/.test(rest)) return { ...w, every: 'month' };
  const day = /^(?:chaque|tous les|every) (\w+?)s?$/.exec(rest)?.[1] || '';
  const d = [FR, EN].map((l) => l.indexOf(day)).find((i) => i >= 0);
  return d === undefined ? w : { ...w, every: 'week', day: d };
}
