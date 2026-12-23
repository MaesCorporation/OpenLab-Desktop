// Many photos and videos in one message: more than a model can look at in one go. Each one is looked at on its own, in
// batches that fit, what was seen is written down with its times, and the answer is made from these notes. Nothing is
// left out without a word: a file that could not be read is named. The notes stay with the message, so that stopping
// loses nothing, and one file can be looked at again, closer.
import path from 'node:path';
import { MAX_IMAGES, clock, picturesOf, withAttachments } from '../ai/attachments.mjs';
import { tr } from '../i18n.mjs';

export const LOOK_TOOL = 'media_look';
/** Pictures in one request while each file is looked at on its own. */
const BATCH = 8;
const ONLINE_AT_ONCE = 3;
const LIST = { type: 'array', items: { type: 'string' } };
const SEEN = {
  type: 'object',
  properties: {
    pictures: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, what: { type: 'string' } }, required: ['n', 'what'] } },
    summary: { type: 'string' },
    people: LIST,
    objects: LIST,
    text_read: LIST,
    unsure: LIST,
  },
  required: ['pictures', 'summary', 'people', 'objects', 'text_read', 'unsure'],
};

const lookTool = (names) => ({
  name: LOOK_TOOL,
  source: 'media',
  description: tr(
    `Regarder de nouveau, de plus près, une photo ou un moment d’une vidéo jointe à cette conversation (${names}). Utile quand les notes ne suffisent pas pour répondre.`,
    `Look again, closer, at a photo or a moment of a video joined to this conversation (${names}). Useful when the notes are not enough to answer.`
  ),
  inputSchema: {
    type: 'object',
    properties: {
      file: { type: 'string', description: tr('Nom du fichier', 'Name of the file') },
      question: { type: 'string', description: tr('Ce qu’il faut y chercher', 'What to look for in it') },
      from: { type: 'string', description: tr('Vidéo : début du moment, par exemple 0:12', 'Video: start of the moment, for example 0:12') },
      to: { type: 'string', description: tr('Vidéo : fin du moment, par exemple 0:20', 'Video: end of the moment, for example 0:20') },
    },
    required: ['file', 'question'],
  },
});

const isVideo = (a) => Boolean(a.frames?.length);
const hasPictures = (a) => picturesOf(a).length > 0;
const mediaOf = (messages) => messages.flatMap((m) => (m.role === 'user' ? m.attachments || [] : [])).filter(hasPictures);
const plain = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const seconds = (v) => {
  const parts = String(v ?? '')
    .trim()
    .split(':')
    .map(Number);
  return parts.length && parts.every(Number.isFinite) ? parts.reduce((a, n) => a * 60 + n, 0) : null;
};

