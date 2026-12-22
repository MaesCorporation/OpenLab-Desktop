// Photos and videos: which moments are kept, how many are looked at, what the model reads, and what happens when one
// of them, or the whole, goes wrong.
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanAttachments, withAttachments } from '../../server/ai/attachments.mjs';
import { askedAgain, lightest, MediaReader, notesOf, readSeen } from '../../server/media/look.mjs';
import { lightest as proposed, sightToInstall, whoSees } from '../../src/lib/eyes.ts';
import { chooseMoments, looksAt, MAX_FRAMES } from '../../src/lib/frames.ts';
import { cutsOf, wavOf } from '../../src/lib/sound.ts';
import { fakeModel, startWithModel, toolCall, toolsOf } from '../proactive/helpers.mjs';
import { appHeaders } from '../security/helpers.mjs';

const DATA = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
const PNG = `data:image/png;base64,${DATA}`;
const photo = (name, extra = {}) => ({ id: crypto.randomUUID(), name, type: 'image/png', size: 70, dataUrl: PNG, width: 640, height: 480, ...extra });
const film = (name, n = 8, extra = {}) => ({
  id: crypto.randomUUID(),
  name,
  type: 'video/mp4',
  size: 9,
  duration: n * 2,
  width: 512,
  height: 288,
  sound: 'none',
  frames: Array.from({ length: n }, (_, i) => ({ time: i * 2, dataUrl: PNG })),
  ...extra,
});
const picturesIn = (request) => request.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((p) => p.type === 'image_url').length;
const textOf = (request) => {
  const { content } = request.messages.findLast((m) => m.role === 'user');
  return typeof content === 'string' ? content : content.filter((p) => p.type === 'text').map((p) => p.text).join('\n'); // prettier-ignore
};
const asked = (request) => /« ([^»]+) »|“([^”]+)”/.exec(textOf(request))?.slice(1).find(Boolean);
/** A model that sees: for each request of one file, one line per picture. */
const seer = (request) =>
  JSON.stringify({
    pictures: Array.from({ length: picturesIn(request) }, (_, i) => ({ n: i + 1, what: `${asked(request)} vue ${i + 1}` })),
    summary: `Résumé de ${asked(request)}`,
    people: [],
    objects: ['vélo'],
    text_read: ['RUE 12'],
    unsure: [],
  });
