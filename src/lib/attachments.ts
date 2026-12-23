// Prepares the files joined to a message, in the window: pictures are scaled down (and lose their
// metadata, such as the place they were taken), a video becomes a few dated pictures and what is said
// in it, a document becomes text. What could not be read is said, to the user and to the model.
import type { Attachment } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { extOf } from './sandbox';
import { chooseMoments, LOOK_HEIGHT, LOOK_WIDTH, looksAt, type Look } from './frames';
import { MAX_SOUND_BYTES, transcribeSound } from './sound';

export const MAX_FILES = 20;
const IMAGE_EDGE = 1536;
const FRAME_EDGE = 768;
/** Pages of a scanned document given as pictures. */
const MAX_PAGES = 12;
const MAX_TEXT = 100_000;
const MAX_BYTES = 20 * 1024 * 1024;
/** Same limit as server/storage/originals.mjs. */
const MAX_KEPT_BYTES = 500 * 1024 * 1024;

const kindOf = (f: File) =>
  f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)
    ? 'text'
    : f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(f.name)
      ? 'image'
      : f.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v|avi|wmv|flv|mpe?g|mts|m2ts|3gp|ogv)$/i.test(f.name)
        ? 'video'
        : f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|opus|aac|wma)$/i.test(f.name)
          ? 'audio'
          : /\.(pdf|docx?|odt|rtf|xls[xm]?|ods|pptx?|odp|zip|tar|tgz|gz)$/i.test(f.name)
            ? 'document'
            : 'text';

export async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function draw(source: CanvasImageSource, w: number, h: number, edge: number, type: string) {
  const scale = Math.min(1, edge / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white'; // transparent parts would turn black in JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  let dataUrl = canvas.toDataURL(type, 0.85);
  if (dataUrl.length > 2_000_000) dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { dataUrl, width: canvas.width, height: canvas.height };
}

async function readImage(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(tx('image illisible (formats acceptés : PNG, JPEG, WebP, GIF)', 'unreadable picture (accepted: PNG, JPEG, WebP, GIF)'));
  });
  // PNG stays PNG: the text of a screenshot remains sharp.
  const out = draw(bitmap, bitmap.width, bitmap.height, IMAGE_EDGE, file.type === 'image/png' ? 'image/png' : 'image/jpeg');
  bitmap.close();
  return out;
}

type Step = (text: string) => void;
/** Said when the window has no way to decode it: the server tries to convert it (server/media/convert.mjs). */
const undecodable = () =>
  Object.assign(new Error(tx('vidéo illisible (essayez en MP4 H.264 ou WebM)', 'unreadable video (try MP4 H.264 or WebM)')), { undecodable: true });

