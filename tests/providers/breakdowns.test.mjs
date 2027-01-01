// The server of a model on this computer breaks down in every way, before the work or in the middle of it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AIRouter, alternated, markedForCache, toOpenAIMessages, unmade } from '../../server/ai/router.mjs';
import { justWords } from '../../server/harness/strict.mjs';
import { LocalDB } from '../../server/db.mjs';
import { tempDir } from '../security/helpers.mjs';

const say = (r, o) => r.write(`data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`);
const delta = (d, more = {}) => ({ choices: [{ index: 0, delta: d, ...more }] });
const call = (args, more = {}) => ({ index: 0, id: 'a1', type: 'function', function: { name: 'shell', arguments: args }, ...more });
const start = (r, code = 200, type = 'text/event-stream') => r.writeHead(code, { 'content-type': type });
const finish = (r, why = 'stop') => {
  say(r, delta({}, { finish_reason: why }));
  say(r, '[DONE]');
  r.end();
};
const calls = (list) => (r) => {
  start(r);
  for (const c of list) say(r, delta({ tool_calls: [c] }));
  finish(r, 'tool_calls');
};
const fails = (code, text) => (r) => (start(r, code, 'application/json'), r.end(JSON.stringify({ error: { message: text } })));
const LS = '{"command":"ls"}';
const KINDS = {
  ls: calls([call(LS)]),
  done: (r) => (start(r), say(r, delta({ content: 'Fait.' })), finish(r)),
  // Breakdowns.
  dropped: (r) => (start(r), say(r, delta({ content: 'Je vais main' })), setTimeout(() => r.destroy(), 20)),
  cutClean: (r) => (start(r), say(r, delta({ content: 'Je vais maintenant lire le fichier' })), r.end()),
  cutCall: (r) => (start(r), say(r, delta({ tool_calls: [call('{"command":"rm -r')] })), r.end()),
  refused: (r) => r.destroy(),
  stopped: fails(500, 'model runner has unexpectedly stopped'),
  unreadable: fails(500, 'The model produced output that does not match the expected peg-native format'),
  loading: fails(503, 'Loading model'),
  page: (r) => (start(r, 200, 'text/html'), r.end('<html></html>')),
  nothing: (r) => (start(r), r.end()),
  full: (r) => (start(r), r.write('event: error\n'), say(r, { error: { message: 'The number of tokens to keep is greater than the context length.' } }), r.end()),
};
const CALLS = {
  arguments_read: [call({ command: 'ls' })],
  no_index: [call(LS, { index: undefined }), call('{"command":"pwd"}', { index: undefined, id: 'a2' })],
  name_again: [call('{"comm'), call('and":"ls"}')],
};
for (const [k, list] of Object.entries(CALLS)) KINDS[k] = calls(list);

let server;
let router;
let plan = [];
let bodies = [];
let refuse = null;
beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    bodies.push(JSON.parse(b || '{}'));
    if (refuse?.(bodies.at(-1))) return fails(500, 'Conversation roles must alternate user/assistant/user/assistant/...')(res);
    KINDS[plan.shift() || 'done'](res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const db = new LocalDB(tempDir());
  db.upsertProvider({ id: 'l', name: 'Local', type: 'openai-compat', base_url: `http://127.0.0.1:${server.address().port}/v1`, enabled: true });
  router = new AIRouter(db, async (name, args) => ({ exitCode: 0, output: `seen ${args.command}` }), null, { waits: [10, 20] });
  router.auto = () => ({ decision: 'allow', reason: 'test' });
});
afterAll(() => server.close());

const work = async (...steps) => {
  plan = steps;
  bodies = [];
  const r = await router.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'Lis le dossier.' }], fullModelId: 'l:m', interactive: true, executionMode: 'Auto', strict: { folder: tempDir(), native: true }, tools: [] });
  return [r.text, r.toolCalls.map((t) => t.args.command)];
};

