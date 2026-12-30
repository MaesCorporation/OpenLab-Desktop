// Files joined to a message: what the model really receives, for each kind of provider.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { startTestServer, rawRequest, appHeaders, tempDir, written } from '../security/helpers.mjs';
import { Originals } from '../../server/storage/originals.mjs';
import { cleanAttachments, withAttachments, MAX_IMAGES } from '../../server/ai/attachments.mjs';
import { toAnthropicMessages, toGeminiContents, toOllamaMessages, toOpenAIMessages } from '../../server/ai/router.mjs';
import { decodeText } from '../../src/lib/attachments.ts';

const DATA = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
const PNG = `data:image/png;base64,${DATA}`;
const photo = (name = 'photo.png', extra = {}) => ({ id: name, name, type: 'image/png', size: 70, dataUrl: PNG, width: 1, height: 1, ...extra });
const video = { id: 'v', name: 'film.mp4', type: 'video/mp4', size: 9, duration: 75, width: 1, height: 1, frames: [{ time: 10, dataUrl: PNG }, { time: 65, dataUrl: PNG }] };

let srv;
let fake;
let chats = []; // requests received by the fake model servers
let shown = { capabilities: ['completion', 'vision'], model_info: { 'qwen.context_length': 262144 } };
let context = 4096;
let limit = Infinity; // characters that the OpenAI-like server accepts
const api = async (method, path, body) => rawRequest(srv.base, { method, path, headers: appHeaders, body });
async function send(body) {
  const res = await api('POST', '/api/chat/send', { model: 'oai:m', ...body });
  if (res.status !== 200) return { status: res.status, json: res.json };
  const events = [...res.body.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
  return { status: 200, id: events.find((e) => e.type === 'init')?.conversationId, done: events.find((e) => e.type === 'done'), error: events.find((e) => e.type === 'error')?.error, notices: events.filter((e) => e.type === 'notice').map((e) => e.message) };
}
const users = () => chats.at(-1).messages.filter((m) => m.role === 'user');

beforeAll(async () => {
  fake = http.createServer((req, res) => {
    let data = '';
    req.on('data', (d) => (data += d));
    req.on('end', () => {
      const json = (v) => res.end(JSON.stringify(v));
      if (req.url === '/api/show') return json(shown);
      if (req.url === '/api/ps') return json({ models: [{ name: 'm', model: 'm', context_length: context }] });
      if (req.url === '/api/tags') return json({ models: [] });
      const body = JSON.parse(data || '{}');
      if (req.url === '/api/chat') {
        chats.push(body);
        return res.end(`${JSON.stringify({ message: { content: 'ok' } })}\n${JSON.stringify({ done: true, prompt_eval_count: 1, eval_count: 1 })}\n`);
      }
      chats.push(body);
      if (JSON.stringify(body.messages || []).length > limit) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return json({ error: { message: 'the request exceeds the available context size (8192 tokens), try increasing it' } });
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  srv = await startTestServer();
  const base = `http://127.0.0.1:${fake.address().port}`;
  await api('POST', '/api/providers', { id: 'oai', name: 'oai', type: 'openai-compat', base_url: `${base}/v1`, enabled: true, config: { kind: 'local' } });
  await api('POST', '/api/providers', { id: 'oll', name: 'oll', type: 'ollama', base_url: base, enabled: true, config: { kind: 'local' } });
});
afterAll(async () => {
  await srv.stop();
  fake.close();
});

describe('what each provider receives', () => {
  const [m] = withAttachments([{ role: 'user', content: 'what is it?', attachments: [photo()] }]);
  it('uses the documented shape of each API', () => {
    expect(toOpenAIMessages([m])[0].content).toEqual([{ type: 'text', text: m.content }, { type: 'image_url', image_url: { url: PNG } }]);
    expect(toAnthropicMessages([m])[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: DATA } });
    expect(toGeminiContents([m])[0].parts[1]).toEqual({ inlineData: { mimeType: 'image/png', data: DATA } });
    expect(toOllamaMessages([m])[0]).toEqual({ role: 'user', content: m.content, images: [DATA] });
  });
  it('names the files, dates the pictures of a video, and says what is missing', () => {
    const [v] = withAttachments([{ role: 'user', content: '', attachments: [video] }]);
    expect(v.images).toHaveLength(2);
    expect(v.content).toMatch(/film\.mp4/);
    expect(v.content).toMatch(/1:15.*0:10, 1:05/s);
    const [t] = withAttachments([{ role: 'user', content: 'q', attachments: [{ name: 'a.txt', textContent: 'hello', truncated: true }, { name: 'old.pdf', textContent: '%PDF-1.7 �' }] }]);
    expect(t.content).toMatch(/a\.txt\]\nhello\n\[(Fichier coupé|File cut)/);
    expect(t.content).not.toContain('%PDF');
  });
  it('keeps the newest pictures when there are too many', () => {
    const many = Array.from({ length: MAX_IMAGES + 2 }, (_, i) => ({ role: 'user', content: `${i}`, attachments: [photo(`p${i}`)] }));
    const out = withAttachments(many);
    expect(out.filter((x) => x.images)).toHaveLength(MAX_IMAGES);
    expect(out[0].images).toBeUndefined();
    expect(out.at(-1).images).toHaveLength(1);
  });
});

describe('in a conversation', () => {
  it('sends the six pictures, stores them, and sends them again with the next question', async () => {
    const files = Array.from({ length: 6 }, (_, i) => photo(`photo_${i}.png`));
    const { id, done } = await send({ content: 't’en penses quoi ?', attachments: files });
    expect(done).toBeTruthy();
    expect(users()[0].content.filter((p) => p.type === 'image_url')).toHaveLength(6);
    const stored = (await api('GET', `/api/conversations/${id}`)).json.conversation.messages[0];
    expect(stored.attachments).toHaveLength(6);
    expect(stored.content).toBe('t’en penses quoi ?');
    await send({ conversationId: id, content: 'and the second?' });
    expect(users()[0].content.filter((p) => p.type === 'image_url')).toHaveLength(6);
    expect(written(users()[1])).toBe('and the second?');
  });
  it('remembers a document and works without any text typed', async () => {
    const { id } = await send({ content: '', attachments: [{ id: 'd', name: 'notes.txt', type: 'text/plain', size: 5, textContent: 'the code is 7431' }] });
    expect(users()[0].content).toContain('7431');
    expect((await api('GET', `/api/conversations/${id}`)).json.conversation.title).toBe('notes.txt');
    await send({ conversationId: id, content: 'which code?' });
    expect(users()[0].content).toContain('7431');
  });
  it('keeps the pictures of a temporary chat', async () => {
    await send({ temporary: true, content: 'next', history: [{ role: 'user', content: 'look', attachments: [photo()] }, { role: 'assistant', content: 'ok' }] });
    expect(users()[0].content[1].type).toBe('image_url');
  });
  it('refuses what is not a picture', async () => {
    for (const dataUrl of ['https://example.invalid/a.png', 'data:text/html;base64,AAAA', 'data:image/png;base64,"><script>'])
      expect((await send({ content: 'x', attachments: [photo('p', { dataUrl })] })).status).toBe(400);
    expect((await send({ content: 'x', attachments: 'nope' })).status).toBe(400);
    expect(() => cleanAttachments(Array(21).fill(photo()))).toThrow();
  });
});

describe('Ollama', () => {
  const big = [photo('a', { width: 1536, height: 1152 }), photo('b', { width: 1536, height: 1152 }), photo('c', { width: 1536, height: 1152 })];
  it('asks for enough room when the files would not fit, and no more than the user already has', async () => {
    context = 4096;
    await send({ model: 'oll:m', content: 'look', attachments: big });
    expect(users()[0].images).toHaveLength(3);
    expect(chats.at(-1).options.num_ctx).toBe(16384);
    context = 65536;
    await send({ model: 'oll:m', content: 'look', attachments: big });
    expect(chats.at(-1).options.num_ctx).toBe(65536);
    await send({ model: 'oll:m', content: 'no file' });
    expect(chats.at(-1).options.num_ctx).toBeUndefined();
  });
  const long = (name, n) => ({ id: name, name, type: 'text/plain', size: n, textContent: `DÉBUT ${name}\n${'mot '.repeat(n / 4)}\nFIN ${name}` });
  it('a document too long is read by its start and its end; the model and the user are told', async () => {
    context = 4096;
    shown = { ...shown, model_info: { 'qwen.context_length': 16384 } };
    const { done, notices } = await send({ model: 'oll:m', content: 'Que dit-il ?', attachments: [long('contrat.txt', 90_000), long('note.txt', 400)] });
    shown = { ...shown, model_info: { 'qwen.context_length': 262144 } };
    const said = users()[0].content;
    expect(done).toBeTruthy();
    expect(chats.at(-1).options.num_ctx).toBe(16384);
    expect(said.length).toBeLessThan(16384 * 3);
    for (const w of ['Que dit-il ?', 'DÉBUT contrat.txt', 'FIN contrat.txt', 'DÉBUT note.txt', 'FIN note.txt']) expect(said).toContain(w);
    expect(said.match(/caractères retirés ici/g)).toHaveLength(1);
    expect(notices).toEqual([expect.stringMatching(/^contrat\.txt : trop long pour ce modèle/)]);
  });
  it('another server that refuses a long document gets it shorter, and the user is told once', async () => {
    limit = 20_000;
    const before = chats.length;
    const { done, notices } = await send({ content: 'Que dit-il ?', attachments: [long('contrat.txt', 90_000)] });
    limit = Infinity;
    expect(done).toBeTruthy();
    expect(chats.length - before).toBeGreaterThan(1);
    expect(JSON.stringify(users())).toMatch(/DÉBUT contrat[^]*caractères retirés ici[^]*FIN contrat/);
    expect(notices).toHaveLength(1);
  });
  it('says so when the model cannot see, and forgets the older pictures', async () => {
    const { id } = await send({ model: 'oll:m', content: 'look', attachments: [photo()] });
    shown = { ...shown, capabilities: ['completion'] };
    const before = chats.length;
    expect((await send({ model: 'oll:m', content: 'look', attachments: [photo()] })).error).toMatch(/ne voit pas les images|cannot see pictures/);
    expect(chats).toHaveLength(before);
    expect((await send({ model: 'oll:m', conversationId: id, content: 'go on' })).error).toBeUndefined();
    expect(users()[0].images).toBeUndefined();
  });
});

describe('original videos', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const url = `/api/attachments/original/${id}`;
  const upload = (p, body, headers = appHeaders) => fetch(`${srv.base}${p}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body });

  it('are kept with the message, given back as they were, and deleted with the chat', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    expect((await upload(url, bytes)).status).toBe(200);
    expect((await upload(url, new Uint8Array([9]))).status).toBe(200); // a retry changes nothing
    const back = await fetch(`${srv.base}${url}`, { headers: appHeaders });
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(bytes);
    expect(back.headers.get('content-type')).toBe('application/octet-stream');

    const kept = { ...video, id, stored: true };
    const first = await send({ content: 'look', attachments: [kept, { ...video, stored: true }] });
    const second = await send({ content: 'again', attachments: [kept] });
    const saved = (await api('GET', `/api/conversations/${first.id}`)).json.conversation.messages[0].attachments;
    expect(saved.map((a) => a.stored)).toEqual([true, undefined]); // only what is really there
    expect(JSON.stringify(chats.at(-1))).not.toContain('stored');

    await api('DELETE', `/api/conversations/${first.id}`);
    expect((await fetch(`${srv.base}${url}`, { headers: appHeaders })).status).toBe(200); // used by the other chat
    await api('DELETE', `/api/conversations/${second.id}`);
    expect((await fetch(`${srv.base}${url}`, { headers: appHeaders })).status).toBe(404);
  });

  it('need the secret of the window, and an identifier that cannot leave their folder', async () => {
    expect((await upload(url, 'x', {})).status).toBe(401);
    expect((await fetch(`${srv.base}${url}`)).status).toBe(401);
    for (const bad of ['..%2F..%2Fopenlab.sqlite', 'a.part', `${id}x`]) {
      expect((await upload(`/api/attachments/original/${bad}`, 'x')).status).toBe(400);
      expect((await fetch(`${srv.base}/api/attachments/original/${bad}`, { headers: appHeaders })).status).toBe(400);
    }
  });

  it('leave nothing when they are too large, and go when no message uses them', async () => {
    const dir = tempDir();
    const o = new Originals(dir, { maxBytes: 4 });
    const req = (b) => Object.assign(Readable.from([Buffer.from(b)]), { headers: {} });
    await expect(o.save(id, req('12345'))).rejects.toMatchObject({ status: 413 });
    expect(fs.readdirSync(o.dir)).toEqual([]);
    await o.save(id, req('1234'));
    const old = new Date(Date.now() - 40 * 86400_000);
    fs.utimesSync(path.join(o.dir, id), old, old);
    o.sweep(() => true);
    expect(o.has(id)).toBe(true);
    o.sweep(() => false);
    expect(o.has(id)).toBe(false);
  });
});

describe('documents', () => {
  it('gives the text of a Word or PDF file, or the reason why not', async () => {
    const r = await api('POST', '/api/attachments/text', { filename: 'x.pdf', dataBase64: Buffer.from('not a pdf').toString('base64') });
    expect(r.status).toBe(422);
    expect((await rawRequest(srv.base, { method: 'POST', path: '/api/attachments/text', body: { filename: 'x.txt', dataBase64: 'YQ==' } })).status).toBe(401);
    expect((await api('POST', '/api/attachments/text', { filename: 'x.txt', dataBase64: 'YWJj' })).json.text).toBe('abc');
  });
  it('reads text in the usual encodings and recognises what is not text', () => {
    expect(decodeText(new TextEncoder().encode('été'))).toBe('été');
    expect(decodeText(new Uint8Array([0xe9, 0x74, 0xe9]))).toBe('été');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0xe9, 0x00]))).toBe('é');
    expect(decodeText(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toBeNull();
  });
});