async function readVideo(file: Blob, step: Step, signal?: AbortSignal) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  const wait = (event: string, start: () => void) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => end(undecodable()), 20_000);
      const end = (error?: Error) => {
        clearTimeout(timer);
        video.removeEventListener(event, ok);
        video.removeEventListener('error', ko);
        if (error) reject(error);
        else resolve();
      };
      const ok = () => end();
      const ko = () => end(undecodable());
      video.addEventListener(event, ok);
      video.addEventListener('error', ko);
      start();
    });
  try {
    video.muted = true;
    video.preload = 'auto';
    await wait('loadeddata', () => (video.src = url));
    // A recording made by a browser has no length until its end was reached.
    if (!Number.isFinite(video.duration)) await wait('seeked', () => (video.currentTime = 1e9));
    const duration = Number.isFinite(video.duration) ? video.duration : video.currentTime;
    if (!video.videoWidth || !duration) throw undecodable();
    const small = document.createElement('canvas');
    small.width = LOOK_WIDTH;
    small.height = LOOK_HEIGHT;
    const ink = small.getContext('2d', { willReadFrequently: true })!;
    const looks: Look[] = [];
    const times = looksAt(duration);
    for (const [i, time] of times.entries()) {
      signal?.throwIfAborted();
      await wait('seeked', () => (video.currentTime = time));
      ink.drawImage(video, 0, 0, LOOK_WIDTH, LOOK_HEIGHT);
      const { data } = ink.getImageData(0, 0, LOOK_WIDTH, LOOK_HEIGHT);
      looks.push({ time, gray: Uint8Array.from({ length: LOOK_WIDTH * LOOK_HEIGHT }, (_, k) => (data[k * 4] * 3 + data[k * 4 + 1] * 6 + data[k * 4 + 2]) / 10) });
      if (i % 8 === 0) step(tx(`images ${Math.round((i / times.length) * 100)} %`, `pictures ${Math.round((i / times.length) * 100)} %`));
    }
    const chosen = chooseMoments(looks, duration);
    // Many moments: each one smaller, the whole stays light.
    const edge = chosen.length <= 8 ? FRAME_EDGE : chosen.length <= 16 ? 640 : 512;
    const frames: { time: number; dataUrl: string }[] = [];
    let size = { width: 0, height: 0 };
    for (const time of chosen) {
      signal?.throwIfAborted();
      await wait('seeked', () => (video.currentTime = time));
      const { dataUrl, ...rest } = draw(video, video.videoWidth, video.videoHeight, edge, 'image/jpeg');
      frames.push({ time, dataUrl });
      size = rest;
    }
    return { frames, duration: Math.max(1, Math.round(duration)), ...size };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** What is said in it, written here. Never silent about what is missing: the model is told too. */
async function readSound(file: Blob, step: Step, signal?: AbortSignal): Promise<Pick<Attachment, 'speech' | 'sound' | 'note'>> {
  try {
    if (file.size > MAX_SOUND_BYTES) return { sound: 'unread', note: tx('Son non transcrit : fichier trop lourd (300 Mo au maximum).', 'Sound not written down: file too large (300 MB at most).') };
    if (!(await api.transcribeReady()).ready)
      return { sound: 'unread', note: tx('Son non transcrit : installez la dictée dans Paramètres › Modèles locaux.', 'Sound not written down: install dictation in Settings › Local models.') };
    step(tx('son…', 'sound…'));
    const speech = await transcribeSound(file, (done) => step(tx(`son ${Math.round(done * 100)} %`, `sound ${Math.round(done * 100)} %`)), signal);
    return speech.length ? { speech, sound: 'written' } : { sound: 'silent' };
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    // A video without a sound track cannot be decoded as a sound.
    if (e?.name === 'EncodingError') return { sound: 'none' };
    return { sound: 'unread', note: tx(`Son non transcrit : ${e?.message || e}`, `Sound not written down: ${e?.message || e}`) };
  }
}

/** A document made of pictures: its first pages are seen, by a model that can. */
async function readPages(file: File, step: Step, signal?: AbortSignal) {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()), { disableFontFace: false, useSystemFonts: true });
  const all = pdf.numPages;
  const pages: { n: number; dataUrl: string }[] = [];
  let size = { width: 0, height: 0 };
  for (let n = 1; n <= Math.min(all, MAX_PAGES); n++) {
    signal?.throwIfAborted();
    step(`page ${n}`);
    const p = await pdf.getPage(n);
    const view = p.getViewport({ scale: IMAGE_EDGE / Math.max(p.getViewport({ scale: 1 }).width, p.getViewport({ scale: 1 }).height) });
    const canvas = document.createElement('canvas');
    canvas.width = view.width;
    canvas.height = view.height;
    await p.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: view }).promise;
    const { dataUrl, ...rest } = draw(canvas, canvas.width, canvas.height, IMAGE_EDGE, 'image/jpeg');
    pages.push({ n, dataUrl });
    size = rest;
  }
  return {
    pages,
    ...size,
    note:
      all > MAX_PAGES
        ? tx(`Document scanné : ses ${MAX_PAGES} premières pages sur ${all} sont données en images.`, `Scanned document: its first ${MAX_PAGES} pages out of ${all} are given as pictures.`)
        : tx('Document scanné : ses pages sont données en images.', 'Scanned document: its pages are given as pictures.'),
  };
}

/** Text of a file, whatever its encoding; null when it is not text. */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.subarray(0, 8000).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes); // older CSV exports
  }
}

/** A file no text could be taken from: it is joined all the same, for the programs of the sandbox and to be opened. */
const kept = (why: string) => ({ note: why });

async function readText(file: File, kind: string, step: Step, signal?: AbortSignal) {
  if (!file.size) throw new Error(tx('fichier vide', 'empty file'));
  if (file.size > MAX_BYTES)
    return kept(
      tx(
        'Trop lourd pour être lu par le modèle (20 Mo au maximum) : seul un programme du bac à sable peut l’ouvrir. Joignez plutôt les pages ou les feuilles utiles.',
        'Too large to be read by the model (20 MB at most): only a program in the sandbox can open it. Join the useful pages or sheets instead.'
      )
    );
  let text: string | null;
  let note = '';
  if (kind === 'document') {
    const read = await api.attachmentText({ filename: file.name, mimeType: file.type, dataBase64: await toBase64(file) });
    if (read.scanned) return readPages(file, step, signal);
    ({ text, note } = read);
  } else text = decodeText(new Uint8Array(await file.arrayBuffer()));
  if (text === null)
    return kept(tx('Format que le modèle ne lit pas : seul un programme du bac à sable peut l’ouvrir.', 'A format the model does not read: only a program in the sandbox can open it.'));
  if (!text.trim()) throw new Error(tx('fichier vide', 'empty file'));
  return { textContent: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT || undefined, ...(note ? { note } : {}) };
}

