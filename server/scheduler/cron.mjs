import crypto from 'node:crypto';

function matchField(field, value) {
  if (field === '*') return true;
  const parts = field.split(',');
  for (const part of parts) {
    if (part.startsWith('*/')) {
      const step = Number(part.slice(2));
      if (step > 0 && value % step === 0) return true;
    } else if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      if (value >= a && value <= b) return true;
    } else if (Number(part) === value) {
      return true;
    }
  }
  return false;
}

export function cronMatchesDate(expr, date = new Date()) {
  const normalized = expr.trim() === '@hourly' ? '0 * * * *'
    : expr.trim() === '@daily' ? '0 9 * * *'
    : expr.trim();
  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) return false;
  const [min, hour, dom, mon, dow] = fields;
  return (
    matchField(min, date.getMinutes()) &&
    matchField(hour, date.getHours()) &&
    matchField(dom, date.getDate()) &&
    matchField(mon, date.getMonth() + 1) &&
    matchField(dow, date.getDay())
  );
}

export class CronScheduler {
  constructor(db, onExecuteTask) {
    this.db = db;
    this.onExecuteTask = onExecuteTask;
    this.timer = null;
    this.lastMinuteKey = '';
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 20_000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  listTasks() {
    return this.db.db
      .prepare('SELECT * FROM scheduled_tasks ORDER BY created_at DESC')
      .all()
      .map((t) => ({ ...t, enabled: Boolean(t.enabled) }));
  }

  saveTask(task) {
    const now = new Date().toISOString();
    const id = task.id || crypto.randomUUID();
    const existing = this.db.db.prepare('SELECT created_at FROM scheduled_tasks WHERE id = ?').get(id);
    this.db.db
      .prepare(
        `INSERT OR REPLACE INTO scheduled_tasks (id, name, prompt, cron_expr, project_id, model, enabled, last_run_at, next_run_at, last_status, last_output, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        task.name,
        task.prompt,
        task.cron_expr || '0 9 * * *',
        task.project_id || null,
        task.model || '',
        task.enabled !== false ? 1 : 0,
        task.last_run_at || null,
        task.next_run_at || null,
        task.last_status || 'idle',
        task.last_output || '',
        existing?.created_at || now
      );
    return this.listTasks().find((t) => t.id === id);
  }

  deleteTask(id) {
    this.db.db.prepare('DELETE FROM scheduled_tasks WHERE id = ?').run(id);
  }

  async runTaskNow(id) {
    const task = this.listTasks().find((t) => t.id === id);
    if (!task) throw Object.assign(new Error('Tâche introuvable'), { status: 404 });
    const now = new Date().toISOString();
    this.db.db.prepare("UPDATE scheduled_tasks SET last_status = 'running', last_run_at = ? WHERE id = ?").run(now, id);
    try {
      const output = await this.onExecuteTask(task);
      this.db.db
        .prepare("UPDATE scheduled_tasks SET last_status = 'success', last_output = ? WHERE id = ?")
        .run(String(output).slice(0, 10000), id);
      return { ok: true, output };
    } catch (err) {
      this.db.db
        .prepare("UPDATE scheduled_tasks SET last_status = 'error', last_output = ? WHERE id = ?")
        .run(err.message || String(err), id);
      return { ok: false, error: err.message };
    }
  }

  async tick() {
    const now = new Date();
    const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
    if (minuteKey === this.lastMinuteKey) return;
    this.lastMinuteKey = minuteKey;

    const tasks = this.listTasks().filter((t) => t.enabled);
    for (const task of tasks) {
      if (cronMatchesDate(task.cron_expr, now)) {
        this.runTaskNow(task.id).catch(() => {});
      }
    }
  }
}
