// What every messaging channel shares: one owner linked with a short code, requests for consent with
// buttons that work once, and a journal without any content.
import crypto from 'node:crypto';
import { isLocalOnly } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';

export const httpError = (status, message) => Object.assign(new Error(message), { status });
export const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
/** Longer arguments cannot be read in full on the phone: they are accepted on the computer. */
const MAX_ARGS = 1500;
const CODE_MS = 10 * 60_000;
const CODE_TRIES = 5;
/** No letter or digit that looks like another one. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "ABCD-EFGH": typed by hand within ten minutes. 40 bits, five wrong answers at most. */
export class LinkCode {
  constructor() {
    this.value = null;
  }
  create() {
    const raw = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    this.value = { code: `${raw.slice(0, 4)}-${raw.slice(4)}`, expiresAt: Date.now() + CODE_MS, tries: 0 };
    return this.value;
  }
  get open() {
    return this.value && this.value.expiresAt > Date.now() ? this.value : null;
  }
  /** @returns {boolean} true once, for the right code */
  accept(text) {
    const v = this.open;
    if (!v) return false;
    const said = String(text).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (hash(said) === hash(v.code.replace('-', ''))) {
      this.value = null;
      return true;
    }
    if (++v.tries >= CODE_TRIES) this.value = null;
    return false;
  }
  clear() {
    this.value = null;
  }
}

/**
 * A request for consent as a message. The buttons carry a random token, stored as a hash, valid
 * once, until the request expires, in this conversation only.
 * @returns {{text:string, buttons:{text:string, data:string}[]}}
 */