/** A video this window cannot decode, turned into one it can, on this computer. */
async function converted(id: string, file: File, step: Step, signal?: AbortSignal): Promise<{ id: string; own: File }> {
  if (file.size > MAX_KEPT_BYTES) throw undecodable();
  step(tx('conversion…', 'converting…'));
  await api.saveOriginal(id, file, signal);
  const heard = (e: Event) => {
    const { id: which, part } = (e as CustomEvent<{ id: string; part: number }>).detail;
    if (which === id && !signal?.aborted) step(tx(`conversion ${part} %…`, `converting ${part}%…`));
  };
  window.addEventListener('openlab:media-convert', heard);
  const { id: made, name } = await api.convertMedia(id, file.name, signal).finally(() => window.removeEventListener('openlab:media-convert', heard));
  const out = await api.original(made);
  if (!out) throw undecodable();
  return { id: made, own: new File([out], name, { type: name.endsWith('.webm') ? 'video/webm' : name.endsWith('.ogg') ? 'audio/ogg' : 'video/mp4' }) };
}

async function readMedia(file: File, kind: string, step: Step, signal?: AbortSignal): Promise<Partial<Attachment>> {
  if (kind === 'audio') {
    const heard = await readSound(file, step, signal);
    if (heard.sound === 'none') throw undecodable();
    return heard;
  }
  const seen = await readVideo(file, step, signal);
  return { ...seen, ...(await readSound(file, step, signal)) };
}

/**
 * @param step what is being done, for the user to see
 * @throws with a message for the user when the file cannot be read
 */
export async function prepareFile(file: File, step: Step = () => {}, signal?: AbortSignal): Promise<Attachment> {
  const kind = kindOf(file);
  let id = uuid();
  let own = file;
  let content: Partial<Attachment>;
  if (kind === 'image') content = await readImage(file);
  else if (kind === 'video' || kind === 'audio') {
    try {
      content = await readMedia(file, kind, step, signal);
    } catch (e: any) {
      if (!e?.undecodable) throw e;
      ({ id, own } = await converted(id, file, step, signal));
      content = await readMedia(own, kind, step, signal);
      content.note = [tx(`Converti ici depuis ${extOf(file.name).toUpperCase()}.`, `Converted here from ${extOf(file.name).toUpperCase()}.`), content.note].filter(Boolean).join(' ');
    }
  } else content = await readText(file, kind, step, signal);
  originals.set(id, own);
  return { id, name: own === file ? file.name : own.name, type: own.type, size: own.size, ...content, ...(own === file ? {} : { stored: true }) };
}

/** The same file for a study: its members read, so what is only seen or heard is written down first. */
export async function toDocument(file: File, model: string, step: Step = () => {}, signal?: AbortSignal): Promise<{ name: string; dataBase64?: string; content?: string }> {
  const kind = kindOf(file);
  if (kind === 'text' || (kind === 'document' && file.size <= MAX_BYTES && !(await isScanned(file)))) return { name: file.name, dataBase64: await toBase64(file) };
  const ready = await prepareFile(file, step, signal);
  if (!previewOf(ready) && !ready.sound) throw new Error(ready.note || tx('aucun texte lisible', 'no readable text'));
  step(tx('description par le modèle…', 'described by the model…'));
  return { name: file.name, content: (await api.describeMedia(ready, model, signal)).text };
}
const isScanned = async (file: File) => /\.pdf$/i.test(file.name) && Boolean((await api.attachmentText({ filename: file.name, mimeType: file.type, dataBase64: await toBase64(file) }).catch(() => null))?.scanned);

/** crypto.randomUUID is missing on a phone connected without HTTPS. */
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
}

/** Files joined since the window was opened, by id. */
const originals = new Map<string, Blob>();

/** Keeps the files on the computer before the message leaves. One that cannot be kept is sent all the same. */
export async function keepOriginals(list: Attachment[], signal?: AbortSignal): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const a of list) {
    const file = originals.get(a.id);
    const ok = file && !a.stored && file.size <= MAX_KEPT_BYTES && (await api.saveOriginal(a.id, file, signal).then(() => true, () => false));
    out.push(ok ? { ...a, stored: true } : a);
  }
  return out;
}

/** The original file, or null when it was not kept. */
export async function openOriginal(a: Attachment): Promise<Blob | null> {
  const blob = originals.get(a.id) || (a.stored ? await api.original(a.id) : null);
  return blob && blob.type !== a.type && a.type.startsWith('video/') ? blob.slice(0, blob.size, a.type) : blob;
}

/** Picture that stands for the file, if it has one. */
export const previewOf = (a: Attachment) => a.dataUrl || a.frames?.[Math.floor(a.frames.length / 2)]?.dataUrl || a.pages?.[0]?.dataUrl;
