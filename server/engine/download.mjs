// Large-file download: resumes where it stopped (Range), survives network drops and
// only publishes the final file once its size and SHA-256 match the expected values.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { tr } from '../i18n.mjs';

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

const fileSize = (file) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
};

async function hashFile(file, signal, kind) {
  const hash = crypto.createHash(kind);
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 << 20, signal })) hash.update(chunk);
  return hash.digest('hex');
}

/** One connection: appends what it receives to `part`. Throws when the transfer breaks. */
async function transfer({ url, part, size, signal, onProgress, fetchImpl, stallMs }) {
  let offset = fileSize(part);
  if (offset >= size) return;
  // A connection that goes silent is dropped, then resumed by the caller.
  const stall = new AbortController();
  let timer = setTimeout(() => stall.abort(new Error('stalled')), stallMs);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stall.abort(new Error('stalled')), stallMs);
  };
  let out;
  try {
    const res = await fetchImpl(url, {
      headers: { 'Accept-Encoding': 'identity', ...(offset ? { Range: `bytes=${offset}-` } : {}) },
      signal: AbortSignal.any([signal, stall.signal]),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw Object.assign(new Error(`HTTP ${res.status}`), { httpStatus: res.status });
    }
    // Server without Range support, or answering from another position: start over.
    if (offset && (res.status !== 206 || !String(res.headers.get('content-range')).startsWith(`bytes ${offset}-`))) {
      if (res.status === 206) {
        await res.body?.cancel().catch(() => {});
        fs.rmSync(part, { force: true });
        throw new Error('unexpected range');
      }
      offset = 0;
    }
    out = fs.createWriteStream(part, { flags: offset ? 'a' : 'w' });
    const failed = new Promise((_, reject) => out.once('error', reject));
    failed.catch(() => {});
    for await (const chunk of res.body) {
      alive();
      offset += chunk.length;
      if (offset > size) throw Object.assign(new Error(tr('Le fichier reçu est plus gros que prévu.', 'The received file is larger than expected.')), { fatal: true });
      if (!out.write(chunk)) await Promise.race([once(out, 'drain'), failed]);
      onProgress(offset);
    }
    await Promise.race([new Promise((r) => out.end(r)), failed]);
  } finally {
    clearTimeout(timer);
    if (out && !out.closed) {
      // Wait for the handle: Windows refuses to rename or delete an open file.
      const closed = new Promise((r) => out.once('close', r));
      out.destroy();
      await closed;
    }
  }
}

/**
 * @param {{url:string, dest:string, size:number, sha256?:string, sha512?:string, signal:AbortSignal, onProgress?:(received:number)=>void,
 *   onVerify?:()=>void, fetchImpl?:typeof fetch, retries?:number, retryDelayMs?:number, stallMs?:number}} opts
 *   `retries`: attempts in a row without receiving a single new byte.
 */
export async function downloadFile({ url, dest, size, sha256 = '', sha512 = '', signal, onProgress = () => {}, onVerify = () => {}, fetchImpl = fetch, retries = 6, retryDelayMs = 1000, stallMs = 60_000 }) {
  const part = `${dest}.part`;
  if (fileSize(part) > size) fs.rmSync(part, { force: true });
  for (let failures = 0; fileSize(part) < size; ) {
    signal.throwIfAborted();
    const before = fileSize(part);
    onProgress(before);
    try {
      await transfer({ url, part, size, signal, onProgress, fetchImpl, stallMs });
    } catch (err) {
      signal.throwIfAborted();
      const status = err.httpStatus;
      const permanent = err.fatal || ['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(err.code) || (status >= 400 && status < 500 && ![408, 416, 425, 429].includes(status));
      if (err.fatal || status === 416) fs.rmSync(part, { force: true });
      if (permanent) throw err;
    }
    if (fileSize(part) >= size) break;
    failures = fileSize(part) > before ? 0 : failures + 1;
    if (failures >= retries) {
      throw new Error(
        tr(
          'Connexion interrompue. Le début du téléchargement est gardé : relancez pour reprendre.',
          'Connection lost. What was downloaded is kept: start again to resume.'
        )
      );
    }
    await sleep(Math.min(retryDelayMs * 2 ** failures, 30_000), signal);
  }
  onVerify();
  // One of the two is always given: nothing is kept without it.
  if ((await hashFile(part, signal, sha512 ? 'sha512' : 'sha256')) !== (sha512 || sha256)) {
    fs.rmSync(part, { force: true });
    throw new Error(
      tr('Fichier refusé : son empreinte ne correspond pas à celle attendue. Relancez le téléchargement.', 'File refused: its checksum does not match the expected one. Start the download again.')
    );
  }
  fs.renameSync(part, dest);
}
