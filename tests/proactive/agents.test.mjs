// Phase 11: agents with their own identity, memory, tools and work. The limits are applied by the backend.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { rawRequest, tempDir } from '../security/helpers.mjs';
import { fakeModel, pairDevice, startWithModel, systemOf, toolCall, toolsOf, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

async function start(reply = () => 'ok') {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 3600_000 }, onNotification: () => {} });
  open.push(
    () => srv.stop(),
    () => model.close()
  );
  const { api } = srv;
  const make = async (agent) => {
    const r = await api('POST', '/api/proactive/agents', agent);
    if (r.status_code !== 200) throw new Error(r.error);
    return r.agent;
  };
  const say = async (agent, content) => {
    const n = model.seen.length;
    const res = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: { 'x-openlab-app': srv.appSecret, 'content-type': 'application/json' }, body: { conversationId: agent.conversation_id, content } });
    const events = [...res.body.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
    return { request: model.seen[n], error: events.find((e) => e.type === 'error')?.error || res.json?.error, done: events.find((e) => e.type === 'done')?.message };
  };
  const detail = (id) => api('GET', `/api/proactive/agents/${id}`);
  const idle = () =>
    until(() => {
      const c = srv.proactive.queue.counts();
      return !c.queued && !c.running;
    }, 'idle');
  const root = async () => (await api('GET', '/api/proactive/workspace')).path;
  return { srv, api, model, make, say, detail, idle, root };
}

describe('creation', () => {
  it('makes the agent with its files, goal, task, source and conversation, all at once', async () => {
    const { srv, api, root } = await start();
    const r = await api('POST', '/api/proactive/agents', {
      name: 'Veille emploi',
      mission: 'Repérer les offres.\nNe jamais postuler.',
      personality: 'Direct',
      goal: { title: 'Trouver un poste' },
      task: { name: 'Offres', prompt: 'cherche', cron_expr: '30 8 * * 1-5' },
      source: { kind: 'rss', config: { url: 'https://example.invalid/feed' }, action: 'notify' },
    });
    expect(r.agent).toMatchObject({ name: 'Veille emploi', status: 'active', locality: 'any', proactivity: { enabled: false } });
    expect(r.agent.id).toMatch(/^veille-emploi-[0-9a-f]{4}$/);
    expect([r.goals.length, r.tasks.length, r.sources.length]).toEqual([1, 1, 1]);
    const dir = path.join(await root(), 'agents', r.agent.id);
    expect(fs.readdirSync(dir).sort()).toEqual(['AGENT.md', 'MEMORY.md', 'SOUL.md', 'TOOLS.md']);
    expect(fs.readFileSync(path.join(dir, 'AGENT.md'), 'utf-8')).toBe('# Veille emploi\n\nRepérer les offres.\nNe jamais postuler.\n');
    const [conv] = (await api('GET', '/api/conversations')).conversations;
    expect(conv).toMatchObject({ id: r.agent.conversation_id, title: 'Veille emploi', agent_id: r.agent.id, agent_name: 'Veille emploi', agent_status: 'active', pinned: false, unread: 0 });
    expect(srv.proactive.memory.goals()[0].agent_id).toBe(r.agent.id);
  });

  it('creates nothing when a part of it is wrong', async () => {
    const { api } = await start();
    const bad = [{ name: ' ' }, { name: 'A', task: { prompt: 'x', cron_expr: 'nonsense' } }, { name: 'A', source: { kind: 'rss', config: { url: 'nope' } } }, { name: 'A', mission: 'clé sk-abcdefghijklmnopqrstuvwxyz0123' }];
    for (const b of bad) expect((await api('POST', '/api/proactive/agents', b)).status_code, JSON.stringify(b)).toBe(400);
    expect((await api('GET', '/api/proactive/agents')).agents).toEqual([]);
    expect((await api('GET', '/api/conversations')).conversations).toEqual([]);
  });
});

describe('identity in Markdown', () => {
  it('follows the files edited by hand, and does not write over them', async () => {
    const { api, make, say, detail, root } = await start();
    const a = await make({ name: 'Lecteur', mission: 'Lire.', personality: 'Calme' });
    const file = (n) => root().then((r) => path.join(r, 'agents', a.id, n));
    fs.writeFileSync(await file('AGENT.md'), '# Grand lecteur\n\n<!-- note à moi -->\nLire et résumer.\n');
    fs.writeFileSync(await file('TOOLS.md'), '# Outils\n\nCherche d’abord dans les documents.\n');
    const { request } = await say(a, 'bonjour');
    const system = systemOf(request);
    for (const t of ['Grand lecteur', 'Lire et résumer.', 'Calme', 'Cherche d’abord']) expect(system).toContain(t);
    expect(system).not.toContain('note à moi');
    expect((await detail(a.id)).agent).toMatchObject({ name: 'Grand lecteur', mission: 'Lire et résumer.' });

    // The form was opened before this last edit.
    const stale = (await detail(a.id)).agent.version;
    fs.writeFileSync(await file('SOUL.md'), 'Très bavard');
    expect((await api('POST', '/api/proactive/agents', { id: a.id, version: stale, mission: 'Autre' })).status_code).toBe(409);
    expect(fs.readFileSync(await file('SOUL.md'), 'utf-8')).toBe('Très bavard');
    // What does not touch the files can still be saved.
    expect((await api('POST', '/api/proactive/agents', { id: a.id, version: stale, daily_cap_usd: 2 })).agent.daily_cap_usd).toBe(2);
  });
});

