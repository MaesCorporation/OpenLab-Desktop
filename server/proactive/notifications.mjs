// Inbox and outbox. Everything the agent has to say is stored first, then sent if it is worth
// interrupting the user: the model may suggest a priority, this file decides.
import crypto from 'node:crypto';
import { proactivity, redact, redactText } from './policy.mjs';
import { tr } from '../i18n.mjs';

const RANK = { low: 0, normal: 1, high: 2, urgent: 3 };
const HOUR = 3600_000;
/** Waits between the tries of one delivery: a channel can be away for a day. */
const RETRY_MS = [15_000, 60_000, 5 * 60_000, 30 * 60_000, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR];
const iso = (ms) => new Date(ms).toISOString();
const minutes = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Is it between these two times of day? 22:00–08:00 crosses midnight; the same time twice means all day. */
export function insideHours(from, to, now = new Date(), zone = '') {
  const [a, b] = [minutes(from), minutes(to)];
  if (a === null || b === null || a === b) return true;
  const local = zone ? zoned(now, zone) : now;
  const at = local.getHours() * 60 + local.getMinutes();
  return a < b ? at >= a && at < b : at >= a || at < b;
}

/** The clock on the wall of another time zone, as a local date: only its hours, minutes and day mean something. */
export const zoned = (now, zone) => {
  try {
    return new Date(now.toLocaleString('en-US', { timeZone: zone }));
  } catch {
    return now;
  }
};

/** End of the quiet hours that contain `now`, or null outside them. 22:00–08:00 crosses midnight. */
export function quietUntil(quiet, now = new Date()) {
  const [from, to] = [minutes(quiet?.from), minutes(quiet?.to)];
  if (!quiet?.enabled || from === null || to === null || from === to || !insideHours(quiet.from, quiet.to, now)) return null;
  const end = new Date(now);
  end.setHours(Math.floor(to / 60), to % 60, 0, 0);
  if (end <= now) end.setDate(end.getDate() + 1);
  return end;
}

/** Next time the clock shows `hour`. */
function nextHour(hour, now) {
  const d = new Date(now);
  d.setHours(hour, 0, 0, 0);
  if (d <= now) d.setDate(d.getDate() + 1);
  return d;
}

export class NotificationCenter {
  /**
   * @param {object} deps
   * @param {Record<string, {ready:() => boolean, send:(n:object) => Promise<string|void>}>} deps.channels
   *   `ready`: the user turned it on. `send` resolves with an optional reference, or throws to be tried again.
   */
  constructor({ db, channels, secrets = () => [], broadcast = () => {}, now = () => Date.now() }) {
    Object.assign(this, { store: db, sql: db.db, channels, secrets, broadcast, now });
    this.flushing = null;
  }

  settings() {
    return proactivity(this.store).notify;
  }

  _row(r) {
    if (!r) return null;
    const { payload_json, ...n } = r;
    return { ...n, payload: JSON.parse(payload_json || 'null') };
  }

  get(id) {
    return this._row(this.sql.prepare('SELECT * FROM notifications WHERE id = ?').get(id));
  }

  list({ limit = 100, unread = false } = {}) {
    return this.sql
      .prepare(`SELECT * FROM notifications WHERE kind != 'digest' AND status != 'dismissed' ${unread ? 'AND read_at IS NULL' : ''} ORDER BY updated_at DESC, rowid DESC LIMIT ?`)
      .all(limit)
      .map((r) => this._row(r));
  }

  unreadCount() {
    // Requests for consent are counted by the approvals themselves.
    return this.sql.prepare("SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL AND status != 'dismissed' AND kind NOT IN ('digest', 'approval')").get().n;
  }

  /** Failures and decisions: what the badge counts. Requests and suggested memories are counted apart. */
  attentionCount() {
    return this.sql
      .prepare(
        `SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL AND status != 'dismissed' AND (kind IN ('error', 'budget', 'reminder')
         OR (kind = 'insight' AND (payload_json LIKE '%"ask":true%' OR (payload_json LIKE '%"actions":[{%' AND payload_json NOT LIKE '%"started":true%'))))`
      )
      .get().n;
  }

  _changed() {
    this.broadcast({ type: 'inbox_updated', unread: this.unreadCount(), attention: this.attentionCount() });
  }

