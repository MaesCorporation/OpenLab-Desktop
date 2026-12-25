// The common kinds of rules, values, actions and figures, said in a few exact words and carried out here: the same way for every
// application. A file of business/ that begins with one of these four names holds no program, only what was agreed to.
//
// A condition is a short text: `etat = Rendu | Perdu`, `etat != Rendu`, `quantite <= @seuil`, `retour < today+3`, `retour empty`,
// `retour filled`. A name can go through a link (`materiel.etat`) and can be a computed value. In a list, all must hold; a list
// inside the list holds when one of its conditions does.

const CONDITION = /^\s*([a-z][\w.]*)\s*(?:(!=|<=|>=|=|<|>)\s*(.+?)|\s(empty|filled))\s*$/;
export const none = (v) => v === undefined || v === null || v === '';
/** @returns {null | {path:string, op:string, right?:string}} */
export function condition(text) {
  const [, path, op, right, state] = CONDITION.exec(String(text)) || [];
  return path ? { path, op: op || state, ...(op ? { right } : {}) } : null;
}
const round = (n) => Math.round(n * 100) / 100;

/**
 * What reads the names of a form. `links`: { table: { field: table it leads to } }; `values`: { table: { key: form } }.
 * @param {{links:object, values:object}} spec  @param {object} h  the helpers (domain.mjs)
 */
