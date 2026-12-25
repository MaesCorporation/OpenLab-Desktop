// The examples that judge a form, borders included. They are built from what the form means, without running it, then the form is
// run on them: when the two do not agree, the form is not used. In an example a date is a number of days from today.
import { tr } from '../../../i18n.mjs';
import { dayWords, flat, namesOf, NUMBERS, specOf } from './forms.mjs';
import { actionOf, computedOf, condition, indicatorOf, none, ruleOf } from './template/server/forms.mjs';

export const DAY = '2026-06-15';
export const NOW = '10:00';
/** This situation cannot be built: the form is left to another way. */
class Stuck extends Error {}

// --- A small world, and values that make a condition true or false ---------------------------------------------------

const clock = (t, by) => {
  const n = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + by;
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
};
const plainOf = (type) => (NUMBERS.includes(type) ? 10 : type === 'date' ? 0 : type === 'time' ? NOW : type === 'yesno' ? true : tr('Un', 'One'));
const near = (type, v) => (NUMBERS.includes(type) || type === 'date' ? [v, v - 1, v + 1] : type === 'time' ? [v, clock(v, -30), clock(v, 30)] : [v]);
const meets = (v, { op, right }) => {
  if (op === 'empty') return none(v);
  if (op === 'filled') return !none(v);
  if (op === '=') return !none(v) && right.some((x) => String(x) === String(v));
  if (op === '!=') return none(v) || !right.some((x) => String(x) === String(v));
  if (none(v) || none(right[0])) return false;
  return { '<': v < right[0], '<=': v <= right[0], '>': v > right[0], '>=': v >= right[0] }[op];
};

class World {
  constructor(names) {
    this.names = names;
    this.rows = [];
  }
  row(table, v = {}) {
    const r = { table, id: this.rows.length + 1, v: { ...v } };
    this.rows.push(r);
    return r;
  }
  /** The line where a path ends; those between are made. */
  end(row, path) {
    const f = this.names.find(this.names.tableOf(row.table), path);
    let at = row;
    for (const link of f.through) {
      at.v[link.key] ??= this.row(link.to).id;
      at = this.rows.find((r) => r.id === at.v[link.key]);
    }
    return { f, at };
  }
  now(row, path) {
    const { f, at } = this.end(row, path);
    return f.value ? at.worked?.[f.key] : at.v[f.key];
  }
  put(row, path, value) {
    const { f, at } = this.end(row, path);
    if (f.type === 'link') at.v[f.key] = value === null ? null : (typeof value === 'number' ? value : this.row(f.field.to).id);
    else if (!f.value) at.v[f.key] = value;
    else {
      // A value that is worked out gets there through what it is made of.
      const { form } = f.value;
      if (form.kind === 'total' && typeof form.plus[0] === 'string' && !form.plus[0].includes('*')) {
        this.arrange(at, form.when.map((c) => [c, true]));
        this.put(at, form.plus[0], value ?? 0);
      } else if (form.kind === 'late' && value >= 0) this.arrange(at, form.when.map((c) => [c, true]), { [form.planned]: value ? -value : 1, ...(form.done ? { [form.done]: null } : {}) });
      else if (form.kind === 'test' && !form.some && !form.none) this.arrange(at, value ? form.when.map((c) => [c, true]) : [[form.when[0], false]]);
      else throw new Stuck();
      (at.worked ??= {})[f.key] = value;
    }
  }
  /** Values for which each condition is what is wanted of it. `fixed`: those already decided. */
  arrange(row, wanted, fixed = {}) {
    const table = this.names.tableOf(row.table);
    const simple = [];
    for (const [c, yes] of wanted) {
      if (!Array.isArray(c)) simple.push([c, yes]);
      else if (yes) simple.push([c[0], true]);
      else simple.push(...c.map((x) => [x, false]));
    }
    const by = new Map();
    for (const [path, v] of Object.entries(fixed)) by.set(path, { only: [v], all: [] });
    for (const [text, yes] of simple) {
      const c = condition(text);
      const { type } = this.names.find(table, c.path);
      const right = (c.right?.split(' | ') || []).map((x) => {
        const day = /^today([+-]\d+)?$/.exec(x);
        if (day) return Number(day[1] || 0);
        if (x === 'now') return NOW;
        if (!x.startsWith('@')) return NUMBERS.includes(type) ? Number(x) : type === 'yesno' ? x === 'true' : x;
        const other = x.slice(1);
        const v = other in fixed ? fixed[other] : (this.now(row, other) ?? plainOf(type));
        this.put(row, other, v);
        return v;
      });
      if (!by.has(c.path)) by.set(c.path, { all: [] });
      by.get(c.path).all.push({ op: c.op, right, yes });
    }
    for (const [path, { only, all }] of by) {
      const { type, field } = this.names.find(table, path);
      const from = all.flatMap((x) => x.right.flatMap((v) => near(type, v)));
      const tries = only || [...from, ...(type === 'choice' ? field.choices : type === 'yesno' ? [true, false] : type === 'link' ? ['new'] : [plainOf(type), ...(type === 'text' ? [tr('Autre', 'Other')] : [])]), null];
      const v = tries.find((x) => all.every((c) => meets(x, c) === c.yes));
      if (v === undefined) throw new Stuck();
      this.put(row, path, v);
    }
    return row;
  }
  /** @returns {{record?:object, others:object}} without the line itself; `keep`: with its number */
  told(me = null, keep = false) {
    const others = {};
    for (const r of this.rows) if (r !== me) (others[r.table] ??= []).push({ id: r.id, ...r.v });
    return { ...(me ? { record: { ...(keep ? { id: me.id } : {}), ...me.v } } : {}), others };
  }
}

