// Durable queue of agent runs. A run survives a crash, a restart and the computer's sleep:
// it is owned for a short, renewed time (lease), and its tool loop is saved after every tool.
import crypto from 'node:crypto';
import { redact, redactText } from './policy.mjs';
import { tr } from '../i18n.mjs';

const ACTIVE = ['queued', 'running', 'waiting_approval'];
const LEASE_MS = 45_000;
const RENEW_MS = 10_000;
const LOCKED_RETRY_MS = 60_000;
const STEP_TEXT = 4000;

/** Errors worth another try: the provider or the network, never the request itself. */
export function isTransient(err) {
  if (err?.retry) return true;
  if ([408, 425, 429, 500, 502, 503, 504, 529].includes(err?.providerStatus)) return true;
  const code = err?.cause?.code || err?.code || '';
  return /^(ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH|UND_ERR_\w+)$/.test(code) || /^(fetch failed|terminated)$/.test(err?.message || '');
}

/** 30 s, 2 min, 8 min… up to an hour, spread a little so that runs do not all come back together. */
export const backoffMs = (attempt, random = Math.random) => Math.min(3600_000, 30_000 * 4 ** (attempt - 1)) * (0.8 + 0.4 * random());

/** Why a run was stopped from outside ('timeout', 'shutdown', 'pause', 'cancel'). */
const iso = (ms) => new Date(ms).toISOString();
const stopped = (kind) => Object.assign(new Error(kind), { kind });

export class RunQueue {
  /**
   * @param {object} deps
   * @param {(run:object, ctx:{signal:AbortSignal, state:object|null, checkpoint:(s:object)=>void, step:Function, patch:(p:object)=>void}) => Promise<object>} deps.execute
   *   resolves with `{ text, nothingNew, conversationId, costUsd }`, or `{ suspended, checkpoint }` when a tool waits for an approval
   * @param {(run:object) => Promise<{model:string, reason?:string, slot:string, slots:number, estimate?:number, maxCostUsd?:number, release?:() => void}>} deps.route
   *   model of a run, how many may use it at once, and the money put aside for it until `release`
   * @param {() => boolean} deps.paused
   * @param {(run:object) => boolean} [deps.held] this one waits: its agent is paused
   * @param {() => string[]} deps.secrets values removed from the steps
   */
  constructor({ db, execute, route, paused = () => false, secrets = () => [], maxParallel = () => 2, held = () => false, limitOf = () => 0, onChange = () => {}, onFinished = () => {}, backoff = backoffMs, leaseMs = LEASE_MS, tickMs = 5000 }) {
    Object.assign(this, { store: db, sql: db.db, execute, route, paused, secrets, maxParallel, held, limitOf, onChange, onFinished, backoff, leaseMs, tickMs });
    this.owner = crypto.randomUUID();
    this.active = new Map(); // run id -> { controller, slot, done }
    this.timer = null;
    this.started = false;
    this.ticking = null;
  }

  // --- Reading ---------------------------------------------------------------------------

  _row(row) {
    if (!row) return null;
    const { input_json, unavailable_json, search_json, state_enc, lease_owner, ...r } = row;
    return { ...r, search: search_json ? JSON.parse(search_json) : null, input: JSON.parse(input_json || '{}'), unavailable: JSON.parse(unavailable_json || '[]'), nothing_new: Boolean(r.nothing_new), resumable: Boolean(state_enc) };
  }

  get(id) {
    return this._row(this.sql.prepare('SELECT * FROM agent_runs WHERE id = ?').get(id));
  }

