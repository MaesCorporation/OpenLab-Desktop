// Prepares the files joined to a message, in the window: pictures are scaled down (and lose their
// metadata, such as the place they were taken), a video becomes a few dated pictures, a document
// becomes text. What no model could read is refused here, with the reason.
import type { Attachment } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';

export const MAX_FILES = 20;
const IMAGE_EDGE = 1536;
const FRAME_EDGE = 768;
const MAX_TEXT = 100_000;
const MAX_BYTES = 20 * 1024 * 1024;
/** Same limit as server/storage/originals.mjs. */
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

const kindOf = (f: File) =>
  f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)
    ? 'text'
    : f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(f.name)
      ? 'image'
      : f.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v|avi)$/i.test(f.name)
        ? 'video'
        : /\.(pdf|docx)$/i.test(f.name)
          ? 'document'
          : f.type.startsWith('audio/')
            ? 'audio'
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

async function readVideo(file: File) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  const unreadable = () => new Error(tx('vidéo illisible (essayez en MP4 H.264 ou WebM)', 'unreadable video (try MP4 H.264 or WebM)'));
  const wait = (event: string, start: () => void) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => end(unreadable()), 20_000);
      const end = (error?: Error) => {
        clearTimeout(timer);
        video.removeEventListener(event, ok);
        video.removeEventListener('error', ko);
        if (error) reject(error);
        else resolve();
      };
      const ok = () => end();
      const ko = () => end(unreadable());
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
    if (!video.videoWidth || !duration) throw unreadable();
    const n = Math.min(8, Math.max(2, Math.ceil(duration)));
    const frames: { time: number; dataUrl: string }[] = [];
    let size = { width: 0, height: 0 };
    for (let i = 0; i < n; i++) {
      const time = ((i + 0.5) * duration) / n;
      await wait('seeked', () => (video.currentTime = time));
      const { dataUrl, ...rest } = draw(video, video.videoWidth, video.videoHeight, FRAME_EDGE, 'image/jpeg');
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

async function readText(file: File, kind: string) {
  if (file.size > MAX_BYTES) throw new Error(tx('trop lourd (20 Mo au maximum)', 'too large (20 MB at most)'));
  const text =
    kind === 'document'
      ? (await api.attachmentText({ filename: file.name, mimeType: file.type, dataBase64: await toBase64(file) })).text
      : decodeText(new Uint8Array(await file.arrayBuffer()));
  if (text === null)
    throw new Error(tx('format non lisible. Exportez-le en PDF, Word (.docx), CSV ou texte', 'unreadable format. Export it as PDF, Word (.docx), CSV or text'));
  if (!text.trim()) throw new Error(tx('fichier vide', 'empty file'));
  return { textContent: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT || undefined };
}

/** @throws with a message for the user when the file cannot be read */
export async function prepareFile(file: File): Promise<Attachment> {
  const kind = kindOf(file);
  if (kind === 'audio') throw new Error(tx('les fichiers audio ne sont pas pris en charge', 'audio files are not supported'));
  const content = kind === 'image' ? await readImage(file) : kind === 'video' ? await readVideo(file) : await readText(file, kind);
  const id = uuid();
  if (kind === 'video') videos.set(id, file);
  return { id, name: file.name, type: file.type, size: file.size, ...content };
}

/** crypto.randomUUID is missing on a phone connected without HTTPS. */
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
}

/** Videos joined since the window was opened, by id. */
const videos = new Map<string, Blob>();

/** Keeps the videos on the computer before the message leaves. One that cannot be kept is sent all the same. */
export async function keepOriginals(list: Attachment[], signal?: AbortSignal): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const a of list) {
    const video = videos.get(a.id);
    const ok = video && !a.stored && video.size <= MAX_VIDEO_BYTES && (await api.saveOriginal(a.id, video, signal).then(() => true, () => false));
    out.push(ok ? { ...a, stored: true } : a);
  }
  return out;
}

/** The original video, or null when it was not kept. */
export async function openOriginal(a: Attachment): Promise<Blob | null> {
  const blob = videos.get(a.id) || (a.stored ? await api.original(a.id) : null);
  return blob && blob.type !== a.type && a.type.startsWith('video/') ? blob.slice(0, blob.size, a.type) : blob;
}

/** Picture that stands for the file, if it has one. */
export const previewOf = (a: Attachment) => a.dataUrl || a.frames?.[Math.floor(a.frames.length / 2)]?.dataUrl;
