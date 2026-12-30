// The small pictures of the sites found, for the trace. Asked to the sites themselves, never to a service that would see
// them all; kept on the disk; nothing at all in local-only mode.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { guardedRequest } from '../security/netguard.mjs';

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
    if (fs.existsSync(file)) return this._read(file);
    if (offline) return null;
    if (!this.asking.has(host)) this.asking.set(host, this._ask(host, file).finally(() => this.asking.delete(host)));
    return this.asking.get(host);
  }

  _read(file) {
    const data = fs.readFileSync(file);
    const type = pictureType(data);
    return type ? { type, data } : null;
  }

  async _ask(host, file) {
    const got = await this.request(`https://${host}/favicon.ico`, { timeoutMs: 4000, maxBytes: 200_000 })
      .then(async (r) => (r.status === 200 ? await r.bytes() : null))
      .catch(() => null);
    const data = got && pictureType(got) ? got : Buffer.alloc(0);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, data); // empty: this site has none, it is not asked again
    return this._read(file);
  }
}
