// Slack: the user's own application in Socket Mode (outgoing WebSocket).
//
// Checked on docs.slack.dev (2026-12): apps.connections.open with the app-level token (xapp-, connections:write)
// in the Authorization header; envelopes acknowledged with { envelope_id }; "disconnect" asks for a new
// connection; message.im (im:history) and app_mention (app_mentions:read); chat.postMessage (chat:write) with
// text ≤ 4000 advised, thread_ts; buttons with action_id ≤ 255 and value ≤ 2000; files.getUploadURLExternal,
// then files.completeUploadExternal (files:write); url_private with the bot token (files:read).
import { isLocalOnly } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';
import { BaseChannel, httpError, sourcesText } from './base.mjs';
import { download, linkedText } from './discord.mjs';
import { KeptSocket } from './socket.mjs';


export class SlackChannel extends BaseChannel {
  prefix = '!'; // Slack keeps "/" for its own commands
  maxText = 3800;

  constructor({ apiBase = 'https://slack.com/api', retryMs = 2000, fetchFile = download, ...deps }) {
    super(deps.agentId ? `slack@${deps.agentId}` : 'slack', 'Slack', deps);
    Object.assign(this, { apiBase, fetchFile });
    this.seen = new Set(); // events delivered twice by Slack
    this.socket = new KeptSocket({
      retryMs,
      url: async () => (await this._call('apps.connections.open', {}, { token: this.store.getSecret(this.k('appToken')) })).url,
      onMessage: (ws, m) => this._envelope(ws, m),
      onState: (error) => {
        if (error === this.error) return;
        this.error = error;
        this.onChange();
      },
    });
  }

  configured() {
    return Boolean(this.store.getSecret(this.k('botToken')) && this.store.getSecret(this.k('appToken')));
  }
  defaults() {
    return { ...super.defaults(), botId: '', botName: '' };
  }
  status() {
    return { ...super.status(), botName: this.config().botName };
  }

