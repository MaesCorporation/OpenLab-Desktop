// In a folder, the model works the way that suits it: one command at a time when it is small or unknown, all the tools
// when it is large. The user can say otherwise. Through the real server, as the window does.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appHeaders, rawRequest, startTestServer, tempDir } from '../security/helpers.mjs';

const T = '```';
const END = `C’est corrigé.\n${T}bash\necho COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\n${T}`;
let srv;
let model;
let root;
let replies = [];
const seen = [];
beforeAll(async () => {
  model = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      if (req.url.endsWith('/models')) return res.end('{"data":[]}');
      const body = JSON.parse(b);
      seen.push(body);
      const r = replies.shift() ?? END;
      if (r === 'no-tools' || (body.tools && r.text)) return res.writeHead(400).end('this model does not support tools');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const delta = typeof r === 'string' ? { content: r } : { content: r.said || '', tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: r.name, arguments: JSON.stringify(r.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  srv = await startTestServer();
  root = fs.realpathSync(tempDir());
  fs.writeFileSync(path.join(root, 'a.txt'), 'un\n');
  await post('/api/providers', { id: 'f', name: 'f', type: 'openai-compat', base_url: `http://127.0.0.1:${model.address().port}/v1`, enabled: true });
  await post('/api/settings/codeWorkspace', { value: { activeFolder: root } });
});
afterAll(async () => {
  await srv.stop();
  model.close();
  fs.rmSync(root, { recursive: true, force: true });
});
const post = (p, body) => rawRequest(srv.base, { method: 'POST', path: p, headers: appHeaders, body });
const send = async (body) => {
  seen.length = 0;
  const r = await post('/api/chat/send', { content: 'corrige a.txt', mode: 'code', ...body });
  const ev = r.body.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
  return { ev, init: ev.find((e) => e.type === 'init'), message: ev.find((e) => e.type === 'done')?.message, error: ev.find((e) => e.type === 'error')?.error };
};

describe('a large model is not held back', () => {
  const reads = (n) => Array.from({ length: n }, (_, i) => ({ name: 'tracked_item_create', args: { title: `Point ${i} du travail` } }));
  it('in Chat too, it works as long as it needs; a small one is told to conclude', async () => {
    replies = [...reads(25), 'Fini.'];
    expect((await send({ model: 'f:deepseek-v4-pro', mode: 'chat', content: 'compte' })).message.content).toBe('Fini.');
    expect(seen).toHaveLength(26);
    replies = [...reads(8), 'Je conclus.'];
    await send({ model: 'f:qwen3:8b', mode: 'chat', content: 'compte' });
    expect(seen).toHaveLength(9);
    replies = [];
  });

  it('it chooses its technique; a small one keeps the simple way', async () => {
    replies = ['Voilà.'];
    await send({ model: 'f:deepseek-v4-pro', kind: 'app', content: 'une app de budget' });
    expect(seen[0].messages.at(-1).content).toMatch(/choisis librement|freely choose/);
    await send({ model: 'f:qwen3:8b', kind: 'app', content: 'une app de budget' });
    expect(seen[0].messages.at(-1).content).toMatch(/sans étape de construction|without a build step/);
  });
});

describe('strict', () => {
  it('a small model: one tool, its commands in the trace, its last words as the answer', async () => {
    replies = [{ said: 'Je regarde.', name: 'shell', args: { command: 'cat a.txt' } }, { name: 'shell', args: { command: 'echo deux > a.txt' } }, { said: 'Le fichier dit deux.', name: 'shell', args: { command: 'echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT' } }];
    const { init, message, ev } = await send({ model: 'f:qwen3:8b' });
    expect(init.regime).toMatchObject({ regime: 'strict', reason: '12B ou moins', model: 'f:qwen3:8b' });
    expect(init.regime.askUser).toBeUndefined();
    expect(message.content).toBe('Le fichier dit deux.');
    expect(message.tool_calls.map((t) => [t.name, t.args.command])).toEqual([['code_shell', 'cat a.txt'], ['code_shell', 'echo deux > a.txt']]);
    expect(message.meta.trace.steps.map((s) => (s.tool ? 'action' : s.think.trim()))).toEqual(['Je regarde.', 'action', 'action', 'Le fichier dit deux.']);
    expect(fs.readFileSync(path.join(root, 'a.txt'), 'utf-8')).toBe('deux\n');
    expect(seen[0].tools.map((t) => t.function.name)).toEqual(['edit', 'shell']);
    // Short instructions, and nothing about the tools it does not have.
    expect(seen[0].messages[0].content).toMatch(/one shell command at a time[\s\S]*a\.txt/);
    expect(seen[0].messages[0].content).not.toMatch(/code_search|Artéfacts/);
    // The file it names comes with the question: nothing to guess, nothing to ask for.
    expect(seen[0].messages.at(-1).content).toMatch(/--- a\.txt\nun\n\n?---[\s\S]*corrige a\.txt$/);
    // What it says between two commands is never shown as the answer.
    expect(ev.filter((e) => e.type === 'delta').map((e) => e.content).join('')).toBe('Le fichier dit deux.');
  });

  it('a passage is changed, not the whole file again: seen line by line, never outside the folder', async () => {
    fs.writeFileSync(path.join(root, 'b.txt'), 'un\ndeux\ntrois\n');
    const edit = (args) => ({ name: 'edit', args });
    replies = [edit({ path: 'b.txt', old: 'quatre', new: 'x' }), edit({ path: '../dehors.txt', old: 'a', new: 'b' }), edit({ path: 'b.txt', old: 'deux', new: '2' }), { said: 'Fait.', name: 'shell', args: { command: 'echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT' } }];
    const { message } = await send({ model: 'f:qwen3:8b' });
    expect(message.content).toBe('Fait.');
    expect(fs.readFileSync(path.join(root, 'b.txt'), 'utf-8')).toBe('un\n2\ntrois\n');
    expect(message.tool_calls.map((c) => [c.name, Boolean(c.isError)])).toEqual([['code_edit_file', true], ['code_edit_file', true], ['code_edit_file', false]]);
    expect(message.tool_calls[2].view).toMatchObject({ kind: 'diff', file: 'b.txt', added: 1, removed: 1 });
    const back = seen.at(-1).messages.filter((m) => m.role === 'tool').map((m) => m.content);
    // Not found: the file comes with the refusal, so that it is not asked for again.
    expect(back[0]).toMatch(/<error>[\s\S]*b\.txt[\s\S]*un\ndeux\ntrois\n<\/error>/);
    expect(back[1]).not.toContain('un\ndeux');
    // The lines around come back: what is left to change next to it is seen without another reading.
    expect(back[2]).toBe('Changed: b.txt (+1 −1). It now reads:\nun\n2\ntrois');
  });

  it('a very small one, or one that takes no tool, gets the block of text', async () => {
    replies = [`${T}bash\nls\n${T}`];
    // Said to be done, with a command that changed nothing: the person is told.
    expect((await send({ model: 'f:llama3.2:3b' })).message.content).toMatch(/^C’est corrigé\.\n\n_OpenLab : aucun fichier/);
    expect(seen[0].tools).toBeUndefined();
    replies = ['no-tools', `${T}bash\nls\n${T}`];
    expect((await send({ model: 'f:qwen3:9b' })).message.content).toContain('C’est corrigé.');
    // The last one: nothing had changed in the folder, it is asked once more.
    expect(seen.map((b) => Boolean(b.tools))).toEqual([true, false, false, false]);
  });

  it('an unknown model: strict, and one question; the answer of the user is kept for it', async () => {
    replies = [`${T}bash\nls\n${T}`];
    expect((await send({ model: 'f:mystere' })).init.regime).toMatchObject({ regime: 'strict', askUser: true, known: false });
    const { settings } = (await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).json;
    await post('/api/settings/assistant', { value: { ...settings.assistant, regimeByModel: { 'f:mystere': 'libre' } } });
    replies = ['Bonjour.'];
    const { init, message } = await send({ model: 'f:mystere' });
    expect(init.regime).toMatchObject({ regime: 'libre', known: true });
    expect(message.content).toBe('Bonjour.');
  });

  it('three replies that cannot be read: it stops, says so, and the other way is offered', async () => {
    replies = ['a', 'b', 'Je ne sais pas faire.'];
    const { message } = await send({ model: 'f:llama3.2:3b' });
    expect(message.meta.regime).toMatchObject({ regime: 'strict', trouble: 'format' });
    expect(message.content).toContain('Je ne sais pas faire.');
  });

  it('in Plan, no command: it reads with the tools that only read', async () => {
    replies = ['Voici le plan.'];
    await send({ model: 'f:qwen3:8b', executionMode: 'Plan' });
    const names = seen[0].tools.map((t) => t.function.name);
    expect(names).toEqual(expect.arrayContaining(['code_read_file', 'code_search']));
    expect(names.filter((n) => /shell|write|edit|delete/.test(n))).toEqual([]);
  });

  it('forced for one conversation, in one click, and for no other', async () => {
    replies = ['Fini.'];
    const { init } = await send({ model: 'f:qwen3:8b', regime: 'libre' });
    expect(init.regime.regime).toBe('libre');
    expect(seen[0].tools.length).toBeGreaterThan(5);
    replies = [END];
    expect((await send({ model: 'f:qwen3:8b' })).init.regime.regime).toBe('strict');
    replies = ['Encore.'];
    expect((await send({ model: 'f:qwen3:8b', conversationId: init.conversationId })).init.regime.regime).toBe('libre');
  });
});

describe('free', () => {
  it('a large model has all the tools; what it says before a tool goes in the trace', async () => {
    replies = [{ said: 'Je lis le fichier.', name: 'code_read_file', args: { path: 'a.txt' } }, 'Le fichier dit deux.'];
    const { init, message } = await send({ model: 'f:deepseek-v4-1-flash-1214' });
    expect(init.regime).toMatchObject({ regime: 'libre', reason: 'grand modèle connu' });
    expect(message.content).toBe('Le fichier dit deux.');
    expect(message.meta.trace.steps[0].think).toContain('Je lis le fichier.');
  });
  it('outside of a folder, nothing changes', async () => {
    replies = ['Bonjour.'];
    const { init, message } = await send({ model: 'f:qwen3:8b', mode: 'chat', content: 'salut' });
    expect(init.regime).toBeFalsy();
    expect(message.content).toBe('Bonjour.');
    expect(seen[0].tools?.some((t) => t.function.name.startsWith('code_'))).toBeFalsy();
  });
  it('the cost allowed for a conversation stops the next call before it is sent', async () => {
    replies = ['Un.'];
    const own = await send({ model: 'f:qwen3:8b', mode: 'chat', content: 'un', limits: { modelUsd: 0.5 } });
    srv.db.logUsage({ conversation_id: own.init.conversationId, model: 'x', provider: 'v', is_local: false, usage: { input: 1 }, cost: { costUsd: 0.6, known: true } });
    await post('/api/providers', { id: 'p', name: 'p', type: 'openrouter', base_url: `http://127.0.0.1:${model.address().port}/v1`, api_key: 'k', enabled: true, config: { kind: 'cloud' } });
    srv.db.setSetting('modelPrices', { 'p:x': { in: 1, out: 1 } });
    const r = await send({ model: 'p:x', mode: 'chat', content: 'deux', conversationId: own.init.conversationId });
    expect(r.error).toMatch(/Plafond de coût/);
    expect(seen).toEqual([]);
  });
});

describe('a message while the model works', () => {
  for (const [name, which, first] of [
    ['a large model', 'f:deepseek-chat', { name: 'code_shell', args: { command: 'sleep 1' } }],
    ['a small one', 'f:qwen3:8b', { name: 'shell', args: { command: 'sleep 1' } }],
  ])
    it(`${name} reads it at its next step; it is kept, and sent once to the next question`, async () => {
      const last = which.includes('qwen') ? { said: 'En bleu, donc.', name: 'shell', args: { command: 'echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT' } } : 'En bleu, donc.';
      replies = [first, last, last, last];
      const { conversation } = (await post('/api/conversations', { title: 'x', mode: 'code' })).json;
      const going = send({ model: which, conversationId: conversation.id, folder: { path: root, access: 'write' } });
      const add = (id, content) => post('/api/chat/add', { conversationId: conversation.id, id, content });
      const [kept, back] = [crypto.randomUUID(), crypto.randomUUID()];
      const end = Date.now() + 5000;
      while ((await add(kept, 'mets-le en bleu')).status !== 200 && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
      // Taken back before it was read: the model never sees it.
      await add(back, 'non, oublie');
      await add(back, '');
      const { ev, message } = await going;
      expect(message.content).toContain('En bleu, donc.');
      expect(ev.filter((e) => e.type === 'taken').map((e) => e.message.id)).toEqual([kept]);
      const asked = JSON.stringify(seen[1].messages);
      expect(asked).toContain('Ajouté par l’utilisateur pendant ton travail');
      expect(asked).not.toContain('oublie');
      const all = srv.db.getConversation(conversation.id).messages;
      expect(all.map((m) => [m.role, m.content.slice(0, 15)])).toEqual([['user', 'corrige a.txt'], ['user', 'mets-le en bleu'], ['assistant', expect.any(String)]]);
      expect((await add(crypto.randomUUID(), 'tard')).status).toBe(409);
      await send({ model: 'f:deepseek-chat', conversationId: conversation.id, content: 'et maintenant ?' });
      expect(JSON.stringify(seen[0].messages).split('mets-le en bleu')).toHaveLength(2);
    });
});
