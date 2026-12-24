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

/** What the coming days hold, one line per task and per local day: "every 15 minutes" is one line, not 96. */
export function upcoming(tasks, days = 7, now = Date.now()) {
  const until = now + days * 86_400_000;
  const out = [];
  for (const t of tasks) {
    if (!t.enabled) continue;
    const byDay = new Map();
    for (const at of previewSchedule(t.cron_expr, t.timezone || systemTimezone(), 1500).nextRuns || []) {
      if (Date.parse(at) > until) break;
      const day = new Date(at).toDateString();
      const line = byDay.get(day);
      if (line) line.times++;
      else byDay.set(day, { taskId: t.id, name: t.name, agent_id: t.agent_id || '', at, times: 1 });
    }
    out.push(...byDay.values());
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

const clamp = (v, min, max, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(max, Math.max(min, Math.round(Number(v)))) : fallback);

/** A run this late is not "on time" any more: the computer was asleep, or OpenLab closed. */
const ON_TIME_MS = 2 * 60_000;

/**
 * Decides when a task is due. It never runs anything: it adds runs to the durable queue
 * (server/proactive/queue.mjs), one per scheduled time, even if two triggers notice it.
 */
export class CronScheduler {
  /**
   * @param {object} db
   * @param {import('../proactive/queue.mjs').RunQueue} queue
   */
  constructor(db, queue) {
    this.db = db;
    this.queue = queue;
    this.jobs = new Map();
    /** The agent of a task is paused. Set by the assembly. */
    this.held = () => false;
  }

  start() {
    this.reconcile();
    for (const t of this.listTasks()) this._schedule(t);
  }

  stop() {
    for (const j of this.jobs.values()) j.stop();
    this.jobs.clear();
  }

  _cron(task, opts, fn) {
    return new Cron(task.cron_expr, { timezone: task.timezone || systemTimezone(), ...opts }, ...(fn ? [fn] : []));
  }

  _setNext(task, now) {
    let next = null;
    if (task.enabled) {
      const job = this._cron(task, { paused: true });
      next = job.nextRun(now)?.toISOString() || null;
      job.stop();
    }
    this.db.db.prepare('UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?').run(next, task.id);
  }

  _schedule(task) {
    this.jobs.get(task.id)?.stop();
    this.jobs.delete(task.id);
    try {
      this._setNext(task, new Date());
      if (task.enabled) this.jobs.set(task.id, this._cron(task, {}, () => this.reconcile(new Date(), task.id)));
    } catch {
      this.db.db.prepare("UPDATE scheduled_tasks SET last_status = 'error', last_output = 'Expression cron invalide' WHERE id = ?").run(task.id);
    }
  }

  /**
   * Queues what is due: at a scheduled time, at startup, and when the computer wakes up.
   * However many times were missed, at most one run follows, and only if the task catches up.
   */
  reconcile(now = new Date(), onlyId = null) {
    for (const task of this.listTasks()) {
      if (!task.enabled || (onlyId && task.id !== onlyId)) continue;
      // The timer can fire a few milliseconds early.
      const edge = new Date(now.getTime() + 1000);
      try {
        const job = this._cron(task, { paused: true });
        const due = task.next_run_at ? new Date(task.next_run_at) : job.nextRun(new Date(task.last_run_at || task.created_at));
        const last = due && due <= edge ? job.previousRuns(1, edge)[0] || due : null;
        job.stop();
        if (!last) continue;
        this._setNext(task, edge);
        const late = now - last > ON_TIME_MS;
        if (!late || task.catch_up) this.fire(task, late ? 'catch-up' : 'schedule', last);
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
    return this.queue.list({ sourceId: taskId, limit });
  }

  /** Results of the last successful runs, newest first: what the next run can compare with. */
  previousResults(taskId, limit = 3) {
    return this.queue
      .list({ sourceId: taskId, status: ['succeeded'], limit })
      .filter((r) => r.output_text)
      .map((r) => ({ at: r.finished_at, text: r.output_text }));
  }

  saveTask(task) {
    const tz = task.timezone || systemTimezone();
    const check = previewSchedule(task.cron_expr || '0 9 * * *', tz, 1);
    if (!check.ok) throw Object.assign(new Error(check.error), { status: 400 });
    const study_id = typeof task.study_id === 'string' ? task.study_id : '';
    const study_minutes = study_id ? Math.max(0, Math.min(240, Math.round(Number(task.study_minutes) || 0))) : 0;
    // The one place where a limit is asked for: nobody is there to stop it.
    if (study_id && !study_minutes && !(Number(task.max_cost_usd) > 0))
      throw Object.assign(new Error(tr('Choisissez une limite de durée ou de dépense pour suivre une étude.', 'Choose a limit of time or of money to follow a study.')), { status: 400 });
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
      // For a study, its own limit stops it first and keeps what is done: the one of the queue only catches what hangs.
      timeout_ms: study_id ? ((study_minutes || 240) + 5) * 60_000 : clamp(task.timeout_ms, 30_000, 2 * 3600_000, 600_000),
      study_id,
      study_minutes,
      max_attempts: clamp(task.max_attempts, 1, 10, 3),
      max_cost_usd: Math.max(0, Number(task.max_cost_usd) || 0),
      agent_id: task.agent_id || '',
      notify_policy: ['changes', 'always', 'errors', 'never'].includes(task.notify_policy) ? task.notify_policy : 'changes',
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
    this.queue.deleteFor(id);
    this.db.db.prepare('DELETE FROM scheduled_tasks WHERE id = ?').run(id);
  }

  /** @returns {{ok:true, run:object}|{ok:false, error:string}} */
  runTaskNow(id) {
    const task = this.listTasks().find((t) => t.id === id);
    if (!task) throw Object.assign(new Error(tr('Tâche introuvable', 'Task not found')), { status: 404 });
    if (proactivity(this.db).paused) return { ok: false, error: tr('OpenLab est en pause : aucune tâche ne démarre.', 'OpenLab is paused: no task starts.') };
    if (this.held(task.agent_id)) return { ok: false, error: tr('L’agent de cette tâche est en pause.', 'The agent of this task is paused.') };
    const run = this.fire(task, 'manual');
    return run ? { ok: true, run } : { ok: false, error: tr('Cette tâche est déjà en cours.', 'This task is already running.') };
  }

  /** Adds one run to the queue, unless the task has one that is not finished. */
  fire(task, trigger, scheduledFor = null) {
    const { paused, tasksPaused } = proactivity(this.db);
    if (paused || this.held(task.agent_id) || (tasksPaused && trigger !== 'manual')) return null;
    if (this.queue.activeFor(task.id)) return null;
    const run = this.queue.enqueue({
      kind: 'scheduled_task',
      sourceId: task.id,
      title: task.name,
      trigger,
      scheduledFor: scheduledFor?.toISOString() || null,
      dedupeKey: scheduledFor ? `task:${task.id}:${scheduledFor.toISOString()}` : null,
      projectId: task.project_id,
      agentId: task.agent_id,
      timeoutMs: task.timeout_ms,
      maxAttempts: task.max_attempts,
      priority: trigger === 'manual' ? 1 : 0,
      input: {
        prompt: task.prompt,
        model: task.model,
        skillIds: task.skill_ids,
        executionMode: task.execution_mode,
        maxCostUsd: task.max_cost_usd,
        ...(task.study_id ? { studyId: task.study_id, minutes: task.study_minutes } : {}),
      },
    });
    if (run) this.db.db.prepare("UPDATE scheduled_tasks SET last_run_at = ?, last_status = 'running' WHERE id = ?").run(run.created_at, task.id);
    return run;
  }

  /** The task list shows how its last run ended. */
  onRunFinished(run) {
    const status = run.status === 'succeeded' ? 'success' : 'error';
    this.db.db
      .prepare('UPDATE scheduled_tasks SET last_status = ?, last_output = ? WHERE id = ?')
      .run(status, (run.status === 'succeeded' ? run.output_text : run.error_message).slice(0, 10000), run.source_id);
  }
}
