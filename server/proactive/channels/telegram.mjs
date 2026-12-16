// Telegram: the user's own bot, asked for news by OpenLab (long polling). No port is opened.
// One private chat is allowed, linked from the computer. Everyone else is ignored.
//
// Parameters checked on https://core.telegram.org/bots/api (2026-12): getUpdates(offset, timeout,
// allowed_updates), sendMessage (text ≤ 4096), callback_data ≤ 64 bytes, ResponseParameters.retry_after;
// and on /bots/features: t.me/<bot>?start=<code>, code ≤ 64 characters of base64url.
import crypto from 'node:crypto';
import { isLocalOnly } from '../policy.mjs';
import { tr } from '../../i18n.mjs';

const TOKEN = 'telegram.token';
const LINK_MS = 10 * 60_000;
const POLL_S = 50;
/** Longer arguments cannot be read in full on the phone: they are accepted on the computer. */
const MAX_ARGS = 1500;
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const httpError = (status, message) => Object.assign(new Error(message), { status });

export class TelegramChannel {
  /**
   * @param {object} deps
   * @param {import('../approvals.mjs').ApprovalStore} deps.approvals
   * @param {{pause:() => void, status:() => string}} deps.commands
   */
  constructor({ db, approvals, commands, onChange = () => {}, apiBase = 'https://api.telegram.org', retryMs = 5000 }) {
    Object.assign(this, { store: db, sql: db.db, approvals, commands, onChange, apiBase, retryMs });
    this.link = null; // { code, expiresAt }
    this.error = '';
    this.ignored = 0;
    this.polling = null; // AbortController
  }

  // --- Configuration ---

  config() {
    return { enabled: false, chatId: 0, chatName: '', botName: '', details: false, approve: true, ...(this.store.getSetting('telegram', {}) || {}) };
  }

  _save(patch) {
    this.store.setSetting('telegram', { ...this.config(), ...patch });
    this.onChange();
  }

  /** For the settings screen of the computer. The token itself is never sent. */
  status() {
    const c = this.config();
    const link = this.link && this.link.expiresAt > Date.now() ? { url: `https://t.me/${c.botName}?start=${this.link.code}`, expiresAt: new Date(this.link.expiresAt).toISOString() } : null;
    return {
      hasToken: Boolean(this.store.getSecret(TOKEN)),
      enabled: c.enabled,
      linked: Boolean(c.chatId),
      chatName: c.chatName,
      botName: c.botName,
      details: c.details,
      approve: c.approve,
      link,
      error: isLocalOnly(this.store) && c.enabled ? tr('Coupé par le mode local uniquement.', 'Cut off by the local-only mode.') : this.error,
      ignored: this.ignored,
    };
  }

  async setToken(token) {
    const value = String(token || '').trim();
    if (!/^\d{5,}:[\w-]{30,}$/.test(value)) throw httpError(400, tr('Ce n’est pas un jeton de bot Telegram.', 'This is not a Telegram bot token.'));
    this._assertOnline();
    const me = await this._call('getMe', {}, { token: value }).catch((err) => {
      throw httpError(400, err.permanent ? tr('Telegram refuse ce jeton.', 'Telegram refuses this token.') : err.message);
    });
    this.stop();
    this.store.setSecret(TOKEN, value);
    this.store.setSetting('telegramOffset', 0);
    this._save({ enabled: true, botName: me.username, chatId: 0, chatName: '' });
    this.newLink();
  }

  /** A link to open on the phone, valid ten minutes and once: whoever opens it is the user. */
  newLink() {
    if (!this.config().botName) throw httpError(400, tr('Ajoutez d’abord le jeton du bot.', 'Add the bot token first.'));
    this.link = { code: crypto.randomBytes(24).toString('base64url'), expiresAt: Date.now() + LINK_MS };
    this.start();
  }

  update({ enabled, details, approve }) {
    const patch = {};
    for (const [k, v] of Object.entries({ enabled, details, approve })) if (typeof v === 'boolean') patch[k] = v;
    this._save(patch);
    if (this.config().enabled) this.start();
    else this.stop();
  }

