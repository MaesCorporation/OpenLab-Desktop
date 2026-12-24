// What makes this application its own: the rules, the computed values, the actions and the figures of business/, run here.
// A file of business/ only receives data and gives back data: it reaches neither the disk, nor the network, nor the database.
import { validate } from '../shared/validate.mjs';
import { words } from '../shared/words.mjs';

const DAY = 86_400_000;
const dayOf = (v) => Date.parse(`${String(v ?? '').slice(0, 10)}T00:00:00Z`);
export const today = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** What a business function can ask. The tables are read once for each request. */
export function helpers(read, day = today()) {
  const seen = new Map();
  const all = (key) => seen.get(key) || seen.set(key, read(key)).get(key);
  return {
    today: day,
    all,
    get: (key, id) => all(key).find((r) => r.id === Number(id)) || null,
    /** The records of a table whose link points to this one. */
    linked: (key, field, id) => (id ? all(key).filter((r) => r[field] === Number(id)) : []),
    /** The other records of the same table. */
    others: (key, record) => all(key).filter((r) => r.id !== record.id),
    /** Whole days from a to b; 0 when one of them is missing. */
    days: (a, b) => (Number.isNaN(dayOf(a)) || Number.isNaN(dayOf(b)) ? 0 : Math.round((dayOf(b) - dayOf(a)) / DAY)),
    addDays: (a, n) => (Number.isNaN(dayOf(a)) ? null : new Date(dayOf(a) + n * DAY).toISOString().slice(0, 10)),
    /** Do two periods share a day? An end that is not known goes on for ever. */
    overlap: (a1, a2, b1, b2) => Boolean(a1 && b1) && a1 <= (b2 || '9999') && b1 <= (a2 || '9999'),
    sum: (list, field) => list.reduce((n, r) => n + (Number(typeof field === 'function' ? field(r) : r[field]) || 0), 0),
  };
}

const plain = (type, v) => {
  if (v === undefined || v === null || Number.isNaN(v)) return null;
  if (['number', 'money'].includes(type)) return Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null;
  return type === 'yesno' ? Boolean(v) : String(v).slice(0, 300);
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
    /** The form of the record, its links, then the rules of the business. */
    accept(table, input, before = null, h = ask()) {
      const { record, errors } = validate(table, input);
      for (const f of table.fields) if (f.type === 'link' && record[f.key] && !h.get(f.to, record[f.key])) errors[f.key] = words.gone;
      if (!Object.keys(errors).length)
        for (const rule of business.rules[table.key] || []) {
          const said = safe(rule.name, () => rule.check({ id: null, ...before, ...record }, h), words.ruleBroken(rule.name));
          if (said) errors[table.fields.some((f) => f.key === rule.field) ? rule.field : '_'] ??= String(said).slice(0, 300);
        }
      return { record, errors };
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
    /** Everything an action changes is checked like a form, and is done entirely or not at all. */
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
      if (!out) return { errors: { _: words.failed } };
      try {
        return db.tx(() => {
          for (const x of [{ table: table.key, record: { ...record, ...out.set }, id: record.id }, ...(out.add || []).map((a) => ({ table: a.table, record: a.record }))]) {
            const to = db.tableOf(x.table);
            const r = to ? self.accept(to, x.record, x.id ? record : null) : { errors: { _: words.failed } };
            if (Object.keys(r.errors).length) throw Object.assign(new Error('refused'), { errors: { _: Object.values(r.errors).join(' ') } });
            if (x.id) db.change(x.table, x.id, r.record);
            else db.add(x.table, r.record);
          }
          return { record: db.get(table.key, record.id) };
        });
      } catch (err) {
        if (err.errors) return { errors: err.errors };
        throw err;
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