describe('two agents', () => {
  it('share the profile, not their memory, goals or follow-ups', async () => {
    const { srv, make, say, root, api } = await start();
    const one = await make({ name: 'Un' });
    const two = await make({ name: 'Deux' });
    const alone = await make({ name: 'Seul', shared_memory: false });
    fs.writeFileSync(path.join(await root(), 'USER.md'), 'Je suis apiculteur.\n');
    const m = srv.proactive.memory;
    m.remember({ content: 'Contrainte commune', kind: 'constraint' });
    m.remember({ content: 'Contrainte de Un', kind: 'constraint', agent_id: one.id });
    m.saveGoal({ title: 'But de Deux', agent_id: two.id });
    expect(fs.readFileSync(path.join(await root(), 'agents', one.id, 'MEMORY.md'), 'utf-8')).toContain('Contrainte de Un');
    expect(fs.readFileSync(path.join(await root(), 'MEMORY.md'), 'utf-8')).not.toContain('Contrainte de Un');
    const sees = async (a) => {
      const s = systemOf((await say(a, 'salut')).request);
      return ['apiculteur', 'Contrainte commune', 'Contrainte de Un', 'But de Deux'].map((t) => s.includes(t));
    };
    expect(await sees(one)).toEqual([true, true, true, false]);
    expect(await sees(two)).toEqual([true, true, false, true]);
    expect(await sees(alone)).toEqual([false, false, false, false]);
    // Outside any agent: the shared memory only.
    const plain = await say({ conversation_id: (await api('POST', '/api/conversations', { title: 'x' })).conversation.id }, 'salut');
    expect(systemOf(plain.request)).toContain('Contrainte commune');
    expect(systemOf(plain.request)).not.toContain('Contrainte de Un');
  });

  it('what an agent suggests remembering goes to its own memory, after a yes', async () => {
    const { srv, make, say, detail, api } = await start((r, n) => (n === 1 ? toolCall('memory_propose', { content: 'Le client préfère le mardi' }) : 'noté'));
    const a = await make({ name: 'Un' });
    await say(a, 'retiens ça');
    const [p] = (await detail(a.id)).proposed;
    expect(p).toMatchObject({ agent_id: a.id, content: 'Le client préfère le mardi' });
    expect((await detail(a.id)).memories).toEqual([]);
    await api('POST', `/api/proactive/memory/memories/${p.id}/accept`, {});
    expect((await detail(a.id)).memories).toHaveLength(1);
    expect(srv.proactive.memory.context({ query: 'mardi client', cloud: false }).text).toBe('');
  });

  it('OpenNova keeps a goal at once and says so; something sensitive stays a proposal', async () => {
    const said = ['Mon objectif : courir un semi-marathon en juin.', 'Mon code de carte bancaire est 1234.'];
    let i = 0;
    const { make, say, detail, api } = await start((r, n) => (n % 2 === 1 ? toolCall('memory_propose', { content: said[i++], kind: 'goal' }) : 'Noté.'));
    const nova = await make({ name: 'OpenNova', template: 'main' });
    await say(nova, 'Je veux courir un semi-marathon en juin.');
    const kept = (await detail(nova.id)).memories;
    expect(kept.map((m) => m.content)).toEqual(['Mon objectif : courir un semi-marathon en juin.']);
    await say(nova, 'Retiens mon code.');
    expect((await detail(nova.id)).proposed.map((m) => m.content)).toEqual(['Mon code de carte bancaire est 1234.']);
    // Erased by the user, it is gone.
    await api('DELETE', `/api/proactive/memory/memories/${kept[0].id}`);
    expect((await detail(nova.id)).memories).toEqual([]);
    // Another agent still asks first.
    const other = await make({ name: 'Autre' });
    i = 0;
    await say(other, 'retiens');
    expect((await detail(other.id)).memories).toEqual([]);
  });

  it('one is paused, the other goes on', async () => {
    const { srv, api, make, idle, say } = await start();
    const one = await make({ name: 'Un', task: { prompt: 'a', cron_expr: '0 9 * * *' } });
    const two = await make({ name: 'Deux', task: { prompt: 'b', cron_expr: '0 9 * * *' } });
    await api('POST', `/api/proactive/agents/${one.id}/pause`);
    const tasks = (await api('GET', '/api/bootstrap')).tasks;
    const run = (a) => api('POST', `/api/tasks/${tasks.find((t) => t.agent_id === a.id).id}/run`);
    expect(await run(one)).toMatchObject({ ok: false, error: expect.stringMatching(/pause/) });
    expect(srv.proactive.scheduler.fire(tasks.find((t) => t.agent_id === one.id), 'schedule', new Date())).toBeNull();
    expect((await run(two)).ok).toBe(true);
    await idle();
    expect(srv.proactive.queue.list({ agentId: one.id })).toEqual([]);
    expect(srv.proactive.queue.list({ agentId: two.id })).toMatchObject([{ status: 'succeeded' }]);
    // The user can still talk to it.
    expect((await say(one, 'tu es là ?')).done.content).toBe('ok');
    await api('POST', `/api/proactive/agents/${one.id}/resume`);
    expect((await run(one)).ok).toBe(true);
    await idle();
  });
});

