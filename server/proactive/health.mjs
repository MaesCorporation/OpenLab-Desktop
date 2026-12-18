// State of the agent at a glance, and the cleaning of its old records.
import { proactivity } from './policy.mjs';

const DAY = 24 * 3600_000;
const iso = (ms) => new Date(ms).toISOString();

export function healthReport({ db, queue, scheduler, models, notifications, heartbeat, events, memory, channels, mcp, startedAt }) {
  const p = proactivity(db);
  const now = Date.now();
  const hb = heartbeat.state();
  const budget = db.getSetting('budget', {}) || {};
  const later = (list) => list.filter((x) => x.at).sort((a, b) => a.at.localeCompare(b.at));
  return {
    paused: p.paused,
    tasksPaused: p.tasksPaused,
    startedAt,
    runs: queue.counts(),
    failed: queue.list({ status: ['failed', 'interrupted'], limit: 20 }).filter((r) => Date.parse(r.finished_at) > now - DAY).map(({ id, title, status, finished_at, error_message }) => ({ id, title, status, finished_at, error_message })),
    next: later([
      ...scheduler.listTasks().filter((t) => t.enabled).map((t) => ({ what: 'task', title: t.name, at: t.next_run_at })),
      ...memory.items({ open: true }).filter((i) => !i.goal_id || i.goal_status === 'active').map((i) => ({ what: 'item', title: i.title, at: i.next_check_at })),
    ]).slice(0, 8),
    heartbeat: { enabled: p.heartbeat.enabled, mode: p.heartbeat.mode, nextAt: p.heartbeat.enabled ? hb.nextAt : null, checks: hb.checks, quiet: hb.quiet, asked: hb.asked, refused: hb.refused, costToday: heartbeat.costToday() },
    sources: events.sources().filter((s) => s.enabled && s.last_error).map(({ id, name, last_error, errors, next_poll_at }) => ({ id, name, last_error, errors, next_poll_at })),
    notifications: notifications.stats(),
    expiringApprovals: db.db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending' AND run_id IS NOT NULL AND expires_at < ?").get(iso(now + 2 * 3600_000)).n,
    cost: { today: models.spentToday(), reserved: models.reservedUsd(), dailyCap: Number(p.dailyCapUsd) || 0, month: db.getMonthCostUsd(), monthlyCap: Number(budget.monthlyCapUsd) || 0 },
    providers: models.down(),
    mcp: mcp.listServers().filter((s) => s.enabled && s.auto_start && s.status === 'error').map((s) => s.name),
    telegram: channels
      .status()
      .channels.filter((c) => c.enabled && c.error)
      .map((c) => `${c.label} : ${c.error}`)
      .join(' '),
  };
}

/** Removes finished records older than the limit the user chose. Results stay in their conversations. */
export function prune(db, now = Date.now()) {
  const days = Math.max(7, Number(proactivity(db).retentionDays) || 90);
  const before = iso(now - days * DAY);
  const run = (q, ...a) => db.db.prepare(q).run(...a);
  db.tx(() => {
    run("DELETE FROM agent_runs WHERE status IN ('succeeded', 'failed', 'cancelled', 'interrupted') AND finished_at < ?", before);
    run("DELETE FROM approvals WHERE status NOT IN ('pending', 'approved', 'executing') AND requested_at < ?", before);
    run('DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < ?', before);
    run('DELETE FROM channel_callbacks WHERE expires_at < ?', iso(now - DAY));
    run('DELETE FROM channel_log WHERE at < ?', before);
    run('DELETE FROM agent_decisions WHERE at < ?', before);
    run('DELETE FROM search_log WHERE at < ?', before);
    run('DELETE FROM skill_log WHERE at < ?', before);
    run('DELETE FROM tool_grants WHERE expires_at < ?', before);
    // Events are kept longer: an old entry still present in a feed would look new again.
    run('DELETE FROM events WHERE detected_at < ?', iso(now - Math.max(days, 365) * DAY));
  });
}
