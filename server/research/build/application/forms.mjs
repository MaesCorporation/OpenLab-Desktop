// The strict form of the common rules, values, actions and figures: what a model proposes is checked name by name against the
// sheet, said back in plain words, and carried out by template/server/forms.mjs. Nothing here asks a model.
import { tr } from '../../../i18n.mjs';
import { fold } from '../../text.mjs';
import { condition } from './template/server/forms.mjs';

export const FORMS = {
  rules: ['order', 'refuse', 'once', 'apart', 'most', 'locked'],
  computed: ['late', 'between', 'total', 'test', 'words'],
  actions: ['set'],
  indicators: ['count', 'sum'],
};
export const NUMBERS = ['number', 'money'];
const COMPARED = [...NUMBERS, 'date', 'time'];
export const flat = (v) => fold(String(v ?? '')).replace(/[^a-z0-9]+/g, ' ').trim();
const list = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);

/** Something the sheet cannot carry out. `gone`: it names what does not exist, or asks for nothing. */
class Unfit extends Error {
  constructor(why, gone = false) {
    super(why);
    this.gone = gone;
  }
}
const lost = (name, table) =>
  new Unfit(
    table
      ? tr(`« ${name} » n’est nulle part dans « ${table.many} » ni dans ce qui y est lié`, `“${name}” is nowhere in “${table.many}” nor in what it is linked to`)
      : tr(`« ${name} » n’existe pas dans les données`, `“${name}” does not exist in the data`),
    true
  );

/** What the names of a sheet lead to. @param {object[]} [computed] the values already read: { table, key, label, type, form? } */
export function namesOf(tables, computed = []) {
  const tableOf = (key) => tables.find((t) => t.key === key);
  const tableNamed = (words) => {
    const w = flat(words);
    return tables.find((t) => [t.key, t.one, t.many].some((x) => flat(x) === w)) || null;
  };
  const own = (t, word) => {
    const w = flat(word);
    const f = t.fields.find((x) => x.key === word) || t.fields.find((x) => flat(x.key) === w || flat(x.label) === w);
    if (f) return { key: f.key, type: f.type, field: f, label: f.label };
    const c = computed.find((x) => x.table === t.key && (x.key === word || flat(x.key) === w || flat(x.label) === w));
    return c ? { key: c.key, type: c.type, value: c, label: c.label } : null;
  };
  const find = (t, words) => {
    const parts = String(words ?? '').trim().replace(/^@/, '').split('.').map((x) => x.trim()).filter(Boolean);
    // “loans.state” on the loans themselves.
    if (parts.length > 1 && tableNamed(parts[0]) === t && !own(t, parts[0])?.field?.to) parts.shift();
    if (!parts.length || parts.length > 3) return null;
    // “objects.id” on a loan is the object it is linked to.
    if (parts.length === 2 && flat(parts[1]) === 'id') {
      const named = own(t, parts[0])?.field;
      const links = named?.to ? [named] : t.fields.filter((x) => x.to && x.to === tableNamed(parts[0])?.key);
      return links.length === 1 ? { ...own(t, links[0].key), path: links[0].key, through: [] } : null;
    }
    const through = [];
    let at = t;
    for (const p of parts.slice(0, -1)) {
      const f = own(at, p)?.field;
      const ways = f?.to ? [f] : at.fields.filter((x) => x.to && tableNamed(p)?.key === x.to);
      if (ways.length !== 1) return null;
      through.push(ways[0]);
      at = tableOf(ways[0].to);
    }
    const last = own(at, parts.at(-1));
    if (last) return { ...last, path: [...through.map((f) => f.key), last.key].join('.'), through };
    if (parts.length > 1) return null;
    // Not here: in the only linked table that has it.
    const near = at.fields.filter((f) => f.to && f.to !== at.key).map((f) => ({ f, x: own(tableOf(f.to), parts[0]) })).filter((n) => n.x);
    return near.length === 1 ? { ...near[0].x, path: `${near[0].f.key}.${near[0].x.key}`, through: [near[0].f] } : null;
  };
  const need = (t, words, kinds = null) => {
    const f = find(t, words);
    if (!f) throw lost(String(words ?? '').replace(/^@/, '') || '?', t);
    if (f.value && !f.value.form) throw new Unfit(tr(`« ${f.label} » est calculé à part`, `“${f.label}” is worked out apart`));
    if (kinds && !kinds.includes(f.type)) throw new Unfit(tr(`« ${f.label} » n’est pas du bon type pour cela`, `“${f.label}” is not of the right kind for this`));
    return f;
  };
  return { tables, computed, tableOf, tableNamed, find, need };
}

