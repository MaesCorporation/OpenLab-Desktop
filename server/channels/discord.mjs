// Discord: the user's own application, connected to the Gateway (outgoing WebSocket).
//
// Checked on docs.discord.com/developers (2026-12): Gateway v10 opcodes 0/1/2/6/7/9/10/11 and close codes
// (4004 and 4010–4014: do not reconnect); intents GUILD_MESSAGES 1<<9 and DIRECT_MESSAGES 1<<12. Without the
// privileged MESSAGE_CONTENT intent, the text is still given in direct messages and when the bot is mentioned,
// which is all that is needed. Messages ≤ 2000 characters, 5 buttons in a row, custom_id ≤ 100, files[n] with
// payload_json, INTERACTION_CREATE answered on /interactions/<id>/<token>/callback (type 7: update the message).
import { isLocalOnly } from '../proactive/policy.mjs';
import { guardedRequest } from '../security/netguard.mjs';
import { tr } from '../i18n.mjs';
import { BaseChannel, httpError, sourcesText } from './base.mjs';
import { KeptSocket } from './socket.mjs';

const INTENTS = (1 << 9) | (1 << 12);
const FATAL = [4004, 4010, 4011, 4012, 4013, 4014];

export class DiscordChannel extends BaseChannel {
  prefix = '!'; // "/" opens the command menu of Discord
  maxText = 1900;

  constructor({ apiBase = 'https://discord.com/api/v10', gatewayUrl = 'wss://gateway.discord.gg', retryMs = 2000, fetchFile = download, ...deps }) {
    super(deps.agentId ? `discord@${deps.agentId}` : 'discord', 'Discord', deps);
    Object.assign(this, { apiBase, gatewayUrl, fetchFile });
    this.session = null; // { id, url, seq }
    this.names = new Map();
    this.socket = new KeptSocket({
      retryMs,
      url: async () => {
        this._assertOnline();
        return `${this.session?.url || this.gatewayUrl}/?v=10&encoding=json`;
      },
      onMessage: (ws, m) => this._gateway(ws, m),
      fatal: (code) => (FATAL.includes(code) ? (code === 4014 ? tr('Discord refuse la connexion : intentions non autorisées.', 'Discord refuses the connection: intents not allowed.') : tr('Discord refuse ce jeton.', 'Discord refuses this token.')) : ''),
      onState: (error) => {
        if (error === this.error) return;
        this.error = error;
        this.onChange();
      },
    });
  }

  configured() {
    return Boolean(this.store.getSecret(this.k('token')));
  }
  defaults() {
    return { ...super.defaults(), botId: '', botName: '' };
  }
  status() {
    return { ...super.status(), botName: this.config().botName };
  }

