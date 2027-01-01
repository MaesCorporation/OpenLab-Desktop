// The small pictures of the sites found, for the trace. Asked to the sites themselves, never to a service that would see
// them all; kept on the disk; nothing at all in local-only mode.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { guardedRequest } from '../security/netguard.mjs';

/** A site without one may get one. */
const AGAIN = 7 * 24 * 3600 * 1000;
const HOST = /^(?=.{4,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,24}$/i;
/** By its first bytes: what a site says of its file is not trusted. SVG can hold a program: left out. */
export function pictureType(b) {
  if (b.length < 24) return '';
  if (b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.readUInt32BE(0) === 0x00000100) return 'image/x-icon';
  if (b.readUInt16BE(0) === 0xffd8) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '';
}

export class Favicons {
  constructor(dataDir, { request = guardedRequest } = {}) {
    this.dir = path.join(dataDir, 'favicons');
    this.request = request;
    this.asking = new Map();
  }

  /** @returns {Promise<{type:string, data:Buffer}|null>} */
  async get(host, { offline = false } = {}) {
    if (!HOST.test(host)) return null;
    const file = path.join(this.dir, crypto.createHash('sha256').update(host.toLowerCase()).digest('hex').slice(0, 32));
    const known = this._read(file);
    if (known.picture || offline || Date.now() - known.at < AGAIN) return known.picture;
    if (!this.asking.has(host)) this.asking.set(host, this._ask(host, file).finally(() => this.asking.delete(host)));
    return this.asking.get(host);
  }

  /** `at`: when it was kept, 0 when it never was. */
  _read(file) {
    let fd;
    try {
      fd = fs.openSync(file, 'r');
      const data = fs.readFileSync(fd);
      const type = pictureType(data);
      return { picture: type ? { type, data } : null, at: fs.fstatSync(fd).mtimeMs };
    } catch {
      return { picture: null, at: 0 };
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }

  /** What an address of this site gives, wherever it sends: each step is checked like the first one. */
  async _follow(url, maxBytes) {
    for (let hop = 0; hop < 4; hop++) {
      const r = await this.request(url, { timeoutMs: 4000, maxBytes, headers: { 'User-Agent': 'OpenLab', Accept: '*/*' } });
      const to = r.status >= 300 && r.status < 400 && r.headers?.get('location');
      if (!to) return { url, data: r.status === 200 ? await r.bytes() : null };
      url = new URL(to, url).href;
      if (!url.startsWith('https:')) return { url, data: null };
    }
    return { url, data: null };
  }

  async _ask(host, file) {
    let answered = false;
    const at = (url, maxBytes) =>
      this._follow(url, maxBytes).then(
        (r) => ((answered = true), r),
        () => null
      );
    const picture = (r) => (r?.data && pictureType(r.data) ? r.data : null);
    let data = picture(await at(`https://${host}/favicon.ico`, 200_000));
    if (!data) {
      // Said in its first page, when it is not at the usual place.
      const page = await at(`https://${host}/`, 300_000);
      for (const url of page?.data ? iconsOf(page.data.toString('utf-8'), page.url) : []) if ((data = picture(await at(url, 200_000)))) break;
    }
    // The network was off: that says nothing of the site, which is asked again next time.
    if (!data && !answered) return null;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, data || Buffer.alloc(0)); // empty: this site has none, it is left alone for a while
    return this._read(file).picture;
  }
}

/** The pictures that a page names as its icon, the small ones first, two at most. */
export function iconsOf(html, base) {
  const found = [];
  for (const [tag] of html.slice(0, 300_000).matchAll(/<link\s[^>]{1,1000}>/gi)) {
    const value = (name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find(Boolean) || '';
    if (!/(?:^|\s)(?:shortcut |apple-touch-)?icon(?:\s|$)/i.test(value('rel'))) continue;
    const href = value('href').replace(/&amp;/g, '&');
    if (!href || /\.svg(?:[?#]|$)/i.test(href) || /svg/i.test(value('type')) || !URL.canParse(href, base)) continue;
    const url = new URL(href, base).href;
    if (url.startsWith('https:')) found.push({ url, size: parseInt(value('sizes'), 10) || (/apple/i.test(value('rel')) ? 180 : 32) });
  }
  return [...new Set(found.sort((a, b) => a.size - b.size).map((f) => f.url))].slice(0, 2);
}