  async setup({ botToken, appToken }) {
    const [bot, app] = [String(botToken || '').trim(), String(appToken || '').trim()];
    if (!/^xoxb-[\w-]{20,}$/.test(bot)) throw httpError(400, tr('Le jeton du bot commence par xoxb-.', 'The bot token starts with xoxb-.'));
    if (!/^xapp-[\w-]{20,}$/.test(app)) throw httpError(400, tr('Le jeton d’application commence par xapp-.', 'The app-level token starts with xapp-.'));
    const refused = (err) => {
      throw httpError(400, err.permanent ? tr('Slack refuse ces jetons.', 'Slack refuses these tokens.') : err.message);
    };
    const me = await this._call('auth.test', {}, { token: bot }).catch(refused);
    await this._call('apps.connections.open', {}, { token: app }).catch(refused);
    this.stop();
    this.store.setSecret(this.k('botToken'), bot);
    this.store.setSecret(this.k('appToken'), app);
    this._save({ enabled: true, botId: me.user_id, botName: me.user, ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    this.stop();
    this.store.setSecret(this.k('botToken'), '');
    this.store.setSecret(this.k('appToken'), '');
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
  }

  async _call(method, params, { token = this.store.getSecret(this.k('botToken')), form = false } = {}) {
    this._assertOnline();
    let res;
    try {
      res = await fetch(`${this.apiBase}/${method}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8' },
        body: form ? new URLSearchParams(params) : JSON.stringify(params),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new Error(`Slack : ${err.name === 'TimeoutError' ? tr('pas de réponse', 'no answer') : tr('injoignable', 'unreachable')}`);
    }
    const json = await res.json().catch(() => ({}));
    if (json.ok) return json;
    const code = String(json.error || `HTTP ${res.status}`).slice(0, 100);
    const err = new Error(`Slack : ${code}`);
    if (res.status === 429 || code === 'ratelimited') err.retryAfterMs = (Number(res.headers.get('retry-after')) || 30) * 1000;
    else err.permanent = res.status < 500 && Boolean(json.error) && !['internal_error', 'fatal_error', 'service_unavailable', 'request_timeout'].includes(code);
    throw err;
  }

  // --- Receiving ---

  _envelope(ws, m) {
    if (m.type === 'hello') return this.socket.healthy();
    if (m.type === 'disconnect') return this.socket.renew();
    if (!m.envelope_id) return;
    // Acknowledged first: Slack sends again what is not answered within seconds.
    ws.send(JSON.stringify({ envelope_id: m.envelope_id }));
    const fail = (err) => console.error('[OpenLab]', err.message);
    if (m.type === 'events_api') {
      const { event, event_id: id } = m.payload || {};
      if (!event || this.seen.has(id)) return;
      this.seen.add(id);
      if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value);
      this._event(event).catch(fail);
    } else if (m.type === 'interactive') this._action(m.payload || {}).catch(fail);
  }

  async _event(e) {
    // Its own messages, edits and notices of the channel are not for it.
    if (!['message', 'app_mention'].includes(e.type) || e.bot_id || !e.user || (e.subtype && e.subtype !== 'file_share')) return;
    const group = e.type === 'app_mention';
    if (!group && e.channel_type !== 'im') return;
    if (!group && !this.isOwner(e.user)) {
      const name = await this._name(e.user);
      if (this.tryLink({ userId: e.user, chatId: e.channel, name, text: e.text })) return this.deliver(this.ownerTarget(), { text: linkedText(this.prefix) });
      return this.ignore();
    }
    const { botId } = this.config();
    return this.gateway.receive({
      channel: this.id,
      kind: group ? 'group' : 'private',
      chatId: e.channel,
      // In a channel, the answer goes in the thread of the question.
      threadId: group ? e.thread_ts || e.ts : '',
      title: group ? `#${e.channel}` : '',
      userId: e.user,
      userName: group ? await this._name(e.user) : '',
      text: unescape(String(e.text || '').replaceAll(`<@${botId}>`, '')).trim(),
      mentioned: group,
      files: (e.files || []).map((f) => ({ name: f.name || 'fichier', mime: f.mimetype || 'application/octet-stream', size: f.size || 0, read: () => this.fetchFile(f.url_private, { Authorization: `Bearer ${this.store.getSecret(this.k('botToken'))}` }) })),
    });
  }

  /** Needs users:read; without it, the identifier is enough. */
  _name(id) {
    return this._call('users.info', { user: id }, { form: true }).then(
      (r) => r.user?.profile?.display_name || r.user?.real_name || id,
      () => id
    );
  }

  async _action(p) {
    if (p.type !== 'block_actions' || !p.actions?.[0]) return;
    const { ownerChat } = this.config();
    if (!this.isOwner(p.user?.id) || p.channel?.id !== ownerChat) return this.ignore();
    const answer = await this.gateway.press({ channel: this.id, chatId: ownerChat, data: p.actions[0].value });
    const text = `${String(p.message?.text || '').slice(0, 2500)}\n\n→ ${answer}`;
    await this._call('chat.update', { channel: ownerChat, ts: p.message?.ts, text, blocks: blocksOf(text, []) }).catch((err) => console.warn('[OpenLab]', err.message));
  }

  // --- Sending ---

  sourcesOf(sources) {
    return sourcesText(sources, (s, label) => (/[\s<>|]/.test(s.url) || s.url.length > 250 ? escape(label) : `<${escape(s.url)}|${escape(label).replace(/\|/g, ' ')}>`));
  }
  async deliver({ chatId, threadId }, { text = '', buttons = [], sources = [], file }) {
    const thread = threadId ? { thread_ts: threadId } : {};
    if (file) {
      const { upload_url: url, file_id: id } = await this._call('files.getUploadURLExternal', { filename: file.name, length: String(file.data.length) }, { form: true });
      const put = await fetch(url, { method: 'POST', body: file.data, signal: AbortSignal.timeout(60_000) }).catch(() => null);
      if (!put?.ok) throw new Error(`Slack : ${tr('envoi du fichier impossible', 'the file could not be sent')}`);
      await this._call('files.completeUploadExternal', { files: [{ id, title: file.name }], channel_id: chatId, ...thread });
      return id;
    }
    const sent = await this._call('chat.postMessage', { channel: chatId, ...thread, text: `${escape(text)}${this.sourcesOf(sources)}`.trimStart().slice(0, 4000), unfurl_links: false, unfurl_media: false, ...(buttons.length ? { blocks: blocksOf(text, buttons, this.sourcesOf(sources).trim()) } : {}) });
    return sent.ts;
  }
}

/** Plain text: nothing the model writes can notify a channel or fake a link. */
const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescape = (s) => s.replace(/<(https?:[^|>]+)(?:\|[^>]*)?>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const blocksOf = (text, buttons, sources = '') => [
  { type: 'section', text: { type: 'plain_text', text: text.slice(0, 3000) } },
  ...(sources ? [{ type: 'section', text: { type: 'mrkdwn', text: sources.slice(0, 3000) } }] : []),
  ...(buttons.length
    ? [{ type: 'actions', elements: buttons.slice(0, 25).map((b, i) => ({ type: 'button', action_id: `ol_${i}`, text: { type: 'plain_text', text: b.text.slice(0, 75) }, value: b.data, ...(b.data.startsWith('a:') ? { style: 'primary' } : {}) })) }]
    : []),
];
