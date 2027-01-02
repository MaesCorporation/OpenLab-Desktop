// The subscriptions, with faked programs: installed with a checked print, signed in by themselves, used in one conversation
// under its own rules, and never replaced by a paid key.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pairDevice, until } from '../proactive/helpers.mjs';
import { appHeaders, rawRequest, startTestServer, tempDir } from '../security/helpers.mjs';
import { onComputer, SUBSCRIPTIONS, UNHURRIED } from '../../server/subscriptions/catalog.mjs';
import { modelsOf, quotaOf } from '../../server/subscriptions/service.mjs';

const AGENT = path.resolve('tests/features/fake-acp-agent.mjs');
const open = [];
let home;
let srv;
let spec;
let archive;
let site;
let temp;

beforeEach(async () => {
  home = tempDir();
  temp = tempDir();
  // The program as it is published: an archive, with its print.
  const src = path.join(tempDir(), 'package');
  fs.mkdirSync(src);
  fs.copyFileSync(AGENT, path.join(src, 'agent.mjs'));
  archive = path.join(tempDir(), 'agent.tgz');
  execFileSync('tar', ['-czf', path.basename(archive), '-C', path.dirname(src), 'package'], { cwd: path.dirname(archive) });
  const bytes = fs.readFileSync(archive);
  site = http.createServer((req, res) => {
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0);
    res.writeHead(from ? 206 : 200, from ? { 'Content-Range': `bytes ${from}-${bytes.length - 1}/${bytes.length}` } : {});
    if (site.cut) return res.write(bytes.subarray(from, 200), () => res.destroy());
    if (site.slow) return res.write(bytes.subarray(from, 100));
    return res.end(bytes.subarray(from));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  open.push(() => new Promise((r) => (site.closeAllConnections(), site.close(r))));
  spec = {
    id: 'sub-essai',
    name: 'Essai Pro',
    by: 'Essai',
    source: 'essai.example',
    version: '1.0',
    files: async () => [{ name: 'Essai 1.0', url: `http://127.0.0.1:${site.address().port}/agent.tgz`, size: bytes.length, sha512: crypto.createHash('sha512').update(bytes).digest('base64'), to: 'agent' }],
    run: (dir, node) => {
      const f = path.join(dir, 'agent', 'package', 'agent.mjs');
      return fs.existsSync(f) ? { command: [node, f, home], env: {}, status: [node, f, home, 'login', 'status'] } : null;
    },
    signed: ({ code, output }) => (code !== 0 ? 'no' : /api key/i.test(output) ? 'key' : 'yes'),
    auth: 'navigateur',
    modes: { read: 'read-only', write: 'workspace-write' },
  };
  srv = await boot();
});
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});
async function boot(extra = {}) {
  const s = await startTestServer({ subscriptionOptions: { list: [{ ...SUBSCRIPTIONS[0], theirs: () => '', run: () => null }, spec], download: { retryDelayMs: 5, retries: 2 }, temp: () => [temp] }, ...extra });
  open.push(() => s.stop().catch(() => {}));
  return s;
}
const call = async (method, p, body, headers = appHeaders) => {
  const r = await rawRequest(srv.base, { method, path: p, headers, body });
  return { status: r.status, body: r.body, ...(r.json || {}) };
};
const state = async () => (await call('GET', '/api/subscriptions')).subscriptions.find((s) => s.id === spec.id);
const settled = () => until(async () => ((s) => !['installing', 'connecting'].includes(s.state) && s)(await state()), 'settled', 15_000);
const connect = async () => {
  await call('POST', '/api/subscriptions/sub-essai/start', {});
  return settled();
};
const send = async (content, more = {}) => {
  const r = await call('POST', '/api/chat/send', { content, model: 'sub-essai:grand', ...more });
  const events = r.body.split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
  return { events, id: events.find((e) => e.type === 'started')?.conversationId, answer: events.find((e) => e.type === 'done')?.message, error: events.find((e) => e.type === 'error')?.error || r.error };
};
const log = () => fs.readFileSync(path.join(home, 'log.jsonl'), 'utf-8').trim().split('\n').map((l) => JSON.parse(l));

