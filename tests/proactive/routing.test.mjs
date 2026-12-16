// Phase 8: which model, with what money, and helpers kept on a short lead.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { LocalDB } from '../../server/db.mjs';
import { prune } from '../../server/proactive/health.mjs';
import { ModelRouter } from '../../server/proactive/routing.mjs';
import { appHeaders, rawRequest, tempDir } from '../security/helpers.mjs';
import { fakeModel, startWithModel, toolCall, toolsOf, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

function setup({ routing = {}, proactivity = {}, defaultModel = 'cloudy:big', up = {} } = {}) {
  const db = new LocalDB(tempDir());
  open.push(() => db.close());
  db.upsertProvider({ id: 'home', name: 'Home', type: 'openai-compat', base_url: 'http://127.0.0.1:1', enabled: true, config: { kind: 'local' } });
  db.upsertProvider({ id: 'cloudy', name: 'Cloudy', type: 'openai-compat', base_url: 'https://cloudy.test/v1', api_key: 'k-123456', enabled: true, config: { kind: 'cloud' } });
  db.setSetting('proactivity', { routing: { localModel: 'home:small', cloudModel: 'cloudy:big', ...routing }, ...proactivity });
  const state = { home: true, ...up };
  const router = new ModelRouter({ db, context: { modelFor: () => defaultModel }, fetchImpl: async () => ({ status: state.home ? 200 : 500 }) });
  const run = (extra = {}) => ({ id: Math.random().toString(), kind: 'scheduled_task', source_id: 's', project_id: null, ...extra, input: { ...(extra.input || {}) } });
  const pick = async (extra) => (await router.choose(run(extra))).model;
  const spend = (usd, model = 'cloudy:big') =>
    db.db.prepare("INSERT INTO agent_runs (id, kind, source_id, status, model, cost_usd, started_at, created_at, updated_at) VALUES (?, 'scheduled_task', 's', 'succeeded', ?, ?, ?, ?, 'x')").run(Math.random().toString(), model, usd, new Date().toISOString(), new Date().toISOString());
  return { db, router, run, pick, spend, state };
}

describe('choice of the model', () => {
  it('follows the rule, and the model of the task comes first', async () => {
    expect(await setup({ routing: { mode: 'manual' } }).pick()).toBe('cloudy:big');
    expect(await setup({ routing: { mode: 'local' } }).pick()).toBe('home:small');
    expect(await setup({ routing: { mode: 'cloud' }, defaultModel: 'home:small' }).pick()).toBe('cloudy:big');
    const h = setup({ routing: { mode: 'hybrid' } });
    expect(await h.pick({ kind: 'heartbeat' })).toBe('home:small');
    expect(await h.pick({ project_id: 'p' })).toBe('home:small');
    expect(await h.pick()).toBe('cloudy:big');
    expect(await h.pick({ project_id: 'p', input: { model: 'cloudy:big' } })).toBe('cloudy:big');
    expect((await h.router.choose(h.run({ kind: 'heartbeat' }))).reason).toContain('local');
  });

  it('falls back only when asked to, and never moves project data online', async () => {
    const off = setup({ routing: { mode: 'local' }, up: { home: false } });
    expect(await off.pick()).toBe('home:small'); // tries it: it may come back
    const strict = setup({ routing: { mode: 'local', fallback: true }, up: { home: false } });
    expect(await strict.pick()).toBe('home:small');
    const h = setup({ routing: { mode: 'hybrid', fallback: true }, up: { home: false } });
    expect(await h.pick({ project_id: 'p' })).toBe('home:small');
    expect(await h.pick({ kind: 'heartbeat' })).toBe('cloudy:big');
    h.state.home = true;
    const c = setup({ routing: { mode: 'cloud', fallback: true } });
    c.router.markDown('cloudy:big', 'HTTP 503');
    const got = await c.router.choose(c.run());
    expect(got).toEqual({ model: 'home:small', reason: 'secours : HTTP 503' });
    expect(c.router.down()).toEqual([{ provider: 'cloudy', why: 'HTTP 503' }]);
  });

  it('a wrong setting is an error, not a wait', async () => {
    const s = setup({ routing: { mode: 'cloud', cloudModel: 'gone:x' } });
    await expect(s.pick()).rejects.toThrow(/fournisseur inconnu/);
    s.db.setSetting('privacy', { localOnlyMode: true });
    await expect(setup({ defaultModel: 'nothere:x' }).pick()).rejects.toThrow();
  });

  it('a run already half done keeps its model', async () => {
    const h = setup({ routing: { mode: 'local' } });
    expect(await h.pick({ resumable: true, model: 'cloudy:big', route_reason: 'r' })).toBe('cloudy:big');
  });
});

describe('budget', () => {
  it('runs starting together cannot spend the same money', () => {
    const { router, run, spend } = setup({ proactivity: { dailyCapUsd: 1 } });
    spend(0.4);
    const first = router.reserve(run(), 'cloudy:big');
    expect(first.estimate).toBe(0.4);
    expect(() => router.reserve(run(), 'cloudy:big')).toThrow(/budget du jour/);
    expect(router.reserve(run(), 'home:small').estimate).toBe(0);
    first.release();
    expect(router.reservedUsd()).toBe(0);
    expect(router.reserve(run({ input: { maxCostUsd: 0.6 } }), 'cloudy:big')).toMatchObject({ estimate: 0.6, maxCostUsd: 0.6 });
  });

  it('also counts the monthly budget, and turns to the local model in hybrid mode', async () => {
    const { db, router, run, pick, spend } = setup({ routing: { mode: 'hybrid' } });
    spend(0.3);
    db.setSetting('budget', { monthlyCapUsd: 0.1, blockPaidOverCap: true });
    expect(() => router.reserve(run(), 'cloudy:big')).toThrow(/mensuel/);
    expect(await pick()).toBe('home:small');
    db.setSetting('budget', { monthlyCapUsd: 0.1, blockPaidOverCap: false });
    expect(await pick()).toBe('cloudy:big');
  });
});

describe('helpers', () => {
  const start = async (reply, delegation = { enabled: true }) => {
    const model = await fakeModel(reply);
    const srv = await startWithModel(model, { onNotification: () => {}, proactiveOptions: { queue: { tickMs: 20 } } });
    open.push(
      () => srv.stop(),
      () => model.close()
    );
    srv.db.setSetting('proactivity', { delegation });
    const { tasks } = await srv.api('POST', '/api/tasks', { name: 'T', prompt: 'main task', cron_expr: '0 9 * * *', max_attempts: 1 });
    const last = async () => (await srv.api('GET', `/api/tasks/${tasks[0].id}/runs`)).runs[0];
    const run = async () => {
      await srv.api('POST', `/api/tasks/${tasks[0].id}/run`);
      return until(async () => ['succeeded', 'failed', 'cancelled'].includes((await last()).status) && last(), 'run');
    };
    return { srv, model, run, last, task: tasks[0], children: () => srv.proactive.queue.list({ kind: 'delegated' }) };
  };
  const isHelper = (r) => r.messages.at(-1).content === 'read this' || r.messages.some((m) => m.role === 'user' && m.content === 'read this');

  it('read and report, without writing, asking or delegating further', async () => {
    const h = await start((r, n) => {
      if (isHelper(r)) return r.messages.at(-1).role === 'tool' ? 'helper result' : toolCall('connector_http_fetch', { url: 'https://example.invalid/x' });
      return n === 1 ? toolCall('delegate_task', { task: 'read this' }) : 'final';
    });
    const run = await h.run();
    expect(run.output_text).toBe('final');
    const helper = h.model.seen.filter(isHelper);
    expect(toolsOf(h.model.seen[0])).toContain('delegate_task');
    for (const t of ['delegate_task', 'connector_shell_exec', 'memory_propose', 'tracked_item_create']) expect(toolsOf(helper[0])).not.toContain(t);
    expect(JSON.stringify(helper[1].messages)).toContain('ne peut pas demander'); // outside address: refused, not asked
    const back = JSON.parse(h.model.seen.at(-1).messages.at(-1).content.replace(/<\/?donnees_outil[^>]*>/g, ''));
    expect(back).toEqual({ status: 'done', result: 'helper result', tools_used: ['connector_http_fetch'] });
    expect(h.children()).toMatchObject([{ parent_run_id: run.id, status: 'succeeded', output_text: 'helper result' }]);
    expect(await h.srv.api('GET', '/api/tools/approvals')).toMatchObject({ approvals: [] });
  });

  it('are limited in number and in time', async () => {
    const h = await start((r, n) => (isHelper(r) ? (n === 2 ? undefined : 'ok') : n < 8 ? toolCall('delegate_task', { task: 'read this' }) : 'final'), { enabled: true, maxPerRun: 2, timeoutMs: 1000 });
    const run = await h.run();
    expect(run.status).toBe('succeeded');
    expect(h.children().map((c) => c.status).sort()).toEqual(['failed', 'succeeded']);
    expect(JSON.stringify(h.model.seen.at(-1).messages)).toContain('Limite de 2 délégations');
  });

  it('stop with the run that started them, and do not exist unless turned on', async () => {
    const h = await start((r) => (isHelper(r) ? undefined : toolCall('delegate_task', { task: 'read this' })));
    await h.srv.api('POST', `/api/tasks/${h.task.id}/run`);
    await until(() => h.children().length, 'helper');
    await h.srv.api('POST', `/api/proactive/runs/${(await h.last()).id}/cancel`);
    await until(async () => (await h.last()).status === 'cancelled', 'cancelled');
    expect(h.children()[0].status).toBe('cancelled');

    const off = await start(() => 'ok', { enabled: false });
    await off.run();
    expect(toolsOf(off.model.seen[0])).not.toContain('delegate_task');
  });
});

describe('health and history', () => {
  it('reports the state of the agent without any secret', async () => {
    const model = await fakeModel(() => ({ status: 503 }));
    const srv = await startWithModel(model, { onNotification: () => {}, proactiveOptions: { queue: { tickMs: 20, backoff: () => 10 } } });
    open.push(
      () => srv.stop(),
      () => model.close()
    );
    srv.db.setSecret('github.token', 'ghp_abcdefghijklmnopqrstuvwxyz');
    const { tasks } = await srv.api('POST', '/api/tasks', { name: 'T', prompt: 'p', cron_expr: '0 9 * * *', max_attempts: 2 });
    await srv.api('POST', `/api/tasks/${tasks[0].id}/run`);
    await until(async () => (await srv.api('GET', `/api/tasks/${tasks[0].id}/runs`)).runs[0].status === 'failed', 'failure');
    expect(model.seen).toHaveLength(2);
    const res = await rawRequest(srv.base, { path: '/api/proactive/health', headers: appHeaders });
    expect(res.json).toMatchObject({ paused: false, runs: { running: 0 }, failed: [{ title: 'T' }], next: [{ title: 'T' }], providers: [{ provider: 'fake' }], cost: { today: 0 } });
    expect(res.body).not.toContain('ghp_');
  });

  it('forgets old finished records, and keeps what is still open', () => {
    const { db } = setup();
    const old = '2020-01-01T00:00:00.000Z';
    const add = (id, status, at) => db.db.prepare("INSERT INTO agent_runs (id, kind, status, finished_at, created_at, updated_at) VALUES (?, 'manual', ?, ?, 'x', 'x')").run(id, status, at);
    add('old', 'succeeded', old);
    add('waiting', 'waiting_approval', null);
    add('recent', 'failed', new Date().toISOString());
    prune(db);
    expect(db.db.prepare('SELECT id FROM agent_runs ORDER BY id').all().map((r) => r.id)).toEqual(['recent', 'waiting']);
  });

  it('a backup holds the new tables, without any secret in clear', async () => {
    const { db } = setup();
    const { createBackup } = await import('../../server/storage/backups.mjs');
    db.setSecret('telegram.token', 'very-secret-token-value');
    const file = createBackup(db.db, db.dataDir, 'manual');
    const raw = fs.readFileSync(file);
    expect(raw.includes('very-secret-token-value')).toBe(false);
    const { DatabaseSync } = await import('node:sqlite');
    const copy = new DatabaseSync(path.resolve(file), { readOnly: true });
    const names = copy.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
    copy.close();
    for (const t of ['agent_runs', 'agent_run_steps', 'approvals', 'tool_grants', 'notifications', 'goals', 'tracked_items', 'memories', 'event_sources', 'events', 'secrets']) expect(names).toContain(t);
  });
});
