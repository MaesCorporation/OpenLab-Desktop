// Telegram: the user's own bot, asked for news by OpenLab (long polling). No port is opened.
// One private chat is linked from the computer, and the groups its owner allowed. Everyone else is ignored.
//
// Parameters checked on https://core.telegram.org/bots/api (2026-12): getUpdates(offset, timeout,
// allowed_updates), sendMessage (text ≤ 4096), callback_data ≤ 64 bytes, ResponseParameters.retry_after;
// and on /bots/features: t.me/<bot>?start=<code>, code ≤ 64 characters of base64url. In a group with the
// privacy mode (the default), the bot only receives commands, replies to it and mentions.
// getFile then /file/bot<token>/<file_path> (≤ 20 MB), sendDocument (multipart, ≤ 50 MB), message_thread_id.
import crypto from 'node:crypto';
import { BaseChannel, hash, httpError, sourcesText } from '../../channels/base.mjs';
import { isLocalOnly } from '../policy.mjs';
import { tr } from '../../i18n.mjs';

const LINK_MS = 10 * 60_000;
const POLL_S = 50;

export class TelegramChannel extends BaseChannel {
  maxText = 4000; // 4096 for Telegram

  /** @param {{db:object, approvals:object, onChange?:() => void, apiBase?:string, retryMs?:number}} deps */
  constructor({ apiBase = 'https://api.telegram.org', retryMs = 5000, ...deps }) {
    super(deps.agentId ? `telegram@${deps.agentId}` : 'telegram', 'Telegram', deps);
    Object.assign(this, { apiBase, retryMs });
    this.link = null; // { code, expiresAt }
    this.polling = null; // AbortController
  }

  // --- Configuration ---

  get settingKey() {
    return this.agentId ? `channel.${this.id}` : 'telegram';
  }
  defaults() {
    return { enabled: false, chatId: 0, chatName: '', botName: '', details: false, approve: true };
  }
  /** In a private chat, the chat and the person have the same number. */
  config() {
    const c = super.config();
    return { ...c, ownerId: c.chatId ? String(c.chatId) : '', ownerChat: String(c.chatId || ''), ownerName: c.chatName };
  }
  _save(patch) {
    const { ownerId: _i, ownerChat: _c, ownerName: _n, ...c } = this.config();
    this.store.setSetting(this.settingKey, { ...c, ...patch });
    this.onChange();
  }
  configured() {
    return Boolean(this.store.getSecret(this.k('token')));
  }

