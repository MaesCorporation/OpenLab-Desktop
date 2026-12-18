// E-mail: a mailbox for the agent (IMAP to read, SMTP to answer), with the address and password of that mailbox,
// kept in the encrypted store. Only the owner's messages are read, and only when the receiving server says the
// sender is genuine (Authentication-Results: dkim, spf or dmarc = pass): an address is easy to forge. Others are
// left untouched, unread. No port is opened: OpenLab asks the mailbox every minute.
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';
import { httpError } from './base.mjs';
import { linkedText } from './discord.mjs';
import { fileText, plainText, PollingChannel } from './poll.mjs';

// --- A socket read line by line, and by counted bytes (IMAP literals) ---

class Wire {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.waiting = null;
    this.failed = null;
    socket.on('data', (d) => ((this.buf = Buffer.concat([this.buf, d])), this._wake()));
    const end = (err) => ((this.failed = err || new Error(tr('connexion fermée', 'connection closed'))), this._wake());
    socket.on('error', end);
    socket.on('close', () => end());
  }
  _wake() {
    const w = this.waiting;
    this.waiting = null;
    w?.();
  }
  async _need(test) {
    for (;;) {
      const out = test();
      if (out !== undefined) return out;
      if (this.failed) throw this.failed;
      await new Promise((resolve) => (this.waiting = resolve));
    }
  }
  line() {
    return this._need(() => {
      const i = this.buf.indexOf('\r\n');
      if (i < 0) return undefined;
      const l = this.buf.subarray(0, i).toString('utf-8');
      this.buf = this.buf.subarray(i + 2);
      return l;
    });
  }
  bytes(n) {
    return this._need(() => {
      if (this.buf.length < n) return undefined;
      const b = this.buf.subarray(0, n);
      this.buf = this.buf.subarray(n);
      return b;
    });
  }
  write(s) {
    this.socket.write(s);
  }
  close() {
    this.socket.destroy();
  }
}

/** Opens a connection: TLS at once (993, 465), or plain then STARTTLS (587). Tests give their own. */
export function connectTls({ host, port, timeoutMs = 20_000 }) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host, port, servername: host, timeout: timeoutMs }, () => resolve(s));
    s.once('error', reject);
    s.once('timeout', () => s.destroy(new Error(tr('pas de réponse', 'no answer'))));
  });
}
export function connectPlain({ host, port, timeoutMs = 20_000 }) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port, timeout: timeoutMs }, () => resolve(s));
    s.once('error', reject);
    s.once('timeout', () => s.destroy(new Error(tr('pas de réponse', 'no answer'))));
  });
}
const upgrade = (socket, host) =>
  new Promise((resolve, reject) => {
    const s = tls.connect({ socket, servername: host }, () => resolve(s));
    s.once('error', reject);
  });

// --- IMAP, the few commands needed ---

const quote = (s) => `"${String(s).replace(/[\\"]/g, (c) => `\\${c}`)}"`;

export class Imap {
  constructor(wire) {
    this.wire = wire;
    this.n = 0;
  }
  static async open({ host, port, user, password, connect }) {
    const imap = new Imap(new Wire(await connect({ host, port })));
    const hello = await imap.wire.line();
    if (!/^\* (OK|PREAUTH)/i.test(hello)) throw new Error(`IMAP : ${hello.slice(0, 120)}`);
    await imap.run(`LOGIN ${quote(user)} ${quote(password)}`).catch(() => {
      throw Object.assign(new Error(tr('IMAP : identifiant ou mot de passe refusé', 'IMAP: login or password refused')), { permanent: true });
    });
    return imap;
  }
  /** Runs one command; untagged lines and their literals come back in order. */
  async run(command) {
    const tag = `A${++this.n}`;
    this.wire.write(`${tag} ${command}\r\n`);
    const lines = [];
    for (;;) {
      let l = await this.wire.line();
      if (l.startsWith(`${tag} `)) {
        if (!/^\S+ OK/i.test(l)) throw new Error(`IMAP : ${l.slice(tag.length + 1, 200)}`);
        return lines;
      }
      const literals = [];
      for (let m = /\{(\d+)\}$/.exec(l); m; m = /\{(\d+)\}$/.exec(l)) {
        literals.push(await this.wire.bytes(Number(m[1])));
        l = `${l} ${await this.wire.line()}`;
      }
      lines.push({ line: l, literals });
    }
  }
  close() {
    this.wire.write(`A${++this.n} LOGOUT\r\n`);
    setTimeout(() => this.wire.close(), 200).unref?.();
  }
}