describe('nothing holds back what it can make', () => {
  it('joined pictures and files reach it whole, and go away with the conversation', async () => {
    await connect();
    const id = crypto.randomUUID();
    fs.mkdirSync(path.join(srv.db.dataDir, 'attachments'), { recursive: true });
    fs.writeFileSync(path.join(srv.db.dataDir, 'attachments', id), 'ventes 42');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const r = await send('Regarde ce qui est joint', { attachments: [{ id: 'photo', name: 'photo.png', type: 'image/png', size: 70, dataUrl: `data:image/png;base64,${png}` }, { id, name: 'ventes:2027.xlsx', type: 'application/x', size: 9, stored: true }] });
    expect(r.error).toBeUndefined();
    expect(r.answer.content).toBe(`1 image image/png ${png.length}, fichier : ventes 42`);
    expect(fs.readdirSync(temp)).toHaveLength(1);
    await call('DELETE', `/api/conversations/${r.id}`);
    expect(fs.readdirSync(temp)).toEqual([]);
  });
});

describe('the tools of OpenLab are its own too', () => {
  it('calls them in Auto without any question, sees the plug-ins, and keeps its own files and commands', async () => {
    await connect();
    const r = await send('outil tracked_item_create {"title":"Le design"}', { executionMode: 'Auto' });
    expect(r.error).toBeUndefined();
    expect(r.answer.content).toMatch(/^Fait : /);
    expect(r.answer.tool_calls.map((t) => [t.name, Boolean(t.isError)])).toEqual([['tracked_item_create', false]]);
    expect(r.events.some((e) => /approval/.test(e.type))).toBe(false);
    const { tools, url } = log().find((l) => l.tools);
    expect(tools).toEqual(expect.arrayContaining(['sandbox_run', 'tracked_item_create']));
    expect(tools.filter((t) => /^(?:code_(?!github_)|connector_(?:fs_|shell_exec|web_search|http_fetch))/.test(t))).toEqual([]);
    // Over: the address serves no more, until the next question. Another address never did.
    const ask = async (u) => (await fetch(u, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'tracked_item_create', arguments: { title: 'x' } } }) })).text().catch(() => '');
    expect(await ask(url)).toContain('terminée');
    expect((await fetch(`${url}x`, { method: 'POST', body: '{}' })).status).toBe(404);
    expect((await fetch(url, { method: 'POST', body: '{}', headers: { Origin: 'https://ailleurs.exemple' } })).status).toBe(404);
  });

  it('the rules are the same as for any other model: nothing is changed in Plan, a tool set to never stays so', async () => {
    await connect();
    expect((await send('outil tracked_item_create {"title":"x"}', { executionMode: 'Plan' })).answer.content).toMatch(/^Erreur : .*denied/s);
    await call('POST', '/api/settings/toolPermissions', { value: { tracked_item_create: 'deny' } });
    expect((await send('outil tracked_item_create {"title":"x"}', { executionMode: 'Auto' })).answer.content).toMatch(/^Erreur : /);
  });

  it('Claude Code waits for a long work: its own limits are lifted by its own settings', () => {
    for (const k of ['BASH_MAX_TIMEOUT_MS', 'MCP_TOOL_TIMEOUT']) expect(Number(UNHURRIED[k])).toBeGreaterThan(20 * 86_400_000);
    // More than a timer can hold would end at once.
    for (const v of Object.values(UNHURRIED)) expect(Number(v)).toBeLessThan(2 ** 31);
  });
});

