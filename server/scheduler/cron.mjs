// Scheduled tasks on croner (time zones, named days/months, @daily…), with
// run history, optional catch-up of runs missed while OpenLab was closed, and
// a small French/English natural-language parser for common schedules.
import crypto from 'node:crypto';
import { Cron } from 'croner';
import { getServerLang, tr } from '../i18n.mjs';
import { proactivity } from '../proactive/policy.mjs';

const DAYS = { dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6 };

export function systemTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const EN_DAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const DAY_NAMES = {
  fr: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

function hm(text) {
  // English clock: 9am, 8:30 pm, 12pm.
  let m = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (m) {
    let h = Number(m[1]) % 12;
    if (m[3] === 'pm') h += 12;
    const min = Number(m[2] || 0);
    return Number(m[1]) <= 12 && min < 60 ? { h, min } : null;
  }
  m = text.match(/(\d{1,2})\s*(?:h|:)\s*(\d{2})?/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  return h < 24 && min < 60 ? { h, min } : null;
}

/**
 * Schedule sentence (French or English) → cron. Returns null when the sentence is not
 * understood (the UI then asks for a cron expression). The label follows the app language.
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
  if ((m = t.match(/toutes les (\d{1,2}) minutes?|every (\d{1,2}) minutes?/))) {
    const n = Number(m[1] || m[2]);
    return n >= 1 && n <= 59 ? { cron: `*/${n} * * * *`, label: tr(`toutes les ${n} minutes`, `every ${n} minutes`) } : null;
  }
  if (/toutes les heures|chaque heure|every hour|hourly/.test(t)) return { cron: '0 * * * *', label: tr('toutes les heures', 'every hour') };
  if ((m = t.match(/toutes les (\d{1,2}) heures|every (\d{1,2}) hours/))) {
    const n = Number(m[1] || m[2]);
    return n >= 1 && n <= 23 ? { cron: `0 */${n} * * *`, label: tr(`toutes les ${n} heures`, `every ${n} hours`) } : null;
  }
  const time =
    hm(t) || (/matin|morning/.test(t) ? { h: 8, min: 0 } : /midi|noon/.test(t) ? { h: 12, min: 0 } : /soir|evening/.test(t) ? { h: 19, min: 0 } : null);
  const at = time ? `${time.min} ${time.h}` : '0 9';
  const h = time ? time.h : 9;
  const min = String(time ? time.min : 0).padStart(2, '0');
  const atLabel = tr(`à ${h} h ${min}`, `at ${h}:${min}`);
  if (/en semaine|jours ouvres|du lundi au vendredi|weekdays?|monday to friday|monday through friday/.test(t))
    return { cron: `${at} * * 1-5`, label: tr(`du lundi au vendredi ${atLabel}`, `Monday to Friday ${atLabel}`) };
  if (/week-?end/.test(t)) return { cron: `${at} * * 0,6`, label: tr(`le week-end ${atLabel}`, `on weekends ${atLabel}`) };
  const nums = [
    ...new Set([
      ...Object.keys(DAYS)
        .filter((d) => t.includes(d))
        .map((d) => DAYS[d]),
      ...Object.keys(EN_DAYS)
        .filter((d) => t.includes(d))
        .map((d) => EN_DAYS[d]),
    ]),
  ].sort((a, b) => a - b);
  if (nums.length) {
    const names = nums.map((n) => DAY_NAMES[getServerLang()][n]).join(', ');
    return { cron: `${at} * * ${nums.join(',')}`, label: tr(`chaque ${names} ${atLabel}`, `every ${names} ${atLabel}`) };
  }
  if (
    (m = t.match(
      /(?:le )?(\d{1,2})(?:er|e)? (?:de )?chaque mois|tous les mois le (\d{1,2})|(?:on )?the (\d{1,2})(?:st|nd|rd|th)? of (?:every|each) month|(?:every|each) month on the (\d{1,2})/
    ))
  ) {
    const d = Number(m[1] || m[2] || m[3] || m[4]);
    return d >= 1 && d <= 31 ? { cron: `${at} ${d} * *`, label: tr(`le ${d} de chaque mois ${atLabel}`, `on day ${d} of every month ${atLabel}`) } : null;
  }
  if (/chaque mois|tous les mois|mensuel|every month|each month|monthly/.test(t))
    return { cron: `${at} 1 * *`, label: tr(`le 1er de chaque mois ${atLabel}`, `on the 1st of every month ${atLabel}`) };
  if (/tous les jours|chaque jour|quotidien|chaque (?:matin|soir)|tous les (?:matins|soirs)|every ?day|each day|daily|every (?:morning|evening)/.test(t))
    return { cron: `${at} * * *`, label: tr(`tous les jours ${atLabel}`, `every day ${atLabel}`) };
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
    return { ok: false, error: tr(`Expression invalide : ${err.message}`, `Invalid expression: ${err.message}`) };
  }
}

export class CronScheduler {
  /**
   * @param {object} db
   * @param {(task:object, ctx:{previous:{at:string,text:string}[]}) => Promise<{text:string, conversationId:string, costUsd:number|null}>} onExecuteTask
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
      .map(({ skill_ids_json, ...t }) => ({ ...t, enabled: Boolean(t.enabled), catch_up: Boolean(t.catch_up), skill_ids: JSON.parse(skill_ids_json || '[]') }));
  }

  listRuns(taskId, limit = 30) {
    return this.db.db.prepare('SELECT * FROM task_runs WHERE task_id = ? ORDER BY started_at DESC LIMIT ?').all(taskId, limit);
  }

  /** Results of the last successful runs, newest first: what the next run can compare with. */
  previousResults(taskId, limit = 3) {
    return this.db.db
      .prepare("SELECT started_at AS at, output AS text FROM task_runs WHERE task_id = ? AND status = 'success' AND output != '' ORDER BY started_at DESC LIMIT ?")
      .all(taskId, limit);
  }

  saveTask(task) {
    const tz = task.timezone || systemTimezone();
    const check = previewSchedule(task.cron_expr || '0 9 * * *', tz, 1);
    if (!check.ok) throw Object.assign(new Error(check.error), { status: 400 });
    const now = new Date().toISOString();
    const id = task.id || crypto.randomUUID();
    const row = {
      name: task.name,
      prompt: task.prompt,
      cron_expr: task.cron_expr || '0 9 * * *',
      project_id: task.project_id || null,
      model: task.model || '',
      enabled: task.enabled !== false ? 1 : 0,
      next_run_at: null,
      timezone: tz,
      catch_up: task.catch_up ? 1 : 0,
      skill_ids_json: JSON.stringify((task.skill_ids || []).filter((s) => typeof s === 'string')),
      execution_mode: ['Auto', 'Demander', 'Plan'].includes(task.execution_mode) ? task.execution_mode : 'Auto',
      updated_at: now,
    };
    // An update, not a replacement: replacing the row would delete the history attached to it.
    const cols = Object.keys(row);
    this.db.db
      .prepare(
        `INSERT INTO scheduled_tasks (id, created_at, ${cols.join(', ')}) VALUES (?, ?, ${cols.map(() => '?').join(', ')})
         ON CONFLICT(id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`
      )
      .run(id, now, ...Object.values(row));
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
    if (!task) throw Object.assign(new Error(tr('Tâche introuvable', 'Task not found')), { status: 404 });
    if (this.running.has(id)) return { ok: false, error: tr('Cette tâche est déjà en cours.', 'This task is already running.') };
    const { paused, tasksPaused } = proactivity(this.db);
    if (paused || (tasksPaused && trigger !== 'manual')) return { ok: false, error: tr('OpenLab est en pause : aucune tâche ne démarre.', 'OpenLab is paused: no task starts.') };
    this.running.add(id);
    const runId = crypto.randomUUID();
    const started = new Date().toISOString();
    this.db.db.prepare("UPDATE scheduled_tasks SET last_status = 'running', last_run_at = ? WHERE id = ?").run(started, id);
    this.db.db
      .prepare("INSERT INTO task_runs (id, task_id, trigger, status, started_at) VALUES (?, ?, ?, 'running', ?)")
      .run(runId, id, trigger, started);
    let run;
    try {
      const out = await this.onExecuteTask(task, { previous: this.previousResults(id) });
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