// --- Conditions ---------------------------------------------------------------------------------------------------

const EMPTY = /^(?:empty|null|none|vide|nul|nulle)$/i;
const YES = /^(?:true|oui|yes|vrai|1)$/i;
const NO = /^(?:false|non|no|faux|0)$/i;
/** `== “Late”` and the like, as our conditions are written. */
const tidy = (text) =>
  String(text ?? '')
    .replace(/[«»“”"`]/g, '')
    .replace(/’/g, "'")
    .replace(/(^|[=<>|]\s*)'|'(?=\s*(?:\||$))/g, '$1')
    .replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/≠|!==|<>/g, '!=').replace(/={2,3}/g, '=')
    .replace(/\s+(?:is\s+)?not\s+(?:empty|null)\b/gi, ' filled')
    .replace(/\s+is\s+(empty|null|filled)\b/gi, ' $1')
    .replace(/\s+/g, ' ')
    .trim();

function cleanCondition(names, t, text) {
  const said = tidy(text);
  const [, left, op, right] = /^(.+?)\s*(!=|<=|>=|=|<|>)\s*(.+)$/.exec(said) || [];
  if (!left) {
    const [, what, state] = /^(.+?)\s+(empty|null|vide|filled|remplie?)$/i.exec(said) || [];
    if (!what) throw new Unfit(tr(`« ${said.slice(0, 60)} » ne se lit pas comme une condition`, `“${said.slice(0, 60)}” cannot be read as a condition`));
    return `${names.need(t, what).path} ${/^(?:filled|rempli)/i.test(state) ? 'filled' : 'empty'}`;
  }
  const f = names.need(t, left);
  if (EMPTY.test(right) && ['=', '!='].includes(op)) return `${f.path} ${op === '=' ? 'empty' : 'filled'}`;
  const one = (raw) => {
    const w = raw.trim();
    const day = /^(?:today|aujourd'hui|h\.today)\s*(?:([+-])\s*(\d{1,4}))?$/i.exec(w);
    if (f.type === 'date' && day) return `today${day[1] ? `${day[1]}${day[2]}` : ''}`;
    if (f.type === 'time' && /^now$/i.test(w)) return 'now';
    if (f.type === 'time' && /^([01]\d|2[0-3]):[0-5]\d$/.test(w)) return w;
    if (NUMBERS.includes(f.type) && /^-?\d+(?:[.,]\d+)?$/.test(w)) return String(Number(w.replace(',', '.')));
    if (f.type === 'yesno' && (YES.test(w) || NO.test(w))) return String(YES.test(w));
    const choice = f.type === 'choice' && f.field.choices.find((x) => flat(x) === flat(w));
    if (choice) return choice;
    const other = names.find(t, w);
    if (other) {
      const [a, b] = [f, other].map((x) => (NUMBERS.includes(x.type) ? 'number' : x.type));
      if (a !== b) throw new Unfit(tr(`« ${f.label} » et « ${other.label} » ne se comparent pas`, `“${f.label}” and “${other.label}” cannot be compared`));
      return `@${names.need(t, w).path}`;
    }
    if (f.type === 'choice') throw new Unfit(tr(`« ${w} » n’est pas un choix de « ${f.label} »`, `“${w}” is not a choice of “${f.label}”`), true);
    if (f.type === 'text' && !w.startsWith('@') && !/[<>=()]|\b(?:AND|OR)\b/.test(w)) return w;
    throw lost(w, t);
  };
  if (!['=', '!='].includes(op)) {
    if (!COMPARED.includes(f.type)) throw new Unfit(tr(`« ${f.label} » n’a pas d’ordre`, `“${f.label}” has no order`));
    return `${f.path} ${op} ${one(right)}`;
  }
  return `${f.path} ${op} ${right.split('|').filter((x) => x.trim()).map(one).join(' | ')}`;
}
/** All must hold; a list inside holds when one of its conditions does. */
/** “a = 1 AND b = 2” is two conditions, not a value. */
const cleanConditions = (names, t, given) => list(given).flatMap((c) => (typeof c === 'string' ? c.split(/\s+(?:AND|ET|&&)\s+/) : [c])).slice(0, 6).map((c) => (Array.isArray(c) ? c.map((x) => cleanCondition(names, t, x)) : cleanCondition(names, t, c)));

// --- Forms ----------------------------------------------------------------------------------------------------------

/** A number, a field, or fields multiplied. */
function cleanAmount(names, t, given) {
  if (typeof given === 'number' && Number.isFinite(given)) return given;
  const parts = String(given ?? '').split(/[*×]/).map((x) => x.trim());
  const plain = (p) => /^\d+(?:\.\d+)?$/.test(p);
  if (parts.length === 1 && plain(parts[0])) return Number(parts[0]);
  return parts.map((p) => (plain(p) ? p : names.need(t, p, NUMBERS).path)).join(' * ');
}
/** The lines of another table that lead to this one, or that share a link with it. */
function cleanLines(names, t, given) {
  const of = names.tableNamed(given?.of ?? given?.table);
  if (!of) throw lost(String(given?.of ?? given?.table ?? '?'));
  const named = given.by && names.find(of, given.by)?.field;
  const links = of.fields.filter((f) => f.to === t.key);
  const by = named?.to === t.key ? named : links.length === 1 ? links[0] : null;
  const when = cleanConditions(names, of, given.when);
  if (by) return { of: of.key, by: by.key, when };
  const common = of.fields.filter((f) => f.to && t.fields.some((x) => x.to === f.to));
  if (common.length === 1) return { of: of.key, by: common[0].key, at: t.fields.find((x) => x.to === common[0].to).key, when };
  throw new Unfit(tr(`rien ne relie « ${of.many} » à « ${t.many} »`, `nothing links “${of.many}” to “${t.many}”`), true);
}
const cleanTerm = (names, t, given) => {
  if (!given || typeof given !== 'object') return cleanAmount(names, t, given);
  const lines = cleanLines(names, t, given);
  return { sum: [undefined, 'count', 1].includes(given.sum) ? 1 : cleanAmount(names, names.tableOf(lines.of), given.sum), ...lines };
};
/** A day and an hour taken together: ["start day", "start time"]. null: a single field. */
function moment(names, t, given) {
  const l = Array.isArray(given) ? given : typeof given === 'string' && given.includes('+') ? given.split('+') : null;
  if (!l || l.length !== 2) return null;
  const f = l.map((x) => own(names.need(t, x, ['date', 'time'])));
  const [day, time] = [f.find((x) => x.type === 'date'), f.find((x) => x.type === 'time')];
  if (!day || !time) throw new Unfit(tr('il faut une date et une heure ensemble', 'it needs a date and a time together'));
  return { day: day.path, time: time.path };
}
const own = (f) => {
  if (f.through.length || f.value) throw new Unfit(tr(`« ${f.label} » n’est pas un champ de cette liste`, `“${f.label}” is not a field of this list`));
  return f;
};
const vague = (fr, en) => new Unfit(tr(fr, en), true);

/** `beside`: the field near which a refusal is said. */
const CLEAN = {
  order(names, t, g) {
    const [first, next] = [moment(names, t, g.firstTime ? [g.first, g.firstTime] : g.first), moment(names, t, g.nextTime ? [g.next, g.nextTime] : g.next)];
    if (first && next) return { first: first.day, firstTime: first.time, next: next.day, nextTime: next.time, same: g.same === true, beside: next.day };
    const [a, b] = [g.first, g.next].map((x) => names.need(t, x, COMPARED));
    const sort = (x) => (NUMBERS.includes(x) ? 'number' : x);
    if (a.path === b.path || sort(a.type) !== sort(b.type)) throw new Unfit(tr(`« ${a.label} » et « ${b.label} » ne se comparent pas`, `“${a.label}” and “${b.label}” cannot be compared`));
    return { first: a.path, next: b.path, same: g.same === true, beside: b.through.length ? '' : b.path };
  },
  refuse(names, t, g) {
    const when = cleanConditions(names, t, g.when);
    if (!when.length) throw vague('elle ne dit pas ce qui est refusé', 'it does not say what is refused');
    const beside = when.flat().map((c) => names.find(t, condition(c).path)).map((f) => (f.through[0] ? f.through[0].key : f.value ? '' : f.path)).find(Boolean);
    return { when, beside };
  },
  once(names, t, g) {
    const same = list(g.same).slice(0, 4).map((x) => own(names.need(t, x)).path);
    if (!same.length) throw vague('elle ne dit pas ce qui doit être unique', 'it does not say what must be unique');
    return { same, when: cleanConditions(names, t, g.when), beside: same[0] };
  },
  apart(names, t, g) {
    const [start, end] = [moment(names, t, g.fromTime ? [g.from, g.fromTime] : g.from), moment(names, t, g.toTime ? [g.to, g.toTime] : g.to)];
    if (start && end) {
      if (start.day === end.day && start.time === end.time) throw new Unfit(tr('il faut un début et une fin', 'it needs a start and an end'));
      const days = [start.day, end.day];
      return { same: list(g.same).slice(0, 4).map((x) => own(names.need(t, x)).path).filter((x) => !days.includes(x)), from: start.day, fromTime: start.time, to: end.day, toTime: end.time, when: cleanConditions(names, t, g.when), beside: start.day };
    }
    const [from, to] = [g.from, g.to].map((x) => own(names.need(t, x, ['date', 'time'])));
    if (from.type !== to.type || from.path === to.path) throw new Unfit(tr('il faut un début et une fin de la même sorte', 'it needs a start and an end of the same kind'));
    const same = list(g.same).slice(0, 4).map((x) => own(names.need(t, x)).path);
    // Two hours only meet on the same day.
    const day = t.fields.find((f) => f.type === 'date');
    if (from.type === 'time' && day && !same.includes(day.key)) same.push(day.key);
    return { same, from: from.path, to: to.path, when: cleanConditions(names, t, g.when), beside: from.path };
  },
  most(names, t, g) {
    const same = list(g.same).slice(0, 3).map((x) => own(names.need(t, x)).path);
    const max = /^\d+(?:\.\d+)?$/.test(String(g.max)) ? Number(g.max) : names.need(t, g.max, NUMBERS).path;
    const of = [undefined, null, '', 1, '1', 'count'].includes(g.of) ? 1 : cleanAmount(names, t, g.of);
    if (!same.length && typeof max !== 'number') throw vague('elle ne dit pas pour quoi la limite vaut', 'it does not say what the limit is for');
    // “A month”: only the lines of the same month are added up.
    const month = g.month ? own(names.need(t, g.month, ['date'])).path : '';
    return { same, of, max, ...(month ? { month } : {}), when: cleanConditions(names, t, g.when), beside: typeof of === 'string' && !/[.*]/.test(of) ? of : same[0] };
  },
  locked(names, t, g) {
    const once = cleanConditions(names, t, g.once ?? g.when);
    if (!once.length) throw vague('elle ne dit pas à partir de quand', 'it does not say from when');
    const f = g.field ? own(names.need(t, g.field)) : null;
    const to = f?.type === 'choice' ? list(g.to).map((x) => f.field.choices.find((c) => flat(c) === flat(x))).filter(Boolean) : [];
    return { ...(f ? { field: f.path, beside: f.path } : {}), once, ...(to.length ? { to } : {}) };
  },
  late(names, t, g) {
    const planned = names.need(t, g.planned ?? g.from, ['date']).path;
    const done = g.done ? names.need(t, g.done, ['date']).path : planned;
    return { planned, ...(done !== planned ? { done } : {}), when: cleanConditions(names, t, g.when) };
  },
  between(names, t, g) {
    const side = (x) => (/^(?:today|now)$/i.test(String(x).trim()) ? { at: String(x).trim().toLowerCase(), type: /now/i.test(x) ? 'time' : 'date' } : ((f) => ({ at: `@${f.path}`, type: f.type }))(names.need(t, x, ['date', 'time'])));
    const [a, b] = [side(g.from), side(g.to)];
    if (a.type !== b.type || a.at === b.at) throw new Unfit(tr('il faut un début et une fin de la même sorte', 'it needs a start and an end of the same kind'));
    return { from: a.at, to: b.at, unit: a.type === 'time' ? 'minutes' : 'days' };
  },
  total(names, t, g) {
    const [plus, minus] = [g.plus, g.minus].map((x) => list(x).slice(0, 5).map((y) => cleanTerm(names, t, y)));
    if (!plus.length && !minus.length) throw vague('elle ne dit pas ce qui est compté', 'it does not say what is counted');
    return { plus, minus, when: cleanConditions(names, t, g.when) };
  },
  test(names, t, g) {
    const [some, no] = [g.some, g.none].map((x) => list(x).slice(0, 2).map((y) => cleanLines(names, t, y)));
    const when = cleanConditions(names, t, g.when);
    if (!when.length && !some.length && !no.length) throw vague('elle ne dit pas quand c’est oui', 'it does not say when it is yes');
    return { when, ...(some.length ? { some } : {}), ...(no.length ? { none: no } : {}) };
  },
  words(names, t, g) {
    const say = (x) => {
      const w = String(x ?? '').trim().slice(0, 80);
      return w.startsWith('@') ? `@${names.need(t, w).path}` : w;
    };
    const cases = list(g.cases).slice(0, 5).map((c) => ({ when: cleanConditions(names, t, c?.when), say: say(c?.say) }));
    if (!cases.length || cases.some((c) => !c.when.length || !c.say)) throw vague('elle ne dit pas quel texte montrer, ni quand', 'it does not say which text to show, nor when');
    return { cases, ...(g.otherwise ? { otherwise: say(g.otherwise) } : {}) };
  },
  set(names, t, g) {
    const set = {};
    for (const [k, v] of Object.entries(g.set && typeof g.set === 'object' && !Array.isArray(g.set) ? g.set : {}).slice(0, 5)) {
      const f = names.need(t, k);
      if (f.value || f.through.length > 1) throw new Unfit(tr(`« ${f.label} » ne s’écrit pas d’ici`, `“${f.label}” cannot be written from here`));
      set[f.path] = cleanWritten(names, t, f, v);
    }
    const f = g.ask && typeof g.ask === 'object' ? own(names.need(t, g.ask.field)) : null;
    if (f && ['link', 'choice', 'yesno'].includes(f.type)) throw new Unfit(tr(`« ${f.label} » se change dans le formulaire`, `“${f.label}” is changed in the form`));
    const how = f && (NUMBERS.includes(f.type) ? (['take', 'replace'].includes(g.ask.how) ? g.ask.how : 'add') : ['text', 'long'].includes(f.type) && g.ask.how !== 'replace' ? 'append' : 'replace');
    if (!Object.keys(set).length && !f) throw vague('elle ne dit pas ce qui change', 'it does not say what changes');
    const when = cleanConditions(names, t, g.when);
    // Nothing said of when: as long as it is not done.
    const state = !when.length && Object.entries(set).find(([k]) => ['choice', 'yesno'].includes(names.need(t, k).type));
    if (state) when.push(`${state[0]} != ${state[1]}`);
    return { when, set, ...(f ? { ask: { field: f.path, how } } : {}) };
  },
  count(names, _t, g) {
    const of = names.tableNamed(g.of ?? g.table);
    if (!of) throw lost(String(g.of ?? g.table ?? '?'));
    const [some, no] = [g.some, g.none].map((x) => list(x).slice(0, 2).map((y) => cleanLines(names, of, y)));
    return { of: of.key, when: cleanConditions(names, of, g.when), ...(some.length ? { some } : {}), ...(no.length ? { none: no } : {}) };
  },
  sum(names, t, g) {
    const form = CLEAN.count(names, t, g);
    const field = cleanAmount(names, names.tableOf(form.of), g.field ?? g.sum);
    if (typeof field === 'number') throw vague('elle ne dit pas ce qui est additionné', 'it does not say what is added up');
    return { ...form, field };
  },
};

/** What a button writes in a field, checked like the field itself. */
function cleanWritten(names, t, f, v) {
  const w = tidy(v);
  if (f.type === 'date' && /^(?:today|aujourd'hui)\s*(?:[+-]\s*\d{1,4})?$/i.test(w)) return w.toLowerCase().replace("aujourd'hui", 'today').replace(/\s/g, '');
  if (f.type === 'time' && /^now$/i.test(w)) return 'now';
  if (f.type === 'yesno' && (YES.test(w) || NO.test(w))) return YES.test(w);
  if (f.type === 'choice') {
    const c = f.field.choices.find((x) => flat(x) === flat(w));
    if (c) return c;
    throw new Unfit(tr(`« ${w} » n’est pas un choix de « ${f.label} »`, `“${w}” is not a choice of “${f.label}”`), true);
  }
  if (NUMBERS.includes(f.type) && w.startsWith('@')) return `@${names.need(t, w, NUMBERS).path}`;
  if ([...NUMBERS, 'date'].includes(f.type) && /^[+-]\s*\d+(?:\.\d+)?$/.test(w)) return w.replace(/\s/g, '');
  if (NUMBERS.includes(f.type) && /^\d+(?:[.,]\d+)?$/.test(w)) return Number(w.replace(',', '.'));
  if (EMPTY.test(w) && !f.field.required) return null;
  if (f.type === 'text' && w && !/^(?:[+-]|today|now)/.test(w)) return w.replace(/^@/, '').slice(0, 200);
  throw new Unfit(tr(`« ${w} » ne s’écrit pas dans « ${f.label} »`, `“${w}” cannot be written in “${f.label}”`));
}

/** @returns {{form?:object, beside?:string, why?:string, gone?:boolean}} `why`: '' when no form was given at all */
export function cleanForm(kind, given, table, names) {
  const name = String(given?.kind ?? '').trim().toLowerCase();
  if (!FORMS[kind].includes(name)) return { why: '' };
  if (kind !== 'indicators' && !table) return { why: tr('elle ne dit pas de quelle liste elle parle', 'it does not say which list it is about'), gone: true };
  try {
    const { beside, ...form } = CLEAN[name](names, table, given);
    return { form: { kind: name, ...form }, ...(beside ? { beside } : {}) };
  } catch (err) {
    if (err instanceof Unfit) return { why: err.message, gone: err.gone };
    throw err;
  }
}

// --- In plain words -------------------------------------------------------------------------------------------------

const lower = (s) => s.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());
const q = (s) => tr(`« ${s} »`, `“${s}”`);
const joined = (l, word) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${word} ${l.at(-1)}` : l[0] || '');
const andAll = (l) => joined(l, tr('et', 'and'));
const orAny = (l) => joined(l, tr('ou', 'or'));
export const dayWords = (n) =>
  n === 0 ? tr('aujourd’hui', 'today') : n === -1 ? tr('hier', 'yesterday') : n === 1 ? tr('demain', 'tomorrow') : n < 0 ? tr(`il y a ${-n} jours`, `${-n} days ago`) : tr(`dans ${n} jours`, `in ${n} days`);

/** What a form means, for the person who agrees to it. */
export function wordsOf(form, table, names) {
  const f = form;
  const name = (t, path) => {
    const x = names.find(t, path);
    return x.through.length ? tr(`${q(lower(x.label))} de ${q(lower(x.through.at(-1).label))}`, `${q(lower(x.label))} of ${q(lower(x.through.at(-1).label))}`) : q(lower(x.label));
  };
  const side = (t, x) => {
    if (x.startsWith('@')) return name(t, x.slice(1));
    const day = /^today([+-]\d+)?$/.exec(x);
    return day ? dayWords(Number(day[1] || 0)) : x === 'now' ? tr('l’heure qu’il est', 'the time it is') : x;
  };
  const one = (t, c) => {
    if (Array.isArray(c)) return orAny(c.map((x) => one(t, x)));
    const { path, op, right } = condition(c);
    const { type } = names.find(t, path);
    const n = name(t, path);
    if (op === 'empty') return tr(`${n} est vide`, `${n} is empty`);
    if (op === 'filled') return tr(`${n} est rempli`, `${n} is filled in`);
    if (type === 'yesno') return (right === 'true') === (op === '=') ? tr(`${n} est oui`, `${n} is yes`) : tr(`${n} est non`, `${n} is no`);
    const among = orAny(right.split(' | ').map((x) => (['choice', 'text'].includes(type) && !x.startsWith('@') ? q(x) : side(t, x))));
    const time = ['date', 'time'].includes(type);
    const how = {
      '=': tr('est', 'is'),
      '!=': tr('n’est pas', 'is not'),
      '<': time ? tr('est avant', 'is before') : tr('est plus petit que', 'is less than'),
      '<=': time ? tr('est au plus tard', 'is at the latest') : tr('ne dépasse pas', 'does not exceed'),
      '>': time ? tr('est après', 'is after') : tr('dépasse', 'is more than'),
      '>=': time ? tr('est au plus tôt', 'is at the earliest') : tr('atteint ou dépasse', 'reaches or exceeds'),
    }[op];
    return `${n} ${how} ${among}`;
  };
  const all = (t, when) => andAll((when || []).map((c) => one(t, c)));
  const iff = (t, when, before) => (when?.length ? `${before}${all(t, when)}` : '');
  const amount = (t, a) => (typeof a === 'number' ? String(a) : a.split(' * ').map((x) => (/^\d/.test(x) ? x : name(t, x))).join(' × '));
  const lines = (t, x) => {
    const of = names.tableOf(x.of);
    const those = x.at ? tr(`${of.many} avec le même ${q(lower(names.find(t, x.at).label))}`, `${of.many} with the same ${q(lower(names.find(t, x.at).label))}`) : tr(`${of.many} qui y sont liés`, `${of.many} linked to it`);
    return `${those}${iff(of, x.when, tr(' et dont ', ' and whose '))}`;
  };
  const term = (t, x) => (typeof x !== 'object' ? amount(t, x) : x.sum === 1 ? tr(`le nombre de ${lines(t, x)}`, `the number of ${lines(t, x)}`) : tr(`la somme de ${amount(names.tableOf(x.of), x.sum)} des ${lines(t, x)}`, `the sum of ${amount(names.tableOf(x.of), x.sum)} of the ${lines(t, x)}`));
  const linked = (t) => [...(f.some || []).map((x) => tr(`il y a des ${lines(t, x)}`, `there are ${lines(t, x)}`)), ...(f.none || []).map((x) => tr(`il n’y a pas de ${lines(t, x)}`, `there are no ${lines(t, x)}`))];
  const same = f.same?.length ? andAll(f.same.map?.((p) => name(table, p)) || []) : '';
  const both = () => iff(table, f.when, tr(' ; on ne regarde que les lignes où ', '; only the lines looked at are those where '));
  switch (f.kind) {
    case 'order': {
      const [a, b] = [[f.first, f.firstTime], [f.next, f.nextTime]].map(([x, h]) => name(table, x) + (h ? ` ${tr('et', 'and')} ${name(table, h)}` : ''));
      return f.same ? tr(`${b} ne peut pas être avant ${a} ; égal, c’est accepté`, `${b} cannot be before ${a}; equal is accepted`) : tr(`${b} doit être après ${a} ; égal, c’est refusé`, `${b} must be after ${a}; equal is refused`);
    }
    case 'refuse':
      return tr(`refusé si ${all(table, f.when)}`, `refused when ${all(table, f.when)}`);
    case 'once':
      return tr(`refusé si une autre ligne a le même ${same}`, `refused when another line has the same ${same}`) + both();
    case 'apart':
      return tr(`refusé si une autre ligne${same && ` avec le même ${same}`} se croise, de ${name(table, f.from)}${f.fromTime ? ` et ${name(table, f.fromTime)}` : ''} à ${name(table, f.to)}${f.toTime ? ` et ${name(table, f.toTime)}` : ''}`, `refused when another line${same && ` with the same ${same}`} crosses, from ${name(table, f.from)} to ${name(table, f.to)}`) + both();
    case 'most': {
      const max = typeof f.max === 'number' ? String(f.max) : name(table, f.max);
      const what = f.of === 1 ? tr(`le nombre de ${table.many} (chaque ligne compte pour 1)`, `the number of ${table.many} (each line counts for 1)`) : tr(`le total de ${amount(table, f.of)}`, `the total of ${amount(table, f.of)}`);
      const month = f.month ? tr(`${same ? '' : ','} dans le mois de ${name(table, f.month)},`, `${same ? '' : ','} in the month of ${name(table, f.month)},`) : '';
      return tr(`${what}${same && `, pour le même ${same},`}${month} ne dépasse pas ${max}`, `${what}${same && `, for the same ${same},`}${month} does not exceed ${max}`) + both();
    }
    case 'locked': {
      const what = f.field ? name(table, f.field) : tr('la ligne', 'the line');
      const start = tr(`une fois que ${all(table, f.once)}, ${what}`, `once ${all(table, f.once)}, ${what}`);
      return f.to ? `${start} ${tr('ne peut plus devenir', 'can no longer become')} ${orAny(f.to.map(q))}` : `${start} ${tr('ne change plus', 'no longer changes')}`;
    }
    case 'late':
      return (
        tr(`jours de retard sur ${name(table, f.planned)}, ${f.done ? `jusqu’à ${name(table, f.done)}, ou jusqu’à aujourd’hui tant que c’est vide` : 'jusqu’à aujourd’hui'}`, `days late on ${name(table, f.planned)}, ${f.done ? `up to ${name(table, f.done)}, or up to today as long as it is empty` : 'up to today'}`) +
        iff(table, f.when, tr(' ; seulement si ', '; only when '))
      );
    case 'between':
      return `${f.unit === 'minutes' ? 'minutes' : tr('jours', 'days')} ${tr('de', 'from')} ${side(table, f.from)} ${tr('à', 'to')} ${side(table, f.to)}`;
    case 'total':
      return `${f.plus.map((x) => term(table, x)).join(tr(', plus ', ', plus ')) || '0'}${f.minus.map((x) => tr(`, moins ${term(table, x)}`, `, minus ${term(table, x)}`)).join('')}${iff(table, f.when, tr(' ; seulement si ', '; only when '))}`;
    case 'test':
      return tr('oui si ', 'yes when ') + andAll([...(f.when.length ? [all(table, f.when)] : []), ...linked(table)]);
    case 'words': {
      const say = (x) => (x.startsWith('@') ? name(table, x.slice(1)) : q(x));
      return `${f.cases.map((c) => `${say(c.say)} ${tr('si', 'when')} ${all(table, c.when)}`).join(' ; ')}${f.otherwise ? `${tr(' ; sinon ', '; otherwise ')}${say(f.otherwise)}` : ''}`;
    }
    case 'set': {
      const put = Object.entries(f.set).map(([k, v]) => {
        const n = name(table, k);
        if (v === null) return tr(`${n} est vidé`, `${n} is emptied`);
        if (/^[+-]\d/.test(v)) return tr(`${n} change de ${v}`, `${n} changes by ${v}`);
        const to = typeof v === 'boolean' ? (v ? tr('oui', 'yes') : tr('non', 'no')) : /^(?:today|now$|@)/.test(v) ? side(table, v) : typeof v === 'number' ? v : q(v);
        return tr(`${n} devient ${to}`, `${n} becomes ${to}`);
      });
      const n = f.ask && name(table, f.ask.field);
      const asked = { add: tr(`ajoute à ${n} ce que la personne écrit`, `adds to ${n} what the person writes`), take: tr(`retire de ${n} ce que la personne écrit`, `takes from ${n} what the person writes`), append: tr(`ajoute au bout de ${n} ce que la personne écrit`, `adds at the end of ${n} what the person writes`), replace: tr(`${n} devient ce que la personne écrit`, `${n} becomes what the person writes`) };
      return `${f.when.length ? tr(`possible si ${all(table, f.when)} ; `, `possible when ${all(table, f.when)}; `) : ''}${[...put, ...(f.ask ? [asked[f.ask.how]] : [])].join(', ')}`;
    }
    default: {
      const of = names.tableOf(f.of);
      const more = andAll([...(f.when.length ? [all(of, f.when)] : []), ...linked(of)]);
      return `${f.kind === 'count' ? tr(`nombre de ${of.many}`, `number of ${of.many}`) : tr(`somme de ${amount(of, f.field)} des ${of.many}`, `sum of ${amount(of, f.field)} of the ${of.many}`)}${more && tr(`, quand ${more}`, `, when ${more}`)}`;
    }
  }
}

// --- The file ---------------------------------------------------------------------------------------------------------

const MAKER = { rules: ['rule', 'ruleOf'], computed: ['computed', 'computedOf'], actions: ['action', 'actionOf'], indicators: ['indicator', 'indicatorOf'] };
/** What the interpreter needs to carry a form out, without its cases. */
export function specOf(kind, part, names) {
  const table = part.table ? names.tableOf(part.table) : null;
  const values = {};
  for (const c of names.computed) if (c.form) (values[c.table] ??= {})[c.key] = c.form;
  const asked = part.form.ask && names.find(table, part.form.ask.field);
  const words = kind === 'rules' ? wordsOf(part.form, table, names).replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : '';
  return {
    ...(table ? { table: table.key } : {}),
    form: part.form,
    ...(words ? { field: part.beside || '', message: `${words.slice(0, 280)}.`, fields: table.fields.map((f) => f.key) } : {}),
    ...(asked ? { ask: { label: asked.label, type: asked.type, ...(NUMBERS.includes(asked.type) && part.form.ask.how !== 'replace' ? { min: 0 } : {}) } } : {}),
    links: Object.fromEntries(names.tables.map((t) => [t.key, Object.fromEntries(t.fields.filter((f) => f.to).map((f) => [f.key, f.to]))])),
    values,
  };
}
export function formFile(kind, part, names, cases) {
  const [name, maker] = MAKER[kind];
  return `// ${part.label.replace(/\s+/g, ' ')}\n// ${tr('Écrit par OpenLab à partir de la fiche : aucun programme d’un modèle ici.', 'Written by OpenLab from the sheet: no program of a model here.')}\nimport { ${maker} } from '../../server/forms.mjs';\n\nexport const ${name} = ${maker}(${JSON.stringify({ ...specOf(kind, part, names), cases }, null, 2)});\n`;
}
