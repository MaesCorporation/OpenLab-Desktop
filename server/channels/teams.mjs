// Microsoft Teams, through a bot of the Azure Bot Service: its application ID and secret (and its tenant for a
// single-tenant bot), and a messaging endpoint that Microsoft must reach: the address of this computer or server,
// with /webhooks/teams. Each message carries a token signed by Microsoft; anything else is refused.
//
// Checked on learn.microsoft.com (Bot Connector API, 2026-12): incoming tokens issued by https://api.botframework.com,
// audience = app ID, keys at login.botframework.com/v1/.well-known/openidconfiguration, `serviceurl` claim equal to the
// activity's serviceUrl; outgoing: client credentials token (scope https://api.botframework.com/.default), then
// POST {serviceUrl}/v3/conversations/{id}/activities.
import { tr } from '../i18n.mjs';
import { httpError } from './base.mjs';
import { linkedText } from './discord.mjs';
import { KeySet, verifyJwt } from './jwt.mjs';
import { callJson, fileText, Seen, TextChannel } from './poll.mjs';

const SERVICE_HOSTS = /(^|\.)(botframework\.com|trafficmanager\.net|teams\.microsoft\.com|botframework\.azure\.us|teams\.microsoft\.us)$/;

export class TeamsChannel extends TextChannel {
  prefix = '/';
  maxText = 20_000;

  constructor({
    openIdUrl = 'https://login.botframework.com/v1/.well-known/openidconfiguration',
    loginBase = 'https://login.microsoftonline.com',
    serviceHosts = SERVICE_HOSTS,
    allowHttp = false,
    ...deps
  }) {
    super(deps.agentId ? `teams@${deps.agentId}` : 'teams', 'Microsoft Teams', deps);
    Object.assign(this, { loginBase, serviceHosts, allowHttp });
    this.keys = new KeySet(async () => callJson('Teams', (await callJson('Teams', openIdUrl)).jwks_uri));
    this.seen = new Seen();
    this.token = { value: '', until: 0 };
  }

  configured() {
    return Boolean(this.config().appId && this.store.getSecret(this.k('secret')));
  }
  defaults() {
    return { ...super.defaults(), approve: false, appId: '', tenant: '', botName: '', services: {} };
  }
  status() {
    const c = this.config();
    return { ...super.status(), botName: c.botName, webhook: this.configured() ? { path: `/webhooks/${this.id}` } : undefined };
  }
  start() {}
  stop() {}

