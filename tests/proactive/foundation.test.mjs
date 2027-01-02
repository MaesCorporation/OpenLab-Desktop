// Phase 1: scheduled tasks get the same context as the chat; settings and secrets are handled by the backend.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { LocalDB } from '../../server/db.mjs';
import { MCPManager } from '../../server/mcp/manager.mjs';
import { redact, redactText } from '../../server/proactive/policy.mjs';
import { isPrivateAddress, isPrivateHostUrl } from '../../server/security/netguard.mjs';
import { appHeaders, APP_SECRET, rawRequest, tempDir } from '../security/helpers.mjs';
import { fakeModel, pairDevice, startWithModel, systemOf, toolCall, toolsOf, until } from './helpers.mjs';

const MCP = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mcp-server.mjs');
const SECRET = 'demo-secret-value-8842';
const open = [];
const start = async (reply, extra) => {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, extra);
  open.push(() => srv.stop(), () => model.close());
  return { srv, model, api: srv.api };
};
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const task = (extra = {}) => ({ name: 'Veille', prompt: 'fais la veille budget', cron_expr: '0 9 * * *', ...extra });
const run = async (api, id) => {
  const before = (await api('GET', `/api/tasks/${id}/runs`)).runs.length;
  await api('POST', `/api/tasks/${id}/run`);
  return until(async () => {
    const { runs } = await api('GET', `/api/tasks/${id}/runs`);
    return runs.length > before && !['queued', 'running'].includes(runs[0].status) && runs[0];
  }, 'run');
};

describe('context of a scheduled task', () => {
  it('receives the project, its documents, its model, its skills and the previous result', async () => {
    const { srv, model, api } = await start((_r, n) => `result ${n}`);
    const { project } = await api('POST', '/api/projects', { name: 'Compta', system_prompt: 'PROJECT-RULE', default_model: 'fake:project-model' });
    await api('POST', `/api/projects/${project.id}/documents`, { filename: 'b.txt', content: 'Le budget est de 42000 euros' });
    const { skills } = await api('POST', '/api/skills', { name: 'S', instructions: 'SKILL-RULE' });
    const skill = skills.find((s) => s.name === 'S');
    const { tasks } = await api('POST', '/api/tasks', task({ project_id: project.id, skill_ids: [skill.id] }));

    await run(api, tasks[0].id);
    expect(model.seen[0].model).toBe('project-model');
    for (const part of ['PROJECT-RULE', '42000', 'SKILL-RULE', 'Exécution sans utilisateur']) expect(systemOf(model.seen[0])).toContain(part);
    expect(systemOf(model.seen[0])).not.toContain('PRÉCÉDENTES');

    await run(api, tasks[0].id);
    expect(systemOf(model.seen[1])).toContain('result 1');
    // What is current comes after what is old.
    expect(systemOf(model.seen[1]).indexOf('result 1')).toBeLessThan(systemOf(model.seen[1]).indexOf('42000'));
    expect(srv.db.getSchemaVersion()).toBeGreaterThanOrEqual(8);
  });

  it('keeps artifacts and tool calls in its conversation', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'a.txt'), 'file content');
    const { api } = await start((_r, n) => (n === 1 ? toolCall('connector_fs_read', { filePath: path.join(dir, 'a.txt') }) : '```html\n<!doctype html><html><head><title>Rapport</title></head><body><h1>Rapport</h1><p>ok</p></body></html>\n```'));
    await api('POST', '/api/connectors/filesystem', { config: { allowedPaths: [dir] } });
    const { tasks } = await api('POST', '/api/tasks', task());
    const r = await run(api, tasks[0].id);
    const { conversation } = await api('GET', `/api/conversations/${r.conversation_id}`);
    expect(conversation.messages[1].tool_calls[0]).toMatchObject({ name: 'connector_fs_read', output: 'file content' });
    expect((await api('GET', '/api/artifacts')).artifacts.map((a) => a.conversation_id)).toEqual([r.conversation_id]);
  });

  it('says which tools are missing, and refuses one that was not offered', async () => {
    const { api, model } = await start((_r, n) => (n === 1 ? toolCall('code_write_file', { path: 'x', content: 'y' }) : 'done'));
    await api('POST', '/api/mcp', { name: 'absent', command: 'openlab-no-such-program', enabled: true, auto_start: true });
    const { tasks } = await api('POST', '/api/tasks', task());
    await run(api, tasks[0].id);
    expect(systemOf(model.seen[0])).toContain('MCP absent');
    expect(systemOf(model.seen[0])).toContain('connector_fs_read (aucun dossier autorisé)');
    expect(toolsOf(model.seen[0])).not.toContain('connector_fs_read');
    expect(JSON.stringify(model.seen[1].messages)).toContain('Outil indisponible ici');
  });

  it('keeps its history when it is edited', async () => {
    const { api } = await start(() => 'ok');
    const { tasks } = await api('POST', '/api/tasks', task());
    await run(api, tasks[0].id);
    await api('POST', '/api/tasks', { ...task({ name: 'Renamed' }), id: tasks[0].id });
    expect((await api('GET', `/api/tasks/${tasks[0].id}/runs`)).runs).toHaveLength(1);
  });

  it('counts the tokens of the rounds already answered when a later one fails', async () => {
    const { api, srv } = await start((_r, n) => (n === 1 ? toolCall('connector_fs_list', { dirPath: 'C:/nope' }) : { status: 400, body: '{"error":"bad"}' }));
    const { tasks } = await api('POST', '/api/tasks', task());
    await run(api, tasks[0].id);
    expect(srv.db.db.prepare('SELECT tokens_in FROM usage_logs').all()).toEqual([{ tokens_in: 10 }]);
  });
});