export function approvalCard({ sql, approvals, row, channel, chatId, approve }) {
  const a = approvals.view(row, 'telegram');
  const args = JSON.stringify(a.args, null, 1);
  const mayAllow = approve && a.canAllow && args.length <= MAX_ARGS;
  const token = crypto.randomBytes(16).toString('base64url');
  sql
    .prepare('INSERT INTO channel_callbacks (token_hash, approval_id, channel, chat_id, may_allow, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(hash(token), row.id, channel, String(chatId), mayAllow ? 1 : 0, row.expires_at);
  return {
    text: [
      tr('Votre accord est demandé.', 'Your consent is needed.'),
      a.reason,
      `${a.tool}\n${args.slice(0, MAX_ARGS)}`,
      !mayAllow && tr('Cette action s’accepte sur l’ordinateur.', 'This action can only be allowed on the computer.'),
    ]
      .filter(Boolean)
      .join('\n\n'),
    buttons: [...(mayAllow ? [{ text: tr('Autoriser une fois', 'Allow once'), data: `a:${token}` }] : []), { text: tr('Refuser', 'Deny'), data: `d:${token}` }],
  };
}

/** Someone pressed one of these buttons. The caller has checked who. @returns {string} what to answer */
export function pressCard({ sql, approvals, channel, chatId, data }) {
  const late = tr('Déjà répondu, ou trop tard.', 'Already answered, or too late.');
  const [, d, token] = /^([ad]):([\w-]{22})$/.exec(data || '') || [];
  const now = new Date().toISOString();
  const row = token && sql.prepare('SELECT * FROM channel_callbacks WHERE token_hash = ? AND channel = ?').get(hash(token), channel);
  if (!row) return late;
  const used = sql.prepare('UPDATE channel_callbacks SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND chat_id = ?').run(now, row.token_hash, now, String(chatId)).changes > 0;
  if (!used || (d === 'a' && !row.may_allow)) return late;
  try {
    if (approvals.decide(row.approval_id, { decision: d === 'a' ? 'allow' : 'deny', by: channel })) return d === 'a' ? tr('Autorisé une fois.', 'Allowed once.') : tr('Refusé.', 'Denied.');
  } catch (err) {
    return err.message;
  }
  return late;
}

/**
 * The sources of an answer, under it: title and site, five at most. They come from OpenLab, not from
 * the model, and are kept apart from its text so that it cannot write a list of its own.
 * @param {{title:string, domain:string, url:string}[]} sources
 * @param {(s:object, label:string) => string} [line] how this application writes a link
 */
export const sourcesText = (sources = [], line = (_s, label) => label) =>
  sources.length ? `\n\n${tr('Sources :', 'Sources:')}\n${sources.slice(0, 5).map((s) => `• ${line(s, `${s.title.slice(0, 90)} — ${s.domain}`)}`).join('\n')}` : '';

export class BaseChannel {
  /** Text written before a command: some applications keep "/" for themselves. */
  prefix = '/';
  maxText = 4000;
  /** @param {{db:object, approvals:object, onChange?:() => void}} deps */
  constructor(id, label, { db, approvals, onChange = () => {} }) {
    Object.assign(this, { id, label, store: db, sql: db.db, approvals, onChange });
    /** `telegram`, or `telegram@<agent id>` for the bot of one agent, which answers as that agent only. */
    [this.kind, this.agentId = ''] = id.split('@');
    this.linkCode = new LinkCode();
    this.error = '';
    this.ignored = 0;
    /** Set by the gateway. */
    this.gateway = null;
  }

  // --- Settings. The keys are in the encrypted store, the rest in `channel.<id>` ---

  get settingKey() {
    return `channel.${this.id}`;
  }
  defaults() {
    return { enabled: false, ownerId: '', ownerChat: '', ownerName: '', details: false, approve: true };
  }
  config() {
    return { ...this.defaults(), ...(this.store.getSetting(this.settingKey, {}) || {}) };
  }
  _save(patch) {
    this.store.setSetting(this.settingKey, { ...this.config(), ...patch });
    this.onChange();
  }
  update(patch) {
    const clean = {};
    for (const k of ['enabled', 'details', 'approve']) if (typeof patch[k] === 'boolean') clean[k] = patch[k];
    this._save(clean);
    if (this.config().enabled) this.start();
    else this.stop();
  }
  isOwner(userId) {
    const c = this.config();
    return Boolean(c.ownerId) && String(userId) === String(c.ownerId);
  }
  /** Where the owner reads it in private. */
  ownerTarget() {
    return { chatId: String(this.config().ownerChat), threadId: '' };
  }
  newCode() {
    this._assertOnline();
    this.linkCode.create();
    this.start();
  }
  /** A private message of someone unknown: the code links them, anything else is ignored. */
  tryLink({ userId, chatId, name, text }) {
    const said = /^(?:[/!](?:start|lier|link)\s+)?([A-Za-z0-9]{4}[- ]?[A-Za-z0-9]{4})\s*$/.exec(String(text || '').trim());
    if (!said || !this.linkCode.open || !this.linkCode.accept(said[1])) return false;
    this._link({ id: String(userId), chat: String(chatId), name: String(name || '').slice(0, 80) });
    this.gateway?.log(this.id, 'in', 'linked', this.config().ownerName);
    return true;
  }
  _link({ id, chat, name }) {
    this._save({ ownerId: id, ownerChat: chat, ownerName: name });
  }
  unlink() {
    this.linkCode.clear();
    this.sql.prepare('DELETE FROM channel_callbacks WHERE channel = ?').run(this.id);
    this.sql.prepare('DELETE FROM channel_outbox WHERE channel = ?').run(this.id);
    this.sql.prepare('DELETE FROM channel_sessions WHERE channel = ?').run(this.id);
    this._link({ id: '', chat: '', name: '' });
  }

  _assertOnline() {
    if (isLocalOnly(this.store)) throw httpError(403, tr(`Mode local uniquement : ${this.label} est bloqué.`, `Local-only mode: ${this.label} is blocked.`));
  }

  /** For the settings screen of the computer. No key in it. */
  /** Where a key of this bot is kept in the encrypted store: `telegram.token`, `telegram@<agent>.token`. */
  k(name) {
    return `${this.id}.${name}`;
  }

  status() {
    const c = this.config();
    const code = this.linkCode.open;
    return {
      id: this.id,
      kind: this.kind,
      agentId: this.agentId,
      label: this.label,
      enabled: c.enabled,
      configured: this.configured(),
      linked: Boolean(c.ownerId),
      ownerName: c.ownerName,
      details: c.details,
      approve: c.approve,
      code: code ? { value: code.code, expiresAt: new Date(code.expiresAt).toISOString() } : null,
      error: isLocalOnly(this.store) && c.enabled ? tr('Coupé par le mode local uniquement.', 'Cut off by the local-only mode.') : this.error,
      ignored: this.ignored,
    };
  }
  configured() {
    return false;
  }

  /** Someone else writes: counted, never answered, and what they wrote is not kept. */
  ignore() {
    this.ignored++;
    console.warn(`[OpenLab] ${this.label} : message ignoré (conversation non autorisée).`);
  }

  // --- Messages of the agent (NotificationCenter) ---

  ready() {
    const c = this.config();
    return c.enabled && Boolean(c.ownerId) && this.configured() && !isLocalOnly(this.store);
  }
  async send(n) {
    const c = this.config();
    const target = this.ownerTarget();
    const row = n.approval_id ? this.approvals.get(n.approval_id) : null;
    if (row) return this.deliver(target, approvalCard({ sql: this.sql, approvals: this.approvals, row, channel: this.id, chatId: target.chatId, approve: c.approve }));
    // The service reads what goes through it: the content itself only leaves if the user said so.
    const text = [n.title, (c.details || n.kind === 'digest') && n.body].filter(Boolean).join('\n\n').slice(0, 1500);
    return this.deliver(target, { text, buttons: this.gateway?.buttonsFor(n, c.details) || [], sources: (c.details && n.payload?.sources) || [] });
  }

  /**
   * Sends one message now, or throws (`permanent`: trying again changes nothing, `retryAfterMs`: when to).
   * @param {{chatId:string, threadId:string}} _target
   * @param {{text?:string, sources?:{title:string, domain:string, url:string}[], buttons?:{text:string, data:string}[], file?:{name:string, mime:string, data:Buffer}}} _message
   * @returns {Promise<string>} reference of the message
   */
  async deliver(_target, _message) {
    throw new Error('not implemented');
  }
  /** Room the sources take, written the way this application does. */
  sourcesLength(sources) {
    return this.sourcesOf(sources).length;
  }
  sourcesOf(sources) {
    return sourcesText(sources);
  }
  typing(_target) {}
  start() {}
  stop() {}
}
