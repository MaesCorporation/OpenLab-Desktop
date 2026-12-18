// WhatsApp, official Cloud API only: a dedicated business number, and a webhook that Meta must be able to reach.
//
// Checked on developers.facebook.com (2026-12): POST /<phone number id>/messages (Graph API v27.0), text ≤ 4096;
// free messages only within 24 hours of the user's last message, otherwise an approved template; at most three
// reply buttons, title ≤ 20, id ≤ 256, body ≤ 1024; media read with GET /<media id> then its url and the token;
// webhook verified with hub.verify_token, and signed with the app secret (X-Hub-Signature-256).
// Messages are charged beyond 1,000 a month since October 2026, and since January 2026 the terms of WhatsApp
// Business only allow general-purpose AI assistants of "AI Providers" where the law requires it.
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';
import { BaseChannel, httpError } from './base.mjs';
import { download, linkedText } from './discord.mjs';

const WINDOW_MS = 24 * 3600_000;
const digits = (s) => String(s || '').replace(/\D/g, '');

export class WhatsAppChannel extends BaseChannel {
  prefix = '/';
  maxText = 4000;

  constructor({ apiBase = 'https://graph.facebook.com/v27.0', fetchFile = download, ...deps }) {
    super(deps.agentId ? `whatsapp@${deps.agentId}` : 'whatsapp', 'WhatsApp', deps);
    Object.assign(this, { apiBase, fetchFile });
    this.seen = new Set();
  }

  configured() {
    return Boolean(this.store.getSecret(this.k('token')) && this.store.getSecret(this.k('appSecret')));
  }
  defaults() {
    // Consent given from WhatsApp is off until the user turns it on.
    return { ...super.defaults(), approve: false, phoneId: '', number: '', template: '', templateLang: 'fr', lastInAt: '' };
  }
  status() {
    const c = this.config();
    return { ...super.status(), botName: c.number, webhook: this.configured() ? { path: `/webhooks/${this.id}`, verifyToken: this.store.getSecret(this.k('verify')) } : undefined };
  }