  /** Forgets the bot: token, chat, and every button already sent. */
  forget() {
    this.stop();
    this.link = null;
    this.error = '';
    this.store.setSecret(TOKEN, '');
    this.sql.prepare('DELETE FROM channel_callbacks').run();
    this._save({ enabled: false, chatId: 0, chatName: '', botName: '' });
  }

  _assertOnline() {
    if (isLocalOnly(this.store)) throw httpError(403, tr('Mode local uniquement : Telegram est bloqué.', 'Local-only mode: Telegram is blocked.'));
  }

  // --- Bot API ---

  async _call(method, params, { token = this.store.getSecret(TOKEN), signal, timeoutMs = 20_000 } = {}) {
    this._assertOnline();
    let res;
    try {
      res = await fetch(`${this.apiBase}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      // The message of a network error can quote the address, and the address holds the token.
      throw new Error(`Telegram : ${err.name === 'TimeoutError' ? tr('pas de réponse', 'no answer') : tr('injoignable', 'unreachable')}`);
    }
    const json = await res.json().catch(() => ({}));
    if (json.ok) return json.result;
    const err = new Error(`Telegram : ${String(json.description || `HTTP ${res.status}`).slice(0, 200)}`);
    err.code = json.error_code || res.status;
    if (json.parameters?.retry_after) err.retryAfterMs = json.parameters.retry_after * 1000;
    // Wrong token, bot blocked by the user, refused message: trying again changes nothing.
    err.permanent = [400, 401, 403, 404].includes(err.code);
    throw err;
  }

  // --- Sending ---

  ready() {
    const c = this.config();
    return c.enabled && Boolean(c.chatId) && !isLocalOnly(this.store);
  }

  async send(n) {
    const c = this.config();
    const body = { chat_id: c.chatId, link_preview_options: { is_disabled: true } };
    const row = n.approval_id ? this.approvals.get(n.approval_id) : null;
    if (row) Object.assign(body, this._question(row));
    // Telegram reads what goes through it: the content itself only leaves if the user said so.
    else body.text = [n.title, (c.details || n.kind === 'digest') && n.body].filter(Boolean).join('\n\n').slice(0, 1500);
    const sent = await this._call('sendMessage', body);
    return String(sent.message_id);
  }

  _question(row) {
    const a = this.approvals.view(row, 'telegram');
    const args = JSON.stringify(a.args, null, 1);
    const mayAllow = this.config().approve && a.canAllow && args.length <= MAX_ARGS;
    const token = crypto.randomBytes(16).toString('base64url');
    this.sql
      .prepare('INSERT INTO channel_callbacks (token_hash, approval_id, chat_id, may_allow, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(hash(token), row.id, String(this.config().chatId), mayAllow ? 1 : 0, row.expires_at);
    const button = (text, d) => ({ text, callback_data: `${d}:${token}` });
    return {
      text: [tr('Votre accord est demandé.', 'Your consent is needed.'), a.reason, `${a.tool}\n${args.slice(0, MAX_ARGS)}`, !mayAllow && tr('Cette action s’accepte sur l’ordinateur.', 'This action can only be allowed on the computer.')]
        .filter(Boolean)
        .join('\n\n'),
      reply_markup: { inline_keyboard: [[...(mayAllow ? [button(tr('Autoriser une fois', 'Allow once'), 'a')] : []), button(tr('Refuser', 'Deny'), 'd')]] },
    };
  }

  // --- Receiving ---

  start() {
    const c = this.config();
    const wanted = c.enabled && this.store.getSecret(TOKEN) && (c.chatId || this.link) && !isLocalOnly(this.store);
    if (!wanted || this.polling) return;
    this.polling = new AbortController();
    this.error = '';
    this._poll(this.polling.signal).catch(() => {});
  }

  stop() {
    this.polling?.abort();
    this.polling = null;
  }

  async _poll(signal) {
    let failures = 0;
    while (!signal.aborted) {
      if (isLocalOnly(this.store)) return this.stop();
      try {
        const updates = await this._call('getUpdates', { offset: this.store.getSetting('telegramOffset', 0) || 0, timeout: POLL_S, allowed_updates: ['message', 'callback_query'] }, { signal, timeoutMs: (POLL_S + 15) * 1000 });
        if (this.error || failures) {
          this.error = '';
          this.onChange();
        }
        failures = 0;
        for (const u of updates) {
          // Confirmed before it is handled: a message that breaks something is never read again.
          this.store.setSetting('telegramOffset', u.update_id + 1);
          await this._handle(u).catch((err) => console.error('[OpenLab]', err.message));
        }
      } catch (err) {
        if (signal.aborted) return;
        failures++;
        this.error = err.message;
        this.onChange();
        if ([401, 404].includes(err.code)) return this.stop(); // the token is no longer valid
        const wait = err.retryAfterMs || Math.min(5 * 60_000, this.retryMs * 2 ** Math.min(failures - 1, 6));
        await new Promise((r) => {
          const t = setTimeout(r, wait);
          signal.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
        });
      }
    }
  }

  async _handle(u) {
    const { chatId } = this.config();
    if (u.callback_query) return this._button(u.callback_query, chatId);
    const m = u.message;
    if (!m?.chat) return;
    const start = /^\/start ([\w-]{20,64})$/.exec(m.text || '');
    const linkOpen = this.link && this.link.expiresAt > Date.now();
    if (start && linkOpen && m.chat.type === 'private' && hash(start[1]) === hash(this.link.code)) {
      this.link = null;
      this._save({ chatId: m.chat.id, chatName: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || '' });
      return this._say(tr('Relié à OpenLab. Vous recevrez ici ses messages et ses demandes d’accord. /pause arrête l’agent.', 'Linked to OpenLab. Its messages and requests for consent will come here. /pause stops the agent.'));
    }
    if (!chatId || m.chat.id !== chatId) return this._ignore();
    const command = /^\/(\w+)/.exec(m.text || '')?.[1];
    if (command === 'pause') {
      this.commands.pause();
      return this._say(tr('Agent en pause. Il se relance depuis l’ordinateur.', 'Agent paused. It is started again from the computer.'));
    }
    if (command === 'status') return this._say(this.commands.status());
    return this._say('/status\n/pause');
  }

  async _button(q, chatId) {
    if (!chatId || q.message?.chat?.id !== chatId || q.from?.id !== chatId) return this._ignore();
    const [, d, token] = /^([ad]):([\w-]{22})$/.exec(q.data || '') || [];
    const now = new Date().toISOString();
    const row = token && this.sql.prepare('SELECT * FROM channel_callbacks WHERE token_hash = ?').get(hash(token));
    // A button works once, until the request expires, in the chat it was sent to.
    const used =
      row && this.sql.prepare('UPDATE channel_callbacks SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND chat_id = ?').run(now, row.token_hash, now, String(chatId)).changes > 0;
    let answer = tr('Déjà répondu, ou trop tard.', 'Already answered, or too late.');
    if (used && (d === 'd' || row.may_allow)) {
      try {
        if (this.approvals.decide(row.approval_id, { decision: d === 'a' ? 'allow' : 'deny', by: 'telegram' })) answer = d === 'a' ? tr('Autorisé une fois.', 'Allowed once.') : tr('Refusé.', 'Denied.');
      } catch (err) {
        answer = err.message;
      }
    }
    await this._call('answerCallbackQuery', { callback_query_id: q.id, text: answer.slice(0, 200) }).catch(() => {});
    await this._call('editMessageText', { chat_id: chatId, message_id: q.message.message_id, text: `${String(q.message.text || '').slice(0, 3500)}\n\n→ ${answer}` }).catch(() => {});
  }

  /** Someone else writes to the bot: counted, never answered, and what they wrote is not kept. */
  _ignore() {
    this.ignored++;
    console.warn('[OpenLab] Telegram : message ignoré (conversation non autorisée).');
  }

  _say(text) {
    return this._call('sendMessage', { chat_id: this.config().chatId, text });
  }
}
