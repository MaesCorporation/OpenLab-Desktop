// Files joined to a chat message: checked when they arrive, then turned into what a model reads.
//
// The window prepares them (src/lib/attachments.ts): pictures are scaled down, a video becomes a
// few dated pictures, a document becomes text. Stored with the message, they are sent again with
// the following questions, so that "and on the second photo?" works.
import { tr } from '../i18n.mjs';

export const MAX_ATTACHMENTS = 20;
/** Pictures sent in one request, the newest first. */
export const MAX_IMAGES = 24;
const MAX_TEXT = 100_000;
const MAX_FRAMES = 12;
const IMAGE = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/;

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);

/**
 * Keeps the known fields only, and refuses what is not a picture where a picture is expected.
 * @param {(id:string) => boolean} [kept] was the original video really stored?
 */
export function cleanAttachments(list, kept = () => false) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw bad(tr('Pièces jointes invalides.', 'Invalid attachments.'));
  if (list.length > MAX_ATTACHMENTS) throw bad(tr(`Trop de fichiers joints (${MAX_ATTACHMENTS} au maximum).`, `Too many attached files (${MAX_ATTACHMENTS} at most).`));
  const image = (v, name) => {
    if (typeof v !== 'string' || !IMAGE.test(v)) throw bad(tr(`Image illisible : ${name}`, `Unreadable picture: ${name}`));
    return v;
  };
  return list.map((a) => {
    if (!a || typeof a !== 'object' || typeof a.name !== 'string') throw bad(tr('Pièces jointes invalides.', 'Invalid attachments.'));
    const name = a.name.replace(/[\r\n]+/g, ' ').slice(0, 200);
    const out = { id: String(a.id || '').slice(0, 300), name, type: String(a.type || '').slice(0, 120), size: count(a.size) || 0 };
    if (a.dataUrl) Object.assign(out, { dataUrl: image(a.dataUrl, name), width: count(a.width), height: count(a.height) });
    if (Array.isArray(a.frames)) {
      if (a.frames.length > MAX_FRAMES) throw bad(tr(`Trop d’images dans la vidéo : ${name}`, `Too many pictures in the video: ${name}`));
      out.frames = a.frames.map((f) => ({ time: Number(f?.time) || 0, dataUrl: image(f?.dataUrl, name) }));
      if (a.stored && kept(out.id)) out.stored = true;
      Object.assign(out, { duration: count(a.duration), width: count(a.width), height: count(a.height) });
    }
    if (typeof a.textContent === 'string') {
      out.textContent = a.textContent.slice(0, MAX_TEXT);
      if (a.truncated || a.textContent.length > MAX_TEXT) out.truncated = true;
    }
    return out;
  });
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Older versions read a PDF or a photo as if it was text. */
const isText = (s) => !s.includes('\u0000') && !s.startsWith('%PDF-') && (s.match(/�/g) || []).length <= s.length / 50;
/** Tokens of a picture, on the high side: one per 28 × 28 pixels for the Qwen family. */
const tokensOf = (w, h) => (w && h ? Math.ceil((w * h) / 784) + 10 : 2500);

/**
 * Messages of a conversation as the router wants them: the text of the files joined to the text,
 * and the pictures apart ({ mimeType, data, tokens }). Over MAX_IMAGES, the oldest are named only.
 */
export function withAttachments(messages) {
  let left = MAX_IMAGES;
  const out = [];
  for (const m of [...messages].reverse()) {
    const parts = [];
    const images = [];
    const take = (urls, a) => {
      const room = urls.length <= left;
      if (room) {
        left -= urls.length;
        for (const url of urls) {
          const [, mimeType, data] = IMAGE.exec(url) || [];
          if (data) images.push({ mimeType, data, tokens: tokensOf(a.width, a.height) });
        }
      }
      return room ? '' : tr(' (plus ancienne, non renvoyée)', ' (older, not sent again)');
    };
    for (const a of m.attachments || []) {
      if (a.dataUrl) parts.push(`[${tr('Image jointe', 'Attached picture')}: ${a.name}${take([a.dataUrl], a)}]`);
      else if (a.frames?.length) {
        const late = take(a.frames.map((f) => f.dataUrl), a);
        const times = a.frames.map((f) => clock(f.time)).join(', ');
        parts.push(
          `[${tr('Vidéo jointe', 'Attached video')}: ${a.name}${late}. ` +
            tr(
              `Durée ${clock(a.duration || 0)}. Tu en vois ${a.frames.length} images fixes, prises dans l’ordre à ${times}. Le son n’est pas fourni.`,
              `Length ${clock(a.duration || 0)}. You see ${a.frames.length} still pictures of it, taken in order at ${times}. The sound is not provided.`
            ) +
            ']'
        );
      } else if (a.textContent && isText(a.textContent)) {
        const cut = a.truncated ? `\n[${tr('Fichier coupé ici : la suite n’est pas fournie.', 'File cut here: the rest is not provided.')}]` : '';
        parts.push(`[${tr('Fichier joint', 'Attached file')}: ${a.name}]\n${a.textContent}${cut}`);
      } else parts.push(`[${tr('Fichier joint illisible', 'Unreadable attached file')}: ${a.name}]`);
    }
    out.push({ role: m.role, content: [m.content, ...parts].filter(Boolean).join('\n\n'), ...(images.length ? { images } : {}), ...(parts.length ? { files: true } : {}) });
  }
  return out.reverse();
}

/** For a model that only reads text: the pictures go, and it is told so. */
export function withoutImages(messages) {
  return messages.map(({ images, ...m }) =>
    images ? { ...m, content: `${m.content}\n\n[${tr('Tu ne peux pas voir les images de ce message.', 'You cannot see the pictures of this message.')}]` } : m
  );
}

/** Room needed by a request, on the high side (3 characters per token, plus the answer). */
export function tokensNeeded(messages, systemPrompt = '', tools = []) {
  let chars = systemPrompt.length + JSON.stringify(tools).length;
  let images = 0;
  for (const m of messages) {
    chars += String(m.content || '').length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0);
    for (const i of m.images || []) images += i.tokens || 2500;
  }
  return Math.ceil(chars / 3) + images + 4096;
}
