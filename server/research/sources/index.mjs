// The bases a study can search. One file per base in this folder, found by itself: adding one changes no other file.
//
// A base is `{ id, name, family, about, privacy, search(q, tools) }`, texts as [French, English]. Also, when needed:
//   key      { name, url, optional } — kept encrypted; a base that needs one is off until it is given
//   options  [{ id, label, placeholder, address }] — what the user fills in besides the key
//   every    ms between two requests, `wait` ms at most for one search, `good` the words that call for it
//   rank     1 to 9: who goes first between two bases as good as each other (5)
//   general  asked for any question; `off` not used until the user turns it on; `tried: false` never tried for real
//   home     its address is a server of the user, which may be on their own network
// `search` gives [{ title, url, snippet, content?, full?, read?, date?, doi?, authors?, type?, lang? }]: `content` is the
// text the base gave, `full` says it is the whole of it and not a summary, `read` is where the whole text can be read.
//
// A model never comes here: OpenLab chooses, asks, and writes down what was really received. A base that is down, slow
// or refuses is said in plain words, and the others answer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { plainFault } from '../../ai/plain.mjs';
import { getServerLang, tr } from '../../i18n.mjs';
import { redactText } from '../../proactive/policy.mjs';
import { guardedRequest, isPrivateHostUrl } from '../../security/netguard.mjs';
import { fail, iso, text } from '../common.mjs';
import { roleOf } from '../roles.mjs';
import { addressKey, day, doiOf, fewer, flat, list, words } from './_help.mjs';
import { KINDS } from './_own.mjs';
import { roomFor } from '../rank.mjs';

export { addressKey, doiOf };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AGENT = 'OpenLab (desktop research application)';
const WAIT = 25_000;
const REQUEST = 15_000;
const REST = 60_000;
/** Bases for one question, the web included. */
export const MOST = 5;
const SAME_FAMILY = 3;

/** What makes a question one of a family, besides the words of each base. */
export const FAMILIES = {
  science:
    'science scientifique chercheur recherche publication meta-analyse etude clinique experience laboratoire universite these peer-reviewed scientific research researcher study studies trial evidence',
  droit: 'droit loi lois legal juridique decret reglement reglementation jurisprudence tribunal obligation legislation law legislation regulation court',
  stats: 'statistique chiffre taux pourcentage population evolution combien moyenne indicateur statistic rate percentage average how many indicator',
  entreprises: 'entreprise societe concurrent fournisseur commerce siren siret startup company business competitor supplier',
  aides: 'aide subvention financement bourse appel a projets grant subsidy funding',
  code: 'logiciel application programme developpeur code informatique framework bibliotheque logicielle software app developer programming open source',
  culture: 'histoire livre auteur roman patrimoine archive siecle litterature history book author novel heritage century',
  actualite: 'actualite recent journal presse news latest press',
};

export class BaseError extends Error {
  constructor(code, message, rest = 0) {
    super(message);
    Object.assign(this, { code, rest });
  }
}

const say = (v) => (Array.isArray(v) ? tr(v[0], v[1]) : String(v ?? ''));
const isTimeout = (err) => ['TimeoutError', 'AbortError'].includes(err?.name) || err?.code === 'ETIMEDOUT';

/** Ends with the signal, even when what it waits for does not listen to it. */
const within = (signal, work) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
const pause = (ms, signal) => within(signal, new Promise((r) => setTimeout(r, ms)));

/** « impot » is in « impots », and « appel a projets » in the sentence. */
const speaksOf = (question, asked, w) => {
  const x = flat(w).trim();
  if (!x) return false;
  if (/[\s-]/.test(x)) return ` ${question.replace(/[^\p{L}\p{N}-]+/gu, ' ')} `.includes(` ${x}`);
  return asked.some((a) => (x.length > 3 ? a.startsWith(x) : a === x));
};

/** Every file of the folder that is a base. Works inside app.asar too: Electron reads both the folder and the files. */
export async function discover(dir = HERE) {
  const found = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!/^[a-z0-9][a-z0-9-]*\.mjs$/.test(file) || file === 'index.mjs') continue;
    try {
      const { default: src } = await import(pathToFileURL(path.join(dir, file)).href);
      if (!src?.id || !src.name || typeof src.search !== 'function') throw new Error('not a base');
      if (found.some((x) => x.id === src.id)) throw new Error(`« ${src.id} » twice`);
      found.push(src);
    } catch (err) {
      // One file that is wrong takes nothing from the others.
      console.warn(`[OpenLab] Source ${file} ignorée :`, err.message);
    }
  }
  return found;
}

