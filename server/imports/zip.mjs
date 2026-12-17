// Reads a zip archive from the disk, one file at a time: an export can weigh gigabytes, and most of it
// is never needed. Nothing is written, and no name of the archive is ever used as a path.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Transform } from 'node:stream';

const bad = (why) => Object.assign(new Error(why), { damaged: true });
const MAX_ENTRIES = 200_000;

export class ZipFile {
  /** @param {string} file */
  static open(file) {
    const fd = fs.openSync(file, 'r');
    try {
      return new ZipFile(file, fd);
    } catch (err) {
      fs.closeSync(fd);
      throw err;
    }
  }

  constructor(file, fd) {
    this.file = file;
    this.fd = fd;
    this.size = fs.fstatSync(fd).size;
    const tail = this._read(Math.max(0, this.size - 65_557), Math.min(this.size, 65_557));
    let end = tail.length - 22;
    while (end >= 0 && tail.readUInt32LE(end) !== 0x06054b50) end--;
    if (end < 0) throw bad('no central directory');
    let count = tail.readUInt16LE(end + 10);
    let size = tail.readUInt32LE(end + 12);
    let offset = tail.readUInt32LE(end + 16);
    if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
      // Over 4 GB, or over 65 535 files: the real numbers are in a second record.
      const locator = end - 20;
      if (locator < 0 || tail.readUInt32LE(locator) !== 0x07064b50) throw bad('zip64');
      const record = this._read(Number(tail.readBigUInt64LE(locator + 8)), 56);
      if (record.readUInt32LE(0) !== 0x06064b50) throw bad('zip64');
      count = Number(record.readBigUInt64LE(32));
      size = Number(record.readBigUInt64LE(40));
      offset = Number(record.readBigUInt64LE(48));
    }
    if (count > MAX_ENTRIES || offset + size > this.size) throw bad('central directory');
    const dir = this._read(offset, size);
    this.entries = [];
    for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50; ) {
      const nameLength = dir.readUInt16LE(p + 28);
      const extraLength = dir.readUInt16LE(p + 30);
      const e = {
        name: dir.toString('utf8', p + 46, p + 46 + nameLength),
        encrypted: Boolean(dir.readUInt16LE(p + 8) & 1),
        method: dir.readUInt16LE(p + 10),
        crc: dir.readUInt32LE(p + 16),
        packed: dir.readUInt32LE(p + 20),
        size: dir.readUInt32LE(p + 24),
        offset: dir.readUInt32LE(p + 42),
      };
      const extra = dir.subarray(p + 46 + nameLength, p + 46 + nameLength + extraLength);
      for (let x = 0; x + 4 <= extra.length; x += 4 + extra.readUInt16LE(x + 2)) {
        if (extra.readUInt16LE(x) !== 1) continue;
        let at = x + 4;
        for (const k of ['size', 'packed', 'offset'])
          if (e[k] === 0xffffffff && at + 8 <= extra.length) {
            e[k] = Number(extra.readBigUInt64LE(at));
            at += 8;
          }
      }
      if (!e.name.endsWith('/')) this.entries.push(e);
      p += 46 + nameLength + extraLength + dir.readUInt16LE(p + 32);
    }
  }

  _read(at, length) {
    const buf = Buffer.alloc(length);
    if (at < 0 || fs.readSync(this.fd, buf, 0, length, at) !== length) throw bad('cut short');
    return buf;
  }

  /** The content of a file, checked against its CRC at the end. @param {number} max bytes once unpacked */
  stream(e, max = Infinity) {
    if (e.encrypted) throw bad('encrypted');
    if (![0, 8].includes(e.method)) throw bad(`method ${e.method}`);
    const head = this._read(e.offset, 30);
    if (head.readUInt32LE(0) !== 0x04034b50) throw bad('local header');
    const start = e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    if (start + e.packed > this.size) throw bad('cut short');
    const raw = fs.createReadStream(this.file, { start, end: Math.max(start, start + e.packed - 1) });
    let crc = 0;
    let size = 0;
    const check = new Transform({
      transform(chunk, _enc, done) {
        size += chunk.length;
        crc = zlib.crc32(chunk, crc);
        // What the archive announces is not trusted: a tiny file can unpack to gigabytes.
        done(size > max ? Object.assign(bad('too large'), { tooLarge: true }) : null, chunk);
      },
      flush(done) {
        done(crc === e.crc ? null : bad('crc'));
      },
    });
    if (!e.packed) return check.end();
    const steps = e.method === 8 ? [raw, zlib.createInflateRaw(), check] : [raw, check];
    for (const [i, s] of steps.entries()) {
      if (i) steps[i - 1].pipe(s);
      if (s !== check) s.on('error', (err) => check.destroy(bad(err.code || err.message)));
    }
    check.on('close', () => raw.destroy());
    return check;
  }

  async bytes(e, max) {
    const parts = [];
    for await (const c of this.stream(e, max)) parts.push(c);
    return Buffer.concat(parts);
  }

  close() {
    if (this.fd !== null) fs.closeSync(this.fd);
    this.fd = null;
  }
}

/**
 * The objects of a JSON list, one after the other, without holding the whole text: those before a damaged
 * or missing part are still given.
 * @param {AsyncIterable<Buffer>} chunks
 * @yields {{value?:object, damaged?:boolean}}
 */
export async function* objectsOf(chunks) {
  const decoder = new TextDecoder();
  let depth = 0;
  let inString = false;
  let escaped = false;
  let kept = []; // pieces of the object being read
  let failure = null;
  const feed = function* (text) {
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (inString) {
        if (escaped) escaped = false;
        else if (c === 92) escaped = true;
        else if (c === 34) inString = false;
        continue;
      }
      if (c === 34) inString = depth > 0;
      else if (c === 123) {
        if (depth++ === 0) from = i;
      } else if (c === 125 && depth > 0 && --depth === 0) {
        const json = kept.join('') + text.slice(from, i + 1);
        kept = [];
        try {
          yield { value: JSON.parse(json) };
        } catch {
          yield { damaged: true };
        }
      }
    }
    if (depth > 0) kept.push(text.slice(from));
  };
  try {
    for await (const chunk of chunks) yield* feed(decoder.decode(chunk, { stream: true }));
    yield* feed(decoder.decode());
  } catch (err) {
    if (!err.damaged) throw err;
    failure = err;
  }
  if (failure || depth > 0) yield { damaged: true, cut: true };
}
