// Files joined to a chat, kept as they are so that they can be opened again, and given to the programs of the
// sandbox. The model reads what the window prepared from them (server/ai/attachments.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tr } from '../i18n.mjs';

export const MAX_ORIGINAL_BYTES = 500 * 1024 * 1024;
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MONTH = 30 * 24 * 3600_000;
const httpError = (status, message) => Object.assign(new Error(message), { status });

export class Originals {
  constructor(dataDir, { maxBytes = MAX_ORIGINAL_BYTES } = {}) {
    this.dir = path.join(dataDir, 'attachments');
    this.maxBytes = maxBytes;
  }

  /** The id names the file: anything but a UUID is refused. */
  _path(id) {
    if (!ID.test(String(id))) throw httpError(400, tr('Identifiant de fichier invalide.', 'Invalid file identifier.'));
    return path.join(this.dir, id);
  }

  has(id) {
    return ID.test(String(id)) && fs.existsSync(path.join(this.dir, id));
  }

  /** Writes the body of a request. A file that exists is never replaced, a partial one never stays. */
  async save(id, req) {
    const dest = this._path(id);
    const tooBig = () => httpError(413, tr('Fichier trop lourd pour être gardé (500 Mo au maximum).', 'File too large to be kept (500 MB at most).'));
    // Sent again with a retried message: the one that is there stays.
    if (this.has(id)) return void req.resume();
    if (Number(req.headers['content-length']) > this.maxBytes) throw tooBig();
    fs.mkdirSync(this.dir, { recursive: true });
    const part = `${dest}.${process.hrtime.bigint()}.part`;
    let size = 0;
    const limit = new Transform({
      transform: (chunk, _enc, done) => {
        size += chunk.length;
        done(size > this.maxBytes ? tooBig() : null, chunk);
      },
    });
    try {
      await pipeline(req, limit, fs.createWriteStream(part, { flags: 'wx' }));
      if (!size) throw httpError(400, tr('Fichier vide.', 'Empty file.'));
      fs.renameSync(part, dest);
    } catch (err) {
      fs.rmSync(part, { force: true });
      throw err;
    }
  }

  async send(id, res) {
    const file = this._path(id);
    if (!this.has(id)) throw httpError(404, tr('Fichier introuvable.', 'File not found.'));
    // Never shown as a page: the window reads these bytes and plays them itself.
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment',
      'Content-Length': fs.statSync(file).size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(fs.createReadStream(file), res).catch(() => {}); // the viewer was closed
  }

  /** @param {string[]} ids files of a deleted chat @param {(id:string) => boolean} used still in another message */
  remove(ids, used) {
    for (const id of ids) if (this.has(id) && !used(id)) fs.rmSync(path.join(this.dir, id), { force: true });
  }

  /** Files whose message was never sent. A month is left, in case an older backup is restored and undone. */
  sweep(used, now = Date.now()) {
    if (!fs.existsSync(this.dir)) return;
    for (const name of fs.readdirSync(this.dir)) {
      const file = path.join(this.dir, name);
      const age = now - fs.statSync(file).mtimeMs;
      if (name.endsWith('.part') ? age > 24 * 3600_000 : ID.test(name) && age > MONTH && !used(name)) fs.rmSync(file, { force: true });
    }
  }
}