// --- SMTP ---

export async function sendMail({ host, port, user, password, from, to, subject, text, inReplyTo = '', connect, connectStartTls = connectPlain }) {
  const startTls = Number(port) === 587;
  let wire = new Wire(startTls ? await connectStartTls({ host, port }) : await connect({ host, port }));
  const reply = async (want) => {
    let l = await wire.line();
    const all = [l];
    while (/^\d{3}-/.test(l)) all.push((l = await wire.line()));
    if (!String(l).startsWith(want)) throw Object.assign(new Error(`SMTP : ${l.slice(0, 160)}`), { permanent: String(l).startsWith('5') });
    return all;
  };
  const say = async (cmd, want) => (wire.write(`${cmd}\r\n`), reply(want));
  try {
    await reply('220');
    await say('EHLO openlab.local', '250');
    if (startTls) {
      await say('STARTTLS', '220');
      wire = new Wire(await upgrade(wire.socket, host));
      await say('EHLO openlab.local', '250');
    }
    await say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`, '235').catch(() => {
      throw Object.assign(new Error(tr('SMTP : identifiant ou mot de passe refusé', 'SMTP: login or password refused')), { permanent: true });
    });
    if (!to) return '';
    await say(`MAIL FROM:<${from}>`, '250');
    await say(`RCPT TO:<${to}>`, '250');
    await say('DATA', '354');
    const id = `<${crypto.randomUUID()}@openlab.local>`;
    const enc = (s) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
    const body = Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n');
    const head = [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: ${enc(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: ${id}`,
      ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`] : []),
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      'Auto-Submitted: auto-replied',
    ];
    wire.write(`${head.join('\r\n')}\r\n\r\n${body}\r\n.\r\n`);
    await reply('250');
    return id;
  } finally {
    wire.write('QUIT\r\n');
    setTimeout(() => wire.close(), 200).unref?.();
  }
}

// --- Reading a message ---

const decodeWords = (s) =>
  String(s || '').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_m, cs, how, data) => {
    const bytes =
      how.toLowerCase() === 'b'
        ? Buffer.from(data, 'base64')
        : Buffer.from(
            data.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16))),
            'latin1'
          );
    return decodeText(bytes, cs);
  });
function decodeText(bytes, charset = 'utf-8') {
  try {
    return new TextDecoder(String(charset || 'utf-8').toLowerCase()).decode(bytes);
  } catch {
    return bytes.toString('utf-8');
  }
}
function split(raw) {
  const i = raw.indexOf('\r\n\r\n') >= 0 ? raw.indexOf('\r\n\r\n') : raw.indexOf('\n\n');
  const headText = (i < 0 ? raw : raw.slice(0, i)).replace(/\r?\n[ \t]+/g, ' ');
  const headers = {};
  for (const l of headText.split(/\r?\n/)) {
    const m = /^([\w-]+):\s*(.*)$/.exec(l);
    if (m) headers[m[1].toLowerCase()] = headers[m[1].toLowerCase()] ? `${headers[m[1].toLowerCase()]}\n${m[2]}` : m[2];
  }
  return { headers, body: i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, '') };
}
const param = (h, name) => new RegExp(`${name}="?([^";]+)"?`, 'i').exec(h || '')?.[1] || '';
function textOf(raw) {
  const { headers, body } = split(raw);
  const type = headers['content-type'] || 'text/plain';
  if (/^multipart\//i.test(type)) {
    const parts = body.split(`--${param(type, 'boundary')}`).slice(1, -1);
    const texts = parts.map((p) => ({ type: split(p.replace(/^\r?\n/, '')).headers['content-type'] || 'text/plain', p }));
    const pick = texts.find((t) => /^text\/plain/i.test(t.type)) || texts.find((t) => /^(text\/html|multipart)/i.test(t.type));
    return pick ? textOf(pick.p.replace(/^\r?\n/, '')) : '';
  }
  const how = (headers['content-transfer-encoding'] || '').toLowerCase();
  const bytes =
    how === 'base64'
      ? Buffer.from(body.replace(/\s+/g, ''), 'base64')
      : how === 'quoted-printable'
        ? Buffer.from(
            body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16))),
            'latin1'
          )
        : Buffer.from(body, 'latin1');
  let text = decodeText(bytes, param(type, 'charset') || 'utf-8');
  if (/^text\/html/i.test(type))
    // Read as plain text, never shown as a page; &amp; last, so that "&amp;lt;" stays "&lt;".
    text = plainText(text.replace(/<(br|\/p|\/div)[^>]*>/gi, '\n'))
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '‹')
      .replace(/&gt;/g, '›')
      .replace(/&amp;/g, '&');
  return text;
}
/** Sender, subject, text without the quoted earlier messages, and whether the receiving server vouches for the sender. */
export function readMail(raw) {
  const { headers } = split(raw);
  const from = /<([^>]+)>/.exec(headers.from || '')?.[1] || String(headers.from || '').trim();
  const name = decodeWords(plainText(headers.from))
    .replace(/"/g, '')
    .trim();
  const lines = textOf(raw).replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l) => /^>|^(On|Le) .+(wrote|a écrit)\s*:?\s*$|^-{2,}\s*(Original|Message d’origine|Message d'origine)/i.test(l.trim()));
  const domain = from.split('@')[1]?.toLowerCase() || '';
  const auth = String(headers['authentication-results'] || '').toLowerCase();
  const genuine = Boolean(domain) && /(dkim|spf|dmarc)=pass/.test(auth) && auth.includes(domain);
  return {
    from: from.toLowerCase(),
    name,
    subject: decodeWords(headers.subject || ''),
    messageId: String(headers['message-id'] || '').trim(),
    text: (cut >= 0 ? lines.slice(0, cut) : lines).join('\n').trim(),
    genuine,
    auto: /auto-(replied|generated)/i.test(headers['auto-submitted'] || ''),
  };
}

// --- The channel ---

export class MailChannel extends PollingChannel {
  prefix = '/';
  maxText = 20_000;

  constructor({ retryMs = 60_000, pollMs = 60_000, connect = connectTls, connectStartTls, ...deps }) {
    super(deps.agentId ? `email@${deps.agentId}` : 'email', 'E-mail', deps);
    Object.assign(this, { retryMs, pollMs, connect, connectStartTls });
    this.threads = new Map();
  }

  configured() {
    const c = this.config();
    return Boolean(c.address && c.imapHost && c.smtpHost && this.store.getSecret(this.k('password')));
  }
  defaults() {
    return { ...super.defaults(), approve: false, address: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 465, lastUid: 0 };
  }
  status() {
    return { ...super.status(), botName: this.config().address };
  }

  _account(c = this.config(), password = this.store.getSecret(this.k('password'))) {
    return { user: c.address, password, connect: this.connect, connectStartTls: this.connectStartTls };
  }

  async setup({ address, password, imapHost, imapPort, smtpHost, smtpPort }) {
    const a = String(address || '')
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) throw httpError(400, tr('Adresse e-mail invalide.', 'Invalid e-mail address.'));
    const host = (h) =>
      String(h || '')
        .trim()
        .toLowerCase();
    const c = { address: a, imapHost: host(imapHost), imapPort: Number(imapPort) || 993, smtpHost: host(smtpHost), smtpPort: Number(smtpPort) || 465 };
    if (!/^[a-z0-9.-]+$/.test(c.imapHost) || !/^[a-z0-9.-]+$/.test(c.smtpHost))
      throw httpError(
        400,
        tr(
          'Serveurs IMAP et SMTP requis, par exemple imap.exemple.fr et smtp.exemple.fr.',
          'IMAP and SMTP servers required, for example imap.example.com and smtp.example.com.'
        )
      );
    if (c.imapPort !== 993 || ![465, 587].includes(c.smtpPort))
      throw httpError(400, tr('Ports chiffrés seulement : IMAP 993, SMTP 465 ou 587.', 'Encrypted ports only: IMAP 993, SMTP 465 or 587.'));
    const pass = String(password || '');
    if (!pass)
      throw httpError(
        400,
        tr('Mot de passe de la boîte requis (un mot de passe d’application de préférence).', 'Mailbox password required (an app password preferably).')
      );
    this._assertOnline();
    const refused = (err) => {
      throw httpError(400, err.message);
    };
    const imap = await Imap.open({ host: c.imapHost, port: c.imapPort, ...this._account(c, pass) }).catch(refused);
    let lastUid = 0;
    try {
      const sel = await imap.run('SELECT INBOX');
      lastUid = Math.max(0, Number(/UIDNEXT (\d+)/i.exec(sel.map((x) => x.line).join('\n'))?.[1] || 1) - 1);
    } finally {
      imap.close();
    }
    await sendMail({ host: c.smtpHost, port: c.smtpPort, ...this._account(c, pass) }).catch(refused);
    this.stop();
    this.store.setSecret(this.k('password'), pass);
    this._save({ enabled: true, ...c, lastUid, ownerId: '', ownerChat: '', ownerName: '' });
    this.newCode();
  }
  forget() {
    this.stop();
    this.store.setSecret(this.k('password'), '');
    this.error = '';
    this.unlink();
    this._save({ enabled: false, address: '', imapHost: '', smtpHost: '', lastUid: 0 });
  }

  async poll(signal) {
    this._assertOnline();
    const c = this.config();
    const imap = await Imap.open({ host: c.imapHost, port: c.imapPort, ...this._account() });
    try {
      await imap.run('SELECT INBOX');
      const found = (await imap.run(`UID SEARCH UID ${c.lastUid + 1}:*`)).flatMap((x) =>
        /^\* SEARCH/i.test(x.line) ? x.line.split(/\s+/).slice(2).map(Number) : []
      );
      const uids = found
        .filter((u) => u > c.lastUid)
        .sort((a, b) => a - b)
        .slice(0, 10);
      for (const uid of uids) {
        const got = await imap.run(`UID FETCH ${uid} (BODY.PEEK[])`);
        const raw = got.flatMap((x) => x.literals)[0];
        this._save({ lastUid: uid });
        if (!raw || raw.length > 2 * 1024 * 1024) continue;
        const m = readMail(raw.toString('latin1'));
        if (await this._mail(m)) await imap.run(`UID STORE ${uid} +FLAGS (\\Seen)`);
      }
    } finally {
      imap.close();
    }
    await this.wait(this.pollMs, signal);
  }

  /** @returns {Promise<boolean>} true when the message was for OpenLab (it is then marked as read) */
  async _mail(m) {
    if (!m.from || m.from === this.config().address || m.auto) return false;
    if (!m.genuine) {
      if (this.isOwner(m.from) || this.linkCode.open) this.ignore();
      return false;
    }
    this.threads.set(m.from, { subject: m.subject, messageId: m.messageId });
    if (!this.isOwner(m.from)) {
      const code = [m.subject, m.text.split('\n')[0]].find((t) => /^\W*[A-Za-z0-9]{4}[- ]?[A-Za-z0-9]{4}\W*$/.test(String(t || '').trim()));
      if (code && this.tryLink({ userId: m.from, chatId: m.from, name: m.name || m.from, text: code.trim().replace(/^\W+|\W+$/g, '') })) {
        await this.deliver({ chatId: m.from }, { text: linkedText(this.prefix) });
        return true;
      }
      this.ignore();
      return false;
    }
    await this.fromOwner({ chatId: m.from, userId: m.from, userName: '', text: m.text.slice(0, 20_000), files: [] });
    return true;
  }

  async deliver({ chatId }, { text = '', buttons = [], sources = [], file }) {
    const c = this.config();
    const t = this.threads.get(chatId);
    const subject = t?.subject ? (/^re\s*:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`) : `OpenLab — ${this.agentId ? 'agent' : this.label}`;
    return sendMail({
      host: c.smtpHost,
      port: c.smtpPort,
      ...this._account(),
      from: c.address,
      to: chatId,
      subject,
      text: this.withChoices(chatId, `${text}${this.sourcesOf(sources)}${fileText(file)}`.trim(), buttons),
      inReplyTo: t?.messageId || '',
    });
  }
}
