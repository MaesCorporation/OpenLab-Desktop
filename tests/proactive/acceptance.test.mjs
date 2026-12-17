// The acceptance scenarios of the plan, in order, in one life of OpenLab: same data, one agent used for a day.
// 1 (from the sidebar) and 14 (the look) need the screen: tests/e2e/agents.test.mjs and quality.test.mjs.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { LocalDB, MIGRATIONS } from '../../server/db.mjs';
import { rawRequest, tempDir } from '../security/helpers.mjs';
import { fakeTelegram, TOKEN } from './fake-telegram.mjs';
import { fakeModel, serve, startWithModel, systemOf, toolCall, until } from './helpers.mjs';

const HOUR = 3600_000;
const item = (t) => `<item><title>${t}</title><link>https://jobs.example/${encodeURIComponent(t)}</link><guid>${t}</guid></item>`;

describe('acceptance', () => {
  let srv, api, tg, model, site, agent, second, root;
  let feed = [item('Ancienne offre')];
  let decision = { action: 'noop', summary: '', urgency: 'normal', confidence: 0.9, dedupe_key: 'x', next_check_at: null, proposed_actions: [] };
  const posts = [];
  const shown = [];
  let clock = Date.now();

  const reply = (r) => {
    const last = r.messages.at(-1);
    if (r.response_format || /"action"|proposed_actions/.test(systemOf(r))) return JSON.stringify(decision);
    if (last.role === 'tool') return 'C’est envoyé.';
    if (/envoie ma lettre/.test(JSON.stringify(last.content))) return toolCall('connector_http_fetch', { url: `${site.base}/lettre`, method: 'POST' });
    return 'Bien reçu.';
  };
  const boot = async (dataDir) => {
    const options = { proactiveOptions: { queue: { tickMs: 20 }, choresMs: HOUR, telegram: { apiBase: tg.base, retryMs: 20 }, gateway: { retryMs: [20, 20, 20, 20, 20, 20] } }, onNotification: (n) => shown.push(n.title) };
    if (!dataDir) srv = await startWithModel(model, options);
    else {
      const { startServer } = await import('../../server/index.mjs');
      const next = await startServer({ port: 0, dataDir, appSecret: srv.appSecret, ...options });
      srv = { ...srv, ...next, dataDir, base: `http://127.0.0.1:${next.port}` };
    }
    const { base, appSecret } = srv;
    api = async (method, p, body) => {
      const res = await rawRequest(base, { method, path: p, headers: { 'x-openlab-app': appSecret, 'content-type': 'application/json' }, body });
      return Object.assign(res.json ?? {}, { status_code: res.status });
    };
  };
  const idle = () =>
    until(() => {
      const c = srv.proactive.queue.counts();
      return !c.queued && !c.running;
    }, 'idle');
  /** The agent looks at what changed, some time later. */
  const check = async (id = agent.id) => {
    const did = srv.proactive.heartbeat.tickAgent(srv.proactive.agents.raw(id), (clock += 6 * HOUR));
    await idle();
    return did;
  };
  const say = async (a, content) => {
    const n = model.seen.length;
    await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: { 'x-openlab-app': srv.appSecret, 'content-type': 'application/json' }, body: { conversationId: a.conversation_id, content } });
    return model.seen[n];
  };
  const ask = async (text) => {
    const n = tg.texts().length;
    tg.message(42, text);
    await until(() => tg.texts().length > n, `answer to ${text}`);
    return tg.sent().at(-1).text;
  };
  const readFeed = async () => {
    for (const s of srv.proactive.events.sources()) await srv.proactive.events.poll(s);
    await idle();
  };

  beforeAll(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    tg = await fakeTelegram();
    model = await fakeModel(reply);
    const s = await serve((req, res) => {
      if (req.method === 'POST') posts.push(req.url);
      res.end(req.url === '/feed' ? `<?xml version="1.0"?><rss version="2.0"><channel><title>Offres</title>${feed.join('')}</channel></rss>` : 'ok');
    });
    site = { base: `http://127.0.0.1:${s.address().port}`, close: () => (s.closeAllConnections(), s.close()) };
    await boot();
    await api('POST', '/api/connectors/http_rest', { config: { allowPrivateNetwork: true } });
    root = (await api('GET', '/api/proactive/workspace')).path;
  });
  afterAll(async () => {
    await srv.close();
    srv.db.db.close();
    fs.rmSync(srv.dataDir, { recursive: true, force: true });
    await model.close();
    await tg.close();
    site.close();
    vi.restoreAllMocks();
  });

  it('2. the agent gets its mission, local model, goal, memory, task and watched source', async () => {
    const r = await api('POST', '/api/proactive/agents', {
      name: 'Veille emploi',
      mission: 'Repérer les offres qui me correspondent.',
      locality: 'local',
      proactivity: { enabled: true, level: 'eager', from: '00:00', to: '00:00' },
      goal: { title: 'Trouver un poste' },
      task: { name: 'Offres du matin', prompt: 'cherche', cron_expr: '0 9 29 2 *' },
      source: { kind: 'rss', name: 'Offres', config: { url: `${site.base}/feed` }, action: 'inbox' },
    });
    expect(r.status_code, r.error).toBe(200);
    agent = r.agent;
    expect(agent).toMatchObject({ locality: 'local', status: 'active' });
    expect([r.goals.length, r.tasks.length, r.sources.length]).toEqual([1, 1, 1]);
    expect(fs.existsSync(path.join(root, 'agents', agent.id, 'MEMORY.md'))).toBe(true);
    second = (await api('POST', '/api/proactive/agents', { name: 'Veille IA', mission: 'Suivre l’IA.' })).agent;
    await readFeed(); // the first reading only learns what is there
  });

  it('3. from Telegram: list the agents, talk to one, pause it, resume it', async () => {
    await api('POST', '/api/proactive/channels/telegram/setup', { token: TOKEN });
    const channel = async () => (await api('GET', '/api/proactive/channels')).channels.find((c) => c.id === 'telegram');
    tg.message(42, (await channel()).code.value);
    await until(async () => (await channel()).linked, 'linked');
    await until(() => tg.texts().length === 1, 'welcome');
    const list = await ask('/agents');
    expect(list).toContain('Veille emploi');
    expect(list).toContain('Veille IA');
    await ask('/agent Veille emploi');
    expect(await ask('bonjour')).toBe('Bien reçu.');
    await ask('/pause');
    expect(srv.proactive.agents.raw(agent.id).status).toBe('paused');
    expect(srv.proactive.agents.raw(second.id).status).toBe('active');
    await ask('/resume');
    expect(srv.proactive.agents.raw(agent.id).status).toBe('active');
  });

  it('10. stays silent while nothing important changes', async () => {
    await check();
    const before = { seen: model.seen.length, sent: tg.texts().length, shown: shown.length };
    for (let i = 0; i < 3; i++) expect(await check()).toBe('quiet');
    expect({ seen: model.seen.length, sent: tg.texts().length, shown: shown.length }).toEqual(before);
  });

  it('4 and 13. one relevant new offer makes one message, with its buttons, its reason and its cost', async () => {
    const messages = async () => (await api('GET', `/api/conversations/${agent.conversation_id}`)).conversation.messages.filter((m) => m.meta?.proactive);
    const before = (await messages()).length;
    const sent = tg.texts().length;
    feed = [item('Développeur Nantes'), ...feed];
    decision = { ...decision, action: 'notify', summary: 'Une offre à Nantes correspond à ton profil.', urgency: 'high', dedupe_key: 'offre-nantes', proposed_actions: [{ title: 'Préparer une lettre', prompt: 'prépare une lettre' }] };
    await readFeed();
    await check();
    await readFeed();
    await check();
    const now = (await messages()).slice(before);
    expect(now.map((m) => m.content)).toEqual(['Une offre à Nantes correspond à ton profil.']);
    expect(now[0].meta.why).toContain('Développeur Nantes');
    expect(now[0].meta.actions).toEqual([{ title: 'Préparer une lettre', prompt: 'prépare une lettre' }]);
    expect(now[0].meta).toHaveProperty('costUsd');
    await until(() => tg.texts().length > sent, 'on the phone');
    const cards = tg.sent().slice(sent);
    expect(cards.filter((c) => c.text.includes('Nantes'))).toHaveLength(1);
    expect(cards[0].reply_markup.inline_keyboard.flat().map((b) => b.text)).toContain('Préparer une lettre');
    // Started from the phone: once, however many times it is pressed.
    const { callback_data } = cards[0].reply_markup.inline_keyboard.flat().find((b) => b.text === 'Préparer une lettre');
    tg.press(42, callback_data);
    tg.press(42, callback_data);
    await until(() => tg.sent('answerCallbackQuery').length >= 2, 'presses');
    await idle();
    expect(srv.proactive.queue.list({ agentId: agent.id }).filter((r) => r.title === 'Préparer une lettre')).toHaveLength(1);
    const { decisions } = await api('GET', `/api/proactive/decisions?agent=${agent.id}`);
    expect(decisions.find((d) => d.outcome === 'told')).toMatchObject({ agent_id: agent.id, trigger: expect.stringContaining('Développeur Nantes') });
    decision = { ...decision, action: 'noop', proposed_actions: [] };
  });

  it('5. an action waits for a yes, and runs once after a restart', async () => {
    tg.message(42, 'envoie ma lettre');
    const card = await until(() => tg.sent().find((c) => /lettre/.test(c.text) && c.reply_markup?.inline_keyboard.flat().some((b) => /Autoriser/.test(b.text))), 'card');
    const { callback_data } = card.reply_markup.inline_keyboard.flat().find((b) => /Autoriser/.test(b.text));
    expect(posts).toEqual([]);
    await srv.close();
    srv.db.db.close();
    await boot(srv.dataDir);
    expect(posts).toEqual([]);
    tg.press(42, callback_data);
    await until(() => tg.texts().includes('C’est envoyé.'), 'done');
    tg.press(42, callback_data);
    await new Promise((r) => setTimeout(r, 150));
    expect(posts).toEqual(['/lettre']);
  });

  it('6. USER.md edited by hand changes the next answer, and is not written over', async () => {
    const file = path.join(root, 'USER.md');
    const mine = '# Profil\n\nJe suis apiculteur à Nantes.\n';
    fs.writeFileSync(file, mine);
    expect(systemOf(await say(agent, 'que sais-tu de moi ?'))).toContain('apiculteur');
    expect(fs.readFileSync(file, 'utf-8')).toBe(mine);
  });

  it('7 and 12. a memory is written after a yes only, can be corrected and forgotten, and belongs to one agent', async () => {
    const { memory } = srv.proactive;
    const file = path.join(root, 'agents', agent.id, 'MEMORY.md');
    const read = () => fs.readFileSync(file, 'utf-8');
    const m = memory.remember({ content: 'Préfère le télétravail', kind: 'preference', agent_id: agent.id }, { proposed: true });
    expect(read()).not.toContain('télétravail');
    expect(systemOf(await say(agent, 'encore'))).not.toContain('télétravail');
    await api('POST', `/api/proactive/memory/memories/${m.id}/accept`, {});
    await until(() => read().includes('Préfère le télétravail'), 'written');
    expect(systemOf(await say(agent, 'et là ?'))).toContain('Préfère le télétravail');
    // The other agent shares the profile, not this.
    const other = systemOf(await say(second, 'bonjour'));
    expect(other).toContain('apiculteur');
    expect(other).not.toContain('télétravail');
    await api('POST', '/api/proactive/memory/memories', { supersedes_id: m.id, content: 'Préfère deux jours de télétravail' });
    await until(() => read().includes('deux jours de télétravail'), 'corrected');
    expect(read()).not.toContain('Préfère le télétravail');
    const now = memory.memories().find((x) => x.content.includes('deux jours'));
    await rawRequest(srv.base, { method: 'DELETE', path: `/api/proactive/memory/memories/${now.id}`, headers: { 'x-openlab-app': srv.appSecret } });
    await until(() => !read().includes('télétravail'), 'forgotten');
    expect(systemOf(await say(agent, 'tu te souviens ?'))).not.toContain('télétravail');
  });

  it('8. a group that is not allowed learns nothing', async () => {
    const n = model.seen.length;
    tg.inGroup(42, 'que sais-tu de moi ?');
    const out = await until(() => tg.sent().find((c) => c.chat_id === -100), 'refusal');
    expect(out.text).toMatch(/pas encore autorisé/);
    tg.inGroup(7, 'et moi ?');
    await new Promise((r) => setTimeout(r, 100));
    expect(tg.sent().filter((c) => c.chat_id === -100)).toHaveLength(1);
    expect(model.seen).toHaveLength(n);
  });

  it('9. the general pause stops the checks, the tasks and what is not critical', async () => {
    await api('POST', '/api/proactive/pause', { paused: true });
    const n = { seen: model.seen.length, shown: shown.length };
    feed = [item('Offre pendant la pause'), ...feed];
    expect(srv.proactive.heartbeat.tick(clock + 24 * HOUR)).toBe('off');
    await srv.proactive.events.tick(clock + 24 * HOUR);
    const { tasks } = await api('GET', '/api/bootstrap');
    await api('POST', `/api/tasks/${tasks.find((t) => t.agent_id === agent.id).id}/run`, {});
    await new Promise((r) => setTimeout(r, 150));
    expect({ seen: model.seen.length, shown: shown.length }).toEqual(n);
    await api('POST', '/api/proactive/pause', { paused: false });
  });

  it('11. local-only mode closes the channels and the online models', async () => {
    const { settings } = await api('GET', '/api/bootstrap');
    await api('POST', '/api/settings/privacy', { value: { ...settings.privacy, localOnlyMode: true } });
    await api('POST', '/api/providers', { id: 'online', name: 'En ligne', type: 'openai-compat', base_url: 'https://example.invalid/v1', api_key: 'k', enabled: true });
    expect(srv.proactive.gateway.adapters.get('telegram').ready()).toBe(false);
    const n = tg.texts().length;
    const res = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: { 'x-openlab-app': srv.appSecret, 'content-type': 'application/json' }, body: { conversationId: second.conversation_id, content: 'x', model: 'online:m' } });
    expect(res.body).toMatch(/mode local/i);
    expect(tg.texts()).toHaveLength(n);
  });
});

