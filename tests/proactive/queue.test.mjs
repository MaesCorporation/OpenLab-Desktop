// Phase 2: the durable queue. Crash, timeout, limits, retries, cancellation, sleep.
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { backoffMs, isTransient, RunQueue } from '../../server/proactive/queue.mjs';
import { CronScheduler } from '../../server/scheduler/cron.mjs';
import { tempDir } from '../security/helpers.mjs';
import { fakeModel, startWithModel, toolCall, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const db = (dir = tempDir()) => {
  const d = new LocalDB(dir);
  open.push(() => d.close());
  return d;
};
const queue = (d, execute, extra = {}) => {
  const q = new RunQueue({ db: d, execute, route: async () => ({ model: 'm', slot: 's', slots: 9 }), tickMs: 20, backoff: () => 10, ...extra });
  open.unshift(() => q.stop());
  return q;
};
const ended = (q, id) => until(() => ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(q.get(id).status) && q.get(id), 'end of run');
const transient = () => Object.assign(new Error('busy'), { providerStatus: 503 });

describe('queue', () => {
  it('a run left by a crash is taken back from its last saved state, and never twice', async () => {
    const d = db();
    const states = [];
    const q = queue(d, async (_run, { state }) => (states.push(state), { text: 'ok' }));
    const run = q.enqueue({ kind: 'manual' });
    const dead = new Date(Date.now() - 1000).toISOString();
    d.db.prepare("UPDATE agent_runs SET status = 'running', lease_owner = 'gone', lease_expires_at = ?, state_enc = ? WHERE id = ?").run(dead, d.secretBox.encrypt('{"round":2}'), run.id);
    q.start();
    expect(await ended(q, run.id)).toMatchObject({ status: 'succeeded', attempt: 2 });
    expect(states).toEqual([{ round: 2 }]);
  });

  it('another process still alive keeps its run', () => {
    const d = db();
    const q = queue(d, async () => ({}));
    const run = q.enqueue({ kind: 'manual' });
    d.db.prepare("UPDATE agent_runs SET status = 'running', lease_expires_at = ? WHERE id = ?").run(new Date(Date.now() + 30_000).toISOString(), run.id);
    expect(q.reconcile()).toBe(0);
    expect(q.get(run.id).status).toBe('running');
  });

  it('a crash during an action is never replayed', async () => {
    const d = db();
    let calls = 0;
    const q = queue(d, async () => (calls++, { text: 'ok' }));
    const run = q.enqueue({ kind: 'manual' });
    q.step(run.id, { type: 'tool', name: 'connector_shell_exec', sideEffect: true });
    d.db.prepare("UPDATE agent_runs SET status = 'running', lease_expires_at = '2000' WHERE id = ?").run(run.id);
    q.start();
    expect(await ended(q, run.id)).toMatchObject({ status: 'interrupted', error_code: 'interrupted_action' });
    expect(calls).toBe(0);
  });

  it('retries a transient error, not a refusal, and gives up at the limit', async () => {
    const q = queue(db(), async (run) => {
      if (run.title === 'refused') throw Object.assign(new Error('bad key'), { providerStatus: 401 });
      if (run.title === 'down' || run.attempt === 1) throw transient();
      return { text: 'ok', costUsd: 1 };
    });
    q.start();
    const [a, b, c] = ['once', 'refused', 'down'].map((title) => q.enqueue({ kind: 'manual', title, maxAttempts: 2 }));
    expect(await ended(q, a.id)).toMatchObject({ status: 'succeeded', attempt: 2, error_message: '' });
    expect(await ended(q, b.id)).toMatchObject({ status: 'failed', attempt: 1 });
    expect(await ended(q, c.id)).toMatchObject({ status: 'failed', attempt: 2, error_code: 'provider' });
    expect(isTransient(new TypeError('fetch failed'))).toBe(true);
    expect(isTransient(new Error('Outil inconnu'))).toBe(false);
    expect([1, 2, 9].map((n) => backoffMs(n, () => 0.5))).toEqual([30_000, 120_000, 3600_000]);
  });

  it('respects the total limit and the limit of each provider', async () => {
    let now = 0;
    const most = { a: 0, b: 0, all: 0 };
    const busy = { a: 0, b: 0 };
    const q = queue(
      db(),
      async (run) => {
        const s = run.title;
        busy[s]++;
        most[s] = Math.max(most[s], busy[s]);
        most.all = Math.max(most.all, ++now);
        await new Promise((r) => setTimeout(r, 30));
        busy[s]--;
        now--;
        return {};
      },
      { maxParallel: () => 3, route: async (run) => ({ model: 'm', slot: run.title, slots: run.title === 'a' ? 1 : 2 }) }
    );
    const runs = ['a', 'a', 'a', 'b', 'b', 'b', 'b'].map((title) => q.enqueue({ kind: 'manual', title }));
    q.start();
    for (const r of runs) expect((await ended(q, r.id)).status).toBe('succeeded');
    expect(most).toEqual({ a: 1, b: 2, all: 3 });
  });

  it('starts nothing while paused, even what was already queued', async () => {
    let paused = true;
    const q = queue(db(), async () => ({ text: 'ok' }), { paused: () => paused });
    const run = q.enqueue({ kind: 'manual' });
    q.start();
    await new Promise((r) => setTimeout(r, 100));
    expect(q.get(run.id).status).toBe('queued');
    paused = false;
    expect((await ended(q, run.id)).status).toBe('succeeded');
  });

  it('the same event is queued once', () => {
    const q = queue(db(), async () => ({}));
    expect(q.enqueue({ kind: 'event', dedupeKey: 'x' })).toBeTruthy();
    expect(q.enqueue({ kind: 'event', dedupeKey: 'x' })).toBeNull();
  });

  it('waits for the account to be unlocked without using up its attempts', async () => {
    let locked = true;
    const q = queue(db(), async () => {
      if (locked) throw Object.assign(new Error('locked'), { status: 423 });
      return { text: 'ok' };
    });
    q.start();
    const run = q.enqueue({ kind: 'manual' });
    await until(() => q.get(run.id).error_code === 'locked', 'locked');
    locked = false;
    q.retryNow('locked');
    expect(await ended(q, run.id)).toMatchObject({ status: 'succeeded', attempt: 1 });
  });

  it('a clean stop puts the run back; the next start finishes it', async () => {
    const dir = tempDir();
    const first = new LocalDB(dir);
    const hang = (_run, { signal }) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(signal.reason)));
    const q1 = new RunQueue({ db: first, execute: hang, route: async () => ({ model: 'm', slot: 's', slots: 1 }), tickMs: 20 });
    q1.start();
    const run = q1.enqueue({ kind: 'manual' });
    await until(() => q1.get(run.id).status === 'running', 'start');
    await q1.stop();
    expect(q1.get(run.id).status).toBe('queued');
    first.close();
    const q2 = queue(db(dir), async () => ({ text: 'ok' }));
    q2.start();
    expect((await ended(q2, run.id)).status).toBe('succeeded');
  });
});

