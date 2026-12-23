// Reads the header of a model file (GGUF): enough to know how it is built and whether it can think.
// Only the header is read, never the weights.
import fs from 'node:fs';

const FIXED = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

/** @returns {Record<string, any>|null} the simple values of the header; long lists are skipped */
export function readGguf(file, { maxBytes = 96 * 1024 * 1024 } = {}) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const chunk = Buffer.alloc(1024 * 1024);
    let start = 0;
    let length = 0;
    let at = 0;
    /** `n` bytes from the current place, read by blocks. */
    const take = (n) => {
      if (at + n > maxBytes) throw new Error('header too long');
      if (n > chunk.length) {
        const big = Buffer.alloc(n);
        fs.readSync(fd, big, 0, n, at);
        at += n;
        return big;
      }
      if (at < start || at + n > start + length) {
        start = at;
        length = fs.readSync(fd, chunk, 0, chunk.length, at);
        if (length < n) throw new Error('short file');
      }
      const b = chunk.subarray(at - start, at - start + n);
      at += n;
      return b;
    };
    const u32 = () => take(4).readUInt32LE();
    const u64 = () => Number(take(8).readBigUInt64LE());
    const str = () => take(u64()).toString('utf-8');
    const number = (type) => {
      const b = take(FIXED[type]);
      return {
        0: () => b[0],
        1: () => b.readInt8(),
        2: () => b.readUInt16LE(),
        3: () => b.readInt16LE(),
        4: () => b.readUInt32LE(),
        5: () => b.readInt32LE(),
        6: () => b.readFloatLE(),
        7: () => b[0] !== 0,
        10: () => Number(b.readBigUInt64LE()),
        11: () => Number(b.readBigInt64LE()),
        12: () => b.readDoubleLE(),
      }[type]();
    };
    if (take(4).toString('latin1') !== 'GGUF') return null;
    u32();
    u64();
    const count = u64();
    const out = {};
    for (let i = 0; i < count && i < 4096; i++) {
      const key = str();
      const type = u32();
      if (type === 8) out[key] = str();
      else if (type === 9) {
        const of = u32();
        const n = u64();
        if (of === 8) for (let k = 0; k < n; k++) take(u64());
        else at += n * FIXED[of];
      } else out[key] = number(type);
    }
    return out;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