  /**
   * @param {object} n
   * @param {'result'|'approval'|'error'|'reminder'|'insight'|'budget'|'system'|'digest'} n.kind
   * @param {'low'|'normal'|'high'|'urgent'} [n.priority]
   * @param {string} [n.dedupeKey]   same subject: counted on the same line while it is unread
   * @param {number} [n.cooldownMs]  and not sent again before this delay
   * @param {boolean} [n.push]       false: inbox only
   * @returns {object} the stored notification
   */
  notify({ kind, title, body = '', priority = 'normal', dedupeKey = null, cooldownMs = 24 * HOUR, push = true, runId = null, conversationId = '', approvalId = null, sourceType = '', sourceId = '', payload = null, agentId = '' }) {
    const now = this.now();
    const known = this.secrets();
    const clean = (t, max) => redactText(t, known).trim().slice(0, max);
    const before = dedupeKey ? this.sql.prepare('SELECT * FROM notifications WHERE dedupe_key = ? ORDER BY created_at DESC LIMIT 1').get(dedupeKey) : null;
    if (before && now - Date.parse(before.created_at) < cooldownMs) {
      // Already said: nothing is sent again. Once read, the same subject stays silent too.
      this.sql
        .prepare('UPDATE notifications SET count = count + 1, body = ?, run_id = COALESCE(?, run_id), updated_at = ? WHERE id = ?')
        .run(clean(body, 4000), runId, iso(now), before.id);
      this._changed();
      return this.get(before.id);
    }
    const id = crypto.randomUUID();
    this.sql
      .prepare(
        `INSERT INTO notifications (id, kind, title, body, priority, status, dedupe_key, source_type, source_id, run_id, conversation_id, approval_id, agent_id, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, kind, clean(title, 200), clean(body, 4000), RANK[priority] === undefined ? 'normal' : priority, dedupeKey, sourceType, sourceId, runId, conversationId || '', approvalId, agentId || '', JSON.stringify(redact(payload, known)), iso(now), iso(now));
    if (push) this._plan(this.get(id));
    else this.sql.prepare("UPDATE notifications SET status = 'sent' WHERE id = ?").run(id);
    this._changed();
    return this.get(id);
  }

  /** Channels that accept this priority now. */
  _channelsFor(priority) {
    const min = this.settings().minPriority;
    return Object.keys(this.channels).filter((c) => this.channels[c].ready() && RANK[priority] >= (RANK[min[c]] ?? 1));
  }

  /** Now, at the end of the quiet hours, or in the next summary. */
  _plan(n) {
    const cfg = this.settings();
    const now = this.now();
    const pressing = n.priority === 'urgent' && cfg.urgentBypass;
    const quiet = pressing ? null : quietUntil(cfg.quiet, new Date(now));
    let later = quiet;
    if (!later && n.priority === 'low') later = nextHour(cfg.digestHour, new Date(now));
    if (!later && !pressing && !['approval', 'digest'].includes(n.kind)) {
      const sentSince = (ms) =>
        this.sql.prepare('SELECT COUNT(DISTINCT notification_id) AS n FROM notification_deliveries WHERE created_at > ?').get(iso(now - ms)).n;
      if (sentSince(HOUR) >= cfg.maxPerHour || sentSince(24 * HOUR) >= cfg.maxPerDay) later = nextHour(cfg.digestHour, new Date(now));
    }
    if (later) this.sql.prepare('UPDATE notifications SET scheduled_for = ? WHERE id = ?').run(later.toISOString(), n.id);
    else this._send(n);
  }

  _send(n) {
    const now = iso(this.now());
    const add = this.sql.prepare('INSERT INTO notification_deliveries (id, notification_id, channel, status, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    const channels = this._channelsFor(n.kind === 'digest' ? 'urgent' : n.priority);
    for (const c of channels) add.run(crypto.randomUUID(), n.id, c, 'queued', now, now);
    this.sql.prepare('UPDATE notifications SET scheduled_for = NULL, status = ? WHERE id = ?').run(channels.length ? 'queued' : 'sent', n.id);
    this.flush();
  }

  /** What was kept for later: alone it goes as it is, several make one message. */
  _release() {
    const due = this.sql
      .prepare("SELECT * FROM notifications WHERE status = 'queued' AND scheduled_for IS NOT NULL AND scheduled_for <= ? AND read_at IS NULL ORDER BY created_at")
      .all(iso(this.now()))
      .map((r) => this._row(r));
    if (!due.length) return;
    if (quietUntil(this.settings().quiet, new Date(this.now()))) return;
    if (due.length === 1) return this._send(due[0]);
    for (const n of due) this.sql.prepare("UPDATE notifications SET status = 'sent', scheduled_for = NULL, sent_at = ? WHERE id = ?").run(iso(this.now()), n.id);
    this.notify({
      kind: 'digest',
      title: tr(`${due.length} éléments à voir`, `${due.length} things to see`),
      body: due
        .slice(0, 12)
        .map((n) => `• ${n.title}`)
        .join('\n'),
    });
  }

  /** Sends what is due. One pass at a time; a failure never loses the message. */
  flush() {
    this.flushing ||= this._flush()
      .catch((err) => console.error('[OpenLab] Notifications :', err.message))
      .finally(() => (this.flushing = null));
    return this.flushing;
  }

  async _flush() {
    for (;;) {
      const d = this.sql
        .prepare("SELECT * FROM notification_deliveries WHERE status = 'queued' AND next_attempt_at <= ? ORDER BY created_at LIMIT 1")
        .get(iso(this.now()));
      if (!d) return;
      const n = this.get(d.notification_id);
      const set = (fields) => {
        const cols = Object.keys(fields);
        this.sql.prepare(`UPDATE notification_deliveries SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(fields), d.id);
      };
      const answered = n?.approval_id && this.sql.prepare('SELECT status FROM approvals WHERE id = ?').get(n.approval_id)?.status !== 'pending';
      if (!n || n.read_at || answered || !this.channels[d.channel]?.ready()) {
        set({ status: 'skipped' });
        continue;
      }
      try {
        const ref = await this.channels[d.channel].send(n);
        set({ status: 'sent', attempt: d.attempt + 1, sent_at: iso(this.now()), external_ref: ref || '', last_error: '' });
        this.sql.prepare("UPDATE notifications SET status = 'sent', sent_at = ? WHERE id = ? AND status = 'queued'").run(iso(this.now()), n.id);
      } catch (err) {
        const wait = err.retryAfterMs || RETRY_MS[d.attempt];
        const error = redactText(err.message, this.secrets()).slice(0, 300);
        if (!wait || err.permanent) {
          set({ status: 'failed', attempt: d.attempt + 1, last_error: error });
          this.sql.prepare("UPDATE notifications SET status = 'failed' WHERE id = ? AND status = 'queued'").run(n.id);
        } else set({ attempt: d.attempt + 1, last_error: error, next_attempt_at: iso(this.now() + wait) });
      }
    }
  }

  /** Called every few seconds. */
  tick() {
    this._release();
    return this.flush();
  }

  /** @param {'read'|'dismissed'} status @param {boolean} [useless] the user says it was not worth it */
  mark(ids, status, useless = false) {
    const now = iso(this.now());
    const list = ids === 'all' ? this.list({ limit: 1000, unread: true }).map((n) => n.id) : ids;
    for (const id of list)
      this.sql
        .prepare("UPDATE notifications SET status = ?, read_at = COALESCE(read_at, ?), feedback = CASE WHEN ? THEN 'useless' ELSE feedback END, updated_at = updated_at WHERE id = ?")
        .run(status, now, useless ? 1 : 0, String(id));
    this._changed();
  }

  /** Useful, not useful, or less often: kept with the message. */
  judge(id, kind) {
    this.sql.prepare('UPDATE notifications SET feedback = ?, read_at = COALESCE(read_at, ?) WHERE id = ?').run(kind, iso(this.now()), id);
    this._changed();
  }

  /** Numbers of the health view. */
  stats() {
    const one = (q, ...a) => this.sql.prepare(q).get(...a).n;
    const week = iso(this.now() - 7 * 24 * HOUR);
    return {
      waiting: one("SELECT COUNT(*) AS n FROM notifications WHERE status = 'queued'"),
      failed: one("SELECT COUNT(*) AS n FROM notification_deliveries WHERE status = 'failed' AND created_at > ?", week),
      sent: one("SELECT COUNT(*) AS n FROM notification_deliveries WHERE status = 'sent' AND created_at > ?", week),
      read: one("SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NOT NULL AND kind != 'digest' AND created_at > ?", week),
      useless: one("SELECT COUNT(*) AS n FROM notifications WHERE feedback IN ('useless', 'less') AND created_at > ?", week),
    };
  }
}
