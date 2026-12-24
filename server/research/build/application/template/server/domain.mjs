// What makes this application its own: the rules, the computed values, the actions and the figures of business/, run here.
// A file of business/ only receives data and gives back data: it reaches neither the disk, nor the network, nor the database.
import { validate } from '../shared/validate.mjs';
import { words } from '../shared/words.mjs';

const DAY = 86_400_000;
const dayOf = (v) => Date.parse(`${String(v ?? '').slice(0, 10)}T00:00:00Z`);
export const today = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** What a business function can ask. The tables are read once for each request. */
export function helpers(read, day = today(), now = new Date().toTimeString().slice(0, 5)) {
  const seen = new Map();
  const all = (key) => seen.get(key) || seen.set(key, read(key)).get(key);
  const self = {
    today: day,
    now,
    all,
    get: (key, id) => all(key).find((r) => r.id === Number(id)) || null,
    /** The records of a table whose link points to this one. */
    linked: (key, field, id) => (id ? all(key).filter((r) => r[field] === Number(id)) : []),
    /** The other records of the same table. */
    others: (key, record) => all(key).filter((r) => r.id !== record.id),
    /** Whole days from a to b; 0 when one of them is missing. */
    days: (a, b) => (Number.isNaN(dayOf(a)) || Number.isNaN(dayOf(b)) ? 0 : Math.round((dayOf(b) - dayOf(a)) / DAY)),
    /** Days late on a planned date, up to today or to the day it was really done; 0 when it is not late. */
    late: (planned, done = null) => (planned ? Math.max(0, self.days(planned, done || day)) : 0),
    /** Minutes from one time to another of the same day; 0 when one of them is missing. */
    minutes: (a, b) => {
      const at = (t) => (/^\d\d:\d\d/.test(t || '') ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : Number.NaN);
      return Number.isNaN(at(a)) || Number.isNaN(at(b)) ? 0 : at(b) - at(a);
    },
    addDays: (a, n) => (Number.isNaN(dayOf(a)) ? null : new Date(dayOf(a) + n * DAY).toISOString().slice(0, 10)),
    /** Do two periods meet? Days are counted whole, times are not: one can begin when the other ends. An end not known goes on. */
    overlap: (a1, a2, b1, b2) => {
      if (!a1 || !b1) return false;
      if (a1 === b1) return true;
      const before = (x, y) => (String(x).includes(':') ? x < y : x <= y);
      return before(a1, b2 || '99:99:99') && before(b1, a2 || '99:99:99');
    },
    sum: (list, field) => list.reduce((n, r) => n + (Number(typeof field === 'function' ? field(r) : r[field]) || 0), 0),
  };
  return self;
}

/** A value of a business file, of the kind it says it is. Yes and no can be said in words. */
export const plain = (type, v) => {
  if (v === undefined || v === null || Number.isNaN(v)) return null;
  if (['number', 'money'].includes(type)) return Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null;
  if (type === 'yesno') return typeof v === 'string' ? /^(?:oui|yes|true|vrai)$/i.test(v.trim()) : Boolean(v);
  return String(v).slice(0, 300);
};

/** @param {{db:object, business:object, day?:() => string}} p */
export function domain({ db, business, day = () => today() }) {
  const safe = (what, run, otherwise) => {
    try {
      return run();
    } catch (err) {
      console.error(`business: ${what}: ${err.message}`);
      return otherwise;
    }
  };
  const ask = () => helpers((key) => (db.tableOf(key) ? db.all(key) : []), day());

  const self = {
    /** The form of the record, its links, then the rules of the business. `rules`: those that say no. */
    accept(table, input, before = null, h = ask()) {
      const { record, errors } = validate(table, input);
      const rules = [];
      for (const f of table.fields) if (f.type === 'link' && record[f.key] && !h.get(f.to, record[f.key])) errors[f.key] = words.gone;
      if (!Object.keys(errors).length)
        for (const rule of business.rules[table.key] || []) {
          const said = safe(rule.name, () => rule.check({ id: null, ...before, ...record }, h), words.ruleBroken(rule.name));
          if (!said) continue;
          errors[table.fields.some((f) => f.key === rule.field) ? rule.field : '_'] ??= String(said).slice(0, 300);
          rules.push(rule.name);
        }
      return { record, errors, ...(rules.length ? { rules } : {}) };
    },
    /** A record as the screens need it. */
    dress(table, record, h = ask()) {
      return {
        ...record,
        _title: db.title(table.key, record),
        _labels: Object.fromEntries(table.fields.filter((f) => f.type === 'link' && record[f.key]).map((f) => [f.key, db.title(f.to, h.get(f.to, record[f.key]))])),
        _computed: Object.fromEntries((business.computed[table.key] || []).map((c) => [c.key, plain(c.type, safe(c.label, () => c.value(record, h), null))])),
        _actions: (business.actions[table.key] || []).filter((a) => safe(a.label, () => a.when(record, h), false)).map(({ key, label, ask: wanted }) => ({ key, label, ...(wanted ? { ask: wanted } : {}) })),
      };
    },
    dressed: (table, rows) => {
      const h = ask();
      return rows.map((r) => self.dress(table, r, h));
    },
    /** What an action changes is checked like a form. */
    act(table, record, key, value) {
      const h = ask();
      const action = (business.actions[table.key] || []).find((a) => a.key === key);
      if (!action || !safe(action.label, () => action.when(record, h), false)) return { errors: { _: words.notNow } };
      let given = null;
      if (action.ask) {
        const r = validate({ fields: [{ key: 'value', required: true, ...action.ask }] }, { value });
        if (r.errors.value) return { errors: { value: r.errors.value } };
        given = r.record.value;
      }
      const out = safe(action.label, () => action.run({ ...record }, h, given), null);
      if (!out?.set) return { errors: { _: words.failed } };
      // All of it, or nothing: a button can also write in the line that this one is linked to.
      try {
        return db.tx(() => {
          const write = (t, now, set) => {
            const r = self.accept(t, { ...now, ...set }, now);
            const why = Object.values(r.errors).join(' ');
            if (why) throw Object.assign(new Error(why), { refused: r });
            return db.change(t.key, now.id, r.record);
          };
          for (const x of out.also || []) write(db.tableOf(x.table), db.get(x.table, x.id), x.set);
          return { record: Object.keys(out.set).length ? write(table, record, out.set) : db.get(table.key, record.id) };
        });
      } catch (err) {
        if (!err.refused) throw err;
        return { errors: { _: err.message }, rules: err.refused.rules };
      }
    },
    figures() {
      const h = ask();
      return (business.indicators || []).map((i) => ({ label: i.label, type: i.type, value: plain(i.type, safe(i.label, () => i.value(h), null)) }));
    },
    columns: (key) => (business.computed[key] || []).map(({ key: k, label, type }) => ({ key: k, label, type })),
  };
  return self;
}