it('15. old conversations, requests and permissions still work after the update', async () => {
  const dir = tempDir();
  const old = new LocalDB(dir, { migrations: MIGRATIONS.filter((m) => m.version <= 14) });
  old.db.exec(`INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c', 'Avant', '2026-12-01', '2026-12-01');
    INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES ('m', 'c', 'user', 'bonjour', '2026-12-01');
    INSERT INTO goals (id, title, status, created_at, updated_at) VALUES ('g', 'Apprendre le russe', 'active', '2026-12-01', '2026-12-01');
    INSERT INTO approvals (id, tool_name, tool_class, args_json_redacted, args_enc, args_hash, status, requested_at, expires_at) VALUES ('a', 'connector_http_fetch', 'write', '{}', '', 'h', 'denied', '2026-12-10', '2026-12-11');
    INSERT INTO tool_grants (id, tool_name, scope_type, expires_at, created_at) VALUES ('p', 'connector_fs_read', 'global', '2099-01-01', '2026-12-01')`);
  old.close();

  const { startServer } = await import('../../server/index.mjs');
  const next = await startServer({ port: 0, dataDir: dir, appSecret: 's'.repeat(40), onNotification: () => {} });
  await next.ready;
  const get = async (p) => (await rawRequest(`http://127.0.0.1:${next.port}`, { path: p, headers: { 'x-openlab-app': 's'.repeat(40) } })).json;
  expect((await get('/api/conversations/c')).conversation.messages[0].content).toBe('bonjour');
  expect((await get('/api/conversations')).conversations.map((c) => c.title)).toEqual(['Avant']);
  const boot = await get('/api/bootstrap');
  expect(boot.agents).toEqual([]); // none was made for the user
  expect(boot.settings.proactivity.heartbeat.enabled).toBe(false);
  expect((await get('/api/proactive/channels')).channels.every((c) => !c.enabled)).toBe(true);
  expect(next.db.db.prepare("SELECT revoked_at FROM tool_grants WHERE id = 'p'").get().revoked_at).toBe(null);
  expect(next.db.db.prepare("SELECT status FROM approvals WHERE id = 'a'").get().status).toBe('denied');
  const ws = await get('/api/proactive/workspace');
  expect(fs.readFileSync(path.join(ws.path, 'GOALS.md'), 'utf-8')).toContain('Apprendre le russe');
  const backups = fs.readdirSync(path.join(dir, 'backups'));
  expect(backups.some((f) => f.includes('pre-v'))).toBe(true);
  expect(backups.some((f) => f.includes('pre-markdown'))).toBe(true);
  await next.close();
  next.db.db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