// --- The examples of each form -------------------------------------------------------------------------------------------

const yes = (when) => (when || []).map((c) => [c, true]);
/** Each condition broken in its turn, the others kept. */
const flips = (when) => (when || []).map((_c, i) => when.map((c, k) => [c, k !== i]));

function build(kind, form, table, names) {
  const out = [];
  /** One situation; one that contradicts itself is left out. */
  const add = (work) => {
    try {
      const w = new World(names);
      const made = work(w);
      if (made) out.push(made);
    } catch (err) {
      if (!(err instanceof Stuck)) throw err;
    }
  };
  const f = form;
  const t = table?.key;
  const typeOf = (path) => names.find(table, path).type;
  const step = (type, n) => (type === 'time' ? clock(NOW, n * 30) : NUMBERS.includes(type) ? 10 + n : n);
  const rule = (refused, work, keep = false) => add((w) => {
    const me = w.row(t);
    work(w, me);
    return { ...w.told(me, keep), refused };
  });
  const value = (expected, work) => add((w) => {
    const me = w.row(t);
    const other = work(w, me);
    return { ...w.told(me, true), expected: other === undefined ? expected : other };
  });

  if (f.kind === 'order' && f.firstTime)
    // The same day, the hour decides; the day before, it is refused whatever the hour.
    for (const [day, n] of [[0, -1], [0, 0], [0, 1], [-1, 1], [1, -1]])
      rule(day < 0 || (day === 0 && (n < 0 || (n === 0 && !f.same))), (w, me) => (w.put(me, f.first, 0), w.put(me, f.firstTime, step('time', 0)), w.put(me, f.next, day), w.put(me, f.nextTime, step('time', n))));
  else if (f.kind === 'order')
    for (const n of [-1, 0, 1]) rule(n < 0 || (n === 0 && !f.same), (w, me) => (w.put(me, f.first, step(typeOf(f.first), 0)), w.put(me, f.next, step(typeOf(f.first), n))));
  if (f.kind === 'refuse') {
    rule(true, (w, me) => w.arrange(me, yes(f.when)));
    for (const x of flips(f.when)) rule(false, (w, me) => w.arrange(me, x));
  }
  if (f.kind === 'locked') {
    const field = f.field || table.fields.find((x) => ['text', 'long', 'number', 'money'].includes(x.type) && !JSON.stringify(f.once).includes(x.key))?.key || table.fields.find((x) => x.type === 'choice')?.key;
    if (!field) return out;
    const type = typeOf(field);
    const others = (saved) => (type === 'choice' ? names.find(table, field).field.choices.filter((c) => c !== saved) : type === 'yesno' ? [!saved] : NUMBERS.includes(type) ? [11] : type === 'date' ? [3] : type === 'time' ? ['11:00'] : type === 'link' ? [] : [tr('Autre', 'Other')]);
    const change = (once, refused) => add((w) => {
      const me = w.arrange(w.row(t), once, field in Object.fromEntries(once.map(([c]) => [condition(c)?.path, 1])) || type === 'link' ? {} : { [field]: plainOf(type) });
      const next = others(me.v[field]).find((x) => !f.to || f.to.includes(x) === refused || !once.every(([, y]) => y));
      if (next === undefined) return null;
      return { ...w.told(), record: { id: me.id, ...me.v, [field]: next }, refused };
    });
    change(yes(f.once), true);
    if (f.to) change(yes(f.once), false);
    for (const x of flips(f.once)) change(x, false);
  }
  if (['once', 'apart', 'most'].includes(f.kind)) {
    /** The same thing, or another one. */
    const share = (w, a, b, alike = true) =>
      f.same.forEach((p, i) => {
        const { type, field } = names.find(table, p);
        const differs = !alike && i === 0;
        if (none(w.now(a, p))) w.put(a, p, type === 'link' ? 'new' : type === 'choice' ? field.choices[0] : plainOf(type));
        const v = w.now(a, p);
        w.put(b, p, !differs ? v : type === 'link' ? 'new' : type === 'choice' ? field.choices.find((c) => c !== v) : type === 'yesno' ? !v : type === 'time' ? clock(v, 60) : typeof v === 'number' ? v + 1 : tr('Autre', 'Other'));
      });
    const two = (refused, { alike = true, mine = yes(f.when), other = yes(f.when), more = () => {} } = {}) => rule(refused, (w, me) => {
      w.arrange(me, mine);
      const b = w.arrange(w.row(t), other);
      share(w, me, b, alike);
      more(w, me, b);
    });
    if (f.kind === 'once') {
      two(true);
      if (!f.when.some((c) => [c].flat().some((x) => condition(x).path === f.same[0]))) two(false, { alike: false });
      for (const x of flips(f.when)) two(false, { other: x });
    }
    if (f.kind === 'apart') {
      const type = f.fromTime ? 'time' : typeOf(f.from);
      const set = (from, to) => ({ more: (w, me, b) => [[me, 0, 4], [b, from, to]].forEach(([r, x, y]) => (f.fromTime ? (w.put(r, f.from, 0), w.put(r, f.fromTime, step(type, x)), w.put(r, f.to, 0), w.put(r, f.toTime, step(type, y))) : (w.put(r, f.from, step(type, x)), w.put(r, f.to, step(type, y))))) });
      two(true, set(2, 6));
      two(false, set(6, 8));
      // On the same day, one still holds the thing; at the same hour, it is free again.
      two(type === 'date', set(4, 6));
      if (f.same.length) two(false, { alike: false, ...set(2, 6) });
      for (const x of flips(f.when)) two(false, { other: x, ...set(2, 6) });
    }
    if (f.kind === 'most') {
      const count = f.of === 1;
      const max = typeof f.max === 'number' ? f.max : count ? 2 : 5;
      if (count && (max > 30 || max < 1 || !Number.isInteger(max))) return out;
      const lot = (refused, over, o = {}) => rule(refused, (w, me) => {
        w.arrange(me, yes(f.when));
        const lines = Array.from({ length: count ? max - 1 + over : 1 }, () => {
          const b = w.arrange(w.row(t), o.other || yes(f.when));
          share(w, me, b, o.alike ?? true);
          return b;
        });
        if (typeof f.max === 'string') w.put(me, f.max, max);
        if (f.month) for (const r of [me, ...lines]) w.put(r, f.month, r === me ? 0 : (o.day ?? 0));
        if (count) return;
        const [first, ...rest] = f.of.split(' * ').filter((x) => !/^\d/.test(x));
        for (const p of rest) for (const r of [me, ...lines]) w.put(r, p, 1);
        w.put(lines[0], first, max - 1);
        w.put(me, first, 1 + over);
      });
      if (/\d \*|\* \d/.test(String(f.of))) return out;
      lot(false, 0);
      lot(true, 1);
      if (f.same.length) lot(false, 1, { alike: false });
      // Another month starts again from nothing.
      if (f.month) lot(false, 1, { day: -40 });
      for (const x of flips(f.when)) lot(false, 1, { other: x });
    }
  }

  if (f.kind === 'late') {
    const at = (planned, done, when = yes(f.when)) => (w, me) => void w.arrange(me, when, { [f.planned]: planned, ...(f.done ? { [f.done]: done } : {}) });
    value(1, at(-1, null));
    value(0, at(0, null));
    value(0, at(3, null));
    if (f.done) { value(3, at(-5, -2)); value(0, at(-2, -2)); }
    if (!names.find(table, f.planned).field?.required) value(0, at(null, null));
    for (const x of flips(f.when)) value(0, at(-4, null, x));
  }
  if (f.kind === 'between') {
    const minutes = f.unit === 'minutes';
    const pair = (n) => (w, me) => {
      const [a, b] = [f.from, f.to].map((x) => x.startsWith('@'));
      const shift = (k) => (minutes ? clock(NOW, k * 30) : k);
      if (a) w.put(me, f.from.slice(1), shift(b ? 0 : -n));
      if (b) w.put(me, f.to.slice(1), shift(n));
    };
    value(minutes ? 90 : 3, pair(3));
    value(0, pair(0));
    value(null, (w, me) => void w.put(me, [f.from, f.to].find((x) => x.startsWith('@')).slice(1), null));
  }
  if (f.kind === 'total') {
    const terms = [...f.plus.map((x) => [x, 1]), ...f.minus.map((x) => [x, -1])];
    const fill = (w, me, when, lined) => {
      w.arrange(me, when);
      let n = 0;
      const amount = (row, a, each) => (typeof a === 'number' ? a : a.split(' * ').reduce((p, x, i) => {
        if (/^\d/.test(x)) return p * Number(x);
        if (none(w.now(row, x))) w.put(row, x, i ? 2 : each);
        return p * w.now(row, x);
      }, 1));
      const made = [];
      for (const [i, [x, sign]] of terms.entries()) {
        if (typeof x !== 'object') {
          n += sign * amount(me, x, i ? 3 + i : 100);
          continue;
        }
        if (!lined) continue;
        if (x.at && none(me.v[x.at])) w.put(me, x.at, 'new');
        const target = x.at ? me.v[x.at] : me.id;
        const line = (cond, to, each) => {
          const r = w.arrange(w.row(x.of), cond);
          r.v[x.by] = to;
          amount(r, x.sum, each);
          made.push(r);
        };
        line(yes(x.when), target, 8 + i);
        line(yes(x.when), target, 5 + i);
        for (const o of flips(x.when)) line(o, target, 20);
        // Of something else: never counted here.
        line(yes(x.when), w.row(x.at ? names.tableOf(x.of).fields.find((y) => y.key === x.by).to : t).id, 50);
      }
      // Every line made is held against every sum: what comes in for one may go out for another.
      if (lined)
        for (const [x, sign] of terms)
          if (typeof x === 'object')
            for (const r of made) {
              if (r.table !== x.of || r.v[x.by] !== (x.at ? me.v[x.at] : me.id)) continue;
              if (!x.when.every((c) => [c].flat().some((y) => simple(w, r, y)))) continue;
              n += sign * amount(r, x.sum, 1);
            }
      return n;
    };
    const simple = (w, r, text) => {
      const c = condition(text);
      const right = (c.right?.split(' | ') || []).map((x) => (x.startsWith('today') ? Number(x.slice(5) || 0) : x === 'now' ? NOW : x.startsWith('@') ? w.now(r, x.slice(1)) : typeof w.now(r, c.path) === 'number' ? Number(x) : x));
      return meets(w.now(r, c.path) ?? (names.find(names.tableOf(r.table), c.path).type === 'yesno' ? false : null), { op: c.op, right });
    };
    const sums = terms.some(([x]) => typeof x === 'object');
    value(0, (w, me) => fill(w, me, yes(f.when), true));
    if (sums) value(0, (w, me) => fill(w, me, yes(f.when), false));
    for (const x of flips(f.when)) value(0, (w, me) => (fill(w, me, x, true), 0));
  }
  /** Lines that lead to this one: `n` that fit, or one that does not. */
  const lead = (w, me, x, n, cond = yes(x.when)) => {
    for (let i = 0; i < n; i++) {
      const r = w.arrange(w.row(x.of), cond);
      if (x.at && none(me.v[x.at])) w.put(me, x.at, 'new');
      r.v[x.by] = x.at ? me.v[x.at] : me.id;
    }
  };
  const around = (w, me, wrong = -1) => [...(f.some || []).map((x) => [x, 1]), ...(f.none || []).map((x) => [x, 0])].forEach(([x, n], i) => lead(w, me, x, i === wrong ? 1 - n : n));
  const linked = (f.some?.length || 0) + (f.none?.length || 0);
  if (f.kind === 'test') {
    value(true, (w, me) => (w.arrange(me, yes(f.when)), around(w, me)));
    for (const x of flips(f.when)) value(false, (w, me) => (w.arrange(me, x), around(w, me)));
    for (let i = 0; i < linked; i++) value(false, (w, me) => (w.arrange(me, yes(f.when)), around(w, me, i)));
  }
  if (f.kind === 'words') {
    const said = (w, me, x) => (x?.startsWith('@') ? (none(w.now(me, x.slice(1))) && w.put(me, x.slice(1), names.find(table, x.slice(1)).field?.choices?.[0] ?? plainOf(typeOf(x.slice(1)))), String(w.now(me, x.slice(1)))) : (x ?? null));
    f.cases.forEach((c, i) => value('', (w, me) => (w.arrange(me, [...yes(c.when), ...f.cases.slice(0, i).map((x) => [x.when[0], false])]), said(w, me, c.say))));
    value('', (w, me) => (w.arrange(me, f.cases.map((x) => [x.when[0], false])), said(w, me, f.otherwise)));
  }

  if (f.kind === 'set') {
    const act = (when, now) => add((w) => {
      const me = w.row(t);
      w.arrange(me, when);
      const ok = when.every(([, y]) => y);
      const expected = {};
      let given;
      for (const [k, v] of Object.entries(f.set)) {
        const { type } = names.find(table, k);
        w.end(me, k);
        if (typeof v === 'string' && /^[+-]\d/.test(v)) {
          if (none(w.now(me, k))) w.put(me, k, plainOf(type));
          expected[k] = w.now(me, k) + Number(v);
        } else if (typeof v === 'string' && v.startsWith('@')) {
          if (none(w.now(me, v.slice(1)))) w.put(me, v.slice(1), 7);
          expected[k] = w.now(me, v.slice(1));
        } else expected[k] = type === 'date' && v !== null ? Number(v.slice(5) || 0) : v === 'now' && type === 'time' ? NOW : v;
      }
      if (f.ask) {
        const { field, how } = f.ask;
        const type = typeOf(field);
        const number = NUMBERS.includes(type);
        given = number ? 3 : type === 'date' ? 2 : type === 'time' ? '11:00' : tr('Vu sur place', 'Seen there');
        if (when.every(([c]) => !JSON.stringify(c).includes(field))) w.put(me, field, now ? (number ? 10 : tr('Déjà noté', 'Already noted')) : null);
        const had = w.now(me, field);
        expected[field] = how === 'add' ? (had || 0) + 3 : how === 'take' ? (had || 0) - 3 : how === 'append' && had ? `${had}${type === 'long' ? '\n' : ' '}${given}` : given;
      }
      return { ...w.told(me, true), ...(given === undefined ? {} : { value: given }), expected: ok ? expected : null };
    });
    act(yes(f.when), true);
    if (f.ask && f.ask.how !== 'take') act(yes(f.when), false);
    for (const x of flips(f.when)) act(x, true);
  }

  if (['count', 'sum'].includes(f.kind)) {
    const parts = f.kind === 'sum' ? f.field.split(' * ').filter((x) => !/^\d/.test(x)) : [];
    const times = f.kind === 'sum' ? f.field.split(' * ').filter((x) => /^\d/.test(x)).reduce((n, x) => n * Number(x), 1) : 1;
    const line = (w, cond, each, wrong) => {
      const r = w.arrange(w.row(f.of), cond);
      around(w, r, wrong);
      parts.forEach((p, i) => none(w.now(r, p)) && w.put(r, p, i ? 2 : each));
      return parts.reduce((n, p) => n * w.now(r, p), times);
    };
    add((w) => {
      const n = line(w, yes(f.when), 10) + line(w, yes(f.when), 5);
      // Twice the same lead still makes one line.
      if (f.some && f.kind === 'count') lead(w, w.rows.find((r) => r.table === f.of), f.some[0], 1);
      for (const x of flips(f.when)) line(w, x, 40);
      for (let i = 0; i < linked; i++) line(w, yes(f.when), 40, i);
      return { ...w.told(), expected: n };
    });
    out.push({ others: {}, expected: 0 });
  }
  return out;
}