  async setup({ appId, secret, tenant }) {
    const id = String(appId || '')
      .trim()
      .toLowerCase();
    const pass = String(secret || '').trim();
    const t = String(tenant || '')
      .trim()
      .toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id))
      throw httpError(
        400,
        tr(
          'L’ID d’application Microsoft a la forme 00000000-0000-0000-0000-000000000000.',
          'The Microsoft app ID looks like 00000000-0000-0000-0000-000000000000.'
        )
      );
    if (pass.length < 10) throw httpError(400, tr('Secret client manquant.', 'Client secret missing.'));
    if (t && !/^([0-9a-f-]{36}|[a-z0-9.-]+\.[a-z]{2,})$/.test(t)) throw httpError(400, tr('ID de locataire invalide.', 'Invalid tenant ID.'));
    await this._token({ appId: id, secret: pass, tenant: t }).catch((err) => {
      throw httpError(400, err.permanent ? tr('Microsoft refuse cet ID et ce secret.', 'Microsoft refuses this ID and secret.') : err.message);
    });
    this.store.setSecret(this.k('secret'), pass);
    this._save({ enabled: true, appId: id, tenant: t, botName: '', services: {}, ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    this.store.setSecret(this.k('secret'), '');
    this.token = { value: '', until: 0 };
    this.error = '';
    this.unlink();
    this._save({ enabled: false, appId: '', tenant: '', services: {} });
  }

  /** An access token for sending; `given` checks a new ID and secret without keeping anything. */
  async _token(given) {
    this._assertOnline();
    if (!given && Date.now() < this.token.until) return this.token.value;
    const c = given || { appId: this.config().appId, secret: this.store.getSecret(this.k('secret')), tenant: this.config().tenant };
    const r = await callJson('Teams', `${this.loginBase}/${c.tenant || 'botframework.com'}/oauth2/v2.0/token`, {
      method: 'POST',
      form: { grant_type: 'client_credentials', client_id: c.appId, client_secret: c.secret, scope: 'https://api.botframework.com/.default' },
    });
    if (!given) this.token = { value: r.access_token, until: Date.now() + (Number(r.expires_in) || 3600) * 1000 - 120_000 };
    return r.access_token;
  }

  /** @returns {Promise<{status:number, body:string}>} */
  async webhook({ method, raw, authorization }) {
    const c = this.config();
    if (method !== 'POST' || !c.enabled || !this.configured()) return { status: 404, body: '' };
    let activity;
    try {
      activity = JSON.parse(raw.toString('utf-8'));
      const claims = await verifyJwt(String(authorization || '').replace(/^Bearer\s+/i, ''), {
        keys: this.keys,
        issuer: 'https://api.botframework.com',
        audience: c.appId,
      });
      if (String(claims.serviceurl || claims.serviceUrl || '').replace(/\/$/, '') !== String(activity.serviceUrl || '').replace(/\/$/, ''))
        throw new Error('serviceUrl');
    } catch {
      return { status: 403, body: '' };
    }
    this._activity(activity).catch((err) => console.error('[OpenLab]', err.message));
    return { status: 200, body: '' };
  }

  async _activity(a) {
    if (a.type !== 'message' || !a.conversation?.id || !this.seen.add(a.id)) return;
    let service;
    try {
      service = new URL(a.serviceUrl);
    } catch {
      return;
    }
    if ((service.protocol !== 'https:' && !this.allowHttp) || !this.serviceHosts.test(service.hostname)) return;
    const c = this.config();
    const chatId = String(a.conversation.id);
    const services = { ...c.services, [chatId]: service.href.replace(/\/$/, '') };
    const keys = Object.keys(services);
    if (keys.length > 200) delete services[keys[0]];
    this._save({ services, botName: c.botName || String(a.recipient?.name || '') });
    const from = String(a.from?.aadObjectId || a.from?.id || '');
    const text = String(a.text || '')
      .replace(/<at>[^<]*<\/at>/g, '')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (a.conversation.conversationType === 'personal') {
      if (!this.isOwner(from)) {
        if (this.tryLink({ userId: from, chatId, name: a.from?.name || from, text })) return this.deliver({ chatId }, { text: linkedText(this.prefix) });
        return this.ignore();
      }
      return this.fromOwner({ chatId, userId: from, userName: '', text, files: [] });
    }
    const mentioned = (a.entities || []).some((e) => e.type === 'mention' && e.mentioned?.id === a.recipient?.id);
    return this.gateway.receive({
      channel: this.id,
      kind: 'group',
      chatId,
      threadId: '',
      title: a.conversation.name || 'Teams',
      userId: from,
      userName: a.from?.name || '',
      text,
      mentioned,
      files: [],
    });
  }

  async deliver({ chatId }, { text = '', buttons = [], sources = [], file }) {
    const base = this.config().services?.[chatId];
    if (!base)
      throw Object.assign(new Error(tr('Teams : écrivez d’abord au bot depuis Teams.', 'Teams: write to the bot from Teams first.')), { permanent: true });
    const body = this.withChoices(chatId, `${text}${this.sourcesOf(sources)}${fileText(file)}`.trim(), buttons).slice(0, this.maxText);
    const r = await callJson('Teams', `${base}/v3/conversations/${encodeURIComponent(chatId)}/activities`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await this._token()}` },
      body: { type: 'message', text: body, textFormat: 'plain' },
    });
    return String(r.id || '');
  }
}