  list({ sourceId, agentId, status, kind, limit = 50 } = {}) {
    const filters = [sourceId && ['source_id = ?', sourceId], agentId && ['agent_id = ?', agentId], kind && ['kind = ?', kind], status && [`status IN (${status.map(() => '?').join(',')})`, ...status]].filter(Boolean);
    const where = filters.map((f) => f[0]);
    const args = filters.flatMap((f) => f.slice(1));
    return this.sql
      .prepare(`SELECT * FROM agent_runs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .all(...args, limit)
      .map((r) => this._row(r));
  }

  steps(id) {
    return this.sql.prepare('SELECT * FROM agent_run_steps WHERE run_id = ? ORDER BY seq').all(id);
  }

  children(parentId) {
    return this.sql.prepare('SELECT * FROM agent_runs WHERE parent_run_id = ?').all(parentId).map((r) => this._row(r));
  }

  activeFor(sourceId) {
    return this.list({ sourceId, status: ACTIVE, limit: 1 })[0] || null;
  }

  // --- Writing ---------------------------------------------------------------------------

  /** @returns {object|null} the new run, or null when the same `dedupeKey` was already queued */
  enqueue({ kind, sourceId = '', title = '', input = {}, projectId = null, model = '', trigger = 'manual', scheduledFor = null, dedupeKey = null, priority = 0, timeoutMs = 600_000, maxAttempts = 3, parentRunId = null, status = 'queued', agentId = '', conversationId = '' }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const { changes } = this.sql
      .prepare(
        `INSERT OR IGNORE INTO agent_runs (id, kind, source_id, parent_run_id, title, status, priority, trigger, dedupe_key, scheduled_for, max_attempts, timeout_ms, project_id, model, agent_id, conversation_id, input_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, kind, sourceId, parentRunId, title, status, priority, trigger, dedupeKey, scheduledFor, Math.max(1, maxAttempts), Math.max(1000, timeoutMs), projectId, model, agentId || '', conversationId || '', JSON.stringify(input), now, now);
    if (!changes) return null;
    const run = this.get(id);
    this.onChange(run);
    this.kick();
    return run;
  }

  patch(id, fields) {
    const row = { ...fields, updated_at: new Date().toISOString() };
    const cols = Object.keys(row);
    this.sql.prepare(`UPDATE agent_runs SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(row), id);
  }

  /** Journal of what a run did. Nothing in it is in clear: see redact(). */
  step(runId, { type, name = '', input, sideEffect = false }) {
    const id = crypto.randomUUID();
    const known = this.secrets();
    const text = (v) => (v === undefined ? '' : typeof v === 'string' ? redactText(v, known) : JSON.stringify(redact(v, known))).slice(0, STEP_TEXT);
    this.sql
      .prepare(
        `INSERT INTO agent_run_steps (id, run_id, seq, type, name, status, side_effect, input_json_redacted, started_at)
         VALUES (?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM agent_run_steps WHERE run_id = ?), ?, ?, 'running', ?, ?, ?)`
      )
      .run(id, runId, runId, type, name, sideEffect ? 1 : 0, text(input), new Date().toISOString());
    return (status, { output, error } = {}) =>
      this.sql
        .prepare('UPDATE agent_run_steps SET status = ?, output_json_redacted = ?, error_message = ?, finished_at = ? WHERE id = ?')
        .run(status, text(output), text(error), new Date().toISOString(), id);
  }

  // --- Life cycle ------------------------------------------------------------------------

  start() {
    this.started = true;
    this.timer = setInterval(() => this.kick(), this.tickMs);
    this.timer.unref?.();
    this.kick();
  }

  /** Stops taking runs; those in progress are put back, to go on at the next start. */
  async stop() {
    this.started = false;
    clearInterval(this.timer);
    const running = [...this.active.values()];
    for (const a of running) a.controller.abort(stopped('shutdown'));
    await Promise.allSettled(running.map((a) => a.done));
  }

  kick() {
    if (!this.started || this.ticking) return;
    this.ticking = Promise.resolve()
      .then(() => this._tick())
      .catch((err) => console.error('[OpenLab] File :', err.message))
      .finally(() => (this.ticking = null));
  }

  async _tick() {
    this.reconcile();
    if (this.paused()) return;
    const now = new Date().toISOString();
    const waiting = this.sql
      .prepare("SELECT * FROM agent_runs WHERE status = 'queued' AND (next_retry_at IS NULL OR next_retry_at <= ?) ORDER BY priority DESC, created_at, rowid LIMIT 100")
      .all(now);
    for (const row of waiting) {
      if (this.active.size >= this.maxParallel()) return;
      const run = this._row(row);
      if (this.held(run)) continue;
      // Two messages of the same conversation are answered one after the other.
      if (run.conversation_id && [...this.active.keys()].some((id) => this.get(id)?.conversation_id === run.conversation_id)) continue;
      let target;
      try {
        target = await this.route(run);
      } catch (err) {
        this._settleError(run, err, 0);
        continue;
      }
      const same = [...this.active.values()].filter((a) => a.slot === target.slot).length;
      const go = this.started && !this.paused() && same < target.slots && this._launch(run, target);
      if (!go) target.release?.();
    }
  }

  _launch(run, target) {
    const now = new Date();
    const { changes } = this.sql
      .prepare(
        `UPDATE agent_runs SET status = 'running', lease_owner = ?, lease_expires_at = ?, heartbeat_at = ?, started_at = COALESCE(started_at, ?), model = ?, route_reason = ?, cost_estimated = ?, next_retry_at = NULL, error_code = '', error_message = '', updated_at = ?
         WHERE id = ? AND status = 'queued'`
      )
      .run(this.owner, new Date(now.getTime() + this.leaseMs).toISOString(), now.toISOString(), now.toISOString(), target.model, target.reason || '', target.estimate ?? null, now.toISOString(), run.id);
    if (!changes) return false;
    const controller = new AbortController();
    const entry = { controller, slot: target.slot, done: null };
    this.active.set(run.id, entry);
    entry.done = this._work(this.get(run.id), controller, target.maxCostUsd || 0).finally(() => {
      target.release?.();
      this.active.delete(run.id);
      this.kick();
    });
    return true;
  }

  async _work(run, controller, maxCostUsd = 0) {
    this.onChange(run);
    const { signal } = controller;
    // The time its user gave to this agent, when they did.
    run = { ...run, timeout_ms: this.limitOf(run) || run.timeout_ms };
    const timeout = setTimeout(() => controller.abort(stopped('timeout')), run.timeout_ms);
    const renew = setInterval(() => {
      const t = Date.now();
      this.patch(run.id, { heartbeat_at: new Date(t).toISOString(), lease_expires_at: new Date(t + this.leaseMs).toISOString() });
    }, Math.min(RENEW_MS, this.leaseMs / 3));
    const sealed = this.sql.prepare('SELECT state_enc FROM agent_runs WHERE id = ?').get(run.id).state_enc;
    const state = sealed ? JSON.parse(this.store.secretBox.decrypt(sealed) || 'null') : null;
    const seal = (s) => this.store.secretBox.encrypt(JSON.stringify(s));
    const before = run.cost_usd;
    const total = (cost) => (cost === null || cost === undefined ? before : (before || 0) + cost);
    try {
      const out = await this.execute(run, {
        signal,
        state,
        maxCostUsd,
        checkpoint: (s) => this.patch(run.id, { state_enc: seal(s) }),
        step: (s) => this.step(run.id, s),
        patch: (p) => this.patch(run.id, p),
      });
      if (signal.aborted) throw Object.assign(new Error('aborted'), { partial: { costUsd: out.costUsd } });
      const common = { cost_usd: total(out.costUsd), conversation_id: out.conversationId || run.conversation_id };
      if (out.suspended) {
        this.patch(run.id, { ...common, status: 'waiting_approval', state_enc: seal(out.checkpoint), lease_owner: null, lease_expires_at: null });
        // Decided while the run was being put to sleep: nothing would wake it up any more.
        if (out.suspended.decided?.()) this.wake(run.id);
      } else {
        this._finish(run.id, { ...common, status: 'succeeded', output_text: String(out.text ?? '').slice(0, 100_000), nothing_new: out.nothingNew ? 1 : 0, search_json: out.search ? JSON.stringify(out.search) : '' });
      }
    } catch (err) {
      this._settleError({ ...run, cost_usd: total(err.partial?.costUsd) }, err, signal.aborted ? signal.reason.kind : null);
    } finally {
      clearTimeout(timeout);
      clearInterval(renew);
    }
    this.onChange(this.get(run.id));
  }

  /** Tools with an effect that started and never reported back: nobody knows whether they acted. */
  _closeSteps(runId) {
    const open = this.sql.prepare("SELECT MAX(side_effect) AS risky FROM agent_run_steps WHERE run_id = ? AND type = 'tool' AND status = 'running'").get(runId).risky;
    this.sql.prepare("UPDATE agent_run_steps SET status = 'interrupted', finished_at = ? WHERE run_id = ? AND status = 'running'").run(new Date().toISOString(), runId);
    return Boolean(open);
  }

  _settleError(run, err, aborted) {
    const cost = { cost_usd: run.cost_usd };
    const message = redactText(err?.message || String(err), this.secrets()).slice(0, 2000);
    const fail = (code, text = message, status = 'failed') => this._finish(run.id, { ...cost, status, error_code: code, error_message: text });
    if (aborted === 'timeout') {
      this._closeSteps(run.id);
      return fail('timeout', tr(`Arrêtée : plus de ${Math.round(run.timeout_ms / 60_000) || 1} min.`, `Stopped: more than ${Math.round(run.timeout_ms / 60_000) || 1} min.`));
    }
    if (aborted === 'shutdown') return this._interrupt(this.get(run.id), cost);
    if (aborted) {
      this._closeSteps(run.id);
      return fail('cancelled', aborted === 'pause' ? tr('Arrêtée par la pause.', 'Stopped by the pause.') : tr('Annulée.', 'Cancelled.'), 'cancelled');
    }
    if (err?.status === 423) {
      // The account vault is closed: the run waits for the user to unlock OpenLab.
      return this._requeue(run.id, { ...cost, error_code: 'locked', error_message: message, next_retry_at: new Date(Date.now() + LOCKED_RETRY_MS).toISOString() });
    }
    if (isTransient(err) && run.attempt < run.max_attempts) {
      return this._requeue(run.id, { ...cost, attempt: run.attempt + 1, error_code: 'transient', error_message: message, next_retry_at: new Date(Date.now() + this.backoff(run.attempt)).toISOString() });
    }
    fail(err?.code === 'budget' || err?.status === 402 ? 'budget' : isTransient(err) ? 'provider' : 'error');
  }

  _requeue(id, fields) {
    this._closeSteps(id);
    this.patch(id, { ...fields, status: 'queued', lease_owner: null, lease_expires_at: null });
    this.onChange(this.get(id));
  }

  _finish(id, fields) {
    this.patch(id, { state_enc: '', error_code: '', error_message: '', ...fields, finished_at: new Date().toISOString(), lease_owner: null, lease_expires_at: null, next_retry_at: null });
    this.onFinished(this.get(id));
    this.onChange(this.get(id));
  }

  /** The process running it is gone. Back to the queue, unless that could repeat an action. */
  _interrupt(run, extra = {}) {
    if (this._closeSteps(run.id)) {
      const text = tr(
        'OpenLab s’est arrêté pendant une action. Impossible de savoir si elle a eu lieu : vérifiez avant de relancer.',
        'OpenLab stopped during an action. There is no way to tell whether it happened: check before running again.'
      );
      return this._finish(run.id, { ...extra, status: 'interrupted', error_code: 'interrupted_action', error_message: text });
    }
    if (run.attempt >= run.max_attempts)
      return this._finish(run.id, { ...extra, status: 'interrupted', error_code: 'interrupted', error_message: tr('OpenLab s’est arrêté pendant l’exécution.', 'OpenLab stopped during the run.') });
    this._requeue(run.id, { ...extra, attempt: run.attempt + 1, error_code: 'interrupted', error_message: tr('Reprise après un arrêt d’OpenLab.', 'Going on after OpenLab stopped.') });
  }

  /** Runs whose owner stopped renewing its lease: the process is dead. */
  reconcile(now = new Date()) {
    const dead = this.sql.prepare("SELECT * FROM agent_runs WHERE status = 'running' AND (lease_expires_at IS NULL OR lease_expires_at < ?)").all(now.toISOString());
    let n = 0;
    for (const row of dead) {
      if (this.active.has(row.id)) continue; // ours: the computer was asleep
      this._interrupt(this._row(row));
      n++;
    }
    return n;
  }

  /** A run that waited for an approval goes on. */
  wake(id) {
    const { changes } = this.sql.prepare("UPDATE agent_runs SET status = 'queued', next_retry_at = NULL, updated_at = ? WHERE id = ? AND status = 'waiting_approval'").run(new Date().toISOString(), id);
    if (changes) {
      this.onChange(this.get(id));
      this.kick();
    }
    return Boolean(changes);
  }

  /**
   * A run inside another one: recorded like the others, but never queued (it would wait for a
   * place its parent holds). `fn` resolves with `{ text, costUsd, value }`; `value` is returned.
   */
  async inline(fields, parentSignal, fn) {
    const run = this.enqueue({ ...fields, status: 'running', maxAttempts: 1 });
    const now = Date.now();
    this.patch(run.id, { started_at: iso(now), heartbeat_at: iso(now), lease_owner: this.owner, lease_expires_at: iso(now + run.timeout_ms + this.leaseMs) });
    const signal = AbortSignal.any([AbortSignal.timeout(run.timeout_ms), ...(parentSignal ? [parentSignal] : [])]);
    try {
      const out = await fn({ signal, step: (s) => this.step(run.id, s) });
      if (signal.aborted) throw signal.reason;
      this._finish(run.id, { status: 'succeeded', output_text: String(out.text).slice(0, 100_000), cost_usd: out.costUsd });
      return out.value;
    } catch (err) {
      this._closeSteps(run.id);
      const late = signal.aborted && !parentSignal?.aborted;
      const message = late ? tr('Délai dépassé.', 'Timed out.') : redactText(err?.message || String(err), this.secrets()).slice(0, 2000);
      this._finish(run.id, { status: parentSignal?.aborted ? 'cancelled' : 'failed', error_code: late ? 'timeout' : 'error', error_message: message, cost_usd: err?.partial?.costUsd ?? null });
      if (parentSignal?.aborted) throw err;
      return { status: 'failed', error: message };
    }
  }

  /** Waiting for nothing more than time (account unlocked, network back). */
  retryNow(code) {
    this.sql.prepare("UPDATE agent_runs SET next_retry_at = NULL WHERE status = 'queued' AND error_code = ?").run(code);
    this.kick();
  }

  cancel(id, reason = 'cancel') {
    const active = this.active.get(id);
    if (active) {
      active.controller.abort(stopped(reason));
      return true;
    }
    const run = this.get(id);
    if (!run || !['queued', 'waiting_approval'].includes(run.status)) return false;
    this._settleError(run, new Error('cancelled'), reason);
    return true;
  }

  /** Everything this agent has started, except what the user is asking it in a conversation. */
  stopAgent(agentId, reason = 'pause') {
    for (const r of this.list({ agentId, status: ['running'], limit: 1000 })) if (r.kind !== 'channel_message') this.cancel(r.id, reason);
  }

  stopRunning(reason) {
    for (const a of this.active.values()) a.controller.abort(stopped(reason));
  }

  deleteFor(sourceId) {
    for (const r of this.list({ sourceId, status: ACTIVE, limit: 1000 })) this.cancel(r.id);
    this.sql.prepare("DELETE FROM agent_runs WHERE source_id = ? AND status != 'running'").run(sourceId);
  }

  counts() {
    const out = { queued: 0, running: 0, waiting_approval: 0 };
    for (const r of this.sql.prepare("SELECT status, COUNT(*) AS n FROM agent_runs WHERE status IN ('queued','running','waiting_approval') GROUP BY status").all()) out[r.status] = r.n;
    return out;
  }
}