// --- Run on them ------------------------------------------------------------------------------------------------------------

const dayOf = (v) => Date.parse(`${v}T00:00:00Z`);
export const dayAt = (n, base = DAY) => new Date(dayOf(base) + n * 86_400_000).toISOString().slice(0, 10);
/** The helpers of template/server/domain.mjs, for the forms only. */
export function helpersOn(read, base = DAY) {
  const all = (k) => read(k) || [];
  const days = (a, b) => Math.round((dayOf(b) - dayOf(a)) / 86_400_000);
  const minutes = (a, b) => (Number(b.slice(0, 2)) - Number(a.slice(0, 2))) * 60 + Number(b.slice(3, 5)) - Number(a.slice(3, 5));
  return {
    today: base,
    now: NOW,
    all,
    get: (k, id) => all(k).find((r) => r.id === Number(id)) || null,
    linked: (k, f, id) => (id ? all(k).filter((r) => r[f] === Number(id)) : []),
    days,
    minutes,
    addDays: (d, n) => dayAt(n, d),
    overlap: (a1, a2, b1, b2) => {
      if (!a1 || !b1) return false;
      if (a1 === b1) return true;
      const before = a1.length === 10 ? (x, y) => x <= y : (x, y) => x < y;
      return before(a1, b2 || '99') && before(b1, a2 || '99');
    },
  };
}
/** The numbers of the dates become dates. */
export function dated(cases, kind, part, names, base = DAY) {
  const line = (t, r) => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' && names.find(t, k)?.type === 'date' ? dayAt(v, base) : v]));
  const table = part.table ? names.tableOf(part.table) : null;
  const one = (c) => ({
    ...c,
    ...(c.record ? { record: line(table, c.record) } : {}),
    others: Object.fromEntries(Object.entries(c.others || {}).map(([k, rows]) => [k, rows.map((r) => line(names.tableOf(k), r))])),
    ...(kind === 'actions' && c.expected ? { expected: line(table, c.expected) } : {}),
    ...(kind === 'actions' && typeof c.value === 'number' && part.form?.ask && names.find(table, part.form.ask.field).type === 'date' ? { value: dayAt(c.value, base) } : {}),
    ...(part.type === 'date' && typeof c.expected === 'number' ? { expected: dayAt(c.expected, base) } : {}),
  });
  return cases.map(one);
}
const equal = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.01 : (a ?? null) === (b ?? null));
/** Every field is there, empty when nothing is said of it. */
const whole = (t, r) => ({ id: null, ...Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'yesno' ? false : null])), ...r });
/** Does the form say what the example says? */
export function agrees(kind, part, names, c) {
  const [x] = dated([c], kind, part, names);
  const spec = { ...specOf(kind, part, names), cases: [] };
  const h = helpersOn((k) => (x.others[k] || []).map((r) => whole(names.tableOf(k), r)));
  const me = part.table && whole(names.tableOf(part.table), x.record);
  if (kind === 'rules') return Boolean(ruleOf(spec).check(me, h)) === Boolean(x.refused);
  if (kind === 'computed') return equal(computedOf(spec).value(me, h), x.expected);
  if (kind === 'indicators') return equal(indicatorOf(spec).value(h), x.expected);
  const a = actionOf(spec);
  if (!x.expected) return !a.when(me, h);
  if (!a.when(me, h)) return false;
  const out = a.run(me, h, x.value);
  return Object.entries(x.expected).every(([k, v]) => equal(k.includes('.') ? out.also?.find((y) => y.link === k.split('.')[0])?.set[k.split('.')[1]] : out.set[k], v));
}
/** @returns {object[] | null} null: no sound examples, so this form is not used */
export function casesOf(kind, part, names) {
  const cases = build(kind, part.form, part.table ? names.tableOf(part.table) : null, names);
  if (!cases.length || !cases.every((c) => agrees(kind, part, names, c))) return null;
  // A rule must be seen to refuse and to accept.
  if (kind === 'rules' && !(cases.some((c) => c.refused) && cases.some((c) => !c.refused))) return null;
  if (kind === 'actions' && !cases.some((c) => c.expected)) return null;
  return cases;
}