/** The files a question is about: named, or “the 3rd video”, “photo 2”. */
export function askedAgain(question, media) {
  const q = plain(question);
  const out = new Set();
  for (const a of media) {
    const name = plain(a.name);
    const stem = name.replace(/\.[^.]*$/, '');
    if (q.includes(name) || (stem.length > 2 && new RegExp(`(^|[^a-z0-9])${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(q))) out.add(a.id);
  }
  const kinds = [
    [/video/, media.filter(isVideo)],
    [/photo|image|picture/, media.filter((a) => !isVideo(a))],
  ];
  for (const [word, list] of kinds)
    for (const m of q.matchAll(
      new RegExp(
        `(?:(?:${word.source})s?\\s*(?:n[°o]\\.?|numero|number|#)?\\s*(\\d{1,2})\\b|\\b(\\d{1,2})\\s*(?:e|eme|er|ere|st|nd|rd|th)\\s*(?:${word.source}))`,
        'g'
      )
    ))
      if (list[Number(m[1] || m[2]) - 1]) out.add(list[Number(m[1] || m[2]) - 1].id);
  return out;
}

/** A text, whatever a model put in its place: a list, or an object of its own. */
const words = (v) => (v && typeof v === 'object' ? Object.values(v).map(words).filter(Boolean).join(' ') : String(v ?? '').trim());

/** Described in its own words, out of any program it added: kept, unless it is only the start of a broken form. */
const prose = (text) => {
  const said = String(text || '');
  const form = /"(?:pictures|summary|what)"\s*:/.test(said) || said.trim().startsWith('{');
  return form
    ? ''
    : said
        .replace(/```[\s\S]*?(?:```|$)/g, '')
        .trim()
        .slice(0, 4000);
};

/** What a model wrote, read as well as it can be: small ones forget the end of their JSON. */
export function readSeen(text) {
  const raw = String(text || '')
    .replace(/^[\s\S]*?```(?:json)?\s*/i, (s) => (s.includes('{') ? s : ''))
    .replace(/```[\s\S]*$/, '');
  const from = raw.indexOf('{');
  const body = from < 0 ? '' : raw.slice(from, raw.lastIndexOf('}') + 1);
  const strings = (v) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).map(words).filter(Boolean))].slice(0, 30);
  try {
    const o = JSON.parse(body);
    return {
      pictures: (Array.isArray(o.pictures) ? o.pictures : [])
        .map((p, i) => ({ n: Number(p?.n) || i + 1, what: words(p?.what ?? (typeof p === 'object' && p ? { ...p, n: '' } : p)) }))
        .filter((p) => p.what),
      summary: words(o.summary),
      people: strings(o.people),
      objects: strings(o.objects),
      text_read: strings(o.text_read),
      unsure: strings(o.unsure),
    };
  } catch {
    const pictures = [...raw.matchAll(/"n"\s*:\s*(\d+)\s*,\s*"what"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => ({
      n: Number(m[1]),
      what: m[2].replace(/\\"/g, '"'),
    }));
    const summary = /"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw)?.[1]?.replace(/\\"/g, '"') || (pictures.length ? '' : prose(text));
    return pictures.length || summary ? { pictures, summary, people: [], objects: [], text_read: [], unsure: [] } : null;
  }
}

const SAME = /^(idem|same|ditto|(meme|same|identique|identical) (scene|image|picture|que|as|to)[^.:;,]{0,40})\W*$/;
/** The notes on one file, the same whatever the model. Times come from the file itself, never from the model. */
export function notesOf(a, parts) {
  const rows = [];
  for (const { times, seen } of parts)
    for (const p of seen.pictures) {
      const time = times[p.n - 1];
      if (time === undefined && isVideo(a)) continue;
      const last = rows.at(-1);
      if (last && (plain(last.what) === plain(p.what) || SAME.test(plain(p.what)))) last.to = time;
      else rows.push({ from: time, what: p.what });
    }
  const all = (k) => {
    const seen = new Map(parts.flatMap((p) => p.seen[k]).map((s) => [plain(s), s]));
    return [...seen.values()].slice(0, 30).join(', ');
  };
  const line = (label, value) => (value ? [`${label}${tr(' : ', ': ')}${value}`] : []);
  return [
    ...line(
      tr('Résumé', 'Summary'),
      parts
        .filter((p) => p.seen.summary)
        .map((p) => (isVideo(a) && parts.length > 1 ? `(${clock(p.times[0])}–${clock(p.times.at(-1))}) ${p.seen.summary}` : p.seen.summary))
        .join(' ')
    ),
    ...(isVideo(a)
      ? rows.map((r) => `${clock(r.from)}${r.to !== undefined ? `–${clock(r.to)}` : ''}${tr(' : ', ': ')}${r.what}`)
      : parts.every((p) => p.seen.summary)
        ? []
        : rows.map((r) => r.what)),
    ...line(tr('Personnes', 'People'), all('people')),
    ...line(tr('Objets', 'Objects'), all('objects')),
    ...line(tr('Texte lu', 'Text read'), all('text_read')),
    ...line(tr('Incertain', 'Unsure'), all('unsure')),
  ]
    .join('\n')
    .slice(0, 12_000);
}

/** The provider would answer the same to every file: a wrong key, no credit, an unknown model. */
const hopeless = (err) => [401, 402, 403, 404].includes(err.providerStatus) || err.name === 'AbortError';