describe('limits', () => {
  it('a tool that is not given is neither offered nor run, whatever the model calls', async () => {
    const { make, say, api } = await start((r, n) => (n % 2 ? toolCall('connector_http_fetch', { url: 'http://127.0.0.1:1/', method: 'GET' }) : 'fini'));
    await api('POST', '/api/connectors/http_rest', { config: { allowPrivateNetwork: true } });
    const a = await make({ name: 'Limité', tools: ['connector_web_search'] });
    const { request, done } = await say(a, 'va');
    expect(toolsOf(request)).toContain('connector_web_search');
    expect(toolsOf(request)).not.toContain('connector_http_fetch');
    expect(toolsOf(request)).toContain('tracked_item_create');
    expect(done.tool_calls[0]).toMatchObject({ name: 'connector_http_fetch', isError: true });
  });

  it('reads only its own folders, inside those of OpenLab', async () => {
    const dir = tempDir();
    for (const d of ['ok', 'non']) {
      fs.mkdirSync(path.join(dir, d));
      fs.writeFileSync(path.join(dir, d, 'a.txt'), `texte ${d}`);
    }
    let target = path.join(dir, 'ok', 'a.txt');
    const { make, say, api } = await start((r, n) => (n % 2 ? toolCall('connector_fs_read', { filePath: target }) : 'fini'));
    await api('POST', '/api/connectors/filesystem', { enabled: true, config: { allowedPaths: [dir] } });
    const a = await make({ name: 'Dossiers', folders: [path.join(dir, 'ok')] });
    expect((await say(a, 'lis')).done.tool_calls[0].output).toContain('texte ok');
    target = path.join(dir, 'non', 'a.txt');
    const refused = (await say(a, 'lis')).done.tool_calls[0];
    expect(refused).toMatchObject({ isError: true });
    expect(refused.output).not.toContain('texte non');
  });

  it('an agent that stays on the computer never uses an online model', async () => {
    const { srv, api, make, say, idle } = await start();
    await api('POST', '/api/providers', { id: 'net', name: 'net', type: 'openai-compat', base_url: 'https://example.invalid/v1', api_key: 'k'.repeat(20), enabled: true, config: { kind: 'cloud' } });
    expect((await api('POST', '/api/proactive/agents', { name: 'X', locality: 'local', model: 'net:big' })).status_code).toBe(400);
    const a = await make({ name: 'Local', locality: 'local', task: { prompt: 'p', cron_expr: '0 9 * * *' } });
    const res = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: { 'x-openlab-app': srv.appSecret, 'content-type': 'application/json' }, body: { conversationId: a.conversation_id, content: 'x', model: 'net:big' } });
    expect(res.status).toBe(403);
    // The default model is online now: its work takes a local one, or does not start.
    await api('POST', '/api/settings/assistant', { value: { ...srv.db.getSetting('assistant'), defaultModel: 'net:big' } });
    const [task] = (await api('GET', '/api/bootstrap')).tasks;
    await api('POST', `/api/tasks/${task.id}/run`);
    await idle();
    expect(srv.proactive.queue.list({ agentId: a.id })[0]).toMatchObject({ status: 'failed', error_message: expect.stringMatching(/modèle local/) });
    srv.db.setSetting('proactivity', { routing: { localModel: 'fake:m' } });
    await api('POST', `/api/tasks/${task.id}/run`);
    await idle();
    expect(srv.proactive.queue.list({ agentId: a.id })[0]).toMatchObject({ status: 'succeeded', model: 'fake:m' });
    // Its conversation takes the same local one, whatever the default model is.
    expect((await say(a, 'x')).request.model).toBe('m');
  });

  it('a lasting permission can be for one agent only', async () => {
    const { approvals } = (await start()).srv.proactive;
    approvals.addGrant({ tool: 't', scope: 'agent', scopeId: 'a1' });
    expect(approvals.useGrant({ tool: 't', args: {}, scope: { agentId: 'a2' } })).toBe(false);
    expect(approvals.useGrant({ tool: 't', args: {}, scope: {} })).toBe(false);
    expect(approvals.useGrant({ tool: 't', args: {}, scope: { agentId: 'a1' } })).toBe(true);
  });
});

