// Google Chat, through a Chat app of the user's Google Cloud project: its service account key (JSON) and project
// number, and an HTTP endpoint Google must reach: the address of this computer or server, with /webhooks/googlechat.
// Each event carries a token signed by Google for that project number; anything else is refused.
//
// Checked on developers.google.com/workspace/chat (2026-12): events signed by chat@system.gserviceaccount.com,
// audience = project number, keys at googleapis.com/service_accounts/v1/jwk/chat@system.gserviceaccount.com;
// replies with POST https://chat.googleapis.com/v1/{space}/messages, scope https://www.googleapis.com/auth/chat.bot.
import { tr } from '../i18n.mjs';
import { httpError } from './base.mjs';
import { linkedText } from './discord.mjs';
import { KeySet, signJwt, verifyJwt } from './jwt.mjs';
import { callJson, fileText, Seen, TextChannel } from './poll.mjs';

const ISSUER = 'chat@system.gserviceaccount.com';

export class GoogleChatChannel extends TextChannel {
  prefix = '/';
  maxText = 4000;

  constructor({
    jwksUrl = `https://www.googleapis.com/service_accounts/v1/jwk/${ISSUER}`,
    tokenUrl = 'https://oauth2.googleapis.com/token',
    apiBase = 'https://chat.googleapis.com/v1',
    ...deps
  }) {
    super(deps.agentId ? `googlechat@${deps.agentId}` : 'googlechat', 'Google Chat', deps);
    Object.assign(this, { tokenUrl, apiBase });
    this.keys = new KeySet(() => callJson('Google Chat', jwksUrl));
    this.seen = new Seen();
    this.token = { value: '', until: 0 };
  }

  configured() {
    return Boolean(this.config().project && this.store.getSecret(this.k('key')));
  }
  defaults() {
    return { ...super.defaults(), approve: false, project: '', clientEmail: '' };
  }
  status() {
    const c = this.config();
    return { ...super.status(), botName: c.clientEmail, webhook: this.configured() ? { path: `/webhooks/${this.id}` } : undefined };
  }
  start() {}
  stop() {}

  async setup({ key, project }) {
    let k;
    try {
      k = JSON.parse(String(key || ''));
    } catch {
      throw httpError(400, tr('Collez le fichier JSON de la clé du compte de service, en entier.', 'Paste the whole JSON file of the service account key.'));
    }
    if (k.type !== 'service_account' || !k.client_email || !String(k.private_key || '').includes('PRIVATE KEY'))
      throw httpError(400, tr('Ce n’est pas une clé de compte de service Google.', 'This is not a Google service account key.'));
    const number = String(project || '').trim();
    if (!/^\d{6,20}$/.test(number))
      throw httpError(
        400,
        tr('Le numéro du projet est fait de chiffres (Google Cloud › Tableau de bord).', 'The project number is made of digits (Google Cloud › Dashboard).')
      );
    const json = JSON.stringify({ client_email: k.client_email, private_key: k.private_key });
    await this._token(json).catch((err) => {
      throw httpError(400, err.permanent ? tr('Google refuse cette clé.', 'Google refuses this key.') : err.message);
    });
    this.store.setSecret(this.k('key'), json);
    this._save({ enabled: true, project: number, clientEmail: String(k.client_email), ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    this.store.setSecret(this.k('key'), '');
    this.token = { value: '', until: 0 };
    this.error = '';
    this.unlink();
    this._save({ enabled: false, project: '', clientEmail: '' });
  }

  /** An access token for replying; `given` checks a new key without keeping anything. */
  async _token(given) {
    this._assertOnline();
    if (!given && Date.now() < this.token.until) return this.token.value;
    const k = JSON.parse(given || this.store.getSecret(this.k('key')));
    const now = Math.floor(Date.now() / 1000);
    const assertion = signJwt(
      { iss: k.client_email, scope: 'https://www.googleapis.com/auth/chat.bot', aud: this.tokenUrl, iat: now, exp: now + 3600 },
      k.private_key
    );
    const r = await callJson('Google Chat', this.tokenUrl, { method: 'POST', form: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion } });
    if (!given) this.token = { value: r.access_token, until: Date.now() + (Number(r.expires_in) || 3600) * 1000 - 120_000 };
    return r.access_token;
  }

  /** @returns {Promise<{status:number, body:string}>} */
  async webhook({ method, raw, authorization }) {
    const c = this.config();
    if (method !== 'POST' || !c.enabled || !this.configured()) return { status: 404, body: '' };
    let event;
    try {
      await verifyJwt(String(authorization || '').replace(/^Bearer\s+/i, ''), { keys: this.keys, issuer: ISSUER, audience: c.project });
      event = JSON.parse(raw.toString('utf-8'));
    } catch {
      return { status: 403, body: '' };
    }
    this._event(event).catch((err) => console.error('[OpenLab]', err.message));
    // Answered at once and empty: the reply comes later, through the API.
    return { status: 200, body: '{}' };
  }

  async _event(e) {
    const m = e.message;
    if (e.type !== 'MESSAGE' || !m?.name || !e.space?.name || !this.seen.add(m.name)) return;
    const from = String(e.user?.name || '');
    if (!from || e.user?.type === 'BOT') return;
    const chatId = String(e.space.name);
    if (!/^spaces\/[\w-]{1,100}$/.test(chatId)) return;
    const text = String(m.argumentText ?? m.text ?? '').trim();
    const direct = e.space.type === 'DM' || e.space.spaceType === 'DIRECT_MESSAGE' || e.space.singleUserBotDm;
    if (direct) {
      if (!this.isOwner(from)) {
        if (this.tryLink({ userId: from, chatId, name: e.user?.displayName || from, text })) return this.deliver({ chatId }, { text: linkedText(this.prefix) });
        return this.ignore();
      }
      return this.fromOwner({ chatId, userId: from, userName: '', text, files: [] });
    }
    // In a space, Google only sends the app the messages that mention it.
    return this.gateway.receive({
      channel: this.id,
      kind: 'group',
      chatId,
      threadId: String(m.thread?.name || ''),
      title: e.space.displayName || 'Google Chat',
      userId: from,
      userName: e.user?.displayName || '',
      text,
      mentioned: true,
      files: [],
    });
  }

  async deliver({ chatId, threadId = '' }, { text = '', buttons = [], sources = [], file }) {
    const body = this.withChoices(chatId, `${text}${this.sourcesOf(sources)}${fileText(file)}`.trim(), buttons).slice(0, this.maxText);
    const q = threadId ? '?messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD' : '';
    const r = await callJson('Google Chat', `${this.apiBase}/${chatId}/messages${q}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await this._token()}` },
      body: { text: body, ...(threadId ? { thread: { name: threadId } } : {}) },
    });
    return String(r.name || '');
  }
}