/**
 * To describe pictures one after the other: the smallest model that reads them well, not the first of the list, which
 * can take minutes to load. Under 3 GB they miss words: the biggest of those then. Same choice in src/lib/eyes.ts.
 */
export function lightest(list) {
  const sized = list.filter((m) => m.sizeBytes > 0).sort((a, b) => a.sizeBytes - b.sizeBytes);
  return sized.find((m) => m.sizeBytes >= 3e9) || sized.at(-1) || list[0];
}

export class MediaReader {
  /**
   * @param {{router:object, listModels:() => Promise<object[]>, framesOf:(p:object) => Promise<{time:number, dataUrl:string}[]>, allowed?:(model:string) => boolean}} deps
   *   `framesOf`: other moments of a video, taken from its original
   */
  constructor({ router, listModels, framesOf, allowed = () => true }) {
    Object.assign(this, { router, listModels, framesOf, allowed });
    this.known = new Map();
  }

  /** @param {string} [provider] only its models: the other ones, which can be slow to answer, are not waited for */
  async models(provider = '') {
    const known = this.known.get(provider);
    if (known && Date.now() - known.at < 60_000) return known.list;
    const list = await this.listModels(provider).catch(() => []);
    if (list.length) this.known.set(provider, { at: Date.now(), list });
    return list;
  }

  /** Whether it sees (null: nobody says), and the room it has. */
  async about(model) {
    const m = (await this.models(String(model).split(':')[0])).find((x) => x.fullId === model);
    return { vision: m?.supportsVision ?? null, context: Number(m?.context) || 0, local: m?.isLocal ?? true };
  }

  /** Without a user to ask: a model that sees, at the same place, or on this computer. Never sent anywhere new. */
  async eyesFor(model) {
    const provider = String(model).split(':')[0];
    const list = (await this.models()).filter((m) => m.supportsVision === true && this.allowed(m.fullId));
    const near = list.filter((m) => m.fullId.split(':')[0] === provider);
    return lightest(near.length ? near : list.filter((m) => m.isLocal))?.fullId || '';
  }

  /** The tool to look again, when there is something to look at. */
  tools(messages) {
    const media = mediaOf(messages);
    return media.length
      ? [
          lookTool(
            media
              .slice(-20)
              .map((a) => a.name)
              .join(', ')
          ),
        ]
      : [];
  }