export class Bases {
  /**
   * @param {object} deps
   * @param {() => boolean} deps.localOnly
   * @param {(q:string, o:{signal:AbortSignal}) => Promise<{results:object[], costUsd?:number, error?:string}>} deps.web
   * @param {object} [deps.files] the folders the user allowed: `check(folder)`, `text(file)`
   * @param {object} [deps.mcp] the servers of the user: `tools()`, `call(name, args, {signal})`
   * @param {Function} [deps.request] tests only: replaces the network
   */
  constructor({ db, localOnly = () => false, web, files = null, mcp = null, secrets = () => [], request = guardedRequest, dir = HERE }) {
    Object.assign(this, { db, sql: db.db, localOnly, web, files, mcp, secrets, request });
    this.all = [];
    /** One request at a time for each base, with its delay. */
    this.lanes = new Map();
    /** A base that just refused is left alone for a while. */
    this.rests = new Map();
    this.kept = new Map();
    this.ready = discover(dir).then((all) => (this.all = all));
  }

  // --- What there is ------------------------------------------------------------------------------------------

  _rows() {
    return new Map(
      this.sql
        .prepare('SELECT * FROM research_bases ORDER BY created_at')
        .all()
        .map(({ config_json, ...r }) => [r.id, { ...r, config: JSON.parse(config_json || '{}') }])
    );
  }

  /** The files of the folder, then what the user added. */
  _known(rows = this._rows()) {
    const own = [...rows.values()]
      .filter((r) => KINDS[r.kind])
      .map((r) => ({ ...KINDS[r.kind].base(r.config), id: r.id, name: r.name, own: r.kind, good: words(r.config.words || '') }));
    return [...this.all, ...own].map((src) => {
      const row = rows.get(src.id);
      const needsKey = Boolean(src.key && !src.key.optional);
      const hasKey = Boolean(row?.key_enc);
      const options = row?.config?.options || {};
      const missing = (needsKey && !hasKey) || (src.options || []).some((o) => !o.optional && !options[o.id]);
      return { src, row, options, hasKey, missing, on: !missing && (row?.enabled ?? (src.off || needsKey ? 0 : 1)) === 1 };
    });
  }

  _find(id) {
    const x = this._known().find((k) => k.src.id === id);
    if (!x) throw fail(tr('Source introuvable.', 'Source not found.'), 404);
    return x;
  }

  _show({ src, row, options, hasKey, missing, on }) {
    return {
      id: src.id,
      name: say(src.name),
      family: src.family || 'web',
      about: say(src.about),
      privacy: say(src.privacy),
      own: src.own || '',
      ...(src.own ? { words: row.config.words || '', where: row.config.address || row.config.folder || row.config.label || '' } : {}),
      key: src.key ? { name: say(src.key.name), url: src.key.url || '', optional: Boolean(src.key.optional), has: hasKey } : null,
      options: (src.options || []).map((o) => ({ id: o.id, label: say(o.label), placeholder: o.placeholder || '', value: options[o.id] || '' })),
      on,
      missing,
      untried: src.tried === false && !row?.last_ok,
      last_ok: row?.last_ok || '',
      last_error: row?.last_error || '',
      last_error_at: row?.last_error_at || '',
    };
  }

  /** For the screen. A key is never given back. */
  async list() {
    await this.ready;
    return { bases: this._known().map((x) => this._show(x)), tools: this._tools(), localOnly: this.localOnly() };
  }

  _tools() {
    try {
      return (this.mcp?.tools() || []).map(({ name, label }) => ({ name, label }));
    } catch {
      return [];
    }
  }

  /** The name to show for a base, for the journal and the report. */
  nameOf(id) {
    const x = this._known().find((k) => k.src.id === id);
    return x ? say(x.src.name) : '';
  }

  // --- Settings -----------------------------------------------------------------------------------------------