  /** For the settings screen of the computer. The token itself is never sent. */
  status() {
    const c = this.config();
    const open = this.link && this.link.expiresAt > Date.now() ? this.link : null;
    return {
      ...super.status(),
      hasToken: this.configured(),
      chatName: c.chatName,
      botName: c.botName,
      link: open ? { url: `https://t.me/${c.botName}?start=${open.code}`, expiresAt: new Date(open.expiresAt).toISOString() } : null,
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
    this.store.setSecret(this.k('token'), value);
    this.store.setSetting(`${this.settingKey}Offset`, 0);
    this._save({ enabled: true, botName: me.username, chatId: 0, chatName: '' });
    this.newLink();
  }

  setup({ token }) {
    return this.setToken(token);
  }
  newCode() {
    this.newLink();
  }

  /** A link to open on the phone, or a short code to type: ten minutes, once. Whoever has it is the user. */
  newLink() {
    if (!this.config().botName) throw httpError(400, tr('Ajoutez d’abord le jeton du bot.', 'Add the bot token first.'));
    this.link = { code: crypto.randomBytes(24).toString('base64url'), expiresAt: Date.now() + LINK_MS };
    this.linkCode.create();
    this.start();
  }

  /** Forgets the bot: token, chat, and every button already sent. */
  forget() {
    this.stop();
    this.link = null;
    this.error = '';
    this.store.setSecret(this.k('token'), '');
    super.unlink();
    this._save({ enabled: false, chatId: 0, chatName: '', botName: '' });
  }

  // --- Bot API ---

  async _call(method, params, { token = this.store.getSecret(this.k('token')), signal, timeoutMs = 20_000 } = {}) {
    this._assertOnline();
    const form = params instanceof FormData;
    let res;
    try {
      res = await fetch(`${this.apiBase}/bot${token}/${method}`, {
        method: 'POST',
        headers: form ? {} : { 'Content-Type': 'application/json' },
        body: form ? params : JSON.stringify(params),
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

  async deliver({ chatId, threadId }, { text = '', buttons = [], sources = [], file }) {
    const where = { chat_id: Number(chatId), ...(threadId ? { message_thread_id: Number(threadId) } : {}) };
    if (file) {
      const form = new FormData();
      for (const [k, v] of Object.entries(where)) form.set(k, String(v));
      form.set('document', new Blob([file.data], { type: file.mime }), file.name);
      return String((await this._call('sendDocument', form, { timeoutMs: 60_000 })).message_id);
    }
    const rows = [];
    // Names need room; two or three short answers fit on one line.
    for (const b of buttons) (buttons.length <= 3 ? (rows[0] ||= []) : (rows.push([]), rows.at(-1))).push({ text: b.text, callback_data: b.data });
    // Each source is a link (core.telegram.org/bots/api#messageentity: offsets in UTF-16 units, as here).
    const block = sourcesText(sources);
    const full = `${text}${block}`.trimStart();
    const entities = [];
    let at = full.length - block.trimStart().length;
    for (const line of block.trimStart().split('\n')) {
      if (line.startsWith('• ')) entities.push({ type: 'text_link', offset: at + 2, length: line.length - 2, url: sources[entities.length].url });
      at += line.length + 1;
    }
    const sent = await this._call('sendMessage', { ...where, text: full.slice(0, 4096), ...(entities.length ? { entities: entities.filter((e) => e.offset + e.length <= 4096) } : {}), link_preview_options: { is_disabled: true }, ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });
    return String(sent.message_id);
  }
  typing({ chatId, threadId }) {
    return this._call('sendChatAction', { chat_id: Number(chatId), action: 'typing', ...(threadId ? { message_thread_id: Number(threadId) } : {}) }).catch(() => {});
  }

  // --- Receiving ---

  start() {
    const c = this.config();
    const wanted = c.enabled && this.configured() && (c.chatId || this.link) && !isLocalOnly(this.store);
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
        const updates = await this._call('getUpdates', { offset: this.store.getSetting(`${this.settingKey}Offset`, 0) || 0, timeout: POLL_S, allowed_updates: ['message', 'callback_query'] }, { signal, timeoutMs: (POLL_S + 15) * 1000 });
        if (this.error || failures) {
          this.error = '';
          this.onChange();
        }
        failures = 0;
        for (const u of updates) {
          // Confirmed before it is handled: a message that breaks something is never read again.
          this.store.setSetting(`${this.settingKey}Offset`, u.update_id + 1);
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
    if (!m?.chat || m.from?.is_bot) return;
    if (m.chat.type === 'private') {
      if (this._linked(m)) return;
      if (!chatId || m.chat.id !== chatId) return this.ignore();
    } else if (!['group', 'supergroup'].includes(m.chat.type)) return;
    const said = m.text || m.caption || '';
    const at = `@${this.config().botName}`.toLowerCase();
    const me = Number(this.store.getSecret(this.k('token')).split(':')[0]);
    const mentioned = (m.entities || m.caption_entities || []).some((e) => ['mention', 'bot_command'].includes(e.type) && said.slice(e.offset, e.offset + e.length).toLowerCase().endsWith(at)) || m.reply_to_message?.from?.id === me;
    const index = said.toLowerCase().indexOf(at);
    return this.gateway.receive({
      channel: this.id,
      kind: m.chat.type === 'private' ? 'private' : 'group',
      chatId: String(m.chat.id),
      threadId: m.is_topic_message ? String(m.message_thread_id) : '',
      title: m.chat.title || '',
      userId: String(m.from?.id ?? m.chat.id),
      userName: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' '),
      text: (index >= 0 ? said.slice(0, index) + said.slice(index + at.length) : said).trim(),
      mentioned,
      files: this._filesOf(m),
    });
  }

  /** The first private message holds the link or the code shown on the computer. */
  _linked(m) {
    const start = /^\/start ([\w-]{20,64})$/.exec(m.text || '');
    const byLink = start && this.link && this.link.expiresAt > Date.now() && hash(start[1]) === hash(this.link.code);
    const name = [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || '';
    if (byLink) {
      this._link({ id: m.chat.id, name });
      this.linkCode.clear();
      this.gateway?.log(this.id, 'in', 'linked', name);
    } else if (!this.tryLink({ userId: m.chat.id, chatId: m.chat.id, name, text: m.text })) return false;
    this.link = null;
    this.deliver(this.ownerTarget(), { text: tr('Relié à OpenLab. Écrivez à votre agent ici, et recevez ses messages et ses demandes d’accord. /help montre les commandes.', 'Linked to OpenLab. Write to your agent here, and get its messages and requests for consent. /help shows the commands.') })
      .then(() => this._call('setMyCommands', { scope: { type: 'all_private_chats' }, commands: COMMANDS.map(([command, fr, en]) => ({ command, description: tr(fr, en) })) }))
      .catch((err) => console.warn('[OpenLab]', err.message));
    return true;
  }
  _link({ id, name }) {
    this._save({ chatId: Number(id) || 0, chatName: name });
  }

  _filesOf(m) {
    const out = [];
    const add = (f, name, mime) =>
      out.push({
        name,
        mime,
        size: f.file_size || 0,
        read: async () => {
          const { file_path: path } = await this._call('getFile', { file_id: f.file_id });
          let res;
          try {
            res = await fetch(`${this.apiBase}/file/bot${this.store.getSecret(this.k('token'))}/${path}`, { signal: AbortSignal.timeout(60_000) });
          } catch {
            throw new Error(tr('téléchargement impossible', 'download failed'));
          }
          if (!res.ok) throw new Error(tr('téléchargement impossible', 'download failed'));
          return Buffer.from(await res.arrayBuffer());
        },
      });
    // Same photo in several sizes, smallest first.
    if (m.photo?.length) add(m.photo.at(-1), 'photo.jpg', 'image/jpeg');
    if (m.document) add(m.document, m.document.file_name || 'document', m.document.mime_type || 'application/octet-stream');
    for (const k of ['voice', 'audio', 'video', 'video_note']) if (m[k]) add(m[k], m[k].file_name || k, m[k].mime_type || (k.startsWith('video') ? 'video/mp4' : 'audio/ogg'));
    return out;
  }

  async _button(q, chatId) {
    // Only in the private chat, and only by its owner: a button forwarded to a group does nothing.
    if (!chatId || q.message?.chat?.id !== chatId || q.from?.id !== chatId) return this.ignore();
    const answer = await this.gateway.press({ channel: this.id, chatId: String(chatId), data: q.data });
    await this._call('answerCallbackQuery', { callback_query_id: q.id, text: answer.slice(0, 200) }).catch(() => {});
    await this._call('editMessageText', { chat_id: chatId, message_id: q.message.message_id, text: `${String(q.message.text || '').slice(0, 3500)}\n\n→ ${answer}` }).catch(() => {});
  }
}

const COMMANDS = [
  ['agents', 'Voir vos agents et en changer', 'See your agents and change'],
  ['use', 'Parler à un autre agent', 'Talk to another agent'],
  ['status', 'Ce qui est en cours', 'What is going on'],
  ['pause', 'Mettre cet agent en pause', 'Pause this agent'],
  ['resume', 'Relancer cet agent', 'Start this agent again'],
  ['goals', 'Ses objectifs', 'Its goals'],
  ['memory', 'Ce qu’il sait', 'What it knows'],
  ['tasks', 'Ses tâches', 'Its tasks'],
  ['approvals', 'Les accords demandés', 'Requests for consent'],
  ['model', 'Son modèle', 'Its model'],
  ['help', 'Aide', 'Help'],
];
