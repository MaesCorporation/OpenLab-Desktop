// Scheduled tasks on croner (time zones, named days/months, @daily…), with
// run history, optional catch-up of runs missed while OpenLab was closed, and
// a small French natural-language parser for common schedules.
import crypto from 'node:crypto';
import { Cron } from 'croner';

const DAYS = { dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6 };

export function systemTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function hm(text) {
  const m = text.match(/(\d{1,2})\s*(?:h|:)\s*(\d{2})?/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  return h < 24 && min < 60 ? { h, min } : null;
}

/**
 * French schedule → cron. Returns null when the sentence is not understood
 * (the UI then asks for a cron expression).
 * @returns {{cron:string, label:string}|null}
 */
export function parseNaturalSchedule(input) {
  const t = String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return null;
  let m;
  if ((m = t.match(/toutes les (\d{1,2}) minutes?/))) {
    const n = Number(m[1]);
    return n >= 1 && n <= 59 ? { cron: `*/${n} * * * *`, label: `toutes les ${n} minutes` } : null;
  }
  if (/toutes les heures|chaque heure/.test(t)) return { cron: '0 * * * *', label: 'toutes les heures' };
  if ((m = t.match(/toutes les (\d{1,2}) heures/))) {
    const n = Number(m[1]);
    return n >= 1 && n <= 23 ? { cron: `0 */${n} * * *`, label: `toutes les ${n} heures` } : null;
  }
  const time = hm(t) || (/matin/.test(t) ? { h: 8, min: 0 } : /midi/.test(t) ? { h: 12, min: 0 } : /soir/.test(t) ? { h: 19, min: 0 } : null);
  const at = time ? `${time.min} ${time.h}` : '0 9';
  const atLabel = time ? `à ${time.h} h ${String(time.min).padStart(2, '0')}` : 'à 9 h 00';
  if (/en semaine|jours ouvres|du lundi au vendredi/.test(t)) return { cron: `${at} * * 1-5`, label: `du lundi au vendredi ${atLabel}` };
  if (/week-?end/.test(t)) return { cron: `${at} * * 0,6`, label: `le week-end ${atLabel}` };
  const dayNames = Object.keys(DAYS).filter((d) => t.includes(d));
  if (dayNames.length) {
    const nums = dayNames.map((d) => DAYS[d]).sort((a, b) => a - b);
    return { cron: `${at} * * ${nums.join(',')}`, label: `chaque ${dayNames.join(', ')} ${atLabel}` };
  }
  if ((m = t.match(/(?:le )?(\d{1,2})(?:er|e)? (?:de )?chaque mois|tous les mois le (\d{1,2})/))) {
    const d = Number(m[1] || m[2]);
    return d >= 1 && d <= 31 ? { cron: `${at} ${d} * *`, label: `le ${d} de chaque mois ${atLabel}` } : null;
  }
  if (/chaque mois|tous les mois|mensuel/.test(t)) return { cron: `${at} 1 * *`, label: `le 1er de chaque mois ${atLabel}` };
  if (/tous les jours|chaque jour|quotidien|chaque (?:matin|soir)|tous les (?:matins|soirs)/.test(t)) return { cron: `${at} * * *`, label: `tous les jours ${atLabel}` };
  return null;
}

/** Validate a cron expression and list its next runs. */
export function previewSchedule(expr, timezone = systemTimezone(), count = 5) {
  try {
    const job = new Cron(expr, { timezone, paused: true });
    const next = job.nextRuns(count).map((d) => d.toISOString());
    job.stop();
    return { ok: true, nextRuns: next };
  } catch (err) {
    return { ok: false, error: `Expression invalide : ${err.message}` };
  }
}

export class CronScheduler {
  /**
   * @param {object} db
   * @param {(task:object) => Promise<{text:string, conversationId:string, costUsd:number|null}>} onExecuteTask
   * @param {{ onRunFinished?: (task:object, run:object) => void }} [opts]
   */
  constructor(db, onExecuteTask, opts = {}) {
    this.db = db;
    this.onExecuteTask = onExecuteTask;
    this.onRunFinished = opts.onRunFinished || (() => {});
    this.jobs = new Map();
    this.running = new Set();
  }

  start() {
    for (const t of this.listTasks()) this._schedule(t);
    this.catchUp().catch(() => {});
  }

  stop() {
    for (const j of this.jobs.values()) j.stop();
    this.jobs.clear();
  }

  _schedule(task) {
    this.jobs.get(task.id)?.stop();
    this.jobs.delete(task.id);
    if (!task.enabled) return;
    try {
      const job = new Cron(task.cron_expr, { timezone: task.timezone || systemTimezone(), protect: true }, () => {
        this.runTaskNow(task.id, 'schedule').catch(() => {});
      });
      this.jobs.set(task.id, job);
      this.db.db.prepare('UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?').run(job.nextRun()?.toISOString() || null, task.id);
    } catch {
      this.db.db.prepare("UPDATE scheduled_tasks SET last_status = 'error', last_output = 'Expression cron invalide' WHERE id = ?").run(task.id);
    }
  }

  /** Runs, once, tasks with catch-up enabled whose scheduled time passed while the app was closed. */
  async catchUp(now = new Date()) {
    for (const t of this.listTasks()) {
      if (!t.enabled || !t.catch_up) continue;
      const since = t.last_run_at ? new Date(t.last_run_at) : new Date(t.created_at);
      try {
        const job = new Cron(t.cron_expr, { timezone: t.timezone || systemTimezone(), paused: true });
        const due = job.nextRun(since);
        job.stop();
        if (due && due < now) await this.runTaskNow(t.id, 'catch-up');
      } catch {
        // invalid cron: reported by _schedule
      }
    }
  }

  listTasks() {
    return this.db.db
      .prepare('SELECT * FROM scheduled_tasks ORDER BY created_at DESC')
      .all()
      .map((t) => ({ ...t, enabled: Boolean(t.enabled), catch_up: Boolean(t.catch_up) }));
  }

  listRuns(taskId, limit = 30) {
    return this.db.db.prepare('SELECT * FROM task_runs WHERE task_id = ? ORDER BY started_at DESC LIMIT ?').all(taskId, limit);
  }

  saveTask(task) {
    const tz = task.timezone || systemTimezone();
    const check = previewSchedule(task.cron_expr || '0 9 * * *', tz, 1);
    if (!check.ok) throw Object.assign(new Error(check.error), { status: 400 });
    const now = new Date().toISOString();
    const id = task.id || crypto.randomUUID();
    const existing = this.db.db.prepare('SELECT * FROM scheduled_tasks WHERE id = ?').get(id);
    this.db.db
      .prepare(
        `INSERT OR REPLACE INTO scheduled_tasks (id, name, prompt, cron_expr, project_id, model, enabled, last_run_at, next_run_at, last_status, last_output, created_at, timezone, catch_up)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        task.name,
        task.prompt,
        task.cron_expr || '0 9 * * *',
        task.project_id || null,
        task.model || '',
        task.enabled !== false ? 1 : 0,
        existing?.last_run_at || null,
        null,
        existing?.last_status || 'idle',
        existing?.last_output || '',
        existing?.created_at || now,
        tz,
        task.catch_up ? 1 : 0
      );
    const saved = this.listTasks().find((t) => t.id === id);
    this._schedule(saved);
    return this.listTasks().find((t) => t.id === id);
  }

  deleteTask(id) {
    this.jobs.get(id)?.stop();
    this.jobs.delete(id);
    this.db.db.prepare('DELETE FROM scheduled_tasks WHERE id = ?').run(id);
  }

  async runTaskNow(id, trigger = 'manual') {
    const task = this.listTasks().find((t) => t.id === id);
    if (!task) throw Object.assign(new Error('Tâche introuvable'), { status: 404 });
    if (this.running.has(id)) return { ok: false, error: 'Cette tâche est déjà en cours.' };
    this.running.add(id);
    const runId = crypto.randomUUID();
    const started = new Date().toISOString();
    this.db.db.prepare("UPDATE scheduled_tasks SET last_status = 'running', last_run_at = ? WHERE id = ?").run(started, id);
    this.db.db
      .prepare("INSERT INTO task_runs (id, task_id, trigger, status, started_at) VALUES (?, ?, ?, 'running', ?)")
      .run(runId, id, trigger, started);
    let run;
    try {
      const out = await this.onExecuteTask(task);
      const text = String(out?.text ?? out ?? '');
      this.db.db
        .prepare("UPDATE task_runs SET status = 'success', finished_at = ?, output = ?, conversation_id = ?, cost_usd = ? WHERE id = ?")
        .run(new Date().toISOString(), text.slice(0, 20000), out?.conversationId || '', out?.costUsd ?? null, runId);
      this.db.db.prepare("UPDATE scheduled_tasks SET last_status = 'success', last_output = ? WHERE id = ?").run(text.slice(0, 10000), id);
      run = { ok: true, output: text };
    } catch (err) {
      const msg = err?.message || String(err);
      this.db.db.prepare("UPDATE task_runs SET status = 'error', finished_at = ?, output = ? WHERE id = ?").run(new Date().toISOString(), msg, runId);
      this.db.db.prepare("UPDATE scheduled_tasks SET last_status = 'error', last_output = ? WHERE id = ?").run(msg, id);
      run = { ok: false, error: msg };
    } finally {
      this.running.delete(id);
      const job = this.jobs.get(id);
      if (job) this.db.db.prepare('UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?').run(job.nextRun()?.toISOString() || null, id);
    }
    this.onRunFinished(task, { id: runId, trigger, ...run });
    return run;
  }
}