  async setup({ token }) {
    const value = String(token || '').trim();
    if (!/^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(value)) throw httpError(400, tr('Ce n’est pas un jeton de bot Discord.', 'This is not a Discord bot token.'));
    const me = await this._call('GET', '/users/@me', null, { token: value }).catch((err) => {
      throw httpError(400, err.permanent ? tr('Discord refuse ce jeton.', 'Discord refuses this token.') : err.message);
    });
    this.stop();
    this.store.setSecret(this.k('token'), value);
    this._save({ enabled: true, botId: me.id, botName: me.username, ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    this.stop();
    this.store.setSecret(this.k('token'), '');
    this.error = '';
    this.unlink();
    this._save({ enabled: false, botId: '', botName: '' });
  }

  start() {
    const c = this.config();
    if (c.enabled && this.configured() && (c.ownerId || this.linkCode.open) && !isLocalOnly(this.store)) this.socket.start();
  }
  stop() {
    this.socket.stop();
    clearInterval(this.beat);
    this.session = null;
  }

  async _call(method, path, body, { token = this.store.getSecret(this.k('token')), auth = true } = {}) {
    this._assertOnline();
    const form = body instanceof FormData;
    let res;
    try {
      res = await fetch(`${this.apiBase}${path}`, {
        method,
        headers: { 'User-Agent': 'DiscordBot (https://github.com/MaesCorporation/OpenLab-Desktop, 1)', ...(auth ? { Authorization: `Bot ${token}` } : {}), ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(form ? 60_000 : 20_000),
      });
    } catch (err) {
      throw new Error(`Discord : ${err.name === 'TimeoutError' ? tr('pas de réponse', 'no answer') : tr('injoignable', 'unreachable')}`);
    }
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    const err = new Error(`Discord : ${String(json.message || `HTTP ${res.status}`).slice(0, 200)}`);
    if (res.status === 429) err.retryAfterMs = Math.ceil((Number(json.retry_after) || 1) * 1000);
    err.permanent = [400, 401, 403, 404].includes(res.status);
    throw err;
  }

  // --- Gateway ---

  _gateway(ws, { op, d, s, t }) {
    if (s) this.session = { ...(this.session || {}), seq: s };
    const heartbeat = () => ws.send(JSON.stringify({ op: 1, d: this.session?.seq ?? null }));
    if (op === 10) {
      clearInterval(this.beat);
      let answered = true;
      ws.on('close', () => clearInterval(this.beat));
      this.acked = () => (answered = true);
      this.beat = setInterval(() => {
        // Nobody on the other side any more: a new connection goes on from here.
        if (!answered) return this.socket.renew();
        answered = false;
        heartbeat();
      }, d.heartbeat_interval);
      this.beat.unref?.();
      const token = this.store.getSecret(this.k('token'));
      if (this.session?.id) ws.send(JSON.stringify({ op: 6, d: { token, session_id: this.session.id, seq: this.session.seq } }));
      else ws.send(JSON.stringify({ op: 2, d: { token, intents: INTENTS, properties: { os: process.platform, browser: 'openlab', device: 'openlab' } } }));
    } else if (op === 11) this.acked?.();
    else if (op === 1) heartbeat();
    else if (op === 7) this.socket.renew();
    else if (op === 9) {
      if (!d) this.session = null;
      this.socket.renew();
    } else if (op === 0) {
      if (t === 'READY') {
        this.session = { ...this.session, id: d.session_id, url: d.resume_gateway_url };
        this.socket.healthy();
      } else if (t === 'RESUMED') this.socket.healthy();
      else if (t === 'MESSAGE_CREATE') this._message(d).catch((err) => console.error('[OpenLab]', err.message));
      else if (t === 'INTERACTION_CREATE') this._interaction(d).catch((err) => console.error('[OpenLab]', err.message));
    }
  }

  async _message(m) {
    if (!m.author || m.author.bot) return;
    const c = this.config();
    const group = Boolean(m.guild_id);
    const name = m.author.global_name || m.author.username || '';
    if (!group && !this.isOwner(m.author.id)) {
      if (this.tryLink({ userId: m.author.id, chatId: m.channel_id, name, text: m.content })) return this.deliver(this.ownerTarget(), { text: linkedText(this.prefix) });
      return this.ignore();
    }
    const mentioned = (m.mentions || []).some((u) => u.id === c.botId);
    if (group && !mentioned) return;
    return this.gateway.receive({
      channel: this.id,
      kind: group ? 'group' : 'private',
      chatId: m.channel_id,
      title: group ? await this._channelName(m.channel_id) : '',
      userId: m.author.id,
      userName: name,
      text: String(m.content || '').replace(new RegExp(`<@!?${c.botId}>`, 'g'), '').trim(),
      mentioned,
      files: (m.attachments || []).map((a) => ({ name: a.filename, mime: String(a.content_type || '').split(';')[0] || 'application/octet-stream', size: a.size, read: () => this.fetchFile(a.url) })),
    });
  }

  async _channelName(id) {
    if (!this.names.has(id)) this.names.set(id, await this._call('GET', `/channels/${id}`).then((c) => `#${c.name}`, () => ''));
    return this.names.get(id);
  }

  async _interaction(i) {
    if (i.type !== 3) return;
    const user = i.user || i.member?.user;
    // A button only works in the private conversation of its owner.
    if (i.guild_id || !this.isOwner(user?.id)) return this.ignore();
    const answer = await this.gateway.press({ channel: this.id, chatId: this.config().ownerChat, data: i.data?.custom_id });
    await this._call('POST', `/interactions/${i.id}/${i.token}/callback`, { type: 7, data: { content: `${String(i.message?.content || '').slice(0, 1700)}\n\n→ ${answer}`, components: [], allowed_mentions: { parse: [] } } }, { auth: false }).catch((err) => console.warn('[OpenLab]', err.message));
  }

  // --- Sending ---

  /** A link with a title, in the Markdown of Discord. Nothing in a title can end the link early. */
  sourcesOf(sources) {
    return sourcesText(sources, (s, label) => (/[\s<>]/.test(s.url) || s.url.length > 250 ? label : `[${label.replace(/[[\]()*_`~|<>\\@]/g, ' ')}](<${s.url}>)`));
  }
  async deliver({ chatId }, { text = '', buttons = [], sources = [], file }) {
    const rows = [];
    for (let i = 0; i < buttons.length && rows.length < 5; i += 5)
      rows.push({ type: 1, components: buttons.slice(i, i + 5).map((b) => ({ type: 2, style: b.data.startsWith('a:') ? 1 : 2, label: b.text.slice(0, 80), custom_id: b.data })) });
    // Never wakes a whole server, whatever the model writes.
    const payload = { content: `${text}${this.sourcesOf(sources)}`.trimStart().slice(0, 2000), allowed_mentions: { parse: [] }, ...(rows.length ? { components: rows } : {}) };
    if (!file) return (await this._call('POST', `/channels/${chatId}/messages`, payload)).id;
    const form = new FormData();
    form.set('payload_json', JSON.stringify({ ...payload, attachments: [{ id: 0, filename: file.name }] }));
    form.set('files[0]', new Blob([file.data], { type: file.mime }), file.name);
    return (await this._call('POST', `/channels/${chatId}/messages`, form)).id;
  }
  typing({ chatId }) {
    return this._call('POST', `/channels/${chatId}/typing`).catch(() => {});
  }
}

export const linkedText = (p) =>
  tr(`Relié à OpenLab. Écrivez à votre agent ici, et recevez ses messages et ses demandes d’accord. ${p}help montre les commandes.`, `Linked to OpenLab. Write to your agent here, and get its messages and requests for consent. ${p}help shows the commands.`);

/** A file the service gives an address for. Through the same network guard as the rest, 20 MB at most. */
export async function download(url, headers = {}) {
  const failed = () => new Error(tr('téléchargement impossible', 'download failed'));
  const res = await guardedRequest(url, { headers, timeoutMs: 60_000, maxBytes: 20 * 1024 * 1024 }).catch(() => {
    throw failed();
  });
  if (res.status !== 200 || res.cut) throw failed();
  return res.bytes();
}