  /**
   * The conversation as the model will read it.
   * @param {object} p
   * @param {string} [p.eyes] the model that looks at the pictures for one that does not see
   * @param {boolean} [p.apart] the pictures were refused as a whole: one file at a time
   * @param {boolean} [p.automatic] no user to ask: `eyesFor` chooses
   * @param {(id:string, seen:object) => void} [p.save] called for each file, as soon as it was looked at
   * @returns {Promise<{messages:object[], looked:number, failed:{name:string, why:string}[], costUsd:number}>}
   */
  async prepare({ conversationId = '', messages, model, eyes = '', apart = false, automatic = false, onEvent = () => {}, signal, save = () => {} }) {
    const media = mediaOf(messages);
    const none = { looked: 0, failed: [], costUsd: 0 };
    if (!media.length) return { messages: withAttachments(messages), ...none };
    const last = messages.findLast((m) => m.role === 'user');
    const now = mediaOf([last]);
    const info = await this.about(model);
    const blind = info.vision === false || (Boolean(eyes) && eyes !== model);
    const reader = blind ? eyes || media.findLast((a) => a.seen)?.seen.model || (automatic ? await this.eyesFor(model) : '') : model;
    const again = blind
      ? new Set()
      : askedAgain(
          last.content,
          media.filter((a) => !now.includes(a))
        );
    // What a model with a small context can look at in one go: half of it at most, for the pictures.
    const room = info.local ? Math.min(info.context || 32_768, 32_768) / 2 : 60_000;
    const pictures = now.flatMap(picturesOf);
    const fits = pictures.length <= MAX_IMAGES && pictures.reduce((n, p) => n + p.tokens, 0) <= room;
    // Many files at once: a model of this computer forgets some of them, without a word. One by one, it does not.
    // A video next to a photo: its pictures and the photo are taken for one another.
    const crowded = info.local && ((now.length > 2 && pictures.length > BATCH) || (now.length > 1 && now.some(isVideo)));
    const inNotes = blind || apart || !fits || crowded;
    const todo = !inNotes || !reader ? [] : (blind ? media : now).filter((a) => !a.seen);
    const failed = new Map();
    let costUsd = 0;
    if (todo.length) {
      const all = (blind ? media : now).length;
      let done = all - todo.length;
      const say = (more) => onEvent({ type: 'media', total: all, done, ...more });
      const eyesInfo = reader === model ? info : await this.about(reader);
      const state = { size: apart ? BATCH / 2 : BATCH, careful: eyesInfo.vision === null };
      const one = async (a) => {
        signal?.throwIfAborted();
        say({ name: a.name });
        try {
          const out = await this.describe(a, {
            model: reader,
            question: last.content,
            signal,
            conversationId,
            state,
            onPart: (part, parts) => say({ name: a.name, part, parts }),
          });
          costUsd += out.costUsd;
          a.seen = { model: reader, text: out.text };
          save(a.id, a.seen);
          done++;
          say({ name: a.name, id: a.id, seen: a.seen });
        } catch (err) {
          if (signal?.aborted || hopeless(err)) throw err;
          failed.set(a.id, err.message);
          done++;
          say({ name: a.name, id: a.id, error: err.message });
        }
      };
      const queue = [...todo];
      // The first one alone: a model that cannot see, or a wrong key, is known before the others are sent.
      await one(queue.shift());
      const lanes = eyesInfo.local ? 1 : ONLINE_AT_ONCE;
      await Promise.all(
        Array.from({ length: lanes }, async () => {
          while (queue.length) await one(queue.shift());
        })
      );
      if (failed.size === todo.length && !media.some((a) => a.seen)) throw Object.assign(new Error([...new Set(failed.values())][0]), { status: 400 });
    }
    const ready = withAttachments(messages, { notes: inNotes && Boolean(reader || now.every((a) => a.seen)), again, failed });
    if (todo.length > 1 || (inNotes && now.length > 1)) {
      const said = ready.findLast((m) => m.role === 'user');
      // Told exactly: a small model takes "photo_2, photo_4" for a missing photo_3.
      const lost = now.filter((a) => failed.has(a.id)).map((a) => a.name);
      const all = lost.length
        ? tr(`N’ont pas pu être regardés : ${lost.join(', ')}. Dis-le.`, `Could not be looked at: ${lost.join(', ')}. Say so.`)
        : tr(
            'Tous ont été regardés : il n’en manque aucun, même si leurs numéros ne se suivent pas.',
            'All were looked at: none is missing, even if their numbers do not follow each other.'
          );
      said.content += `\n\n[${tr(
        `Les ${now.length} médias joints ont été regardés un par un ; ce qui précède est tout ce qui en a été vu et entendu. Réponds à partir de ces notes : parle de chaque média par son nom, garde les heures des vidéos, et dis ce qui est incertain. ${all}`,
        `The ${now.length} joined media were looked at one by one; what precedes is all that was seen and heard in them. Answer from these notes: speak of each one by its name, keep the times of the videos, and say what is unsure. ${all}`
      )}]`;
    }
    return {
      messages: ready,
      looked: todo.length - failed.size,
      failed: media.filter((a) => failed.has(a.id)).map((a) => ({ name: a.name, why: failed.get(a.id) })),
      costUsd,
    };
  }