// --- Told to a person --------------------------------------------------------------------------------------------------------

const lower = (s) => s.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());
const told = (f, v) => {
  if (none(v)) return tr('vide', 'empty');
  if (f?.type === 'date' && typeof v === 'number') return dayWords(v);
  if (typeof v === 'boolean') return v ? tr('oui', 'yes') : tr('non', 'no');
  return typeof v === 'number' ? String(v) : tr(`« ${v} »`, `“${v}”`);
};
/** “loan (back: yesterday) → refused”, for the sheet. */
export function caseWords(kind, part, names, c) {
  const rows = Object.entries(c.others || {}).flatMap(([k, l]) => l.map((r) => ({ t: names.tableOf(k), r })));
  const used = new Set();
  const say = (t, r, deep = 0) => {
    const words = t.fields.filter((f) => f.key in r).map((f) => {
      if (f.type !== 'link' || none(r[f.key])) return `${lower(f.label)}${tr(' : ', ': ')}${told(f, r[f.key])}`;
      const to = rows.find((x) => x.t.key === f.to && x.r.id === r[f.key]);
      if (to) used.add(to);
      const inner = to && deep < 2 && Object.keys(to.r).length > 1 ? say(to.t, to.r, deep + 1) : tr(`n° ${r[f.key]}`, `no. ${r[f.key]}`);
      return `${lower(f.label)}${tr(' : ', ': ')}${inner}`;
    });
    return `${t.one}${words.length ? ` (${words.join(' ; ')})` : ''}`;
  };
  const t = part.table && names.tableOf(part.table);
  const me = c.record && t ? say(t, c.record) : '';
  const seen = new Map();
  for (const x of rows.filter((y) => !used.has(y))) {
    const n = c.record?.id && t && Object.values(x.r).includes(c.record.id) && x.t.fields.some((f) => f.to === t.key && x.r[f.key] === c.record.id);
    const words = n ? say(x.t, Object.fromEntries(Object.entries(x.r).filter(([k]) => !x.t.fields.some((f) => f.key === k && f.to === t.key)))) : say(x.t, x.r);
    if (x.r.id === c.record?.id && x.t === t) seen.set(tr(`avant : ${words}`, `before: ${words}`), 1);
    else seen.set(words, (seen.get(words) || 0) + 1);
  }
  const others = [...seen].map(([w, n]) => (n > 1 ? `${n} × ${w}` : w));
  const after = kind === 'rules' ? (c.refused ? tr('refusé', 'refused') : tr('accepté', 'accepted')) : kind === 'actions' ? (c.expected ? Object.entries(c.expected).map(([k, v]) => `${lower(names.find(t, k)?.label || k)}${tr(' : ', ': ')}${told(names.find(t, k), v)}`).join(' ; ') : tr('le bouton n’est pas proposé', 'the button is not offered')) : told({ type: part.type }, c.expected);
  const given = c.value === undefined ? '' : tr(`, la personne écrit ${told(null, c.value)}`, `, the person writes ${told(null, c.value)}`);
  return `${[me, others.length && (me ? tr(`avec ${others.join(', ')}`, `with ${others.join(', ')}`) : others.join(', '))].filter(Boolean).join(', ') || tr('rien encore', 'nothing yet')}${given} → ${after}`;
}

