// Every web search, kept on this computer: what was asked, to whom, what came back. Never a key.
import { LocalDB } from '../db.mjs';
import { redactText } from '../proactive/policy.mjs';

const KEPT = 5000;

export class SearchLog {
  /** @param {{db:object, secrets?:() => string[], onChange?:() => void}} deps */
  constructor({ db, secrets = () => [], onChange = () => {} }) {
    Object.assign(this, { sql: db.db, secrets, onChange });
  }

  /**
   * @param {object} e
   * @param {'ok'|'empty'|'error'|'blocked'|'duplicate'|'stopped'|'limit'} e.status the last three were answered here, nothing was sent
   */
  add({ agentId = '', conversationId = '', runId = '', engine = '', query = '', status, results = 0, latencyMs = 0, costUsd = null, detail = '' }) {
    // A temporary chat leaves no trace of what was said: the search is only counted.
    const secret = conversationId.startsWith('temporary-');
    const text = (v, max) => redactText(String(v || ''), this.secrets()).slice(0, max);
    this.sql
      .prepare('INSERT INTO search_log (at, agent_id, conversation_id, run_id, engine, query, status, results, latency_ms, cost_usd, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(new Date().toISOString(), agentId, secret ? '' : conversationId, runId, engine, secret ? '' : text(query, 400), status, results, Math.round(latencyMs), costUsd, text(detail, 300));
    this.sql.prepare('DELETE FROM search_log WHERE id <= (SELECT id FROM search_log ORDER BY id DESC LIMIT 1 OFFSET ?)').run(KEPT);
    this.onChange();
  }

  list({ agentId = null, limit = 200 } = {}) {
    return this.sql
      .prepare(`SELECT id, at, agent_id, conversation_id, engine, query, status, results, latency_ms, cost_usd, detail FROM search_log WHERE hidden = 0 ${agentId === null ? '' : 'AND agent_id = ?'} ORDER BY id DESC LIMIT ?`)
      .all(...(agentId === null ? [] : [agentId]), limit);
  }

  /** Searches really sent today, for each agent and engine. */
  today() {
    return this.sql
      .prepare("SELECT agent_id, engine, COUNT(*) AS searches, SUM(status = 'ok') AS found, SUM(cost_usd) AS cost_usd FROM search_log WHERE at >= ? AND status IN ('ok', 'empty', 'error') GROUP BY agent_id, engine ORDER BY searches DESC")
      .all(LocalDB.periodStart('day'));
  }

  /** How well it works: share of searches with a result for each engine, and what was stopped. */
  stats() {
    const engines = this.sql.prepare("SELECT engine, COUNT(*) AS searches, SUM(status = 'ok') AS found, AVG(latency_ms) AS latency_ms FROM search_log WHERE status IN ('ok', 'empty', 'error') GROUP BY engine ORDER BY searches DESC").all();
    const stopped = this.sql.prepare("SELECT COUNT(*) AS n FROM search_log WHERE status IN ('duplicate', 'stopped', 'limit')").get().n;
    return { engines, stopped };
  }

  /** Forgets what was asked. Today's counters stay, without the questions: a limit is still a limit. */
  purge() {
    this.sql.prepare('DELETE FROM search_log WHERE at < ?').run(LocalDB.periodStart('day'));
    this.sql.prepare("UPDATE search_log SET hidden = 1, query = '', detail = '', conversation_id = '', run_id = ''").run();
    this.onChange();
  }
}
