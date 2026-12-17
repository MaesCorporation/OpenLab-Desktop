// The API for other programs, and OpenLab as an MCP server: a token can do what it was given, and nothing else.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fakeModel, pairDevice, startWithModel, systemOf, toolCall, until } from '../proactive/helpers.mjs';
import { rawRequest } from '../security/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

async function start(reply = () => 'Bonjour, je suis là.') {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { onNotification: () => {}, proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30 } });
  open.push(() => srv.stop(), () => model.close());
  const token = async (scopes, more = {}) => (await srv.api('POST', '/api/api-tokens', { name: 'Script de test', scopes, ...more })).token;
  const v1 = async (t, method, p, body, headers = {}) => {
    const res = await fetch(`${srv.base}/api/v1/${p}`, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return { ...(await res.json()), status_code: res.status };
  };
  const { agent } = await srv.api('POST', '/api/proactive/agents', { name: 'Assistant', mission: 'Aider.', model: 'fake:m' });
  return { srv, model, token, v1, agent };
}

describe('tokens', () => {
  it('are shown once, kept hashed, scoped, journaled and revoked at once', async () => {
    const t = await start();
    const made = await t.srv.api('POST', '/api/api-tokens', { name: 'Raccourci du téléphone', scopes: ['agents:read'] });
    expect(made.token).toMatch(/^olk_[\w-]{43}$/);
    expect(JSON.stringify(t.srv.db.db.prepare('SELECT * FROM api_tokens').all())).not.toContain(made.token);
    const listed = await t.srv.api('GET', '/api/api-tokens');
    expect(listed.tokens).toMatchObject([{ name: 'Raccourci du téléphone', scopes: ['agents:read'], hint: made.token.slice(-4) }]);
    expect(JSON.stringify(listed)).not.toContain(made.token);

    expect(await t.v1(made.token, 'GET', 'agents')).toMatchObject({ agents: [{ name: 'Assistant', mission: 'Aider.' }] });
    expect(await t.v1(made.token, 'POST', `agents/${t.agent.id}/messages`, { text: 'x' })).toMatchObject({ status_code: 403, error: expect.stringContaining('agents:talk') });
    expect((await t.srv.api('GET', '/api/api-tokens')).journal.map((l) => [l.method, l.path, l.status])).toEqual([
      ['POST', `/api/v1/agents/${t.agent.id}/messages`, 403],
      ['GET', '/api/v1/agents', 200],
    ]);
    await t.srv.api('DELETE', `/api/api-tokens/${listed.tokens[0].id}`);
    expect(await t.v1(made.token, 'GET', 'agents')).toMatchObject({ status_code: 401, error: 'Ce jeton a été révoqué.' });
  });

  it('opens nothing else: not the app, not the secrets, not from a page, not from elsewhere', async () => {
    const t = await start();
    const all = await t.token(['agents:read', 'agents:talk', 'tasks:write', 'approvals:ask', 'activity:read', 'memory:read', 'documents:read']);
    for (const p of ['/api/bootstrap', '/api/providers', '/api/settings', '/api/api-tokens', '/api/conversations'])
      expect((await rawRequest(t.srv.base, { path: p, headers: { authorization: `Bearer ${all}` } })).status).toBe(401);
    expect((await t.v1(all, 'GET', 'providers')).status_code).toBe(404);
    expect((await t.v1(all, 'GET', 'agents', undefined, { Origin: `http://127.0.0.1:${new URL(t.srv.base).port}` })).status_code).toBe(403);
    expect((await t.v1(all, 'GET', 'agents', undefined, { 'X-Forwarded-For': '203.0.113.9' })).status_code).toBe(403);
    expect((await t.v1('olk_faux', 'GET', 'agents')).status_code).toBe(401);
    expect((await t.srv.api('POST', '/api/api-tokens', { name: 'x', scopes: ['providers:write'] })).status_code).toBe(400);
    const phone = await pairDevice(t.srv);
    expect((await rawRequest(t.srv.base, { method: 'POST', path: '/api/api-tokens', headers: phone, body: { name: 'x', scopes: ['agents:read'] } })).status).toBe(403);
    // An expired token.
    const old = await t.token(['agents:read'], { days: 1 });
    t.srv.db.db.prepare("UPDATE api_tokens SET expires_at = '2020-01-01T00:00:00.000Z' WHERE hint = ?").run(old.slice(-4));
    expect(await t.v1(old, 'GET', 'agents')).toMatchObject({ status_code: 401, error: 'Ce jeton a expiré.' });
  });

  it('keeps to 60 calls a minute', async () => {
    const t = await start();
    const k = await t.token(['agents:read']);
    const codes = [];
    for (let i = 0; i < 62; i++) codes.push((await t.v1(k, 'GET', 'agents')).status_code);
    expect(codes.slice(0, 60).every((c) => c === 200)).toBe(true);
    expect(codes.slice(60)).toEqual([429, 429]);
  });
});

