// The database: one SQLite file, its migrations, and the only place where a request to it is written.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { show } from '../shared/show.mjs';

const quoted = (name) => `"${name.replaceAll('"', '""')}"`;
/** Without accents nor capitals: « Échelle » is found with « echelle ». */
export const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
const SEARCHED = ['text', 'long', 'choice'];
export const PAGE = 50;
const KEPT = 7;

/**
 * @param {object} p
 * @param {string} p.folder      where the data live, apart from the code: a new version of the application finds them there
 * @param {string} p.migrations  the folder of the .sql files, run once each, in their order
 */
export function openDb({ folder, migrations, app }) {
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'app.db');
  const known = fs.existsSync(file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000');
  db.function('fold', { deterministic: true }, fold);
  const copy = (name) => {
    const to = path.join(folder, 'backups', name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!fs.existsSync(to)) db.prepare('VACUUM INTO ?').run(to);
    return to;
  };

  const done = () => db.prepare('PRAGMA user_version').get().user_version;
  const files = fs
    .readdirSync(migrations)
    .filter((f) => /^\d+.*\.sql$/.test(f))
    .sort();
  // Before the shape of the data changes, a copy of them is kept.
  if (known && done() > 0 && done() < files.length) copy(`before-version-${files.length}.db`);
  for (let i = done(); i < files.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(fs.readFileSync(path.join(migrations, files[i]), 'utf8'));
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`${files[i]}: ${err.message}`);
    }
  }
  // One copy a day, the last seven are kept.
  if (known) {
    copy(`${new Date().toISOString().slice(0, 10)}.db`);
    const days = fs
      .readdirSync(path.join(folder, 'backups'))
      .filter((f) => /^\d{4}-\d\d-\d\d\.db$/.test(f))
      .sort();
    for (const f of days.slice(0, -KEPT)) fs.rmSync(path.join(folder, 'backups', f), { force: true });
  }

  const tableOf = (key) => app.tables.find((t) => t.key === key);
  const fieldOf = (t, key) => t.fields.find((f) => f.key === key);
  const read = (t, row) => row && Object.fromEntries(Object.entries(row).map(([k, v]) => [k, fieldOf(t, k)?.type === 'yesno' ? Boolean(v) : v]));
  const stored = (v) => (typeof v === 'boolean' ? Number(v) : v);
  const now = () => new Date().toISOString();

  const self = {
    db,
    tableOf,
    all: (key) => db.prepare(`SELECT * FROM ${quoted(key)} ORDER BY id`).all().map((r) => read(tableOf(key), r)),
    get: (key, id) => read(tableOf(key), db.prepare(`SELECT * FROM ${quoted(key)} WHERE id = ?`).get(Number(id))) || null,
    /** What a record is called: its name, or the name of what it is linked to with its date. */
    title(key, record, depth = 0) {
      if (!record) return '';
      const t = tableOf(key);
      const f = fieldOf(t, t.title);
      const name = f.type === 'link' ? (depth < 3 && record[f.key] ? self.title(f.to, self.get(f.to, record[f.key]), depth + 1) : '') : show(f, record[f.key]);
      // A date tells two bookings of one room apart; what it is linked to may have said one already.
      const told = f.type === 'link' && fieldOf(tableOf(f.to), tableOf(f.to).title).type !== 'text';
      const day = f.type === 'text' || told ? null : t.fields.find((x) => x.type === 'date' && x !== f && record[x.key]);
      return [name, day && show(day, record[day.key])].filter(Boolean).join(', ') || `${t.one} ${record.id}`;
    },
    /** Search, filters and sort are done by the database; every value goes through a parameter, every name through app.json. */
    list(key, { q = '', filters = {}, sort = '', dir = 'asc', page = 0, from = '', to = '', day = '', size = PAGE } = {}) {
      const t = tableOf(key);
      const where = [];
      const values = [];
      for (const word of fold(q).split(/\s+/).filter(Boolean).slice(0, 8)) {
        const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
        const parts = t.fields.flatMap((f) => {
          if (SEARCHED.includes(f.type)) return [`fold(${quoted(f.key)}) LIKE ? ESCAPE '\\'`];
          if (f.type !== 'link') return [];
          const words = tableOf(f.to).fields.filter((x) => SEARCHED.includes(x.type));
          return words.length ? [`${quoted(f.key)} IN (SELECT id FROM ${quoted(f.to)} WHERE ${words.map((x) => `fold(${quoted(x.key)}) LIKE ? ESCAPE '\\'`).join(' OR ')})`] : [];
        });
        where.push(parts.length ? `(${parts.join(' OR ')})` : '0');
        for (const p of parts) values.push(...Array(p.split('?').length - 1).fill(like));
      }
      for (const f of t.fields) {
        const v = filters[f.key];
        if (v === undefined || v === '') continue;
        where.push(`${quoted(f.key)} = ?`);
        values.push(f.type === 'yesno' ? Number(['1', 'true'].includes(String(v))) : f.type === 'link' ? Number(v) || 0 : String(v));
      }
      const dated = fieldOf(t, day);
      if (dated?.type === 'date') {
        for (const [sign, bound] of [['>=', from], ['<=', to]])
          if (bound) {
            where.push(`${quoted(day)} ${sign} ?`);
            values.push(bound);
          }
      }
      const by = fieldOf(t, sort);
      const down = dir === 'desc' ? 'DESC' : 'ASC';
      const target = by?.type === 'link' && tableOf(by.to);
      const order = !by
        ? 'id DESC'
        : target
          ? `(SELECT fold(x.${quoted(target.title)}) FROM ${quoted(target.key)} x WHERE x.id = ${quoted(key)}.${quoted(by.key)}) ${down}, id`
          : `${quoted(by.key)} IS NULL, ${['text', 'choice'].includes(by.type) ? `fold(${quoted(by.key)})` : quoted(by.key)} ${down}, id`;
      const only = where.length ? `WHERE ${where.join(' AND ')}` : '';
      return {
        total: db.prepare(`SELECT count(*) AS n FROM ${quoted(key)} ${only}`).get(...values).n,
        rows: db
          .prepare(`SELECT * FROM ${quoted(key)} ${only} ORDER BY ${order} LIMIT ? OFFSET ?`)
          .all(...values, size, Math.max(0, Number(page) || 0) * size)
          .map((r) => read(t, r)),
      };
    },
    add(key, record, { example = false } = {}) {
      const keys = tableOf(key).fields.map((f) => f.key);
      const names = [...keys, 'is_example', 'created_at', 'updated_at'];
      const { lastInsertRowid } = db
        .prepare(`INSERT INTO ${quoted(key)} (${names.map(quoted).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`)
        .run(...keys.map((k) => stored(record[k] ?? null)), Number(example), now(), now());
      return self.get(key, Number(lastInsertRowid));
    },
    change(key, id, record) {
      const keys = tableOf(key).fields.map((f) => f.key).filter((k) => k in record);
      db.prepare(`UPDATE ${quoted(key)} SET ${[...keys, 'updated_at'].map((k) => `${quoted(k)} = ?`).join(', ')} WHERE id = ?`).run(
        ...keys.map((k) => stored(record[k])),
        now(),
        Number(id)
      );
      return self.get(key, id);
    },
    remove: (key, id) => db.prepare(`DELETE FROM ${quoted(key)} WHERE id = ?`).run(Number(id)).changes > 0,
    /** The records that hold this one: it cannot be deleted before them. */
    holders: (key, id) =>
      app.tables.flatMap((t) =>
        t.fields
          .filter((f) => f.type === 'link' && f.to === key)
          .map((f) => ({ table: t, field: f, rows: db.prepare(`SELECT * FROM ${quoted(t.key)} WHERE ${quoted(f.key)} = ? ORDER BY id DESC`).all(Number(id)).map((r) => read(t, r)) }))
      ),
    examples: () => app.tables.reduce((n, t) => n + db.prepare(`SELECT count(*) AS n FROM ${quoted(t.key)} WHERE is_example = 1`).get().n, 0),
    /** Taken out from the last table to the first; one that a record of the user needs stays. */
    dropExamples() {
      for (let turn = 0; turn < app.tables.length; turn++)
        for (const t of app.tables)
          for (const { id } of db.prepare(`SELECT id FROM ${quoted(t.key)} WHERE is_example = 1`).all())
            if (!self.holders(t.key, id).some((h) => h.rows.length)) self.remove(t.key, id);
      return self.examples();
    },
    tx(work) {
      db.exec('BEGIN');
      try {
        const out = work();
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    backup: () => copy(`asked-${Date.now()}.db`),
    close: () => db.close(),
  };
  return self;
}
