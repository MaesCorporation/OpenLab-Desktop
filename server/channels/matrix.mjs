// Matrix, through the Client-Server API of the user's homeserver (matrix.org or their own): an account for the
// bot, its access token, and /sync asked in a loop. No port is opened. Messages are read as text; rooms that are
// encrypted end to end are not readable by this client, which says so instead of pretending.
//
// Checked on spec.matrix.org (v1.16): GET /_matrix/client/v3/account/whoami, GET /sync (since, timeout),
// POST /join/{roomId}, GET /rooms/{roomId}/joined_members, PUT /rooms/{roomId}/send/m.room.message/{txnId}.
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';
import { httpError } from './base.mjs';
import { linkedText } from './discord.mjs';
import { callJson, fileText, PollingChannel, Seen } from './poll.mjs';

export class MatrixChannel extends PollingChannel {
  prefix = '!';
  maxText = 8000;

  /** `allowHttp`: for the tests only, a server without TLS. */
  constructor({ retryMs = 5000, syncTimeoutMs = 30_000, allowHttp = false, ...deps }) {
    super(deps.agentId ? `matrix@${deps.agentId}` : 'matrix', 'Matrix', deps);
    Object.assign(this, { retryMs, syncTimeoutMs, allowHttp });
    this.seen = new Seen();
    this.members = new Map();
  }

  configured() {
    return Boolean(this.store.getSecret(this.k('token')) && this.config().homeserver);
  }
  defaults() {
    return { ...super.defaults(), approve: false, homeserver: '', userId: '', since: '' };
  }
  status() {
    return { ...super.status(), botName: this.config().userId };
  }

  async setup({ homeserver, token }) {
    let base;
    try {
      base = new URL(String(homeserver || '').trim());
    } catch {
      throw httpError(
        400,
        tr('Adresse du serveur Matrix invalide, par exemple https://matrix.org.', 'Invalid Matrix server address, for example https://matrix.org.')
      );
    }
    if (base.protocol !== 'https:' && !(this.allowHttp && base.protocol === 'http:'))
      throw httpError(400, tr('Le serveur Matrix doit être en https.', 'The Matrix server must use https.'));
    const value = String(token || '').trim();
    if (value.length < 16 || /\s/.test(value)) throw httpError(400, tr('Ce n’est pas un jeton d’accès Matrix.', 'This is not a Matrix access token.'));
    const url = base.origin;
    const me = await this._call('GET', '/account/whoami', undefined, { token: value, url }).catch((err) => {
      throw httpError(400, err.permanent ? tr('Le serveur Matrix refuse ce jeton.', 'The Matrix server refuses this token.') : err.message);
    });
    this.stop();
    this.store.setSecret(this.k('token'), value);
    this._save({ enabled: true, homeserver: url, userId: String(me.user_id || ''), since: '', ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    this.stop();
    this.store.setSecret(this.k('token'), '');
    this.error = '';
    this.unlink();
    this._save({ enabled: false, homeserver: '', userId: '', since: '' });
  }

  _call(method, path, body, { token = this.store.getSecret(this.k('token')), url = this.config().homeserver, signal, timeoutMs } = {}) {
    this._assertOnline();
    return callJson('Matrix', `${url}/_matrix/client/v3${path}`, { method, body, headers: { Authorization: `Bearer ${token}` }, signal, timeoutMs });
  }

  async poll(signal) {
    const { since } = this.config();
    const q = new URLSearchParams({
      timeout: String(since ? this.syncTimeoutMs : 0),
      filter: JSON.stringify({ room: { timeline: { limit: 20 }, state: { lazy_load_members: true } } }),
    });
    if (since) q.set('since', since);
    const sync = await this._call('GET', `/sync?${q}`, undefined, { signal, timeoutMs: this.syncTimeoutMs + 15_000 });
    // The first time, only the place is kept: what was said before the bot came is not answered.
    const first = !since;
    this._save({ since: String(sync.next_batch || since) });
    for (const roomId of Object.keys(sync.rooms?.invite || {})) await this._call('POST', `/join/${encodeURIComponent(roomId)}`, {}).catch(() => {});
    if (first) return;
    for (const [roomId, room] of Object.entries(sync.rooms?.join || {})) {
      const count = room.summary?.['m.joined_member_count'];
      if (typeof count === 'number') this.members.set(roomId, count);
      for (const e of room.timeline?.events || []) {
        if (e.type === 'm.room.encrypted' && e.sender !== this.config().userId && this.seen.add(e.event_id)) {
          await this.deliver(
            { chatId: roomId },
            {
              text: tr(
                'Ce salon est chiffré de bout en bout : OpenLab ne peut pas lire ses messages. Écrivez-lui dans un salon non chiffré.',
                'This room is end-to-end encrypted: OpenLab cannot read its messages. Write to it in an unencrypted room.'
              ),
            }
          ).catch(() => {});
          continue;
        }
        if (e.type !== 'm.room.message' || e.sender === this.config().userId || !this.seen.add(e.event_id)) continue;
        await this._message(roomId, e).catch((err) => console.error('[OpenLab]', err.message));
      }
    }
  }

  async _private(roomId) {
    if (!this.members.has(roomId)) {
      const r = await this._call('GET', `/rooms/${encodeURIComponent(roomId)}/joined_members`).catch(() => ({ joined: {} }));
      this.members.set(roomId, Object.keys(r.joined || {}).length);
    }
    return this.members.get(roomId) <= 2;
  }

  async _message(roomId, e) {
    const text = String(e.content?.body || '');
    const me = this.config().userId;
    if (await this._private(roomId)) {
      if (!this.isOwner(e.sender)) {
        if (this.tryLink({ userId: e.sender, chatId: roomId, name: e.sender, text }))
          return this.deliver({ chatId: roomId }, { text: linkedText(this.prefix) });
        return this.ignore();
      }
      return this.fromOwner({ chatId: roomId, userId: e.sender, userName: '', text, files: [] });
    }
    const mentioned =
      (e.content?.['m.mentions']?.user_ids || []).includes(me) ||
      (me && text.includes(me)) ||
      (me && text.toLowerCase().includes(me.slice(1).split(':')[0].toLowerCase()));
    return this.gateway.receive({
      channel: this.id,
      kind: 'group',
      chatId: roomId,
      threadId: '',
      title: roomId,
      userId: e.sender,
      userName: e.sender,
      text: text.replaceAll(me, '').trim(),
      mentioned,
      files: [],
    });
  }

  async deliver({ chatId }, { text = '', buttons = [], sources = [], file }) {
    const body = this.withChoices(chatId, `${text}${this.sourcesOf(sources)}${fileText(file)}`.trim(), buttons);
    const r = await this._call('PUT', `/rooms/${encodeURIComponent(chatId)}/send/m.room.message/${crypto.randomUUID()}`, {
      msgtype: 'm.text',
      body: body.slice(0, this.maxText),
    });
    return r.event_id || '';
  }
}