  /** One photo, one video, one scanned document: what is in it, by batches that the model accepts. */
  async describe(a, { model, question = '', signal, conversationId = '', state = { size: BATCH, careful: true }, onPart = () => {} }) {
    const all = picturesOf(a);
    const parts = [];
    let costUsd = 0;
    let at = 0;
    let errors = 0;
    while (at < all.length) {
      signal?.throwIfAborted();
      // Even parts: a last picture left alone would be told without what came before.
      const left = all.length - at;
      const batch = all.slice(at, at + (state.careful ? 1 : Math.ceil(left / Math.ceil(left / state.size))));
      onPart(at, all.length);
      try {
        const { seen, cost } = await this._ask(a, batch, { model, question, signal, conversationId });
        costUsd += cost;
        parts.push({ times: batch.map((p) => p.time), seen });
        at += batch.length;
        state.careful = false;
        errors = 0;
      } catch (err) {
        if (signal?.aborted || hopeless(err)) throw err;
        // Too much for it, or for its server: half as much, and what was already looked at is kept.
        if (batch.length > 1) state.size = Math.max(1, Math.floor(batch.length / 2));
        else if (++errors > 1) {
          if (!parts.length) throw err;
          parts.push({
            times: [batch[0].time],
            seen: {
              pictures: [],
              summary: '',
              people: [],
              objects: [],
              text_read: [],
              unsure: [
                isVideo(a)
                  ? tr(`le moment ${clock(batch[0].time)} n’a pas pu être regardé`, `the moment ${clock(batch[0].time)} could not be looked at`)
                  : tr(`la page ${batch[0].page} n’a pas pu être lue`, `page ${batch[0].page} could not be read`),
              ],
            },
          });
          at++;
          errors = 0;
        } else if (err.providerStatus === 429) await new Promise((ok) => setTimeout(ok, 5000));
      }
    }
    return { text: notesOf(a, parts), costUsd };
  }

  async _ask(a, batch, { model, question, signal, conversationId, closer = false }) {
    const n = batch.length;
    const which = isVideo(a)
      ? tr(
          `${n} image${n > 1 ? 's' : ''} fixe${n > 1 ? 's' : ''} de la vidéo « ${a.name} », dans l’ordre, prise${n > 1 ? 's' : ''} à ${batch.map((p, i) => `${n > 1 ? `n° ${i + 1} : ` : ''}${clock(p.time)}`).join(', ')}.`,
          `${n} still picture${n > 1 ? 's' : ''} of the video “${a.name}”, in order, taken at ${batch.map((p, i) => `${n > 1 ? `no. ${i + 1}: ` : ''}${clock(p.time)}`).join(', ')}.`
        )
      : a.pages?.length
        ? tr(
            `${n > 1 ? 'Pages' : 'Page'} ${batch.map((p) => p.page).join(', ')} du document « ${a.name} ».`,
            `${n > 1 ? 'Pages' : 'Page'} ${batch.map((p) => p.page).join(', ')} of the document “${a.name}”.`
          )
        : tr(`La photo « ${a.name} ».`, `The photo “${a.name}”.`);
    const task = closer
      ? tr(
          `Réponds à cette question, en quelques phrases, seulement avec ce que tu vois : ${question}`,
          `Answer this question, in a few sentences, only from what you see: ${question}`
        )
      : tr(
          `Décris-les pour quelqu’un qui ne les voit pas. « pictures » : une ligne par image (n, puis ce qu’on y voit : lieu, action, couleurs, nombres, et ce qui a bougé ou changé depuis l’image d’avant). « summary » : deux phrases sur l’ensemble. « people » : les personnes et ce qu’elles font. « objects » : les objets utiles. « text_read » : tout texte ou nombre écrit, recopié exactement${a.pages?.length ? ', en entier' : ''}. « unsure » : ce que tu distingues mal. N’invente rien ; une liste peut être vide.${question.trim() ? ` L’utilisateur demande : « ${question.trim().slice(0, 1500)} » : note surtout ce qui aide à y répondre, sans y répondre.` : ''} Réponds en JSON, en français.`,
          `Describe them for someone who cannot see them. “pictures”: one line per picture (n, then what is seen: place, action, colours, numbers, and what moved or changed since the picture before). “summary”: two sentences on the whole. “people”: the people and what they do. “objects”: the useful objects. “text_read”: any written text or number, copied exactly${a.pages?.length ? ', in full' : ''}. “unsure”: what you cannot make out. Never make anything up; a list can be empty.${question.trim() ? ` The user asks: “${question.trim().slice(0, 1500)}”: note above all what helps to answer it, without answering it.` : ''} Answer in JSON, in English.`
        );
    const res = await this.router.streamChat({
      conversationId,
      messages: [{ role: 'user', content: `${which}\n${task}`, images: batch.map(({ mimeType, data, tokens }) => ({ mimeType, data, tokens })), files: true }],
      systemPrompt: tr('Tu regardes des images et tu notes fidèlement ce qui s’y trouve.', 'You look at pictures and faithfully write down what is in them.'),
      fullModelId: model,
      temperature: 0.1,
      maxTokens: closer ? 800 : 700 + 160 * n + (a.pages?.length ? 1500 * n : 0),
      reasoningEffort: 'off',
      tools: [],
      interactive: false,
      source: 'media',
      abortSignal: signal,
      schema: closer ? null : SEEN,
    });
    signal?.throwIfAborted();
    const cost = res.cost?.costUsd || 0;
    if (closer) return { text: res.text.trim(), cost };
    const seen = readSeen(res.text);
    if (!seen || (!seen.pictures.length && !seen.summary))
      throw new Error(tr('le modèle n’a rien écrit d’utilisable sur ce fichier', 'the model wrote nothing usable about this file'));
    return { seen, cost };
  }