// --- Rules that cannot live together, and invented lines that break one ---------------------------------------------------------

const valuesFor = (f) => (f.type === 'choice' ? f.choices : f.type === 'yesno' ? [true, false] : NUMBERS.includes(f.type) ? [1, 10] : f.type === 'date' ? [-2, 0, 2] : f.type === 'time' ? ['09:00', '11:00'] : null);
const namesIn = (sheet) => namesOf(sheet.tables, sheet.computed);
/** @returns {{a:string, b:string}[]} two rules of one list that no line can follow together; the same twice: one that refuses everything */
export function clashesOf(sheet) {
  const names = namesIn(sheet);
  const out = [];
  for (const t of sheet.tables) {
    const rules = sheet.rules.filter((r) => r.table === t.key && r.form);
    if (!rules.length) continue;
    const text = JSON.stringify(rules.map((r) => r.form));
    const fields = t.fields.filter((f) => valuesFor(f) && new RegExp(`\\b${f.key}\\b`).test(text)).slice(0, 5);
    let lines = [{}];
    for (const f of fields) lines = lines.flatMap((l) => [...valuesFor(f), ...(f.required ? [] : [null])].map((v) => ({ ...l, [f.key]: v })));
    const ok = rules.map((r) => lines.slice(0, 4000).map((record) => agrees('rules', r, names, { record, others: {}, refused: false })));
    for (let i = 0; i < rules.length; i++) {
      if (!ok[i].some(Boolean)) out.push({ a: rules[i].label, b: rules[i].label });
      else for (let k = i + 1; k < rules.length; k++) if (ok[k].some(Boolean) && !ok[i].some((x, n) => x && ok[k][n])) out.push({ a: rules[i].label, b: rules[k].label });
    }
  }
  return out;
}