const looking = (request) => request.max_tokens > 0 && picturesIn(request) > 0;

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const start = async (reply) => {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model);
  open.push(
    () => srv.close(),
    () => model.close()
  );
  const send = async (body) => {
    const res = await fetch(`${srv.base}/api/chat/send`, {
      method: 'POST',
      headers: { ...appHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fake:m', ...body }),
      signal: body.signal,
    });
    const events = [...(await res.text()).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
    return {
      events,
      media: events.filter((e) => e.type === 'media'),
      id: events.find((e) => e.type === 'init')?.conversationId,
      error: events.find((e) => e.type === 'error')?.error,
      answer: events.find((e) => e.type === 'done')?.message,
    };
  };
  return { ...srv, model, send };
};

describe('the moments of a video', () => {
  const look = (time, level) => ({ time, gray: new Uint8Array(576).fill(level) });
  it('a scene that changes is kept, the same picture is not kept twice', () => {
    const times = looksAt(30);
    // Three scenes, the second one very short: a regular step would miss it.
    const moments = chooseMoments(times.map((t) => look(t, t < 14 ? 40 : t < 15 ? 200 : 90)), 30); // prettier-ignore
    expect(moments.some((t) => t >= 14 && t < 15)).toBe(true);
    expect(moments).toHaveLength(3);
    expect(moments).toEqual([...moments].sort((a, b) => a - b));
  });
  it('a long video that moves all the time has more pictures, never too many; a still one has two', () => {
    const busy = looksAt(600);
    const many = chooseMoments(busy.map((t, i) => look(t, (i * 97) % 251)), 600).length; // prettier-ignore
    expect(many).toBeGreaterThanOrEqual(16);
    expect(many).toBeLessThanOrEqual(MAX_FRAMES);
    expect(chooseMoments(busy.map((t) => look(t, 10)), 600)).toHaveLength(2); // prettier-ignore
    expect(chooseMoments([], 10)).toEqual([]);
  });
  it('a word that appears is dated where it appears; the grain of the film is not a change', () => {
    const grain = (i) => (i % 5) - 2;
    const paper = (t, k) => Uint8Array.from({ length: 64 * 36 }, (_, i) => 200 + grain(i + k) - (t >= 9 && i > 1400 && i < 1720 && i % 3 ? 150 : 0));
    const times = looksAt(14);
    const moments = chooseMoments(times.map((time, k) => ({ time, gray: paper(time, k) })), 14); // prettier-ignore
    expect(moments).toHaveLength(2);
    expect(moments[1]).toBeGreaterThanOrEqual(9);
    expect(moments[1]).toBeLessThan(9.6);
  });
  it('a scene that comes back is shown again', () => {
    const moments = chooseMoments(looksAt(12).map((t) => look(t, t < 4 || t >= 8 ? 40 : 200)), 12); // prettier-ignore
    expect(moments).toHaveLength(3);
  });
  it('a long sound is cut where nobody speaks; silence is not sent', () => {
    const rate = 1000;
    const samples = new Float32Array(60 * rate).fill(0.5);
    samples.fill(0, 22 * rate, 23 * rate);
    const cuts = cutsOf(samples, rate, 25);
    expect(cuts[1] / rate).toBeGreaterThanOrEqual(22);
    expect(cuts[1] / rate).toBeLessThanOrEqual(23);
    expect(wavOf(new Float32Array(100))).toBe('');
    expect(wavOf(samples.subarray(0, 100))).not.toBe('');
  });
});

describe('what the model reads', () => {
  const read = (a, o) => withAttachments([{ role: 'user', content: 'Alors ?', attachments: cleanAttachments([a]) }], o)[0];
  it('what is said comes with its times, and a missing sound is never kept quiet', () => {
    const spoken = read(film('réunion.mp4', 2, { sound: 'written', speech: [{ time: 3, text: 'Bonjour à tous.' }, { time: 65, text: 'Le budget est voté.' }] })); // prettier-ignore
    expect(spoken.content).toContain('0:03 Bonjour à tous.');
    expect(spoken.content).toContain('1:05 Le budget est voté.');
    expect(read(film('a.mp4', 2, { sound: 'silent' })).content).toMatch(/Aucune parole|No speech/);
    expect(read(film('a.mp4', 2)).content).toMatch(/pas de son|no sound/);
    expect(read(film('a.mp4', 2, { sound: 'unread', note: 'Dictée absente.' })).content).toMatch(
      /Dictée absente\.[\s\S]*(Le son n’est pas fourni|The sound is not provided)/
    );
    expect(
      read({ id: 's', name: 'mémo.mp3', type: 'audio/mpeg', size: 5, sound: 'written', speech: [{ time: 0, text: 'Acheter du pain.' }] }).content
    ).toContain('Acheter du pain.');
  });
  it('a scanned document is given as pages, and said to be', () => {
    const m = read({ id: 'd', name: 'bail.pdf', type: 'application/pdf', size: 5, pages: [{ n: 1, dataUrl: PNG }, { n: 2, dataUrl: PNG }], width: 100, height: 140 }); // prettier-ignore
    expect(m.images).toHaveLength(2);
    expect(m.content).toMatch(/pages 1, 2/);
  });
  it('the notes stand for the pictures of an older message; one that could not be looked at is named', () => {
    const a = film('plage.mp4', 4, { seen: { model: 'x:y', text: '0:02 : un chien court' } });
    expect(read(a).content).toContain('un chien court');
    expect(read(a).images).toBeUndefined();
    expect(read(a, { again: new Set([a.id]) }).images).toHaveLength(4);
    expect(read(a, { failed: new Map([[a.id, 'illisible']]) }).content).toMatch(/illisible/);
  });
  it('refuses what is not a picture among the pages or the moments', () => {
    expect(() => cleanAttachments([{ id: 'd', name: 'a.pdf', pages: [{ n: 1, dataUrl: 'data:text/html;base64,PGI+' }] }])).toThrow();
    expect(() => cleanAttachments([film('a.mp4', 25)])).toThrow();
  });
});

describe('the notes', () => {
  it('times come from the file, whatever the model says; the same picture twice is one line', () => {
    const a = film('a.mp4', 4);
    const text = notesOf(a, [{ times: [0, 2, 4, 6], seen: { pictures: [{ n: 1, what: 'une route' }, { n: 2, what: 'Même scène que l’image 1.' }, { n: 3, what: 'une voiture' }, { n: 9, what: 'inventé' }], summary: 'Une route.', people: [], objects: ['voiture', 'Voiture'], text_read: ['STOP'], unsure: [] } }]); // prettier-ignore
    expect(text).toMatch(/0:00–0:02\s?: une route/);
    expect(text).toMatch(/0:04\s?: une voiture/);
    expect(text).not.toContain('inventé');
    expect(text).toMatch(/(Texte lu|Text read)\s?: STOP/);
  });
  it('an answer cut in the middle, or wrapped in words, is still read', () => {
    expect(readSeen('Voici :\n```json\n{"pictures":[{"n":1,"what":"un chat"}],"summary":"Un chat."}\n```').pictures).toEqual([{ n: 1, what: 'un chat' }]);
    expect(readSeen('{"pictures":[{"n":1,"what":"un \\"chat\\""},{"n":2,"what":"un ch').pictures).toEqual([{ n: 1, what: 'un "chat"' }]);
    expect(readSeen('Un chat dort sur un canapé.').summary).toBe('Un chat dort sur un canapé.');
    expect(readSeen('')).toBeNull();
    // In its own words, with a program nobody asked for: the words are kept. The start of a broken form is not.
    expect(readSeen('Une carte rouge.\n```html\n<script>function f() { return 1; }</script>\n```').summary).toBe('Une carte rouge.');
    expect(readSeen('Voici :\n```json\n{"pictures": oups')).toBeNull();
    // Filed in its own way: the words are kept, never “[object Object]”.
    const own = readSeen('{"pictures":[{"n":1,"scene":"une facture"}],"summary":{"type":"facture","numero":8265},"objects":[{"nom":"papier"}]}');
    expect(own).toMatchObject({ pictures: [{ n: 1, what: 'une facture' }], summary: 'facture 8265', objects: ['papier'] });
  });
  it('a question names its file: by its name, or by its number', () => {
    const [a, b, c] = [film('plage.mp4', 2), film('02-voiture.mp4', 2), photo('chat.png')];
    const media = [a, b, c];
    expect([...askedAgain('Que fait la vidéo 2 ?', media)]).toEqual([b.id]);
    expect([...askedAgain('Look at the 1st video again', media)]).toEqual([a.id]);
    expect([...askedAgain('Et sur la photo 1 ?', media)]).toEqual([c.id]);
    expect([...askedAgain('Dans PLAGE, qui court ?', media)]).toEqual([a.id]);
    expect([...askedAgain('Merci beaucoup', media)]).toEqual([]);
  });
});

describe('many at once', () => {
  it('ten videos and three photos: each is looked at, in batches, then one answer names them all', async () => {
    const srv = await start((r) => (looking(r) ? seer(r) : 'Synthèse des treize médias.'));
    const files = [...Array.from({ length: 10 }, (_, i) => film(`clip-${i + 1}.mp4`, 12)), ...[1, 2, 3].map((i) => photo(`photo-${i}.png`))];
    const { media, answer, id } = await srv.send({ content: 'Résume tout', attachments: files });
    expect(answer.content).toContain('Synthèse');
    const looks = srv.model.seen.filter(looking);
    expect(Math.max(...looks.map(picturesIn))).toBeLessThanOrEqual(8);
    expect(looks.reduce((n, r) => n + picturesIn(r), 0)).toBe(123);
    // The last request has no picture any more, and everything that was seen, in order.
    const last = srv.model.seen.at(-1);
    expect(picturesIn(last)).toBe(0);
    const places = files.map((f) => textOf(last).indexOf(f.name));
    expect(places.every((p) => p >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(textOf(last)).toMatch(/0:22\s?: clip-10\.mp4 vue 6/);
    expect(media.at(-1)).toMatchObject({ done: 13, total: 13 });
    // Kept with the message: the next question does not look at them again, except the one it names.
    expect(srv.db.getConversation(id).messages[0].attachments.every((a) => a.seen?.text)).toBe(true);
    const before = srv.model.seen.length;
    await srv.send({ conversationId: id, content: 'Merci. Et la vidéo 3 ?' });
    expect(srv.model.seen).toHaveLength(before + 1);
    expect(picturesIn(srv.model.seen.at(-1))).toBe(12);
  });
  it('a few photos, or one video, are given all at once, as before', async () => {
    const srv = await start(() => 'Vu.');
    const { media } = await srv.send({ content: 'Alors ?', attachments: ['a.png', 'b.png', 'c.png'].map(photo) });
    expect(media).toEqual([]);
    expect(srv.model.seen).toHaveLength(1);
    expect(picturesIn(srv.model.seen[0])).toBe(3);
    expect((await srv.send({ content: 'Et ici ?', attachments: [film('a.mp4', 8)] })).media).toEqual([]);
    expect(srv.model.seen).toHaveLength(2);
    expect(picturesIn(srv.model.seen[1])).toBe(8);
  });
  it('a video next to a photo is looked at on its own: its pictures are never taken for the photo', async () => {
    const srv = await start((r) => (looking(r) ? seer(r) : 'Fait.'));
    const { media } = await srv.send({ content: 'Alors ?', attachments: [film('a.mp4', 3), photo('b.png')] });
    expect(media.at(-1)).toMatchObject({ done: 2, total: 2 });
    const last = srv.model.seen.at(-1);
    expect(picturesIn(last)).toBe(0);
    for (const name of ['a.mp4', 'b.png']) expect(textOf(last)).toContain(`Résumé de ${name}`);
  });
  it('each picture is said to be of its file; more than two files with many pictures are looked at one by one', async () => {
    const srv = await start((r) => (r.messages.length && looking(r) && /Décris|Describe/.test(textOf(r)) ? 'Vu.' : looking(r) ? seer(r) : 'Vu.'));
    await srv.send({ content: 'Alors ?', attachments: [film('a.mp4', 3)] });
    expect(textOf(srv.model.seen[0])).toMatch(/a\.mp4.*images 1 à 3 de ce message/);
    await srv.send({ content: 'Alors ?', attachments: [photo('b.png'), photo('c.png')] });
    expect(textOf(srv.model.seen[1])).toMatch(/b\.png\..*image 1 de ce message/);
    expect(textOf(srv.model.seen[1])).toMatch(/c\.png\..*image 2 de ce message/);
    const { media } = await srv.send({ content: 'Et là ?', attachments: [film('d.mp4', 6), photo('e.png'), film('f.mp4', 4)] });
    expect(media.at(-1)).toMatchObject({ done: 3, total: 3 });
  });
  it('one that fails is named, the others are treated', async () => {
    const srv = await start((r) => (looking(r) ? (asked(r) === 'casse.mp4' ? { status: 500, body: '{"error":"boom"}' } : seer(r)) : 'Fait.'));
    const { media, answer } = await srv.send({ content: 'Résume', attachments: [film('a.mp4', 12), film('casse.mp4', 12), film('c.mp4', 12)] });
    expect(answer.content).toBe('Fait.');
    expect(media.filter((e) => e.error).map((e) => e.name)).toEqual(['casse.mp4']);
    expect(textOf(srv.model.seen.at(-1))).toMatch(/casse\.mp4[^\]]*(n’a pas pu être regardé|could not be looked at)/);
    expect(textOf(srv.model.seen.at(-1))).toMatch(/(N’ont pas pu être regardés|Could not be looked at) : casse\.mp4\./);
    expect(textOf(srv.model.seen.at(-1))).toContain('Résumé de c.mp4');
  });
  it('a server that takes few pictures gets fewer, and nothing already seen is lost', async () => {
    const srv = await start((r) => (picturesIn(r) > 3 ? { status: 400, body: '{"error":"too many images"}' } : looking(r) ? seer(r) : 'Fait.'));
    const { answer } = await srv.send({ content: 'Résume', attachments: [film('a.mp4', 8), photo('b.png')] });
    expect(answer.content).toBe('Fait.');
    const done = srv.model.seen.filter((r) => looking(r) && picturesIn(r) <= 3);
    expect(done.reduce((n, r) => n + picturesIn(r), 0)).toBe(9);
    expect(textOf(srv.model.seen.at(-1))).toMatch(/0:14\s?: a\.mp4/);
  });
  it('a model that cannot see says so, and nothing is made up', async () => {
    const srv = await start((r) => (picturesIn(r) ? { status: 400, body: '{"error":"image input is not supported"}' } : 'Inventé.'));
    const { answer, error } = await srv.send({ content: 'Résume', attachments: [photo('a.png')] });
    expect(answer).toBeUndefined();
    expect(error).toMatch(/icône œil|eye icon/);
  });
  it('stopped in the middle, it goes on from what was already seen', async () => {
    const stop = new AbortController();
    let n = 0;
    const srv = await start(async (r, _n, res) => {
      if (!looking(r)) return 'Fini.';
      if (++n === 4) {
        stop.abort();
        await new Promise((ok) => res.on('close', ok));
        return undefined;
      }
      return seer(r);
    });
    const files = Array.from({ length: 5 }, (_, i) => film(`clip-${i + 1}.mp4`, 8));
    await srv.send({ content: 'Résume', attachments: files, signal: stop.signal }).catch(() => {});
    const [conv] = srv.db.listConversations(1);
    const [message] = srv.db.getConversation(conv.id).messages;
    const seen = message.attachments.filter((a) => a.seen).length;
    expect(seen).toBeGreaterThanOrEqual(2);
    const before = srv.model.seen.length;
    const { answer } = await srv.send({ conversationId: conv.id, content: 'Résume', attachments: message.attachments, replaceFrom: message.id });
    expect(answer.content).toBe('Fini.');
    const again = srv.model.seen.slice(before).filter(looking).map(asked);
    expect(again).not.toContain('clip-1.mp4');
    expect(new Set(again).size).toBe(5 - seen);
  });
});

describe('a model that only reads', () => {
  it('answers from what another one describes, for its first question and the next ones', async () => {
    const srv = await start((r) => (r.model === 'yeux' ? seer(r) : 'D’après la description.'));
    const { answer, id } = await srv.send({ content: 'Quelle rue ?', attachments: [photo('rue.png')], eyes: 'fake:yeux' });
    expect(answer.content).toBe('D’après la description.');
    expect(srv.model.seen.map((r) => r.model)).toEqual(['yeux', 'm']);
    expect(picturesIn(srv.model.seen[1])).toBe(0);
    expect(textOf(srv.model.seen[1])).toContain('RUE 12');
    await srv.send({ conversationId: id, content: 'Sûr ?' });
    expect(srv.model.seen).toHaveLength(3);
    expect(JSON.stringify(srv.model.seen[2].messages)).toContain('RUE 12');
  });
  it('without a user, only a model of the same provider or of this computer is taken', async () => {
    const reader = new MediaReader({
      router: {},
      framesOf: async () => [],
      listModels: async () => [
        { fullId: 'cloud:œil', supportsVision: true, isLocal: false },
        { fullId: 'ollama:œil', supportsVision: true, isLocal: true },
        { fullId: 'other:œil', supportsVision: true, isLocal: false },
      ],
    });
    expect(await reader.eyesFor('ollama:texte')).toBe('ollama:œil');
    expect(await reader.eyesFor('other:texte')).toBe('other:œil');
    expect(await reader.eyesFor('fourth:texte')).toBe('ollama:œil');
  });
});

it('the model proposed to describe is a light one that reads well, the same in the window and on the server', () => {
  const m = (id, sizeBytes) => ({ id, sizeBytes });
  for (const pick of [lightest, proposed]) {
    expect(pick([m('26b', 16e9), m('2b', 1.5e9), m('4b', 3.3e9), m('9b', 8e9)]).id).toBe('4b');
    expect(pick([m('1b', 0.9e9), m('2b', 2.4e9)]).id).toBe('2b');
    expect(pick([m('online', 0), m('other', 0)]).id).toBe('online');
    expect(pick([])).toBeUndefined();
  }
});

it('the model offered to see can be used: never one whose key is missing', () => {
  const m = (fullId, more) => ({ fullId, id: fullId, supportsVision: true, isLocal: false, hasKey: true, ...more });
  const online = m('openrouter:a');
  expect(whoSees([m('openrouter:a', { hasKey: false })], 'openlab:texte')).toBeUndefined();
  expect(whoSees([online, m('ollama:b', { isLocal: true })], 'openlab:texte').fullId).toBe('ollama:b');
  expect(whoSees([online, m('ollama:b', { isLocal: true })], 'openrouter:texte').fullId).toBe('openrouter:a');
  expect(whoSees([online, m('openlab:c', { supportsVision: null })], 'openlab:texte').fullId).toBe('openrouter:a');
});

it('when nothing here sees, what to install is named: the sight of the model chosen first, else a light model that fits', () => {
  const c = (id, size, more) => ({ id, name: id, size, vision: true, installed: false, fit: { verdict: 'fits' }, ...more });
  const state = (installed, more) => ({
    supported: true,
    freeBytes: 50e9,
    installed,
    catalog: [c('0.8b', 0.9e9), c('4b', 3.4e9), c('9b', 6.6e9), c('text', 12e9, { vision: false })],
    ...more,
  });
  const here = (id, size, sight) => ({ id, name: id, size, vision: false, sight });
  expect(sightToInstall(state([here('9b', 5.6e9, 0.9e9), here('4b', 2.7e9, 0.6e9)]), 'openlab:9b')).toEqual({
    name: '9b',
    bytes: 0.9e9,
    own: true,
    added: true,
  });
  expect(sightToInstall(state([here('9b', 5.6e9, 0.9e9)]), 'ollama:texte')).toEqual({ name: '9b', bytes: 0.9e9, own: false, added: true });
  expect(sightToInstall(state([here('text', 12e9, 0)]), 'openlab:text')).toEqual({ name: '4b', bytes: 3.4e9, own: false, added: false });
  // Neither what does not fit in the memory, nor what does not fit on the disk, nor anything where the engine does not exist.
  expect(sightToInstall(state([], { catalog: [c('0.8b', 0.9e9), c('4b', 3.4e9, { fit: { verdict: 'too-big' } })] }), 'ollama:texte').name).toBe('0.8b');
  expect(sightToInstall(state([], { freeBytes: 1e9 }), 'ollama:texte')).toBeUndefined();
  expect(sightToInstall(state([], { supported: false }), 'ollama:texte')).toBeUndefined();
});

describe('looking again', () => {
  it('the model opens one file again with its own question', async () => {
    let turn = 0;
    const srv = await start((r) => {
      if (looking(r)) return /De quelle couleur/.test(textOf(r)) ? 'La voiture est rouge.' : seer(r);
      return ++turn === 1
        ? toolCall('media_look', { file: 'plage.mp4', question: 'De quelle couleur est la voiture ?', from: '0:04', to: '0:08' })
        : 'Elle est rouge.';
    });
    const { answer } = await srv.send({ content: 'La voiture ?', attachments: [film('plage.mp4', 8), photo('b.png')] });
    expect(answer.content).toContain('rouge');
    expect(toolsOf(srv.model.seen.find((r) => !looking(r)))).toContain('media_look');
    const closer = srv.model.seen.find((r) => looking(r) && /De quelle couleur/.test(textOf(r)));
    expect(picturesIn(closer)).toBe(3); // 0:04, 0:06, 0:08
    expect(answer.tool_calls[0].output).toContain('La voiture est rouge');
  });
  it('is not offered when nothing was joined', async () => {
    const srv = await start(() => 'Bonjour.');
    await srv.send({ content: 'Salut' });
    expect(toolsOf(srv.model.seen[0])).not.toContain('media_look');
  });
  it('a photo for a study is written down first', async () => {
    const srv = await start(seer);
    const out = await srv.api('POST', '/api/attachments/describe', { attachment: photo('plan.png'), model: 'fake:m' });
    expect(out.text).toContain('Résumé de plan.png');
    expect(out.text).toContain('RUE 12');
  });
});