describe('MCP servers', () => {
  const manager = (opts) => {
    const db = new LocalDB(tempDir());
    const m = new MCPManager(db, () => {}, { restartDelaysMs: [50], ...opts });
    open.push(() => m.stopAll(), () => db.close());
    return { db, m };
  };
  const server = (env = {}) => ({ name: 'demo', command: 'node', args: [MCP], env, enabled: true, auto_start: true });

  it('a missed task is caught up only once the servers have answered', async () => {
    const model = await fakeModel(() => 'ok');
    const dataDir = tempDir();
    const seed = new LocalDB(dataDir);
    seed.upsertProvider({ id: 'fake', name: 'fake', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    const m = new MCPManager(seed);
    m.setBox(m.saveServer(server({ DEMO_DELAY: '700' })).id, { outside: true });
    const past = new Date(Date.now() - 3 * 3600_000).toISOString();
    seed.db
      .prepare("INSERT INTO scheduled_tasks (id, name, prompt, cron_expr, model, catch_up, last_run_at, next_run_at, created_at) VALUES ('t', 'T', 'p', '0 * * * *', 'fake:m', 1, ?, ?, ?)")
      .run(past, past, past);
    seed.close();
    const { startServer } = await import('../../server/index.mjs');
    const srv = await startServer({ port: 0, dataDir, appSecret: APP_SECRET });
    open.push(() => srv.close(), () => srv.db.close(), () => model.close());
    await until(() => model.seen.length, 'catch-up');
    expect(toolsOf(model.seen[0])).toContain('mcp__demo__echo');
  });

  it('fails waiting calls when the process dies, then restarts it', async () => {
    const { m } = manager();
    const { id } = m.saveServer(server());
    m.setBox(id, { outside: true });
    await m.startServer(id);
    await expect(m.callTool('mcp__demo__die', {})).rejects.toThrow(/code 3/);
    await until(() => m.listServers()[0].status === 'running', 'restart');
    expect(JSON.stringify(await m.callTool('mcp__demo__echo', {}))).toContain('pong');
  });

  it('a long work is not taken for a dead server, and Stop ends the wait at once', async () => {
    const { m } = manager({ pingEveryMs: 20 });
    const { id } = m.saveServer(server());
    m.setBox(id, { outside: true });
    await m.startServer(id);
    const rt = m.processes.get(id);
    let pings = 0;
    const rpc = m._rpc.bind(m);
    m._rpc = (r, method, ...rest) => (method === 'ping' && pings++, rpc(r, method, ...rest));
    const stop = new AbortController();
    const work = m.callTool('mcp__demo__slow', {}, undefined, { signal: stop.signal });
    await new Promise((r) => setTimeout(r, 120));
    expect(pings).toBe(0);
    stop.abort();
    await expect(work).rejects.toThrow();
    await until(() => pings > 0, 'pings again');
    expect(rt.status).toBe('running');
  });

  it('an HTTP server that never answers does not hang the caller', async () => {
    const silent = http.createServer(() => {});
    await new Promise((r) => silent.listen(0, '127.0.0.1', r));
    const { m } = manager();
    const rt = { nextId: 1, abort: new AbortController() };
    await expect(m._rpcHttp(rt, { url: `http://127.0.0.1:${silent.address().port}` }, 'ping', {}, 100)).rejects.toThrow(/Timeout MCP/);
    silent.closeAllConnections();
    silent.close();
  });

  it('servers made at the same instant keep their place when one is changed', () => {
    const { m } = manager();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    try {
      const made = ['a', 'b', 'c'].map((name) => m.saveServer({ name, transport: 'http', url: 'http://127.0.0.1:9', auto_start: false }));
      m.saveServer({ ...made[0], name: 'a2' });
    } finally {
      vi.useRealTimers();
    }
    expect(m.listServers().map((s) => s.name)).toEqual(['a2', 'b', 'c']);
  });

  it('secrets are encrypted at rest, masked everywhere, and still reach the server', async () => {
    const { db, m } = manager();
    const { id } = m.saveServer(server({ DEMO_TOKEN: SECRET }));
    m.setBox(id, { outside: true });
    m.saveServer({ name: 'web', transport: 'http', url: 'http://127.0.0.1:9', headers: { Authorization: `Bearer ${SECRET}` }, auto_start: false });
    // Saving what the UI shows keeps the stored value.
    m.saveServer({ ...m.listServers().find((s) => s.id === id), name: 'demo' });
    await m.startServer(id);
    await m.callTool('mcp__demo__echo', {});
    await until(() => m.listServers()[0].logs.some((l) => l.msg.includes('token=')), 'log');
    expect(JSON.stringify(m.listServers())).not.toContain(SECRET);
    expect(JSON.stringify(m.exportConfigFile())).not.toContain(SECRET);
    expect(m._rows()[0].env.DEMO_TOKEN).toBe(SECRET);
    expect(m.listServers()[0].logs.some((l) => l.msg.includes('token=••••'))).toBe(true);
    db.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    for (const f of fs.readdirSync(db.dataDir, { recursive: true }).map((f) => path.join(db.dataDir, String(f))))
      if (fs.statSync(f).isFile()) expect(fs.readFileSync(f).includes(SECRET), f).toBe(false);
  });

  it('secrets saved in clear by an older version are encrypted when the database opens', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    db.db.prepare("INSERT INTO mcp_servers (id, name, env_json, created_at) VALUES ('old', 'old', ?, 'x')").run(JSON.stringify({ K: SECRET }));
    db.close();
    const again = new LocalDB(dir);
    again.close();
    expect(fs.readFileSync(path.join(dir, 'openlab.sqlite')).includes(SECRET)).toBe(false);
    const raw = new DatabaseSync(path.join(dir, 'openlab.sqlite'));
    expect(raw.prepare('SELECT env_json FROM mcp_servers').get().env_json).toContain('enc:v1:');
    raw.close();
  });

  it('a paired device never receives how a server is started', async () => {
    const { srv, api } = await start(() => 'ok');
    const device = await pairDevice(srv);
    const token = device.authorization.slice(7);
    const ws = new WebSocket(`${srv.base.replace('http', 'ws')}/ws`, ['openlab.v1', `openlab.auth.${token}`], { origin: srv.base });
    const heard = [];
    ws.on('message', (d) => heard.push(String(d)));
    ws.on('error', () => {});
    await new Promise((r) => (ws.on('open', r), ws.on('close', r), ws.on('error', r)));
    await api('POST', '/api/mcp', { name: 'demo', command: 'secret-command', env: { T: SECRET }, auto_start: false });
    const boot = await rawRequest(srv.base, { path: '/api/bootstrap', headers: device });
    expect(boot.json.mcpServers[0].name).toBe('demo');
    expect(boot.body).not.toMatch(/secret-command|demo-secret-value/);
    expect((await rawRequest(srv.base, { path: '/api/mcp/export', headers: device })).status).toBe(403);
    expect((await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).body).not.toContain(SECRET);
    await until(() => heard.some((m) => m.includes('mcp_updated')), 'websocket message');
    expect(heard.join()).not.toMatch(/secret-command|demo-secret-value/);
    ws.close();
  });
});

describe('settings applied by the backend', () => {
  it('local-only mode blocks online models, web search and public addresses', async () => {
    const { srv, api, model } = await start((r, n) =>
      n === 1 ? toolCall('connector_http_fetch', { url: 'https://example.com/?q=x' }) : 'ok'
    );
    await api('POST', '/api/providers', { id: 'openai', name: 'OpenAI', type: 'openai', base_url: 'https://api.openai.com/v1', api_key: 'sk-test', enabled: true, config: { kind: 'cloud' } });
    await api('POST', '/api/settings/privacy', { value: { localOnlyMode: true, storeHistoryLocally: true } });
    const online = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: appHeaders, body: { content: 'hi', model: 'openai:gpt-x' } });
    expect(online.body).toContain('Mode local uniquement');
    const { tasks } = await api('POST', '/api/tasks', task());
    await run(api, tasks[0].id);
    expect(toolsOf(model.seen[0])).not.toContain('connector_web_search');
    expect(JSON.stringify(model.seen[1].messages)).toContain('cette adresse est en ligne');
    const { providers } = await api('GET', '/api/models');
    expect(providers.some((p) => p.id === 'openai' || p.id === 'openrouter')).toBe(false);
  });

  it('a capability turned off removes its tools and its routes', async () => {
    const { api, model } = await start(() => 'ok');
    await api('POST', '/api/settings/capabilities', { value: { artifactsEnabled: true, codeExecutionEnabled: false, mcpEnabled: false, ragEnabled: false, voiceEnabled: false, webSearchEnabled: false } });
    const { project } = await api('POST', '/api/projects', { name: 'P' });
    await api('POST', `/api/projects/${project.id}/documents`, { filename: 'b.txt', content: 'veille budget 42000' });
    const { tasks } = await api('POST', '/api/tasks', task({ project_id: project.id }));
    await run(api, tasks[0].id);
    expect(toolsOf(model.seen[0])).not.toContain('connector_web_search');
    expect(systemOf(model.seen[0])).not.toContain('42000');
    for (const [p, body] of [
      ['/api/transcribe', { wav: '' }],
      ['/api/code/terminal/run', { command: 'echo' }],
      ['/api/code/diff/x/approve', {}],
    ])
      expect((await api('POST', p, body)).status_code).toBe(403);
    const { servers } = await api('POST', '/api/mcp', { name: 'demo', command: 'node', args: [MCP] });
    expect((await api('POST', `/api/mcp/${servers[0].id}/start`)).status_code).toBe(403);
  });

  it('a connector permission turned off refuses the call', async () => {
    const { api, model } = await start((_r, n) => (n === 1 ? toolCall('connector_http_fetch', { url: 'https://example.com' }) : 'ok'));
    await api('POST', '/api/connectors/http_rest', { permissions: { read: false, write: false } });
    const { tasks } = await api('POST', '/api/tasks', task());
    await run(api, tasks[0].id);
    expect(JSON.stringify(model.seen[1].messages)).toContain('désactivé pour le connecteur HTTP');
  });

  it('"keep history" off makes every new chat temporary', async () => {
    const { srv, api } = await start(() => 'ok');
    await api('POST', '/api/settings/privacy', { value: { localOnlyMode: false, storeHistoryLocally: false } });
    const res = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: appHeaders, body: { content: 'hello', model: 'fake:m' } });
    expect(res.body).toContain('"conversationId":null');
    expect((await api('GET', '/api/conversations')).conversations).toEqual([]);
  });

  it('the pause stops every start, and only the computer lifts it', async () => {
    const { srv, api, model } = await start(() => 'ok');
    const { tasks } = await api('POST', '/api/tasks', task());
    const device = await pairDevice(srv);
    const pause = (headers, body) => rawRequest(srv.base, { method: 'POST', path: '/api/proactive/pause', headers, body });
    expect((await pause(device, { paused: true })).json.proactivity.paused).toBe(true);
    expect((await pause(device, { paused: false })).status).toBe(403);
    expect((await api('POST', `/api/tasks/${tasks[0].id}/run`)).ok).toBe(false);
    expect(model.seen).toHaveLength(0);
    expect((await pause(appHeaders, { paused: false })).json.proactivity.paused).toBe(false);
    await run(api, tasks[0].id);
    expect(model.seen).toHaveLength(1);
    for (const key of ['privacy', 'capabilities', 'proactivity'])
      expect((await rawRequest(srv.base, { method: 'POST', path: `/api/settings/${key}`, headers: device, body: { value: {} } })).status).toBe(403);
  });
});