describe('scheduled times', () => {
  const setup = (task = {}) => {
    const d = db();
    const q = queue(d, async () => ({ text: 'ok' }));
    const s = new CronScheduler(d, q);
    open.unshift(() => s.stop());
    const t = s.saveTask({ name: 'T', prompt: 'p', cron_expr: '0 * * * *', timezone: 'UTC', ...task });
    const due = (iso) => d.db.prepare('UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?').run(iso, t.id);
    return { d, q, s, t, due };
  };

  it('after a long sleep, one catch-up for the last missed time, however many triggers notice it', () => {
    const { q, s, t, due } = setup({ catch_up: true });
    due('2030-01-01T05:00:00.000Z');
    const wake = new Date('2030-01-01T09:30:00.000Z');
    s.reconcile(wake);
    s.reconcile(wake);
    due('2030-01-01T05:00:00.000Z');
    s.reconcile(wake);
    expect(q.list({ sourceId: t.id }).map((r) => [r.trigger, r.scheduled_for])).toEqual([['catch-up', '2030-01-01T09:00:00.000Z']]);
    expect(s.listTasks()[0].next_run_at).toBe('2030-01-01T10:00:00.000Z');
  });

  it('without catch-up a missed time is skipped, but one that is on time runs', () => {
    const { q, s, t, due } = setup();
    due('2030-01-01T05:00:00.000Z');
    s.reconcile(new Date('2030-01-01T09:30:00.000Z'));
    expect(q.list({ sourceId: t.id })).toEqual([]);
    due('2030-01-01T05:00:00.000Z');
    s.reconcile(new Date('2030-01-01T10:00:00.400Z'));
    expect(q.list({ sourceId: t.id })[0]).toMatchObject({ trigger: 'schedule', scheduled_for: '2030-01-01T10:00:00.000Z' });
  });

  it('the timer itself queues the task', async () => {
    const { q, t } = setup({ cron_expr: '* * * * * *' });
    expect((await until(() => q.list({ sourceId: t.id })[0], 'timer')).trigger).toBe('schedule');
  });

  it('moves the old history into the new table', () => {
    const dir = tempDir();
    const old = new LocalDB(dir);
    old.db.exec(`INSERT INTO scheduled_tasks (id, name, prompt, cron_expr, created_at) VALUES ('t', 'T', 'p', '0 9 * * *', '2026');
      INSERT INTO task_runs (id, task_id, status, started_at, output) VALUES ('a', 't', 'success', '2026-01-01', 'fine'), ('b', 't', 'error', '2026-01-02', 'broken');
      DROP TABLE agent_run_steps; DROP TABLE agent_runs; PRAGMA user_version = 8;`);
    old.close();
    const q = queue(db(dir), async () => ({}));
    expect(q.list({ sourceId: 't' }).map((r) => [r.status, r.output_text, r.error_message])).toEqual([['failed', '', 'broken'], ['succeeded', 'fine', '']]);
  });
});