describe('what a token may do', () => {
  it('talks to an agent in its own conversation, and what has an effect still asks the user', async () => {
    const t = await start((b) => (b.messages.some((m) => m.role === 'tool') ? 'Fait.' : JSON.stringify(b.messages).includes('fichier') ? toolCall('note_add', { text: 'Fichier demandé.' }) : 'Bonjour, je suis là.'));
    const k = await t.token(['agents:talk']);
    const sent = await t.v1(k, 'POST', `agents/${t.agent.name}/messages`, { text: 'Bonjour' });
    const run = await until(async () => ((r) => r.status === 'succeeded' && r)((await t.v1(k, 'GET', `runs/${sent.run}`)).run), 'answer');
    expect(run.answer).toBe('Bonjour, je suis là.');
    const { messages } = await t.v1(k, 'GET', `agents/${t.agent.id}/messages`);
    expect(messages.map((m) => [m.role, m.content, m.from])).toEqual([
      ['user', 'Bonjour', 'Script de test'],
      ['assistant', 'Bonjour, je suis là.', undefined],
    ]);
    expect(systemOf(t.model.seen[0])).toContain('Aider.');
    // The same conversation as on the computer.
    expect(t.srv.db.getConversation(t.agent.conversation_id).messages).toHaveLength(2);

    await t.v1(k, 'POST', `agents/${t.agent.id}/messages`, { text: 'Écris un fichier' });
    await until(async () => (await t.srv.api('GET', '/api/tools/approvals')).approvals.length === 1, 'consent asked');
  });

  it('asks the user a question, and reads the answer', async () => {
    const t = await start();
    const k = await t.token(['approvals:ask']);
    const { approval } = await t.v1(k, 'POST', 'approvals', { title: 'Publier la page ?', details: 'Sur le site du club.' });
    const [asked] = (await t.srv.api('GET', '/api/tools/approvals')).approvals;
    expect(asked).toMatchObject({ id: approval.id, reason: '« Script de test » demande : Publier la page ?' });
    expect((await t.v1(k, 'GET', `approvals/${approval.id}`)).approval.status).toBe('pending');
    await t.srv.api('POST', `/api/tools/approvals/${approval.id}`, { decision: 'deny' });
    expect((await t.v1(k, 'GET', `approvals/${approval.id}`)).approval.status).toBe('denied');
    const other = await t.token(['approvals:ask']);
    expect((await t.v1(other, 'GET', `approvals/${approval.id}`)).status_code).toBe(404); // not its own
  });

  it('creates a task, reads the activity, the memory and the documents', async () => {
    const t = await start();
    const k = await t.token(['tasks:write', 'activity:read', 'memory:read', 'documents:read']);
    const { task } = await t.v1(k, 'POST', 'tasks', { agent: 'Assistant', prompt: 'Fais le point.', schedule: 'tous les lundis à 9h' });
    expect((await t.srv.api('GET', '/api/bootstrap')).tasks).toMatchObject([{ id: task.id, agent_id: t.agent.id }]);
    expect((await t.v1(k, 'POST', 'tasks', { agent: 'Assistant', prompt: 'x', schedule: 'quand je veux' })).status_code).toBe(400);
    expect(await t.v1(k, 'GET', 'activity')).toMatchObject({ runs: [], paused: false });
    await t.srv.api('POST', '/api/proactive/memory/memories', { content: 'Aime le vélo.' });
    await t.srv.api('POST', '/api/proactive/memory/memories', { content: 'Son code de carte est 4321.', sensitive: true });
    expect((await t.v1(k, 'GET', 'memory?q=vélo carte')).memories.map((m) => m.content)).toEqual(['Aime le vélo.']);
    const { project } = await t.srv.api('POST', '/api/projects', { name: 'Club' });
    await t.srv.api('POST', `/api/projects/${project.id}/documents`, { filename: 'tarifs.txt', content: 'La cotisation est de 30 euros.' });
    expect((await t.v1(k, 'GET', `projects/${project.id}/search?q=cotisation`)).results[0]).toMatchObject({ document: 'tarifs.txt', excerpt: 'La cotisation est de 30 euros.' });
  });
});

describe('OpenLab as an MCP server', () => {
  it('answers the MCP handshake, lists its tools and asks an agent, with the token only', async () => {
    const t = await start();
    const k = await t.token(['agents:read', 'agents:talk']);
    const { file, url } = await t.srv.api('POST', '/api/api-tokens/mcp');
    expect(fs.existsSync(file)).toBe(true);
    expect(path.basename(file)).toBe('openlab-mcp.mjs');
    const child = spawn(process.execPath, [file], { env: { ...process.env, OPENLAB_URL: url.replace(/:\d+$/, `:${new URL(t.srv.base).port}`), OPENLAB_TOKEN: k } });
    open.push(() => child.kill());
    const lines = [];
    child.stdout.on('data', (d) => lines.push(...String(d).split('\n').filter(Boolean).map((l) => JSON.parse(l))));
    const ask = async (m) => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
      return until(() => lines.find((l) => l.id === m.id), m.method, 20_000);
    };
    expect((await ask({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } })).result.serverInfo.name).toBe('openlab');
    const tools = (await ask({ id: 2, method: 'tools/list' })).result.tools.map((x) => x.name);
    expect(tools).toEqual(['list_agents', 'list_projects', 'ask_agent', 'agent_messages', 'create_task', 'ask_user', 'approval_status', 'activity', 'search_memory', 'search_documents']);
    const reply = await ask({ id: 3, method: 'tools/call', params: { name: 'ask_agent', arguments: { agent: 'Assistant', text: 'Bonjour' } } });
    expect(JSON.parse(reply.result.content[0].text)).toEqual({ answer: 'Bonjour, je suis là.' });
    // What the token was not given stays closed through MCP too.
    const refused = await ask({ id: 4, method: 'tools/call', params: { name: 'create_task', arguments: { agent: 'Assistant', prompt: 'x', schedule: 'tous les jours à 9h' } } });
    expect(refused.result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('tasks:write') }] });
  });
});