  _write(id, patch) {
    this.sql.prepare('INSERT OR IGNORE INTO research_bases (id, created_at) VALUES (?, ?)').run(id, iso());
    const cols = Object.keys(patch);
    this.sql.prepare(`UPDATE research_bases SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(patch), id);
  }

  async save(id, { enabled, key, options } = {}) {
    await this.ready;
    const { src, row } = this._find(id);
    const patch = {};
    if (typeof key === 'string' && src.key) {
      patch.key_enc = this.db._writeKey(key.trim().slice(0, 1000));
      // Given a key, it is wanted; without it, one that needs it cannot be asked.
      if (key.trim() && !src.key.optional) patch.enabled = 1;
      this.kept.delete(`${id}:token`);
    }
    if (options && typeof options === 'object') {
      const next = { ...(row?.config?.options || {}) };
      for (const o of src.options || []) {
        if (typeof options[o.id] !== 'string') continue;
        const v = options[o.id].trim().slice(0, 500);
        if (v && o.address) cleanAddress(v);
        next[o.id] = v;
      }
      patch.config_json = JSON.stringify({ ...(row?.config || {}), options: next });
      this.kept.delete(`${id}:token`);
    }
    if (typeof enabled === 'boolean') patch.enabled = enabled ? 1 : 0;
    if (Object.keys(patch).length) this._write(id, { ...patch, last_error: '', last_error_at: '' });
    this.rests.delete(id);
    return this.list();
  }

  /** A base of the user, without code: an RSS feed, a site, a folder, a tool of an MCP server. */
  async add(p = {}) {
    await this.ready;
    const kind = Object.hasOwn(KINDS, p.kind || '') ? KINDS[p.kind] : null;
    if (!kind) throw fail(tr('Type de source inconnu.', 'Unknown kind of source.'));
    if ([...this._rows().values()].filter((r) => r.kind).length >= 50) throw fail(tr('50 sources ajoutées au plus.', '50 added sources at most.'));
    const config = await kind.clean(p, { files: this.files, mcp: this.mcp, cleanAddress });
    const name = text(p.name, 80) || kind.nameOf(config);
    this._write(`own-${crypto.randomBytes(5).toString('hex')}`, {
      kind: p.kind,
      name,
      enabled: 1,
      config_json: JSON.stringify({ ...config, words: text(p.words, 300) }),
    });
    return this.list();
  }

  async remove(id) {
    await this.ready;
    if (!this._find(id).src.own)
      throw fail(tr('Une source d’OpenLab se désactive, elle ne se supprime pas.', 'A source of OpenLab is turned off, not deleted.'));
    this.sql.prepare('DELETE FROM research_bases WHERE id = ?').run(id);
    return this.list();
  }

  /** A real and neutral question, to see whether it answers. */
  async test(id) {
    await this.ready;
    const { src, missing } = this._find(id);
    const done = (ok, message) => ({ ok, message });
    if (missing) return done(false, tr('Complétez d’abord ses réglages.', 'Fill in its settings first.'));
    this.rests.delete(id);
    const since = Date.now();
    const out = await this.search(id, src.sample || tr('énergie', 'energy'), { limit: 3, signal: AbortSignal.timeout(90_000), test: true });
    const n = out.results.length;
    const state = out.error
      ? done(false, out.error)
      : done(
          true,
          n
            ? tr(`${n} résultat${n > 1 ? 's' : ''} en ${Date.now() - since} ms.`, `${n} result${n > 1 ? 's' : ''} in ${Date.now() - since} ms.`)
            : tr('Elle répond, sans résultat pour la question d’essai.', 'It answers, with no result for the test question.')
        );
    return { ...state, ...(await this.list()) };
  }

  /** For the list of what is never written in clear. */
  keys() {
    return [...this._rows().values()].map((r) => this.db._readKey(r.key_enc)).filter(Boolean);
  }

  // --- Choosing ------------------------------------------------------------------------------------------------

  /**
   * The bases for a question, by rules: the words of each one, the family of the subject, what the specialists prefer.
   * `among`: only those already announced for this study. The web first, then at most four others.
   * @returns {string[]}
   */
  choose({ question, prefer = [], among = null, web = true, most = MOST }) {
    if (this.localOnly()) return web ? ['web'] : [];
    const q = flat(question);
    const asked = words(question);
    const wanted = new Set(prefer);
    const families = new Set(Object.keys(FAMILIES).filter((f) => FAMILIES[f].split(' ').some((w) => w.length > 2 && speaksOf(q, asked, w))));
    const open = this._known().filter((x) => x.on && x.src.id !== 'web' && (!among || among.includes(x.src.id)));
    const scored = open
      .map(({ src }) => ({
        src,
        score:
          (wanted.has(src.id) ? 100 : 0) +
          2 * Math.min(3, (src.good || []).filter((w) => speaksOf(q, asked, w)).length) +
          (families.has(src.family) && (src.rank || 5) < 5 ? 1 : 0) + // one that is seldom useful waits for its own words
          // Announced for this study: the user agreed to it, whatever the words of this very question.
          (among ? 0.5 : 0) +
          // Added by the user for no subject in particular: for all of them.
          (src.own && !src.good.length ? 3 : 0),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (a.src.rank || 5) - (b.src.rank || 5));
    const chosen = web ? ['web'] : [];
    const by = {};
    for (const { src, score } of scored) {
      if (chosen.length >= most) break;
      if (score < 100 && !src.own && (by[src.family] || 0) >= SAME_FAMILY) continue;
      by[src.family] = (by[src.family] || 0) + 1;
      chosen.push(src.id);
    }
    // Two at least: a general one goes with the web.
    for (const { src } of open) if (src.general && chosen.length < 2 && !chosen.includes(src.id)) chosen.push(src.id);
    return chosen;
  }

  /** What a study would ask, said before it is launched. Those of the question, then those its specialists prefer. */
  async propose({ question, team = [] }) {
    await this.ready;
    if (this.localOnly()) return { proposed: [], others: [], localOnly: true };
    // Those of its specialists, and those a specialist of the catalogue asks first: said before the launch like the others.
    const prefer = team.flatMap((m) => [...list(m?.sources).map(String), ...list(roleOf(m?.role)?.first).flatMap((f) => f.base || [])]);
    const ids = new Set([...this.choose({ question: text(question, 4000), prefer }), ...prefer]);
    const shown = this._known()
      .filter((x) => x.on && x.src.id !== 'web')
      .map((x) => this._show(x));
    const brief = ({ id, name, about, privacy, family }) => ({ id, name, about, privacy, family });
    return { proposed: shown.filter((x) => ids.has(x.id)).map(brief), others: shown.filter((x) => !ids.has(x.id)).map(brief), localOnly: false };
  }

  /** Of what a client sent, the bases that exist. */
  async clean(ids) {
    await this.ready;
    const known = new Set(this._known().map((x) => x.src.id));
    return [...new Set(list(ids).map(String))].filter((id) => id !== 'web' && known.has(id)).slice(0, 20);
  }

  // --- Asking --------------------------------------------------------------------------------------------------

  /**
   * One question to one base. Only a stopped study throws: anything else is an error in words, with no result.
   * `state`: `answered` (a request left and an answer came), `failed` (it left, no usable answer), `unsent` (none left: turned
   * off, resting after a failure, local-only mode). Only the first may be said to have been asked and to have answered.
   * @returns {Promise<{results:object[], error:string, costUsd:number, state:'answered'|'failed'|'unsent'}>}
   */
  async search(id, q, { signal = new AbortController().signal, limit = 3, about = '', web = this.web, test = false } = {}) {
    await this.ready;
    const none = (error, state = 'unsent') => ({ results: [], error, costUsd: 0, state });
    const x = this._known().find((k) => k.src.id === id);
    if (!x) return none('');
    const name = say(x.src.name);
    // The web has its own rule: an instance of the user on this computer still answers.
    if (id !== 'web' && this.localOnly()) return none(tr(`Mode local uniquement : ${name} n’est pas consultée.`, `Local-only mode: ${name} is not asked.`));
    if (!test && !x.on && id !== 'web') return none(tr(`${name} : désactivée dans les réglages.`, `${name}: turned off in the settings.`));
    const rest = this.rests.get(id);
    if (rest && rest.until > Date.now()) return none(rest.error);
    const limited = AbortSignal.any([signal, AbortSignal.timeout(id === 'web' ? 7 * 60_000 : x.src.wait || WAIT)]);
    let costUsd = 0;
    // The folders and the tools of the user make no request that is seen here.
    let sent = Boolean(x.src.own);
    const ask = async (words) => {
      const out = await within(
        limited,
        Promise.resolve(
          x.src.search(words, {
            get: this._getter(x, limited, () => (sent = true)),
            limit,
            signal: limited,
            key: x.row?.key_enc ? this.db._readKey(x.row.key_enc) : '',
            options: x.options,
            lang: getServerLang(),
            about, // the question of the study, whole
            // What is kept is an answer that came before.
            keep: async (what, hours, make) => {
              const kept = await this._keep(`${id}:${what}`, hours, make);
              sent = true;
              return kept;
            },
            web: async (words) => {
              const got = await web(words, { signal: limited }).catch((err) => {
                sent = err.sent !== false;
                throw err;
              });
              sent = got?.sent !== false;
              return got;
            },
            cost: (usd) => (costUsd += usd),
            files: this.files,
            mcp: this.mcp,
          })
        )
      );
      return list(out)
        .slice(0, limit)
        .map((r) => this._result(r, id, name))
        .filter(Boolean);
    };
    try {
      let results = await ask(q);
      // Bases want few words: a whole question that gives nothing is asked once more with its main ones.
      const main = fewer(q);
      if (!results.length && id !== 'web' && !x.src.own && words(q).length > 3 && main) results = await ask(main);
      if (id !== 'web') this._write(id, { last_ok: iso(), last_error: '', last_error_at: '' });
      return { results, error: '', costUsd, state: sent ? 'answered' : 'unsent' };
    } catch (err) {
      if (signal.aborted) throw err;
      const error = id === 'web' && !err?.status ? plainFault(err).text : this._words(err, name);
      if (id !== 'web') {
        this._write(id, { last_error: error, last_error_at: iso() });
        this.rests.set(id, { until: Date.now() + (err.rest || REST), error });
      }
      return { ...none(error, sent ? 'failed' : 'unsent'), costUsd };
    }
  }

  _words(err, name) {
    const said =
      err instanceof BaseError || err?.status
        ? err.message
        : isTimeout(err)
          ? tr(`${name} n’a pas répondu à temps.`, `${name} did not answer in time.`)
          : err?.code === 'EPRIVATE'
            ? err.message
            : /^(E[A-Z_]+|ENOTFOUND|CERT_|UND_)/.test(err?.code || '')
              ? tr(`${name} est injoignable.`, `${name} cannot be reached.`)
              : tr(`${name} a donné une réponse qu’OpenLab ne sait pas lire.`, `${name} gave an answer that OpenLab cannot read.`);
    return redactText(said, this.secrets()).slice(0, 300);
  }

  /** What a base said, cleaned: nothing that is not one of the known fields, and only web addresses. */
  _result(r, base, baseName) {
    const title = text(String(r?.title ?? '').replace(/\s+/g, ' '), 200);
    if (!title) return null;
    const web = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u).slice(0, 2000) : '');
    const content = text(r.content, roomFor(r.url));
    return {
      title,
      url: web(r.url),
      snippet: text(String(r.snippet || content).replace(/\s+/g, ' '), 600),
      content,
      full: Boolean(content && r.full),
      read: web(r.read),
      date: day(r.date),
      doi: doiOf(r.doi || (/doi\.org\//i.test(r.url || '') ? r.url : '')),
      authors: list(r.authors)
        .map((a) => text(a, 80))
        .filter(Boolean)
        .slice(0, 5),
      type: text(r.type, 60),
      lang: text(r.lang, 12),
      base,
      baseName,
    };
  }

  /** A catalogue or a token, kept for some hours instead of being asked at each search. */
  async _keep(what, hours, make) {
    const at = this.kept.get(what);
    if (at && at.until > Date.now()) return at.value;
    const value = make();
    this.kept.set(what, { value, until: Date.now() + hours * 3600_000 });
    try {
      return await value;
    } catch (err) {
      this.kept.delete(what);
      throw err;
    }
  }

  /** `get(url, { headers, method, body, as, max, timeout })`: JSON, or text with `as: 'text'`. One at a time, with the delay of the base. */
  _getter({ src, options }, signal, onSent = () => {}) {
    const name = say(src.name);
    const lane = this.lanes.get(src.id) || { last: Promise.resolve(), free: 0 };
    this.lanes.set(src.id, lane);
    const home = src.home && (src.options || []).filter((o) => o.address).map((o) => options[o.id])[0];
    const inLane = (work) => {
      const mine = lane.last.then(async () => {
        signal.throwIfAborted();
        const wait = lane.free - Date.now();
        if (wait > 0) await pause(wait, signal);
        lane.free = Date.now() + (src.every || 0);
        return work();
      });
      lane.last = mine.catch(() => {});
      return within(signal, mine);
    };
    const send = async (url, o) => {
      let at = url;
      for (let hop = 0; hop < 3; hop++) {
        onSent();
        const res = await this.request(at, {
          method: o.method || 'GET',
          headers: { 'User-Agent': AGENT, Accept: o.as === 'text' ? '*/*' : 'application/json', ...(o.headers || {}) },
          body: o.body,
          timeoutMs: o.timeout || REQUEST,
          maxBytes: o.max || 3_000_000,
          // Its own server only, at the address the user gave: nowhere else on the network.
          allowPrivate: Boolean(home && isPrivateHostUrl(home) && new URL(at).origin === new URL(home).origin),
        });
        const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
        if (!to) return res;
        const next = new URL(to, at);
        // Followed only within the same site: a key is never sent elsewhere.
        if (
          addressHost(next) !== addressHost(new URL(at)) ||
          (new URL(at).protocol === 'https:' && next.protocol !== 'https:') ||
          (o.method && o.method !== 'GET')
        )
          break;
        at = next.href;
      }
      throw new BaseError('moved', tr(`${name} renvoie vers une autre adresse.`, `${name} sends to another address.`));
    };
    return async (url, o = {}) => {
      let res;
      for (let tries = 1; ; tries++) {
        try {
          res = await inLane(() => send(String(url), o));
        } catch (err) {
          // Once more for a passing failure of the network, never for a refusal nor for one that is too slow.
          if (signal.aborted || tries > 1 || err instanceof BaseError || isTimeout(err) || err?.code === 'EPRIVATE') throw err;
          await pause(300, signal);
          continue;
        }
        if (![500, 502, 503, 504].includes(res.status) || tries > 1) break;
        await pause(300, signal);
      }
      if (res.status !== 200) {
        if (list(o.none).includes(res.status)) return null;
        throw refusal(name, res, src);
      }
      if (res.cut) throw new BaseError('long', tr(`${name} a donné une réponse trop longue.`, `${name} gave an answer that is too long.`));
      let body = await res.bytes();
      // Some answer compressed whatever is asked.
      if (/gzip/i.test(res.headers.get('content-encoding') || '')) body = zlib.gunzipSync(body, { maxOutputLength: 20_000_000 });
      const said = Buffer.from(body)
        .toString('utf-8')
        .replace(/^\ufeff/, '');
      return o.as === 'text' ? said : JSON.parse(said);
    };
  }
}

const addressHost = (u) => u.hostname.replace(/^www\./, '');

function refusal(name, res, src) {
  const s = res.status;
  const later = Number(res.headers.get('retry-after'));
  if (s === 429)
    return new BaseError(
      'rate',
      tr(`${name} : trop de demandes pour l’instant.`, `${name}: too many requests for now.`),
      Math.min(3600_000, Math.max(REST, (Number.isFinite(later) ? later : 0) * 1000))
    );
  if (s === 401 || (s === 403 && src.key))
    return new BaseError('key', tr(`${name} a refusé la clé, ou en demande une.`, `${name} refused the key, or asks for one.`));
  if (s === 403) return new BaseError('refused', tr(`${name} a refusé l’accès.`, `${name} refused access.`));
  if (s >= 500) return new BaseError('down', tr(`${name} est en panne pour l’instant.`, `${name} is down for now.`));
  return new BaseError('refused', tr(`${name} n’a pas accepté la recherche (code ${s}).`, `${name} did not accept the search (code ${s}).`));
}

/** An address the user typed. A name and a password in it would be shown in clear. */
export function cleanAddress(v) {
  let u;
  try {
    u = new URL(String(v || '').trim());
  } catch {
    u = null;
  }
  if (!u || !['http:', 'https:'].includes(u.protocol))
    throw fail(tr('Adresse invalide : elle commence par http:// ou https://.', 'Invalid address: it starts with http:// or https://.'));
  if (u.username || u.password) throw fail(tr('Pas d’identifiant ni de mot de passe dans l’adresse.', 'No user name nor password in the address.'));
  return u.href;
}