describe('its work', () => {
  it('is said in its conversation, with the reason, and counted as unread until it is seen', async () => {
    const { api, make, idle, detail } = await start(() => 'Trois offres à Nantes.');
    const a = await make({ name: 'Veille', task: { name: 'Offres', prompt: 'p', cron_expr: '0 9 * * *' } });
    const [task] = (await detail(a.id)).tasks;
    await api('POST', `/api/tasks/${task.id}/run`);
    await idle();
    const { conversations } = await api('GET', '/api/conversations');
    expect(conversations).toHaveLength(1); // the work itself is not listed
    expect(conversations[0]).toMatchObject({ id: a.conversation_id, unread: 1 });
    const { messages } = (await api('GET', `/api/conversations/${a.conversation_id}`)).conversation;
    expect(messages).toMatchObject([{ role: 'assistant', content: 'Trois offres à Nantes.', meta: { proactive: true, trigger: 'manual', why: expect.stringContaining('Offres') } }]);
    const [run] = (await detail(a.id)).runs;
    expect((await api('GET', `/api/conversations/${run.conversation_id}`)).conversation.messages).toHaveLength(2);
    await api('POST', `/api/conversations/${a.conversation_id}/read`, {});
    expect((await api('GET', '/api/conversations')).conversations[0].unread).toBe(0);
  });

  it('archived, it stops and leaves the list; restored, nothing is missing', async () => {
    const { api, make, say, detail } = await start();
    const a = await make({ name: 'Vieux', goal: { title: 'g' }, task: { prompt: 'p', cron_expr: '0 9 * * *' } });
    await say(a, 'souviens-toi');
    await api('POST', `/api/proactive/agents/${a.id}/archive`);
    expect((await api('GET', '/api/conversations')).conversations).toEqual([]);
    expect((await api('GET', '/api/bootstrap')).agents).toEqual([]);
    expect((await say(a, 'allô ?')).error).toMatch(/archivé/);
    await api('POST', `/api/proactive/agents/${a.id}/restore`);
    const d = await detail(a.id);
    expect([d.goals.length, d.tasks.length]).toEqual([1, 1]);
    expect((await api('GET', `/api/conversations/${a.conversation_id}`)).conversation.messages).toHaveLength(2);
    expect((await api('GET', '/api/conversations')).conversations).toHaveLength(1);
  });

  it('a copy has the identity, not the memory; a deleted conversation starts again empty', async () => {
    const { srv, api, make, detail } = await start();
    const a = await make({ name: 'Original', mission: 'M', proactivity: { enabled: true } });
    srv.proactive.memory.remember({ content: 'à lui seul', agent_id: a.id });
    const copy = await api('POST', `/api/proactive/agents/${a.id}/duplicate`);
    expect(copy.agent).toMatchObject({ name: 'Original (copie)', mission: 'M', proactivity: { enabled: false } });
    expect(copy.agent.conversation_id).not.toBe(a.conversation_id);
    expect(copy.memories).toEqual([]);
    await api('DELETE', `/api/conversations/${a.conversation_id}`);
    const { conversation_id } = await api('POST', `/api/proactive/agents/${a.id}/open`);
    expect(conversation_id).not.toBe(a.conversation_id);
    expect((await detail(a.id)).memories).toHaveLength(1);
  });

  it('a paired device sees and pauses, but neither creates nor changes', async () => {
    const { srv, make } = await start();
    const a = await make({ name: 'A' });
    const phone = await pairDevice(srv);
    const call = (method, p, body) => rawRequest(srv.base, { method, path: `/api/proactive/agents${p}`, headers: phone, body });
    expect((await call('GET', '')).json.agents).toHaveLength(1);
    expect((await call('POST', `/${a.id}/pause`, {})).json.agent.status).toBe('paused');
    for (const [p, b] of [['', { name: 'B' }], ['', { id: a.id, name: 'C' }], [`/${a.id}/resume`, {}], [`/${a.id}/archive`, {}]]) expect((await call('POST', p, b)).status, p).toBe(403);
  });
});
