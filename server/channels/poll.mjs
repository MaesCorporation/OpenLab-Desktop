// What the channels without buttons, or that ask for news themselves, have in common.
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';
import { isLocalOnly } from '../proactive/policy.mjs';
import { BaseChannel } from './base.mjs';

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

/**
 * A channel that has no buttons: they are written as numbered choices, and the number sent back presses one.
 * Only the owner's last choices count, for ten minutes.
 */
export class TextChannel extends BaseChannel {
  /** @type {Map<string, {buttons:{text:string,data:string}[], at:number}>} */
  choices = new Map();

  /** The text, with the buttons as numbered choices. */
  withChoices(chatId, text, buttons = []) {
    if (!buttons.length) return text;
    this.choices.set(String(chatId), { buttons: buttons.slice(0, 9), at: Date.now() });
    const lines = buttons.slice(0, 9).map((b, i) => `${i + 1}. ${b.text}`);
    return `${text}\n\n${tr('Répondez par un numéro :', 'Answer with a number:')}\n${lines.join('\n')}`;
  }
  /** A number that answers the last choices of this chat: the button it stands for. */
  choice(chatId, text) {
    const n = /^\s*([1-9])\s*$/.exec(String(text || ''));
    const open = this.choices.get(String(chatId));
    if (!n || !open || Date.now() - open.at > 10 * 60_000) return null;
    const b = open.buttons[Number(n[1]) - 1];
    if (b) this.choices.delete(String(chatId));
    return b || null;
  }
  /** The owner's message, in private: a choice, or for the agent. */
  async fromOwner(m) {
    const b = this.choice(m.chatId, m.text);
    if (b)
      return this.deliver(
        { chatId: m.chatId, threadId: m.threadId || '' },
        { text: await this.gateway.press({ channel: this.id, chatId: m.chatId, data: b.data }) }
      );
    return this.gateway.receive({ channel: this.id, kind: 'private', ...m });
  }
}

/** A channel that asks its service for news in a loop: no port is opened on this computer. */
export class PollingChannel extends TextChannel {
  retryMs = 5000;

  start() {
    const c = this.config();
    if (!(c.enabled && this.configured() && (c.ownerId || this.linkCode.open) && !isLocalOnly(this.store)) || this.loop) return;
    const ctrl = (this.ctrl = new AbortController());
    this.loop = (async () => {
      while (!ctrl.signal.aborted) {
        try {
          await this.poll(ctrl.signal);
          if (this.error) {
            this.error = '';
            this.onChange();
          }
        } catch (err) {
          if (ctrl.signal.aborted) break;
          this.error = String(err.message || err).slice(0, 200);
          this.onChange();
          await sleep(this.retryMs, ctrl.signal);
        }
      }
    })().finally(() => (this.loop = null));
  }
  stop() {
    this.ctrl?.abort();
    this.ctrl = null;
  }
  /** One round of asking for news; resolves when it is time to ask again. */
  async poll(_signal) {}
  wait(ms, signal) {
    return sleep(ms, signal);
  }
}

/** JSON over HTTP, with a short message for the user when it fails; `permanent` when trying again is useless. */
export async function callJson(label, url, { method = 'GET', headers = {}, body, form, timeoutMs = 20_000, signal } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : form ? { body: new URLSearchParams(form).toString() } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new Error(`${label} : ${err.name === 'TimeoutError' ? tr('pas de réponse', 'no answer') : tr('injoignable', 'unreachable')}`);
  }
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  if (res.ok) return json;
  const why = json.error?.message || json.error_description || json.error || json.message || `HTTP ${res.status}`;
  const err = new Error(`${label} : ${String(typeof why === 'string' ? why : JSON.stringify(why)).slice(0, 200)}`);
  if (res.status === 429) err.retryAfterMs = (Number(res.headers.get('retry-after')) || 30) * 1000;
  err.permanent = [400, 401, 403, 404].includes(res.status);
  throw err;
}

/** A remembered list of what was already seen, so that a message sent again is handled once. */
export class Seen {
  ids = new Set();
  add(id) {
    if (!id || this.ids.has(id)) return false;
    this.ids.add(id);
    if (this.ids.size > 1000) this.ids.delete(this.ids.values().next().value);
    return true;
  }
}

export const same = (a, b) => {
  const [x, y] = [Buffer.from(String(a || '')), Buffer.from(String(b || ''))];
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Markup taken out of a text that is read as plain text: tags, then any angle bracket left. */
export const plainText = (s) => {
  // A scan, not a pattern: what is between angle brackets goes, nested or not, and no bracket is left.
  let out = '';
  let depth = 0;
  for (const ch of String(s || '')) {
    if (ch === '<') depth++;
    else if (ch === '>') depth = Math.max(0, depth - 1);
    else if (!depth) out += ch;
  }
  return out;
};

/** A file, on a channel that only carries text: its text when it is text, else its name only. */
export const fileText = (file) => {
  if (!file) return '';
  if (/^(?:text\/|.*(?:json|xml|markdown|csv))/.test(String(file.mime || '')))
    return `\n\n${file.name}\n${Buffer.from(file.data || '')
      .toString('utf-8')
      .slice(0, 6000)}`;
  return `\n\n${tr(`(Fichier « ${file.name} » : à ouvrir dans OpenLab, ce canal ne transporte que du texte.)`, `(File “${file.name}”: open it in OpenLab, this channel only carries text.)`)}`;
};