function reader({ links, values }, h, depth = 0) {
  const self = {
    /** undefined: there is nothing at the other end of the link. */
    get(table, record, path) {
      const [first, ...rest] = path.split('.');
      if (rest.length) {
        const to = links[table]?.[first];
        const next = to && record[first] ? h.get(to, record[first]) : null;
        return next ? self.get(to, next, rest.join('.')) : undefined;
      }
      const form = values[table]?.[first];
      if (!form) return record[first];
      if (depth > 4) return null;
      return worked(form, table, record, h, { links, values }, depth + 1);
    },
    operand(table, record, text) {
      const t = String(text).trim();
      if (t.startsWith('@')) return self.get(table, record, t.slice(1));
      if (t === 'now') return h.now;
      const day = /^today(?:\s*([+-])\s*(\d+))?$/.exec(t);
      if (day) return h.addDays(h.today, Number(`${day[1] || '+'}${day[2] || 0}`));
      return t;
    },
    holds(table, record, text) {
      if (Array.isArray(text)) return text.some((x) => self.holds(table, record, x));
      const { path, op, right } = condition(text);
      const v = self.get(table, record, path);
      if (op === 'empty') return none(v);
      if (op === 'filled') return !none(v);
      if (v === undefined) return false;
      if (op === '=' || op === '!=') {
        const among = String(right)
          .split('|')
          .map((x) => self.operand(table, record, x))
          .some((x) => !none(v) && String(x) === String(v));
        return op === '=' ? among : !among;
      }
      const w = self.operand(table, record, right);
      if (none(v) || none(w)) return false;
      const [a, b] = typeof v === 'number' || typeof w === 'number' ? [Number(v), Number(w)] : [String(v), String(w)];
      return { '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[op];
    },
    all: (table, record, list = []) => list.every((c) => self.holds(table, record, c)),
    /** The lines of another table that lead here: `by` is their link, `at` the link of this line when it is not itself. */
    lines: (record, { of, by, at, when }) => (by ? h.linked(of, by, at ? record[at] : record.id) : h.all(of)).filter((r) => self.all(of, r, when)),
    /** A number, a field, or fields multiplied; an empty field counts for nothing. */
    amount: (table, record, text) => (typeof text === 'number' ? text : String(text).split('*').reduce((n, x) => n * (Number(/^\s*\d/.test(x) ? x : self.get(table, record, x.trim())) || 0), 1)),
    term: (table, record, t) => (t && typeof t === 'object' ? self.lines(record, t).reduce((n, r) => n + self.amount(t.of, r, t.sum), 0) : self.amount(table, record, t)),
    /** Conditions on the line, and on the lines that lead to it. */
    fits: (table, record, form) =>
      self.all(table, record, form.when) && (form.some || []).every((x) => self.lines(record, x).length > 0) && (form.none || []).every((x) => !self.lines(record, x).length),
  };
  return self;
}

function worked(form, table, record, h, spec, depth = 0) {
  const r = reader(spec, h, depth);
  if (form.kind === 'late') {
    const planned = r.get(table, record, form.planned);
    if (none(planned) || !r.all(table, record, form.when)) return 0;
    const done = form.done ? r.get(table, record, form.done) : null;
    return Math.max(0, h.days(planned, none(done) ? h.today : done));
  }
  if (form.kind === 'between') {
    const [a, b] = [form.from, form.to].map((x) => r.operand(table, record, x));
    if (none(a) || none(b)) return null;
    return form.unit === 'minutes' ? h.minutes(a, b) : h.days(a, b);
  }
  if (form.kind === 'total') {
    if (!r.all(table, record, form.when)) return 0;
    const sum = (list = []) => list.reduce((n, t) => n + r.term(table, record, t), 0);
    return round(sum(form.plus) - sum(form.minus));
  }
  if (form.kind === 'test') return r.fits(table, record, form);
  if (form.kind === 'words') {
    const said = form.cases.find((c) => r.all(table, record, c.when))?.say ?? form.otherwise ?? null;
    const v = typeof said === 'string' && said.startsWith('@') ? r.get(table, record, said.slice(1)) : said;
    return none(v) ? null : String(v);
  }
  throw new Error(`unknown form: ${form.kind}`);
}

/** The world as it would be once this line is written. */
const after = (h, table, record) => {
  const line = { ...record, id: record.id ?? -1 };
  const all = (key) => (key === table ? [...h.all(key).filter((r) => r.id !== line.id), line] : h.all(key));
  return { line, h: { ...h, all, get: (key, id) => all(key).find((r) => r.id === Number(id)) || null, linked: (key, field, id) => (id ? all(key).filter((r) => r[field] === Number(id)) : []) } };
};
const alike = (a, b, r, table, same) => same.every((p) => !none(r.get(table, a, p)) && String(r.get(table, a, p)) === String(r.get(table, b, p)));

/** A day alone, or a day and its hour. Without an hour, nothing can be compared. */
const moment = (day, time, both) => (!both ? day : none(day) || none(time) ? null : `${day}T${time}`);

/**
 * @param {{table:string, form:object, field?:string, message:string, cases:object[], links:object, values:object, fields:string[]}} spec
 *   `fields`: those of the table, for a line that no longer changes at all
 */
export function ruleOf(spec) {
  const { table, form, message } = spec;
  const broken = (record, h) => {
    const w = after(h, table, record);
    const r = reader(spec, w.h);
    const me = w.line;
    if (form.kind === 'order') {
      const [a, b] = [moment(r.get(table, me, form.first), form.firstTime && me[form.firstTime], form.firstTime), moment(r.get(table, me, form.next), form.nextTime && me[form.nextTime], form.nextTime)];
      return !none(a) && !none(b) && (form.same ? b < a : b <= a);
    }
    if (form.kind === 'refuse') return r.all(table, me, form.when);
    if (form.kind === 'locked') {
      const saved = none(record.id) ? null : h.get(table, record.id);
      if (!saved || !reader(spec, h).all(table, saved, form.once)) return false;
      const moved = (form.field ? [form.field] : spec.fields).some((f) => String(saved[f] ?? '') !== String(record[f] ?? ''));
      return moved && (!form.to || form.to.map(String).includes(String(record[form.field])));
    }
    if (!r.all(table, me, form.when)) return false;
    const others = w.h.all(table).filter((x) => x.id !== me.id && alike(me, x, r, table, form.same) && r.all(table, x, form.when));
    if (form.kind === 'once') return others.length > 0;
    if (form.kind === 'apart') return others.some((x) => h.overlap(...[x, me].flatMap((l) => [moment(l[form.from], form.fromTime && l[form.fromTime], form.fromTime), moment(l[form.to], form.toTime && l[form.toTime], form.toTime)])));
    if (form.kind === 'most') {
      const max = typeof form.max === 'number' ? form.max : r.get(table, me, form.max);
      if (none(max) || form.same.some((p) => none(r.get(table, me, p)))) return false;
      const month = (x) => String(x[form.month] ?? '').slice(0, 7);
      const counted = form.month ? others.filter((x) => month(x) === month(me)) : others;
      return [...counted, me].reduce((n, x) => n + r.amount(table, x, form.of), 0) > Number(max);
    }
    throw new Error(`unknown form: ${form.kind}`);
  };
  return { field: spec.field || '', check: (record, h) => (broken(record, h) ? message : ''), cases: spec.cases };
}

export const computedOf = (spec) => ({ value: (record, h) => worked(spec.form, spec.table, record, h, spec), cases: spec.cases });

/** What a button writes: a plain value, `today`, `now`, `@a_field`, or `+1` on what is there. */
function written(r, table, record, path, v, h) {
  if (typeof v !== 'string') return v;
  if (/^[+-]\s*\d+(?:\.\d+)?$/.test(v)) {
    const now = r.get(table, record, path);
    const n = Number(v.replace(/\s/g, ''));
    return typeof now === 'string' ? h.addDays(now, n) : round((Number(now) || 0) + n);
  }
  const x = r.operand(table, record, v);
  return x === undefined ? null : x;
}
export function actionOf(spec) {
  const { table, form, links } = spec;
  return {
    ...(spec.ask ? { ask: spec.ask } : {}),
    when: (record, h) => reader(spec, h).all(table, record, form.when),
    run(record, h, value) {
      const r = reader(spec, h);
      const set = {};
      const also = {};
      const put = (path, v) => {
        const [first, field] = path.split('.');
        if (!field) set[first] = v;
        else if (record[first]) (also[first] ??= { link: first, table: links[table][first], id: record[first], set: {} }).set[field] = v;
      };
      for (const [path, v] of Object.entries(form.set || {})) put(path, written(r, table, record, path, v, h));
      if (form.ask) {
        const { field, how } = form.ask;
        const now = r.get(table, record, field);
        if (how === 'append') put(field, none(now) ? value : `${now}${spec.ask.type === 'long' ? '\n' : ' '}${value}`);
        else put(field, how === 'replace' ? value : round((Number(now) || 0) + (how === 'take' ? -1 : 1) * Number(value)));
      }
      return { set, ...(Object.keys(also).length ? { also: Object.values(also) } : {}) };
    },
    cases: spec.cases,
  };
}
export function indicatorOf(spec) {
  const { form } = spec;
  return {
    value(h) {
      const r = reader(spec, h);
      const lines = h.all(form.of).filter((x) => r.fits(form.of, x, form));
      return form.kind === 'count' ? lines.length : round(lines.reduce((n, x) => n + r.amount(form.of, x, form.field), 0));
    },
    cases: spec.cases,
  };
}