describe('a model on this computer that breaks down', () => {
  it.each(['dropped', 'cutClean', 'cutCall', 'refused', 'stopped', 'unreadable', 'loading', 'page', 'nothing', 'full'])('in the middle of the work: %s, the work goes on to its end', async (kind) => {
    expect(await work('ls', kind, 'done')).toEqual(['Fait.', ['ls']]);
  });
  it('off before the work: told at once; off for good in the middle: an error, not a wait without end', async () => {
    await expect(work('refused', 'done')).rejects.toThrow(/fetch failed/);
    expect(bodies).toHaveLength(1);
    await expect(work('ls', ...Array(9).fill('stopped'))).rejects.toThrow(/unexpectedly stopped/);
    expect(bodies).toHaveLength(5);
  });
  it.each(Object.keys(CALLS))('calls written in another way: %s', async (kind) => {
    expect(await work(kind, 'done')).toEqual(['Fait.', ['ls']]);
    for (const m of bodies.at(-1).messages) for (const c of m.tool_calls || []) expect([c.function.name, JSON.parse(c.function.arguments)]).toEqual(['shell', { command: expect.stringMatching(/^(ls|pwd)$/) }]);
  });
  it('"done" with a folder that did not change: asked once more, then the person is told; not for a question, nor when it changed', async () => {
    const go = async (content, act, ...steps) => {
      const folder = tempDir();
      fs.writeFileSync(path.join(folder, 'a.txt'), 'un');
      plan = steps;
      bodies = [];
      const own = new AIRouter(router.db, async () => (act(folder), { exitCode: 0, output: 'ok' }), null, { waits: [10, 20] });
      own.auto = () => ({ decision: 'allow', reason: 'test' });
      const r = await own.streamChat({ conversationId: 'c', messages: [{ role: 'user', content }], fullModelId: 'l:m', interactive: true, executionMode: 'Auto', strict: { folder, native: true }, tools: [] });
      return [r.text, bodies.length];
    };
    const nothing = () => {};
    const change = (folder) => fs.writeFileSync(path.join(folder, 'a.txt'), 'deux');
    expect(await go('Corrige a.txt', nothing, 'ls', 'done', 'done')).toEqual(['Fait.\n\n_OpenLab : aucun fichier du dossier n’a changé._', 3]);
    expect(await go('Corrige a.txt', change, 'ls', 'done')).toEqual(['Fait.', 2]);
    expect(await go('Lance a.txt', nothing, 'ls', 'done')).toEqual(['Fait.', 2]);
  });
  it('"done" after a last change that was refused: asked once more, then the person is told', () => {
    const folder = tempDir();
    fs.writeFileSync(path.join(folder, 'a.py'), 'x = 1\ndef b():\n  return 2\n');
    const edit = (next, isError) => ({ name: 'code_edit_file', args: { path: 'a.py', old: '', new: next }, isError });
    const shell = (command) => ({ name: 'code_shell', args: { command }, isError: false });
    expect(unmade([edit('def c(): pass', true), shell('python a.py')], folder)).toBe('a.py');
    // It is there already; another change came after; a command wrote it; nothing was refused.
    for (const list of [[edit('def b():\n    return 2', true)], [edit('def c(): pass', true), edit('def c(): pass', false)], [edit('def c(): pass', true), shell("sed -i 's/1/2/' a.py")], [edit('y', false)], [edit('', true)], []]) expect(unmade(list, folder), JSON.stringify(list)).toBe('');
  });
  it('a file left broken: corrected if it can be, and said if it cannot', async () => {
    const folder = tempDir();
    const own = new AIRouter(router.db, async () => (fs.writeFileSync(path.join(folder, 'a.json'), plan.length > 2 ? '{' : '{"b"'), { exitCode: 0, output: 'ok' }), null, { waits: [10, 20] });
    own.auto = () => ({ decision: 'allow', reason: 'test' });
    plan = ['ls', 'done', 'done'];
    bodies = [];
    const r = await own.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'Corrige a.json' }], fullModelId: 'l:m', interactive: true, executionMode: 'Auto', strict: { folder, native: true }, tools: [] });
    expect(JSON.stringify(bodies.at(-1).messages)).toContain('`a.json` cannot be read');
    expect(r.text).toBe('Fait.\n\n_OpenLab : a.json : ce fichier contient encore une erreur d’écriture._');
  });
  it('the strictest template: the user and the model in turn, and nothing else', () => {
    const call = (id) => ({ role: 'assistant', content: null, tool_calls: [{ id, function: { name: 'shell', arguments: '{"command":"ls"}' } }] });
    const all = alternated([{ role: 'system', content: 's' }, { role: 'assistant', content: 'Bonjour' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }, call('1'), { role: 'tool', tool_call_id: '1', content: 'x' }, { role: 'user', content: 'c' }, call('2'), { role: 'tool', tool_call_id: '2', content: 'y' }]);
    expect(all.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(all.at(-1).content).toContain('y');
    expect(all.at(-2).content).toContain('ls');
  });
  it('"Bonjour" is answered as in Chat, without a tool; "ok" goes on with the work', async () => {
    const say = async (content, ...steps) => {
      plan = steps;
      bodies = [];
      const r = await router.streamChat({ conversationId: 'c', messages: [{ role: 'user', content }], fullModelId: 'l:m', interactive: true, executionMode: 'Auto', strict: { folder: tempDir(), native: true }, tools: [] });
      return [r.text, r.toolCalls.length, Boolean(bodies[0].tools?.length)];
    };
    expect(await say('Bonjour !', 'done')).toEqual(['Fait.', 0, false]);
    expect(await say('Parfait, continue', 'ls', 'done')).toEqual(['Fait.', 1, true]);
    for (const t of ['Merci beaucoup !', 'Salut, ça va ?', 'hello']) expect(justWords(t), t).toBe(true);
    for (const t of ['ok', 'Parfait, continue', 'Salut, corrige app.py', 'Merci, et le fichier ?', '']) expect(justWords(t), t).toBe(false);
  });
  it('a model that writes on, the result it imagines then the words of the user, is stopped once its command is there', async () => {
    let gone = 0;
    const wordy = (r) => {
      start(r);
      const rest = ['Je regarde.\n\n``', '`bash\nls\n```', '\nLe résultat :\n```\na.txt\n```\n', ...Array(200).fill('User: et après ?\nAssistant: je continue.\n')];
      const timer = setInterval(() => (rest.length ? say(r, delta({ content: rest.shift() })) : (clearInterval(timer), finish(r))), 10);
      r.on('close', () => (clearInterval(timer), (gone += rest.length > 100 ? 1 : 0)));
    };
    KINDS.wordy = wordy;
    KINDS.end = (r) => (start(r), say(r, delta({ content: 'Fait.\n```bash\necho COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\n```\n' })), finish(r));
    plan = ['wordy', 'end'];
    bodies = [];
    const r = await router.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'Lis le dossier.' }], fullModelId: 'l:m', interactive: true, executionMode: 'Auto', strict: { folder: tempDir(), native: false }, tools: [] });
    expect([r.text, r.toolCalls.map((t) => t.args.command), bodies.length, gone]).toEqual(['Fait.', ['ls'], 2, 1]);
    expect(JSON.stringify(bodies[1].messages)).not.toContain('et après');
  });
  it('the same with Ollama, which writes the same lines without end too', async () => {
    const replies = ['Je regarde.\n```bash\nls\n```\nUser: et après ?\n', 'a', 'Fait.\n```bash\necho COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\n```\n'];
    let asked = 0;
    const ollama = http.createServer((req, res) => {
      if (!req.url.startsWith('/api/chat')) return res.end('{}');
      const text = replies[asked++];
      const line = (content, done = false) => res.write(`${JSON.stringify({ message: { role: 'assistant', content }, done })}\n`);
      if (text !== 'a') return line(text), line('', true), res.end();
      const timer = setInterval(() => line('encore la même ligne, encore\n'.repeat(5)), 2);
      res.on('close', () => clearInterval(timer));
    });
    await new Promise((r) => ollama.listen(0, '127.0.0.1', r));
    try {
      router.db.upsertProvider({ id: 'o', name: 'Ollama', type: 'ollama', base_url: `http://127.0.0.1:${ollama.address().port}`, enabled: true });
      const r = await router.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'Lis le dossier.' }], fullModelId: 'o:m', interactive: true, executionMode: 'Auto', strict: { folder: tempDir(), native: false }, tools: [] });
      expect([r.text, r.toolCalls.map((t) => t.args.command), asked]).toEqual(['Fait.', ['ls'], 3]);
    } finally {
      ollama.close();
    }
  });
  it('too long for the model is said in plain words, with its figures', async () => {
    KINDS.long = fails(400, 'request (40283 tokens) exceeds the available context size (28672 tokens), try increasing it');
    plan = Array(9).fill('long');
    const r = await router.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'Résume.' }], fullModelId: 'l:m', interactive: true, executionMode: 'Auto', tools: [] }).catch((e) => e);
    expect(r.message).toMatch(/plus long que ce que ce modèle peut lire \(40283 tokens, il en tient 28672\)/);
    expect(r.message).not.toContain('{');
  });
  it('an answer its server could not read, said in the middle of the stream, does not end the work', async () => {
    KINDS.unread = (r) => (start(r), say(r, { error: { message: 'The model produced output that does not match the expected peg-native format' } }), r.end());
    expect(await work('unread', 'ls', 'done')).toEqual(['Fait.', ['ls']]);
    // In Chat too: twice again, then once without tools, rather than the error of its server (Llama 3.2).
    const tools = [{ name: 'calc', description: 'Calculates', inputSchema: { type: 'object', properties: {} } }];
    plan = ['unread', 'unread', 'unread', 'done'];
    bodies = [];
    const r = await router.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'Écris un mot.' }], fullModelId: 'l:m', interactive: true, executionMode: 'Auto', tools });
    expect([r.text, bodies.map((b) => Boolean(b.tools?.length))]).toEqual(['Fait.', [true, true, true, false]]);
  });
  it('a model whose template wants the two sides in turn: the reminders go through', async () => {
    refuse = ({ messages }) => {
      const sides = messages.filter((m) => m.role !== 'system').map((m) => m.role);
      return sides.some((s, i) => s !== (i % 2 ? 'assistant' : 'user'));
    };
    try {
      // The same command again and again: it is sent back to its task by a message of the user, after the answer of a tool.
      const [text] = await work(...Array(6).fill('ls'), 'done');
      expect(text).toBe('Fait.');
    } finally {
      refuse = null;
    }
    expect(toOpenAIMessages([{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }], '')).toEqual([{ role: 'user', content: 'a\n\nb' }]);
  });
});
