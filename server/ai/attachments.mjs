// Files joined to a chat message: checked when they arrive, then turned into what a model reads.
//
// The window prepares them (src/lib/attachments.ts): pictures are scaled down, a video becomes a
// few dated pictures and what is said in it, a document becomes text, or pages when it was scanned. Stored with the message, they are sent again with
// the following questions, so that "and on the second photo?" works.
import { tr } from '../i18n.mjs';

export const MAX_ATTACHMENTS = 20;
/** Pictures sent in one request, the newest first. */
export const MAX_IMAGES = 24;
const MAX_TEXT = 100_000;
const MAX_FRAMES = 24;
const MAX_PAGES = 12;
const MAX_SPEECH = 30_000;
const SOUNDS = new Set(['written', 'silent', 'none', 'unread']);
const IMAGE = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/;

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);

/**
 * Keeps the known fields only, and refuses what is not a picture where a picture is expected.
 * @param {(id:string) => boolean} [kept] was the original really stored?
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
      Object.assign(out, { duration: count(a.duration), width: count(a.width), height: count(a.height) });
    }
    if (Array.isArray(a.pages)) {
      out.pages = a.pages.slice(0, MAX_PAGES).map((p, i) => ({ n: count(p?.n) || i + 1, dataUrl: image(p?.dataUrl, name) }));
      Object.assign(out, { width: count(a.width), height: count(a.height) });
    }
    if (SOUNDS.has(a.sound)) out.sound = a.sound;
    if (Array.isArray(a.speech)) {
      let left = 200_000;
      out.speech = a.speech.slice(0, 5000).map((s) => ({ time: Math.max(0, Number(s?.time) || 0), text: String(s?.text || '').slice(0, 2000) })).filter((s) => s.text && (left -= s.text.length) > 0);
      out.duration ??= count(a.duration);
    }
    if (a.seen && typeof a.seen.text === 'string') out.seen = { model: String(a.seen.model || '').slice(0, 200), text: a.seen.text.slice(0, 12_000) };
    if (typeof a.textContent === 'string') {
      out.textContent = a.textContent.slice(0, MAX_TEXT);
      if (a.truncated || a.textContent.length > MAX_TEXT) out.truncated = true;
    }
    // Its bytes are on the computer: it can be opened again, and a program can work on it.
    if (a.stored && kept(out.id)) out.stored = true;
    if (typeof a.note === 'string' && a.note) out.note = a.note.slice(0, 500);
    return out;
  });
}

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Older versions read a PDF or a photo as if it was text. */
const isText = (s) => !s.includes('\u0000') && !s.startsWith('%PDF-') && (s.match(/�/g) || []).length <= s.length / 50;
/** Tokens of a picture, on the high side: one per 28 × 28 pixels for the Qwen family. */
const tokensOf = (w, h) => (w && h ? Math.ceil((w * h) / 784) + 10 : 2500);

/** The pictures of one file, as the router sends them, with their time or their page. */
export const picturesOf = (a) =>
  (a.dataUrl ? [{ dataUrl: a.dataUrl }] : (a.frames || a.pages || []).map((f) => ({ dataUrl: f.dataUrl, time: f.time, page: f.n }))).flatMap(({ dataUrl, ...at }) => {
    const [, mimeType, data] = IMAGE.exec(dataUrl) || [];
    return data ? [{ mimeType, data, tokens: tokensOf(a.width, a.height), ...at }] : [];
  });

/** What is said in it, with its times; or why nothing is given. Never left unsaid. */
function heard(a) {
  if (a.speech?.length) {
    let left = MAX_SPEECH;
    const lines = a.speech.map((s) => `${clock(s.time)} ${s.text}`).filter((l) => (left -= l.length + 1) > 0);
    const cut = lines.length < a.speech.length ? `\n[${tr(`Coupé après ${clock(a.speech[lines.length - 1]?.time || 0)} : la suite n’est pas fournie.`, `Cut after ${clock(a.speech[lines.length - 1]?.time || 0)}: the rest is not provided.`)}]` : '';
    return `${tr('Ce qui y est dit, écrit par la dictée de cet ordinateur (des mots peuvent être faux) :', 'What is said in it, written by the dictation of this computer (some words may be wrong):')}\n${lines.join('\n')}${cut}`;
  }
  if (a.sound === 'silent') return tr('Aucune parole n’y a été entendue.', 'No speech was heard in it.');
  if (a.sound === 'none') return tr('Elle n’a pas de son.', 'It has no sound.');
  return tr('Le son n’est pas fourni.', 'The sound is not provided.');
}

