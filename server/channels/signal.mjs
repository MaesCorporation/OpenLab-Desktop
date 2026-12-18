// Signal has no bot API: OpenLab talks to signal-cli-rest-api, an open-source service the user runs on this
// computer (Docker or not) with a number registered for the bot. Only a local address is accepted: the messages
// stay between Signal, that service and OpenLab. "normal" or "native" mode (GET /v1/receive), not json-rpc.
//
// Checked on github.com/bbernhard/signal-cli-rest-api (2026-12): GET /v1/about, GET /v1/receive/{number},
// POST /v2/send {message, number, recipients}; a group is written to as "group.<base64 of its id>".
import { tr } from '../i18n.mjs';
import { httpError } from './base.mjs';
import { linkedText } from './discord.mjs';
import { callJson, fileText, PollingChannel, Seen } from './poll.mjs';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

export class SignalChannel extends PollingChannel {
  prefix = '/';
  maxText = 6000;

  constructor({ retryMs = 5000, idleMs = 2000, ...deps }) {
    super(deps.agentId ? `signal@${deps.agentId}` : 'signal', 'Signal', deps);
    Object.assign(this, { retryMs, idleMs });
    this.seen = new Seen();
  }

  configured() {
    const c = this.config();
    return Boolean(c.url && c.number);
  }
  defaults() {
    return { ...super.defaults(), approve: false, url: '', number: '' };
  }
  status() {
    return { ...super.status(), botName: this.config().number };
  }

  async setup({ url, number }) {
    let u;
    try {
      u = new URL(String(url || '').trim());
    } catch {
      throw httpError(400, tr('Adresse invalide, par exemple http://localhost:8080.', 'Invalid address, for example http://localhost:8080.'));
    }
    if (!LOCAL.test(u.hostname) || !['http:', 'https:'].includes(u.protocol))
      throw httpError(
        400,
        tr(
          'Seule une adresse de cet ordinateur est acceptée (localhost) : le service Signal doit tourner ici.',
          'Only an address of this computer is accepted (localhost): the Signal service must run here.'
        )
      );
    const n = String(number || '').replace(/[\s.-]/g, '');
    if (!/^\+\d{8,15}$/.test(n))
      throw httpError(400, tr('Numéro au format international, par exemple +33612345678.', 'Number in international format, for example +33612345678.'));
    await this._call('GET', '/v1/about', undefined, { url: u.origin }).catch((err) => {
      throw httpError(
        400,
        tr(`Le service Signal ne répond pas à cette adresse (${err.message}).`, `The Signal service does not answer at this address (${err.message}).`)
      );
    });
    this.stop();
    this._save({ enabled: true, url: u.origin, number: n, ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    this.stop();
    this.error = '';
    this.unlink();
    this._save({ enabled: false, url: '', number: '' });
  }

  _call(method, path, body, { url = this.config().url, signal, timeoutMs } = {}) {
    this._assertOnline();
    return callJson('Signal', `${url}${path}`, { method, body, signal, timeoutMs });
  }

  async poll(signal) {
    const list = await this._call('GET', `/v1/receive/${encodeURIComponent(this.config().number)}?timeout=10`, undefined, { signal, timeoutMs: 30_000 });
    const all = Array.isArray(list) ? list : [];
    for (const item of all) await this._envelope(item.envelope || {}).catch((err) => console.error('[OpenLab]', err.message));
    if (!all.length) await this.wait(this.idleMs, signal);
  }

  async _envelope(e) {
    const d = e.dataMessage;
    const from = String(e.sourceNumber || e.source || '');
    if (!d || !from || from === this.config().number || !this.seen.add(`${from}:${e.timestamp}`)) return;
    const text = String(d.message || '');
    const group = d.groupInfo?.groupId ? `group.${Buffer.from(String(d.groupInfo.groupId)).toString('base64')}` : '';
    if (!group) {
      if (!this.isOwner(from)) {
        if (this.tryLink({ userId: from, chatId: from, name: e.sourceName || from, text }))
          return this.deliver({ chatId: from }, { text: linkedText(this.prefix) });
        return this.ignore();
      }
      return this.fromOwner({ chatId: from, userId: from, userName: '', text, files: [] });
    }
    const me = this.config().number;
    const mentioned = (d.mentions || []).some((m) => m.number === me);
    return this.gateway.receive({
      channel: this.id,
      kind: 'group',
      chatId: group,
      threadId: '',
      title: d.groupInfo?.groupName || 'Signal',
      userId: from,
      userName: e.sourceName || from,
      text: text.replace(/￼/g, '').trim(),
      mentioned,
      files: [],
    });
  }

  async deliver({ chatId }, { text = '', buttons = [], sources = [], file }) {
    const message = this.withChoices(chatId, `${text}${this.sourcesOf(sources)}${fileText(file)}`.trim(), buttons).slice(0, this.maxText);
    const r = await this._call('POST', '/v2/send', { message, number: this.config().number, recipients: [chatId] });
    return String(r.timestamp || '');
  }
}
