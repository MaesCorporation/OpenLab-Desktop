// Is a sentence written in a source? The code looks for the passage, and gives it: the word of a model is not enough.
import { numbersIn } from './numbers.mjs';

const fold = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’‘]/g, "'")
    .toLowerCase();
const COMMON = new Set('dans pour avec sans sous plus moins comme cette leur leurs elle elles nous vous sont etre avoir fait faire peut peuvent doit doivent tout tous toute toutes ainsi donc mais aussi tres entre apres avant depuis selon lors chez vers dont ceux celle celui quand alors encore this that with from have been their which when will would should could there these those into than then also more most such only over under about after before your they them what where while each other some very just'.split(' '));
/** What speaks of the source, not of what it says: « un article du 4 mars indique que… ». */
const ABOUT = /^(?:indiqu|annonc|precis|mentionn|rappor|affirm|expliqu|articl|sourc|site|page|dat[ee]|compar|according|state|report|mention|article)/;
const words = (s) => [...new Set(fold(s).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !/^\d+$/.test(w) && !COMMON.has(w) && !ABOUT.test(w)))];
/** Without its ending: « vendeurs » is « vendeur », "selling" is "sell". */
const root = (w) => w.slice(0, Math.max(4, w.length - 2));

const MONTHS = { janvier: 1, january: 1, fevrier: 2, february: 2, mars: 3, march: 3, avril: 4, april: 4, mai: 5, may: 5, juin: 6, june: 6, juillet: 7, july: 7, aout: 8, august: 8, septembre: 9, september: 9, octobre: 10, october: 10, novembre: 11, november: 11, decembre: 12, december: 12 };
const NAMES = Object.keys(MONTHS).join('|');
/** Dates of a text, in one form: « 3 mars 2026 », "March 3, 2026", 03/03/2026, 2026-03-03, « mars 2026 ». */
export function datesIn(text) {
  const t = fold(text);
  const out = new Set();
  const add = (y, m, d) => out.add([y, String(m).padStart(2, '0'), ...(d ? [String(Number(d)).padStart(2, '0')] : [])].join('-'));
  for (const m of t.matchAll(new RegExp(`(?:(\\d{1,2})(?:er|st|nd|rd|th)?\\s+)?\\b(${NAMES})\\b\\.?\\s+(?:(\\d{1,2})(?:st|nd|rd|th)?,?\\s+)?((?:19|20)\\d\\d)`, 'g'))) add(m[4], MONTHS[m[2]], m[1] || m[3]);
  for (const m of t.matchAll(/\b((?:19|20)\d\d)-(\d\d)-(\d\d)\b/g)) add(m[1], m[2], m[3]);
  for (const m of t.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.]((?:19|20)\d\d)\b/g)) add(m[3], m[2], m[1]);
  return [...out];
}

const pieces = (text) => String(text).split(/(?<=[.!?…])\s+|\n+/).filter((s) => s.trim());

/**
 * @param {string} sentence what the answer says
 * @param {string} text what was read
 * @param {{near?:number, title?:string}} [options] `title`: of the source; its words count, its figures do not
 * @returns {{passage:string, words:number, figures:boolean, dates:boolean, found:boolean}} `found`: most of its words, all its
 *   figures and all its dates are in one short passage, given back as it is written there
 */
export function findPassage(sentence, text, { near = 700, title = '' } = {}) {
  const wanted = words(sentence).map(root);
  const figures = [...new Set(numbersIn(sentence.replace(/\[S\d+\]/g, ' ')))];
  const dates = datesIn(sentence);
  const none = { passage: '', words: 0, figures: false, dates: false, found: false };
  if (!text || (!wanted.length && !figures.length)) return none;
  const all = pieces(text);
  const about = `${fold(title)} `;
  let best = none;
  let score = -1;
  for (let i = 0; i < all.length; i++) {
    let passage = '';
    for (let j = i; j < all.length && j < i + 4 && passage.length + all[j].length <= near; j++) {
      passage = passage ? `${passage} ${all[j].trim()}` : all[j].trim();
      const f = about + fold(passage);
      const hit = wanted.length ? wanted.filter((w) => f.includes(w)).length / wanted.length : 1;
      const there = new Set(numbersIn(passage));
      const okFigures = figures.every((n) => there.has(n));
      const own = datesIn(passage);
      // « mars 2026 » is in « 3 mars 2026 », not the other way round.
      const okDates = dates.every((d) => own.some((o) => o === d || o.startsWith(`${d}-`)));
      const s = hit + (figures.length && okFigures ? 1 : 0) + (dates.length && okDates ? 1 : 0) - passage.length / 20_000;
      if (s <= score) continue;
      score = s;
      best = { passage: passage.slice(0, near), words: hit, figures: okFigures, dates: okDates, found: hit >= 0.6 && okFigures && okDates };
    }
  }
  return best;
}
