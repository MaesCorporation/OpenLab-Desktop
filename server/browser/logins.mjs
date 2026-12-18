// The logins the user chose to save for OpenLab's browser. The password is encrypted like the other keys, is never
// sent to a client, a model, a journal or a picture, and only goes to the main process of the app, for the exact site
// it was saved for, when the user clicks "Fill in my login" in the browser window.
import { tr } from '../i18n.mjs';

const KEY = 'browserLogins';
const bad = (message) => Object.assign(new Error(message), { status: 400 });

/** A site as the browser sees it: the host, without www. */
export function siteOf(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  let host = raw;
  try {
    host = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`).hostname;
  } catch {
    return '';
  }
  host = host.replace(/^www\./, '');
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) ? host : '';
}

export class BrowserLogins {
  constructor(db) {
    this.db = db;
  }

  _rows() {
    const rows = this.db.getSetting(KEY, []);
    return Array.isArray(rows) ? rows : [];
  }

  /** What the settings show: the site and the user name. Never the password. */
  list() {
    return this._rows().map((r) => ({ host: r.host, username: r.username }));
  }

  save({ site, username, password }) {
    const host = siteOf(site);
    if (!host) throw bad(tr('Site invalide : donnez son adresse, par exemple exemple.fr.', 'Invalid site: give its address, for example example.com.'));
    const user = String(username || '').trim();
    if (!user || user.length > 200) throw bad(tr('Identifiant requis.', 'User name required.'));
    if (!password || String(password).length > 500) throw bad(tr('Mot de passe requis.', 'Password required.'));
    const rows = this._rows().filter((r) => r.host !== host);
    rows.push({ host, username: user, passwordEnc: this.db._writeKey(String(password)) });
    this.db.setSetting(KEY, rows);
    return this.list();
  }

  remove(site) {
    const host = siteOf(site);
    this.db.setSetting(
      KEY,
      this._rows().filter((r) => r.host !== host)
    );
    return this.list();
  }

  /** For the browser window only, on the exact site. null when nothing is saved, or OpenLab is locked. */
  forHost(host) {
    const h = siteOf(host);
    const row = this._rows().find((r) => r.host === h);
    if (!row) return null;
    const password = this.db._readKey(row.passwordEnc);
    return password ? { username: row.username, password } : null;
  }

  /** Every password in clear, so that none is ever written anywhere: journals, notifications, consents. */
  secretValues() {
    return this._rows()
      .map((r) => {
        try {
          return this.db._readKey(r.passwordEnc);
        } catch {
          return '';
        }
      })
      .filter(Boolean);
  }
}