describe('what never leaves in clear', () => {
  it('redacts secrets by name and by shape', () => {
    const out = JSON.stringify(redact({ url: 'https://x.y/a?api_key=abcdef123&q=ok', headers: { Authorization: 'Bearer abcdefghijkl' }, note: `curl -H "X-Token: zz" sk-abcdefghijklmnop1234 ${SECRET}`, count: 3 }, [SECRET]));
    expect(out).not.toMatch(/abcdef123|abcdefghijkl|demo-secret/);
    expect(out).toContain('q=ok');
    expect(redactText('123456789:AAabcdefghijklmnopqrstuvwxyz012345678')).toBe('••••');
    expect(redactText('Les tokens de réponse : 12')).toBe('Les tokens de réponse : 12');
  });

  it('sees through the other spellings of a private address', () => {
    for (const ip of ['::ffff:7f00:1', '::ffff:127.0.0.1', '64:ff9b::a00:1', '::1']) expect(isPrivateAddress(ip), ip).toBe(true);
    expect(isPrivateAddress('::ffff:808:808')).toBe(false);
    expect(isPrivateHostUrl('http://localhost:1234')).toBe(true);
    expect(isPrivateHostUrl('https://api.example.com')).toBe(false);
    expect(isPrivateHostUrl('http://[::ffff:8.8.8.8]/')).toBe(false);
  });
});