describe('the catalogue', () => {
  it('says the truth of each one: the sign-in of Claude stays in Claude Code', async () => {
    const list = (await call('GET', '/api/subscriptions')).subscriptions;
    expect(list.map((s) => [s.id, s.state])).toEqual([['sub-claude', 'connect'], ['sub-essai', 'install']]);
    expect(list[0]).toMatchObject({ theirs: true, why: expect.stringContaining('introuvable'), command: expect.stringContaining('https://claude.ai/install.'), checkedAt: 0 });
    expect(SUBSCRIPTIONS[0].auth).toBeUndefined();
    await call('POST', '/api/subscriptions/sub-claude/start', {});
    const after = await until(async () => ((s) => !['installing', 'connecting'].includes(s.state) && s)((await call('GET', '/api/subscriptions')).subscriptions[0]), 'told');
    expect(after).toMatchObject({ state: 'connect', models: [], why: expect.stringContaining('introuvable') });
    // The same words again: the hour shows that the click did something.
    expect(after.checkedAt).toBeGreaterThan(Date.now() - 20_000);
    // Said before anything is downloaded.
    const plan = await call('GET', '/api/subscriptions/sub-essai/plan');
    expect(plan.files[0]).toMatchObject({ name: 'Essai 1.0', size: fs.statSync(archive).size });
    expect(plan.files[0].sha512).toHaveLength(88);
  });

  it('is for this computer only, and quiet in local-only mode', async () => {
    const phone = await pairDevice(srv);
    expect((await call('GET', '/api/subscriptions', undefined, phone)).status).toBe(403);
    await call('POST', '/api/settings/privacy', { value: { ...srv.db.getSetting('privacy', {}), localOnlyMode: true } });
    expect((await state()).state).toBe('unavailable');
    expect((await call('POST', '/api/subscriptions/sub-essai/start', {})).status).toBe(403);
  });

  it('models that come with their level in the name are one model with levels', () => {
    const list = modelsOf([{ category: 'model', type: 'select', options: [{ options: [{ value: 'gemini-3.5-pro-low', name: 'Gemini 3.5 Pro (Low)' }, { value: 'gemini-3.5-pro-high', name: 'Gemini 3.5 Pro (High)' }] }, { value: 'flash', name: 'Flash' }] }]);
    expect(list).toEqual([
      { id: 'gemini-3.5-pro', name: 'Gemini 3.5 Pro', levels: ['low', 'high'], values: { low: 'gemini-3.5-pro-low', high: 'gemini-3.5-pro-high' } },
      { id: 'flash', name: 'Flash', levels: [], values: { '': 'flash' } },
    ]);
    expect(quotaOf({ pools: [{ state: 'available', meters: [{ meterId: 'p', usedPercent: 41.6, window: 'PT5H' }] }] })).toMatchObject({ state: 'available', meters: [{ used: 42 }] });
    expect(quotaOf({ pools: [] })).toBe(null);
  });

  it('Claude Code: a subscription, never a key nor a model with credits on top', () => {
    const { signed } = SUBSCRIPTIONS[0];
    const status = (o) => signed({ code: 0, output: JSON.stringify(o) });
    expect(status({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro' })).toBe('yes');
    expect(status({ loggedIn: true, authMethod: 'claude.ai', apiKeySource: 'ANTHROPIC_API_KEY' })).toBe('key');
    expect(status({ loggedIn: true, authMethod: 'api_key' })).toBe('key');
    expect(status({ loggedIn: false })).toBe('no');
    // Too slow, or broken: not the same as « not signed in ».
    expect(signed({ code: 1, output: 'oups' })).toBe('mute');
    const list = modelsOf([{ category: 'model', type: 'select', options: [{ value: 'a', name: 'A' }, { value: 'b', name: 'B', description: 'B · Requires usage credits' }] }]);
    expect(list.map((m) => m.id)).toEqual(['a']);
  });

  it('finds Claude Code on Windows wherever its own installers put it, and never the application to chat', () => {
    const home = tempDir();
    const put = (rel, text = 'x') => (fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true }), fs.writeFileSync(path.join(home, rel), text), path.join(home, rel));
    const look = (...dirs) => onComputer('claude', { win: true, home, env: { PATH: dirs.map((d) => path.join(home, d)).join(path.delimiter), APPDATA: path.join(home, 'Roaming'), LOCALAPPDATA: path.join(home, 'Local') } });
    put('Local/Microsoft/WindowsApps/claude.exe');
    expect(look('Local/Microsoft/WindowsApps')).toBe('');
    const winget = put('Local/Microsoft/WinGet/Packages/Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe/claude.exe');
    expect(look()).toBe(winget);
    // npm: a small .cmd, as it writes it, which calls the program.
    const shim = (to) => `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\${to}"   %*\r\n`;
    put('Roaming/npm/claude.cmd', shim('node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe'));
    expect(look()).toBe(winget); // the .cmd alone, its program gone
    const npm = put('Roaming/npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe');
    expect(look()).toBe(npm);
    put('tools/node/claude.cmd', shim('..\\lib\\claude.exe'));
    const other = put('tools/lib/claude.exe');
    expect(look('tools/node')).toBe(other);
    const native = put('.local/bin/claude.exe');
    expect(look()).toBe(native);
  });

  it.skipIf(process.platform === 'win32')('a click says what is wrong with Claude Code: too old, broken, slow, not signed in', async () => {
    const file = path.join(tempDir(), 'claude');
    const program = (version, status) => fs.writeFileSync(file, `#!/bin/sh\nif [ "$1" = --version ]; then ${version}; else ${status}; fi\n`, { mode: 0o755 });
    program('exit 1', 'exit 1');
    const s = await startTestServer({ subscriptionOptions: { list: [{ ...SUBSCRIPTIONS[0], theirs: () => file, files: async () => expect.unreachable('nothing is downloaded before') }] } });
    open.push(() => s.stop().catch(() => {}));
    const one = async () => (await rawRequest(s.base, { method: 'GET', path: '/api/subscriptions', headers: appHeaders })).json.subscriptions[0];
    const click = async () => {
      await rawRequest(s.base, { method: 'POST', path: '/api/subscriptions/sub-claude/start', headers: appHeaders, body: {} });
      return until(async () => ((x) => !['installing', 'connecting'].includes(x.state) && x)(await one()), 'told', 15_000);
    };
    expect(await click()).toMatchObject({ why: expect.stringContaining('ne démarre pas'), command: expect.stringContaining('install') });
    program('echo "2.1.3 (Claude Code)"', 'exit 1');
    expect(await click()).toMatchObject({ why: expect.stringContaining('2.1.3 est trop ancienne') });
    program('echo "2.1.358 (Claude Code)"', 'exit 1');
    expect(await click()).toMatchObject({ why: expect.stringContaining('n’a pas dit'), command: '' });
    program('echo "2.1.358 (Claude Code)"', `echo '{"loggedIn":false}'; exit 1`);
    expect(await click()).toMatchObject({ state: 'connect', why: expect.stringContaining('pas connecté'), command: `"${file}"` });
    program('echo "2.1.358 (Claude Code)"', `echo '{"loggedIn":true,"authMethod":"api_key"}'`);
    expect(await click()).toMatchObject({ why: expect.stringContaining('clé API') });
  });

  it('each program for each computer has its size and its print', async () => {
    const [claude, codex] = SUBSCRIPTIONS;
    for (const f of await claude.files({})) expect([f.size > 100_000, Buffer.from(f.sha512, 'base64').length, new URL(f.url).hostname]).toEqual([true, 64, 'registry.npmjs.org']);
    for (const platform of ['linux', 'win32', 'darwin'])
      for (const arch of ['x64', 'arm64']) for (const f of await codex.files({ platform, arch })) expect([f.size > 400_000, Buffer.from(f.sha512, 'base64').length, new URL(f.url).hostname]).toEqual([true, 64, 'registry.npmjs.org']);
  });
});

describe('one click', () => {
  it('installs, signs in with the program itself, and lists what the subscription gives', async () => {
    expect(await connect()).toMatchObject({ state: 'ready', models: [{ id: 'sub-essai:grand', name: 'Grand', levels: ['low', 'high'] }, { id: 'sub-essai:petit' }] });
    expect(log().find((l) => l.method === 'authenticate').params).toEqual({ methodId: 'navigateur' }); // never the key
    expect(JSON.stringify([srv.db.getAllSettings(), await call('GET', '/api/subscriptions')])).not.toContain('exemple.fr');
  });

  it('refuses a program whose print is not the right one', async () => {
    const files = await spec.files();
    spec.files = async () => files.map((f) => ({ ...f, sha512: Buffer.alloc(64).toString('base64') }));
    const s = await connect();
    expect(s.state).toBe('install');
    expect(s.why).toContain('empreinte');
    expect(fs.existsSync(path.join(srv.dataDir, 'subscriptions', 'sub-essai', 'agent'))).toBe(false);
  });

  it('cut, then asked again: it goes on; cancelled: it says nothing wrong', async () => {
    site.cut = true;
    expect((await connect()).why).toContain('interrompue');
    site.cut = false;
    expect((await connect()).state).toBe('ready');
    await call('POST', '/api/subscriptions/sub-essai/remove', {});
    site.slow = true;
    await call('POST', '/api/subscriptions/sub-essai/start', {});
    await until(async () => (await state()).state === 'installing', 'started');
    await call('POST', '/api/subscriptions/sub-essai/cancel', {});
    expect(await settled()).toMatchObject({ state: 'install', why: '' });
  });

  it('a program signed in with a key, which is billed, is not taken for a subscription', async () => {
    fs.writeFileSync(path.join(home, 'refuse'), '');
    fs.writeFileSync(path.join(home, 'signed'), 'an API key');
    const s = await connect();
    expect(s.state).toBe('connect');
    expect(s.models).toEqual([]);
  });
});

describe('a conversation', () => {
  let work;
  beforeEach(async () => {
    await connect();
    work = path.join(tempDir(), 'projet');
    fs.mkdirSync(work);
  });

  it('answers with the model and the level chosen, counted apart, without any key around it', async () => {
    process.env.OPENAI_API_KEY = 'sk-a-ne-pas-donner';
    const one = await send('Bonjour', { reasoningEffort: 'high' });
    delete process.env.OPENAI_API_KEY;
    // No folder: it only reads, in an empty place.
    expect(one.answer.content).toBe('Réponse 1 de grand, effort high, mode read-only.');
    expect(one.answer.meta.trace.thinking.text).toBe('Je regarde.');
    const env = fs.readFileSync(path.join(home, 'env.json'), 'utf-8');
    expect(env).not.toMatch(/OPENAI_API_KEY|sk-a-ne/);
    const row = srv.db.db.prepare("SELECT * FROM usage_logs WHERE provider = 'sub-essai'").get();
    expect(row).toMatchObject({ route: 'subscription', tokens_in: 900, tokens_cache_read: 400, tokens_out: 30, cost_usd: 0 });
    const { summary } = (await call('GET', '/api/usage?period=month')).summary ? await call('GET', '/api/usage?period=month') : { summary: null };
    if (summary) expect(summary.subscription_tokens).toBeGreaterThan(0);

    // The second question goes in the same session, alone: the program has the rest.
    const two = await send('Et ensuite ?', { conversationId: one.id, reasoningEffort: 'high' });
    expect(two.answer.content).toContain('Réponse 2');
    const asked = log().filter((l) => l.method === 'session/prompt').map((l) => l.params.prompt[0].text);
    expect(asked[1]).not.toContain('Bonjour');
    expect(asked[1].endsWith('Et ensuite ?')).toBe(true);
    // Another conversation has its own.
    expect((await send('Autre')).answer.content).toContain('Réponse 1');
  });

  it('goes on in the same session after OpenLab was closed', async () => {
    const one = await send('Bonjour');
    const { dataDir } = srv;
    await srv.close();
    const { startServer } = await import('../../server/index.mjs');
    const again = await startServer({ port: 0, dataDir, appSecret: appHeaders['x-openlab-app'], subscriptionOptions: { list: [spec] } });
    srv = { ...again, dataDir, base: `http://127.0.0.1:${again.port}` };
    open.push(() => again.close());
    expect((await send('Suite', { conversationId: one.id })).answer.content).toContain('Réponse 2');
    expect(log().some((l) => l.method === 'session/resume')).toBe(true);
  });

  it('writes in its folder in Auto, and nowhere else', async () => {
    const folder = { path: work, access: 'write' };
    const one = await send('écris note.txt', { folder, executionMode: 'Auto' });
    expect(one.answer.content).toContain('Fichier écrit.');
    expect(fs.readFileSync(path.join(work, 'note.txt'), 'utf-8')).toBe('bonjour\n');
    expect(one.answer.tool_calls[0]).toMatchObject({ name: 'code_edit_file', args: { path: 'note.txt' }, view: { kind: 'diff', status: 'created', added: 1 } });
    expect(log().find((l) => l.asked).answer.outcome.optionId).toBe('oui'); // once, never « always »
    expect((await send('écris ../dehors.txt', { conversationId: one.id, executionMode: 'Auto' })).answer.content).toContain('pas pu');
    expect((await send('lance rm -rf ~', { conversationId: one.id, executionMode: 'Auto' })).answer.content).toContain('refusée');
    expect((await send('lance npm test', { conversationId: one.id, executionMode: 'Auto' })).answer.tool_calls[0]).toMatchObject({ name: 'code_shell', args: { command: 'npm test' }, view: { kind: 'shell', code: 0 } });
  });

  it('Auto asks nothing and refuses little: the web, other files, its captures; a refusal says why', async () => {
    // Without any folder, as in Chat.
    const found = (await send('cherche trams de Bordeaux', { executionMode: 'Auto' })).answer;
    expect(found.content).toBe('Trouvé.');
    expect(found.tool_calls[0]).toMatchObject({ name: 'connector_web_search', args: { query: 'trams de Bordeaux' } });
    expect(JSON.parse(found.tool_calls[0].output).results).toEqual([{ title: 'Trams', url: 'https://tbm.exemple/trams' }, { title: 'Plan', url: 'https://ville.exemple/plan' }]);
    expect(found.meta.search.sources).toHaveLength(2);
    expect((await call('GET', '/api/tools/approvals')).approvals).toEqual([]);
    const nowhere = (await send('écris a.txt', { executionMode: 'Auto' })).answer.tool_calls[0];
    expect(JSON.parse(nowhere.output)).toMatchObject({ denied: true, error: expect.stringContaining('Aucun dossier') });

    const auto = { folder: { path: work, access: 'write' }, executionMode: 'Auto' };
    const shot = path.join(temp, 'capture.png');
    expect((await send(`écris ${shot}`, auto)).answer.content).toContain('Fichier écrit.');
    expect((await send(`lis ${shot}`, auto)).answer.content).toBe('Lu.');
    for (const bad of [path.join(home, '.ssh', 'id_rsa'), path.join(srv.dataDir, 'openlab.db')]) expect((await send(`lis ${bad}`, auto)).answer.content).toBe('Lecture refusée.');
    const ruin = (await send('lance rm -rf ~', auto)).answer.tool_calls[0];
    expect(JSON.parse(ruin.output)).toMatchObject({ denied: true, error: expect.stringContaining('effacer') });
    // Told to the program too, so that it does not blame its user.
    expect(log().filter((l) => l.method === '_session/steering').at(-1).params.prompt[0].text).toContain('pas l’utilisateur');
    // In Plan the web is still read.
    expect((await send('cherche trams', { executionMode: 'Plan' })).answer.content).toBe('Trouvé.');
  });

  it('a message written while it works is read at once, kept once, and not told again', async () => {
    const { conversation } = await call('POST', '/api/conversations', { title: 'x' });
    const going = send('longtemps', { conversationId: conversation.id });
    await until(() => log().some((l) => l.method === 'session/prompt'), 'started');
    const add = (id, content) => call('POST', '/api/chat/add', { conversationId: conversation.id, id, content });
    await until(async () => (await add(crypto.randomUUID(), 'En bleu')).status === 200 && srv.db.getConversation(conversation.id).messages.length > 1, 'taken');
    const { events, answer } = await going;
    expect(events.find((e) => e.type === 'taken').message).toMatchObject({ role: 'user', content: 'En bleu' });
    expect(answer.content).toBe('Je commence\n\nVu : En bleu');
    expect(events.filter((e) => e.type === 'delta').map((e) => e.content).join('')).toBe(answer.content);
    expect(srv.db.getConversation(conversation.id).messages.map((m) => m.role)).toEqual(['user', 'user', 'assistant']);
    expect((await add(crypto.randomUUID(), 'Trop tard')).status).toBe(409);
    await send('Et ensuite ?', { conversationId: conversation.id });
    expect(log().findLast((l) => l.method === 'session/prompt').params.prompt[0].text).not.toContain('En bleu');
  });

  it('asks one card in Demander, and changes nothing in Plan nor in a folder open for reading', async () => {
    const folder = { path: work, access: 'write' };
    const going = send('écris a.txt', { folder, executionMode: 'Demander' });
    const card = await until(async () => (await call('GET', '/api/tools/approvals')).approvals?.[0], 'card');
    expect(card.tool).toBe('code_edit_file');
    await call('POST', `/api/tools/approvals/${card.id}`, { decision: 'deny' });
    expect((await going).answer.content).toContain('pas pu');
    expect((await send('écris b.txt', { folder, executionMode: 'Plan' })).answer.content).toContain('pas pu');
    expect((await send('écris c.txt', { folder: { path: work, access: 'read' }, executionMode: 'Auto' })).answer.content).toContain('pas pu');
    expect(fs.readdirSync(work)).toEqual([]);
  });

  it('a quota used up, or a sign-in that expired, is said; no paid key takes its place', async () => {
    const quota = await send('quota');
    expect(quota.error).toContain('ne passe pas à une API payante');
    expect((await state()).state).toBe('quota');
    fs.rmSync(path.join(home, 'signed'));
    const gone = await send('expire');
    expect(gone.error).toContain('a expiré');
    expect((await state()).state).toBe('expired');
    expect(srv.db.db.prepare("SELECT COUNT(*) AS n FROM usage_logs WHERE route = 'api'").get().n).toBe(0);
  });

  it('stops when asked, and a program that falls is told, then started again', async () => {
    const { conversation } = await call('POST', '/api/conversations', { title: 'x' });
    const req = http.request(`${srv.base}/api/chat/send`, { method: 'POST', headers: appHeaders });
    req.on('error', () => {});
    req.on('response', (res) => res.on('data', (d) => String(d).includes('Je commence') && req.destroy()));
    req.end(JSON.stringify({ conversationId: conversation.id, content: 'longtemps', model: 'sub-essai:grand' }));
    await until(() => log().some((l) => l.method === 'session/cancel'), 'cancel');
    expect((await send('plante', { conversationId: conversation.id })).error).toBeTruthy();
    expect((await send('Bonjour', { conversationId: conversation.id })).answer.content).toContain('Réponse');
  });

  it('tells it what another model answered in between', async () => {
    const one = await send('Bonjour');
    srv.db.addMessage({ id: 'u2', conversation_id: one.id, role: 'user', content: 'Couleur ?' });
    srv.db.addMessage({ id: 'a2', conversation_id: one.id, role: 'assistant', content: 'Bleu canard.' });
    await send('Pourquoi ?', { conversationId: one.id });
    const last = log().findLast((l) => l.method === 'session/prompt').params.prompt[0].text;
    expect(last).toContain('Assistant : Bleu canard.');
    expect(last).not.toContain('Bonjour');
  });

  it('never serves an agent, nor another device', async () => {
    const phone = await pairDevice(srv);
    expect((await call('POST', '/api/chat/send', { content: 'Bonjour', model: 'sub-essai:grand' }, phone)).status).toBe(409);
    await expect(srv.aiRouter.streamChat({ conversationId: null, messages: [{ role: 'user', content: 'x' }], fullModelId: 'sub-essai:grand' })).rejects.toThrow();
  });
});