describe('runs through the API', () => {
  const start = async (reply) => {
    const model = await fakeModel(reply);
    const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20, backoff: () => 10 } } });
    open.push(() => srv.stop(), () => model.close());
    const { tasks } = await srv.api('POST', '/api/tasks', { name: 'T', prompt: 'p', cron_expr: '0 9 * * *' });
    const last = async () => (await srv.api('GET', `/api/tasks/${tasks[0].id}/runs`)).runs[0];
    return { srv, api: srv.api, model, task: tasks[0], last };
  };

  it('a provider that never answers is cut off at the time limit', async () => {
    const { srv, task, last, api } = await start(() => undefined);
    srv.db.db.prepare('UPDATE scheduled_tasks SET timeout_ms = 1000 WHERE id = ?').run(task.id);
    await api('POST', `/api/tasks/${task.id}/run`);
    const run = await until(async () => (await last()).status === 'failed' && last(), 'timeout');
    expect(run).toMatchObject({ error_code: 'timeout', status: 'failed' });
  });

  it('can be cancelled while the model answers, and the pause stops it too', async () => {
    const { task, last, api, model } = await start(() => undefined);
    for (const stop of [async () => api('POST', `/api/proactive/runs/${(await last()).id}/cancel`), async () => api('POST', '/api/proactive/pause', { paused: true })]) {
      const n = model.seen.length;
      await api('POST', `/api/tasks/${task.id}/run`);
      expect((await api('POST', `/api/tasks/${task.id}/run`)).ok).toBe(false); // one at a time
      await until(() => model.seen.length > n, 'request');
      await stop();
      await until(async () => (await last()).status === 'cancelled', 'cancelled');
    }
  });

  it('after a provider error, tools already run are not run again; the journal hides secrets', async () => {
    const { task, last, api, model, srv } = await start((_r, n) => (n === 1 ? toolCall('connector_http_fetch', { url: 'http://127.0.0.1:1/?token=abcdef123456' }) : n === 2 ? { status: 503 } : 'done'));
    await api('POST', `/api/tasks/${task.id}/run`);
    const run = await until(async () => (await last()).status === 'succeeded' && last(), 'success');
    expect(run).toMatchObject({ attempt: 2, output_text: 'done' });
    expect(model.seen).toHaveLength(3);
    const { steps } = await api('GET', `/api/proactive/runs/${run.id}`);
    expect(steps.filter((s) => s.type === 'tool').map((s) => s.name)).toEqual(['connector_http_fetch']);
    expect(JSON.stringify(steps)).not.toContain('abcdef123456');
    const { conversation } = await api('GET', `/api/conversations/${run.conversation_id}`);
    expect(conversation.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(srv.db.db.prepare('SELECT state_enc FROM agent_runs').get().state_enc).toBe('');
  });

  it('an empty answer is tried again, never announced as a result', async () => {
    const { task, last, api, model } = await start((_r, n) => (n === 1 ? '  ' : 'enfin'));
    await api('POST', `/api/tasks/${task.id}/run`);
    expect(await until(async () => (await last()).status === 'succeeded' && last(), 'success')).toMatchObject({ attempt: 2, output_text: 'enfin' });
    expect(model.seen).toHaveLength(2);
  });

  it('deleting a task deletes its history', async () => {
    const { task, last, api, srv } = await start(() => 'ok');
    await api('POST', `/api/tasks/${task.id}/run`);
    await until(async () => (await last()).status === 'succeeded', 'success');
    await api('DELETE', `/api/tasks/${task.id}`);
    expect(srv.proactive.queue.list()).toEqual([]);
  });
});