/**
 * Messages of a conversation as the router wants them: the text of the files joined to the text,
 * and the pictures apart ({ mimeType, data, tokens }). Over MAX_IMAGES, the oldest are named only,
 * unless notes were taken on them (server/media/look.mjs).
 * @param {object} [o]
 * @param {boolean} [o.notes] the notes in place of the pictures, everywhere
 * @param {Set<string>} [o.again] files whose pictures are given again although there are notes on them
 * @param {Map<string, string>} [o.failed] files that could not be looked at, and why
 */
export function withAttachments(messages, { notes = false, again = new Set(), failed = new Map(), places = new Map() } = {}) {
  let left = MAX_IMAGES;
  const out = [];
  for (const m of [...messages].reverse()) {
    const parts = [];
    const images = [];
    /** Which of the pictures of the message are its own: without it, a small model loses count. */
    const own = (n) => {
      const from = images.length - n + 1;
      return n > 1 ? tr(`images ${from} à ${images.length} de ce message`, `pictures ${from} to ${images.length} of this message`) : tr(`image ${from} de ce message`, `picture ${from} of this message`);
    };
    /** Its pictures join the message, or it is said what stands for them. */
    const take = (a) => {
      const all = picturesOf(a);
      const why = failed.get(a.id);
      if (why) return { text: tr(` Ce fichier n’a pas pu être regardé (${why}) : dis-le.`, ` This file could not be looked at (${why}): say so.`) };
      if (a.seen && (notes || !again.has(a.id))) return { text: tr(` Voici ce qui y a été vu :\n${a.seen.text}`, ` Here is what was seen in it:\n${a.seen.text}`) };
      if (notes || all.length > left) return { text: tr(' Ses images ne sont pas renvoyées (plus ancienne) : dis-le si la question en dépend.', ' Its pictures are not sent again (older): say so if the question depends on them.') };
      left -= all.length;
      images.push(...all.map(({ mimeType, data, tokens }) => ({ mimeType, data, tokens })));
      return { shown: all.length, own: own(all.length), text: a.seen ? tr(`\nNotes déjà prises :\n${a.seen.text}`, `\nNotes already taken:\n${a.seen.text}`) : '' };
    };
    for (const a of m.attachments || []) {
      const more = a.note ? ` ${a.note}` : '';
      if (a.dataUrl) {
        const { shown, own: which, text } = take(a);
        parts.push(`[${tr('Image jointe', 'Attached picture')}: ${a.name}.${shown ? tr(` Tu la vois : ${which}.`, ` You see it: ${which}.`) : ''}${text}]`);
      }
      else if (a.pages?.length) {
        const { shown, own: which, text } = take(a);
        parts.push(`[${tr('Document scanné joint', 'Attached scanned document')}: ${a.name}.${more}${shown ? tr(` Tu en vois les pages ${a.pages.map((p) => p.n).join(', ')}, en images (${which}).`, ` You see its pages ${a.pages.map((p) => p.n).join(', ')}, as pictures (${which}).`) : ''}${text}]`);
      } else if (a.frames?.length) {
        const { shown, own: which, text } = take(a);
        const times = a.frames.map((f) => clock(f.time)).join(', ');
        const seen = shown ? tr(` Tu en vois ${shown} images fixes (${which}), prises dans l’ordre à ${times}.`, ` You see ${shown} still pictures of it (${which}), taken in order at ${times}.`) : '';
        parts.push(`[${tr('Vidéo jointe', 'Attached video')}: ${a.name}. ${tr('Durée', 'Length')} ${clock(a.duration || 0)}.${more}${seen}${text}\n${heard(a)}]`);
      } else if (a.sound) parts.push(`[${tr('Son joint', 'Attached sound')}: ${a.name}.${more} ${heard(a)}]`);
      else if (a.textContent && isText(a.textContent)) {
        const cut = a.truncated ? `\n[${tr('Fichier coupé ici : la suite n’est pas fournie. Dis-le si la question en dépend.', 'File cut here: the rest is not provided. Say so if the question depends on it.')}]` : '';
        parts.push(`[${tr('Fichier joint', 'Attached file')}: ${a.name}${a.note ? `. ${a.note}` : ''}]\n${a.textContent}${cut}`);
      } else if (places.has(a.id)) parts.push(`[${tr('Fichier joint', 'Attached file')}: ${a.name}${a.note ? `. ${a.note}` : ''}]`);
      else if (a.stored)
        parts.push(
          `[${tr('Fichier joint', 'Attached file')}: ${a.name}. ` +
            tr(
              `Son contenu n’est pas donné ici${a.note ? ` (${a.note})` : ''}. Un programme du bac à sable peut l’ouvrir : entrees/${a.name}. Sans lui, dis que tu ne l’as pas lu.`,
              `Its content is not given here${a.note ? ` (${a.note})` : ''}. A program in the sandbox can open it: entrees/${a.name}. Without it, say that you have not read it.`
            ) +
            ']'
        );
      else parts.push(`[${tr('Fichier joint illisible', 'Unreadable attached file')}: ${a.name}]`);
      if (places.has(a.id)) parts.push(`[${tr('Le fichier lui-même, à ouvrir avec tes outils', 'The file itself, to open with your tools')}: ${places.get(a.id)}]`);
    }
    // Small models take these words for those of the user.
    if (m.attachments?.some((a) => a.frames || a.speech || a.seen)) parts.unshift(tr('[Entre crochets, ce que l’application donne des fichiers joints : ce ne sont pas les mots de l’utilisateur.]', '[In brackets, what the application gives of the attached files: these are not the words of the user.]'));
    out.push({ role: m.role, content: [m.content, ...parts].filter(Boolean).join('\n\n'), ...(images.length ? { images } : {}), ...(parts.length ? { files: true } : {}) });
  }
  return out.reverse();
}