  async setup({ token, appSecret, phoneId, template, templateLang }) {
    const value = String(token || '').trim();
    const secret = String(appSecret || '').trim();
    const id = digits(phoneId);
    if (!/^EAA[\w]{20,}$/.test(value)) throw httpError(400, tr('Ce n’est pas un jeton d’accès de Meta.', 'This is not a Meta access token.'));
    if (!/^[0-9a-f]{32}$/i.test(secret)) throw httpError(400, tr('La clé secrète de l’application fait 32 caractères.', 'The app secret is 32 characters long.'));
    if (!/^\d{8,20}$/.test(id)) throw httpError(400, tr('Identifiant du numéro invalide.', 'Invalid phone number ID.'));
    const me = await this._call('GET', `/${id}?fields=display_phone_number`, null, { token: value }).catch((err) => {
      throw httpError(400, err.permanent ? tr('Meta refuse ces informations.', 'Meta refuses this information.') : err.message);
    });
    this.store.setSecret(this.k('token'), value);
    this.store.setSecret(this.k('appSecret'), secret);
    if (!this.store.getSecret(this.k('verify'))) this.store.setSecret(this.k('verify'), crypto.randomBytes(18).toString('base64url'));
    this._save({ enabled: true, phoneId: id, number: String(me.display_phone_number || ''), template: String(template || '').trim().slice(0, 200), templateLang: String(templateLang || 'fr').trim().slice(0, 10) || 'fr', ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    for (const k of [this.k('token'), this.k('appSecret'), this.k('verify')]) this.store.setSecret(k, '');
    this.error = '';
    this.unlink();
    this._save({ enabled: false, phoneId: '', number: '', lastInAt: '' });
  }

  async _call(method, path, body, { token = this.store.getSecret(this.k('token')) } = {}) {
    this._assertOnline();
    const form = body instanceof FormData;
    let res;
    try {
      res = await fetch(`${this.apiBase}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(form ? 60_000 : 20_000),
      });
    } catch (err) {
      throw new Error(`WhatsApp : ${err.name === 'TimeoutError' ? tr('pas de réponse', 'no answer') : tr('injoignable', 'unreachable')}`);
    }
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    const err = new Error(`WhatsApp : ${String(json.error?.message || `HTTP ${res.status}`).slice(0, 200)}`);
    if (res.status === 429) err.retryAfterMs = 60_000;
    err.permanent = [400, 401, 403, 404].includes(res.status);
    throw err;
  }

  // --- Webhook: the only door open to the outside, closed unless the user set it up ---

  /**
   * @param {{method:string, query:URLSearchParams, raw:Buffer, signature:string}} p
   * @returns {{status:number, body:string}}
   */
  webhook({ method, query, raw, signature }) {
    if (!this.config().enabled || !this.configured()) return { status: 404, body: '' };
    if (method === 'GET') {
      const ok = query.get('hub.mode') === 'subscribe' && same(query.get('hub.verify_token'), this.store.getSecret(this.k('verify')));
      return ok ? { status: 200, body: String(query.get('hub.challenge') || '').slice(0, 200) } : { status: 403, body: '' };
    }
    const expected = `sha256=${crypto.createHmac('sha256', this.store.getSecret(this.k('appSecret'))).update(raw).digest('hex')}`;
    if (!same(signature, expected)) return { status: 403, body: '' };
    let json;
    try {
      json = JSON.parse(raw.toString('utf-8'));
    } catch {
      return { status: 400, body: '' };
    }
    // Answered at once: Meta sends again what takes too long.
    for (const v of (json.entry || []).flatMap((e) => e.changes || []).filter((c) => c.field === 'messages').map((c) => c.value || {})) {
      if (v.metadata?.phone_number_id !== this.config().phoneId) continue;
      for (const m of v.messages || []) this._message(m, v.contacts?.find((x) => x.wa_id === m.from)?.profile?.name || '').catch((err) => console.error('[OpenLab]', err.message));
    }
    return { status: 200, body: '' };
  }

  async _message(m, name) {
    if (this.seen.has(m.id)) return;
    this.seen.add(m.id);
    if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value);
    // Groups are not used: only the private conversation with the owner.
    if (!this.isOwner(m.from)) {
      if (m.type !== 'text' || !this.tryLink({ userId: m.from, chatId: m.from, name, text: m.text?.body })) return this.ignore();
      this._save({ lastInAt: new Date().toISOString() });
      await this.deliver(this.ownerTarget(), { text: linkedText(this.prefix) });
      return;
    }
    this._save({ lastInAt: new Date().toISOString() });
    if (m.type === 'interactive' && m.interactive?.type === 'button_reply') {
      const answer = await this.gateway.press({ channel: this.id, chatId: this.config().ownerChat, data: m.interactive.button_reply.id });
      await this.deliver(this.ownerTarget(), { text: answer });
      return;
    }
    const media = ['image', 'document', 'audio', 'video'].includes(m.type) ? m[m.type] : null;
    await this.gateway.receive({
      channel: this.id,
      kind: 'private',
      chatId: m.from,
      userId: m.from,
      userName: name,
      text: m.text?.body || media?.caption || '',
      files: media
        ? [
            {
              name: media.filename || `${m.type}.${String(media.mime_type || '').split(/[/;]/)[1] || 'bin'}`,
              mime: String(media.mime_type || '').split(';')[0],
              size: 0,
              read: async () => this.fetchFile((await this._call('GET', `/${digits(media.id)}`)).url, { Authorization: `Bearer ${this.store.getSecret(this.k('token'))}` }),
            },
          ]
        : [],
    });
  }

  // --- Sending ---

  async deliver({ chatId }, { text = '', buttons = [], sources = [], file }) {
    text = `${text}${this.sourcesOf(sources)}`.trimStart();
    const c = this.config();
    const send = (body) => this._call('POST', `/${c.phoneId}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to: chatId, ...body }).then((r) => r.messages?.[0]?.id || '');
    if (Date.now() - Date.parse(c.lastInAt || 0) > WINDOW_MS) {
      // Past 24 hours, only an approved template may start the conversation again.
      if (!c.template) throw Object.assign(new Error(tr('WhatsApp : plus de 24 h sans message de votre part, et aucun modèle de message approuvé.', 'WhatsApp: more than 24 h without a message from you, and no approved template.')), { permanent: true });
      const line = (text || file?.name || '').replace(/\s+/g, ' ').slice(0, 500);
      return send({ type: 'template', template: { name: c.template, language: { code: c.templateLang }, components: [{ type: 'body', parameters: [{ type: 'text', text: line }] }] } });
    }
    if (file) {
      const form = new FormData();
      form.set('messaging_product', 'whatsapp');
      // Meta only takes a few types: what is text goes as text.
      const mime = /^(application\/pdf|image\/(jpeg|png))$/.test(file.mime) ? file.mime : 'text/plain';
      form.set('type', mime);
      form.set('file', new Blob([file.data], { type: mime }), mime === 'text/plain' && !file.name.endsWith('.txt') ? `${file.name}.txt` : file.name);
      const { id } = await this._call('POST', `/${c.phoneId}/media`, form);
      return send({ type: 'document', document: { id, filename: file.name } });
    }
    const few = buttons.slice(0, 3);
    if (!few.length) return send({ type: 'text', text: { preview_url: false, body: text.slice(0, 4096) } });
    // The body of a message with buttons is short: the whole text goes before it.
    if (text.length > 1024) await send({ type: 'text', text: { preview_url: false, body: text.slice(0, 4096) } });
    return send({ type: 'interactive', interactive: { type: 'button', body: { text: text.length > 1024 ? tr('Votre réponse ?', 'Your answer?') : text }, action: { buttons: few.map((b) => ({ type: 'reply', reply: { id: b.data, title: b.text.slice(0, 20) } })) } } });
  }
}

function same(a, b) {
  const [x, y] = [Buffer.from(String(a || '')), Buffer.from(String(b || ''))];
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}
