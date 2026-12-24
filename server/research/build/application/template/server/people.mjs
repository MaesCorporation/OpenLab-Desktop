// Who can come in, and what each one can do. Passwords are kept as a hash that cannot be read back; the session is a cookie
// that a script of the page cannot see. What a role allows is decided here, never by the screen.
import crypto from 'node:crypto';

const HOURS = 12;
const TRIES = 5;
const WAIT = 60_000;
const hash = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');
const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
/** read: see. write: see and change. all: the rest too (people, copy of the data, examples). */
const RANK = { read: 1, write: 2, all: 3 };

export function people({ db: { db }, roles }) {
  const failed = new Map();
  const roleOf = (key) => roles.find((r) => r.key === key);
  const shown = (p) => p && { id: p.id, name: p.name, role: p.role, can: roleOf(p.role)?.can || 'read' };
  const self = {
    needed: roles.length > 0,
    none: () => db.prepare('SELECT count(*) AS n FROM _people').get().n === 0,
    list: () => db.prepare('SELECT * FROM _people ORDER BY name').all().map(shown),
    can: (person, what) => !roles.length || (Boolean(person) && RANK[person.can] >= RANK[what]),
    /** @returns {string} why it is refused, in the words of `words` */
    add({ name, role, password }) {
      const n = String(name ?? '').trim();
      if (!n || n.length > 60) return 'needName';
      if (typeof password !== 'string' || password.length < 8 || password.length > 200) return 'needPassword';
      if (!roleOf(role)) return 'badChoice';
      if (db.prepare('SELECT 1 FROM _people WHERE lower(name) = lower(?)').get(n)) return 'nameTaken';
      const salt = crypto.randomBytes(16).toString('hex');
      db.prepare('INSERT INTO _people (name, role, hash, salt) VALUES (?, ?, ?, ?)').run(n, role, hash(password, salt), salt);
      return '';
    },
    remove(id, by) {
      if (Number(id) === by?.id) return 'notYourself';
      return db.prepare('DELETE FROM _people WHERE id = ?').run(Number(id)).changes ? '' : 'gone';
    },
    enter({ name, password }) {
      const key = String(name ?? '').trim().toLowerCase();
      const f = failed.get(key);
      if (f && f.n >= TRIES && Date.now() - f.at < WAIT) return { error: 'tooMany' };
      const p = db.prepare('SELECT * FROM _people WHERE lower(name) = ?').get(key);
      // As long for a name that does not exist: nobody learns who has an account.
      const given = hash(String(password ?? '').slice(0, 200), p?.salt || 'none');
      if (!p || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(p.hash))) {
        failed.set(key, { n: (f && Date.now() - f.at < WAIT ? f.n : 0) + 1, at: Date.now() });
        return { error: 'badPassword' };
      }
      failed.delete(key);
      const token = crypto.randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM _sessions WHERE until < ?').run(Date.now());
      db.prepare('INSERT INTO _sessions (token, person, until) VALUES (?, ?, ?)').run(digest(token), p.id, Date.now() + HOURS * 3_600_000);
      return { token, person: shown(p) };
    },
    who(token) {
      if (!token) return null;
      const s = db.prepare('SELECT person FROM _sessions WHERE token = ? AND until > ?').get(digest(token), Date.now());
      return s ? shown(db.prepare('SELECT * FROM _people WHERE id = ?').get(s.person)) : null;
    },
    leave: (token) => void (token && db.prepare('DELETE FROM _sessions WHERE token = ?').run(digest(token))),
  };
  return self;
}