/** The invented lines, changed where a rule of the sheet refuses them, or left out when nothing helps. */
export function fitExamples(examples, sheet) {
  const names = namesIn(sheet);
  const out = {};
  const moved = {};
  for (const key of sheet.order) {
    const t = names.tableOf(key);
    const rules = sheet.rules.filter((r) => r.table === key && r.form);
    out[key] = [];
    moved[key] = [];
    const world = () => Object.fromEntries(Object.entries(out).map(([k, rows]) => [k, rows.map((r, i) => numbered(names.tableOf(k), r, i))]));
    const good = (row) => rules.every((r) => agrees('rules', r, names, { record: { ...numbered(t, row, 0), id: null }, others: world(), refused: false }));
    for (const given of examples[key]) {
      // A link is the place of a line; that line may have gone.
      const row = Object.fromEntries(Object.entries(given).map(([k, v]) => [k, t.fields.find((f) => f.key === k)?.type === 'link' && v !== null ? (moved[t.fields.find((f) => f.key === k).to]?.[v] ?? 0) : v]));
      const tries = t.fields.flatMap((f) => (f.type === 'link' ? (out[f.to] || []).map((_x, i) => i) : f.type === 'date' ? [-20, -10, -3, 2, 6, 12, 25] : valuesFor(f) || []).map((v) => ({ [f.key]: v })));
      const fit = [{}, ...tries, ...tries.flatMap((a, i) => tries.slice(i + 1).map((b) => ({ ...a, ...b })))].slice(0, 3000).find((x) => good({ ...row, ...x }));
      moved[key].push(fit ? out[key].length : null);
      if (fit) out[key].push({ ...row, ...fit });
    }
  }
  return out;
}
const numbered = (t, row, i) => ({ id: i + 1, ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, t.fields.find((f) => f.key === k)?.type === 'link' && v !== null ? v + 1 : v])) });