  /** A photo, a video, a sound or a scanned document as text: for a study, whose members read. */
  async asText(a, { model, signal }) {
    if (hasPictures(a)) {
      const eyes = (await this.about(model)).vision === false ? await this.eyesFor(model) : model;
      if (!eyes)
        throw Object.assign(
          new Error(
            tr(
              'Aucun modèle qui voit les images : installez-en un dans Modèles locaux, ou joignez un texte.',
              'No model that sees pictures: install one in Local models, or join a text.'
            )
          ),
          { status: 409 }
        );
      a.seen = { model: eyes, text: (await this.describe(a, { model: eyes, signal })).text };
    }
    return withAttachments([{ role: 'user', content: '', attachments: [a] }], { notes: true })[0].content;
  }

  /** The tool: one file again, a moment of it, with the question of the model. */
  async look({ messages, args, model, signal, conversationId = '' }) {
    const media = mediaOf(messages);
    const wanted = plain(path.basename(String(args?.file || '')));
    const a =
      media.findLast((m) => plain(m.name) === wanted) ||
      media.findLast((m) => wanted && (plain(m.name).includes(wanted) || wanted.includes(plain(m.name)))) ||
      (media.length === 1 ? media[0] : null);
    if (!a)
      throw new Error(
        tr(`Fichier introuvable. Il y a : ${media.map((m) => m.name).join(', ')}.`, `File not found. There are: ${media.map((m) => m.name).join(', ')}.`)
      );
    const info = await this.about(model);
    const eyes = info.vision === false ? a.seen?.model || (await this.eyesFor(model)) : model;
    if (!eyes) throw new Error(tr('Aucun modèle qui voit les images n’est disponible.', 'No model that sees pictures is available.'));
    let pictures = picturesOf(a);
    let from = seconds(args.from);
    let to = seconds(args.to);
    if (isVideo(a) && (from !== null || to !== null)) {
      from = Math.max(0, from ?? 0);
      to = Math.min(a.duration || Infinity, Math.max(from + 1, to ?? from + 5));
      const near = pictures.filter((p) => p.time >= from - 0.5 && p.time <= to + 0.5);
      // Moments between those kept with the message, taken from the video itself.
      const more = a.stored ? await this.framesOf({ id: a.id, name: a.name, from, to, count: BATCH, signal }).catch(() => []) : [];
      pictures = more.length ? picturesOf({ ...a, frames: more }) : near.length ? near : pictures;
    }
    if (pictures.length > BATCH) pictures = Array.from({ length: BATCH }, (_, i) => pictures[Math.round((i * (pictures.length - 1)) / (BATCH - 1))]);
    const { text } = await this._ask(a, pictures, { model: eyes, question: String(args?.question || '').slice(0, 2000), signal, conversationId, closer: true });
    return { file: a.name, ...(isVideo(a) ? { moments: pictures.map((p) => clock(p.time)) } : {}), seen: text, ...(eyes === model ? {} : { seen_by: eyes }) };
  }
}