const JOINED = /^\[(?:Fichier joint|Attached file): (.+?)(?:\. |\]\n)/;
/**
 * The texts of the joined files, cut from the longest until about `tokens` fewer are needed: the start and the end stay.
 * The cut is said to the model; `names` is for the user.
 * @param {number} [least] characters that each file keeps
 */
export function shorterFiles(messages, tokens, least = 2000) {
  let left = tokens * 3;
  if (left <= 0) return { messages, names: [] };
  const split = messages.map((m) => (m.files && typeof m.content === 'string' ? m.content.split(/\n\n(?=\[(?:Fichier joint|Attached file): )/).map((text) => ({ text, name: JOINED.exec(text)?.[1], kept: text.length })) : null));
  const all = split.flat().filter((p) => p?.name);
  const cut = new Set();
  for (let i = 0; i < 80 && left > 0; i++) {
    const p = all.reduce((best, x) => (!best || x.kept > best.kept ? x : best), null);
    if (!p || p.kept <= least + 500) break;
    const kept = Math.max(least, p.kept - left - 200, Math.floor(p.kept / 2));
    left -= p.kept - kept - (cut.has(p) ? 0 : 200);
    p.kept = kept;
    cut.add(p);
  }
  if (!cut.size) return { messages, names: [] };
  const shown = (p) => {
    if (!cut.has(p)) return p.text;
    const head = Math.floor((p.kept * 2) / 3);
    const gone = (p.text.length - p.kept).toLocaleString(tr('fr-FR', 'en-US'));
    return `${p.text.slice(0, head)}\n[${tr(`${gone} caractères retirés ici : le fichier est trop long pour toi. Dis-le si la question en dépend.`, `${gone} characters taken out here: the file is too long for you. Say so if the question depends on them.`)}]\n${p.text.slice(head - p.kept)}`;
  };
  return { messages: messages.map((m, i) => (split[i]?.some((p) => cut.has(p)) ? { ...m, content: split[i].map(shown).join('\n\n') } : m)), names: [...cut].map((p) => p.name) };
}

/** Said to the user when a file was only read in part. */
export const partlyRead = (names) =>
  tr(`${names.join(', ')} : trop long pour ce modèle. Il n’en lit que le début et la fin. Un modèle avec un plus grand contexte lirait tout.`, `${names.join(', ')}: too long for this model. It only reads the start and the end. A model with a larger context would read it all.`);

/** What the user changed by hand in the files of the chat since the last answer. */
export function withChanges(messages, files) {
  if (!files.length || !messages.length) return messages;
  const last = messages.at(-1);
  const told = files.map(
    (f) =>
      `[${tr('Fichier modifié par l’utilisateur depuis ta dernière réponse', 'File changed by the user since your last answer')}: ${f.name} (version ${f.version}). ${tr('C’est cette version qui compte.', 'This version is the one that counts.')}]\n${f.text.slice(0, 40_000)}${f.text.length > 40_000 ? `\n[${tr('Coupé ici.', 'Cut here.')}]` : ''}`
  );
  return [...messages.slice(0, -1), { ...last, content: [last.content, ...told].join('\n\n'), files: true }];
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