// --- Examples that a model proposes for what has no form -----------------------------------------------------------------------------

/** One example, its names and its kinds of values checked. Dates written on the day DAY become days from today. @returns {object|null} */
export function cleanCase(kind, part, names, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const value = (f, v) => {
    if (none(v)) return null;
    if (f.type === 'date') return typeof v === 'number' ? v : /^\d{4}-\d\d-\d\d$/.test(v) ? Math.round((dayOf(v) - dayOf(DAY)) / 86_400_000) : undefined;
    if (f.type === 'choice') return f.field.choices.find((c) => flat(c) === flat(v));
    if (NUMBERS.includes(f.type) || f.type === 'link') return Number.isFinite(Number(v)) ? Number(v) : undefined;
    if (f.type === 'yesno') return typeof v === 'boolean' ? v : /^(?:oui|yes|true|1)$/i.test(String(v));
    return String(v);
  };
  const line = (t, r) => {
    const out = {};
    for (const [k, v] of Object.entries(r || {})) {
      if (k === 'id') {
        out.id = Number(v);
        continue;
      }
      const f = names.find(t, k);
      const x = f?.field && !f.through.length ? value(f, v) : undefined;
      if (x === undefined) return null;
      out[f.key] = x;
    }
    return out;
  };
  const table = part.table && names.tableOf(part.table);
  const record = table ? line(table, raw.record) : undefined;
  if (record === null) return null;
  const others = {};
  for (const [k, rows] of Object.entries(raw.others || {})) {
    const t = names.tableNamed(k);
    const lines = t && [rows].flat().map((r) => line(t, r));
    if (!lines || lines.some((l) => !l) || lines.length > 12) return null;
    others[t.key] = lines.map((l, i) => ({ id: i + 1, ...l }));
  }
  const base = { ...(record ? { record } : {}), others };
  if (kind === 'rules') {
    const no = raw.refused ?? raw.expected;
    const refused = typeof no === 'boolean' ? no : /^(?:refus|true|oui|yes)/i.test(String(no)) ? true : /^(?:accept|false|non|no)/i.test(String(no)) ? false : null;
    return refused === null ? null : { ...base, refused };
  }
  if (!('expected' in raw)) return null;
  if (kind === 'actions') {
    const expected = raw.expected && line(table, raw.expected);
    if (raw.expected && !expected) return null;
    return { ...base, ...(none(raw.value) ? {} : { value: raw.value }), expected: expected || null };
  }
  const expected = raw.expected === null ? null : value({ type: part.type }, raw.expected);
  return expected === undefined ? null : { ...base, expected };
}
export const enough = (kind, cases) => (kind === 'rules' ? cases.some((c) => c.refused) && cases.some((c) => !c.refused) : cases.some((c) => c.expected !== null));
