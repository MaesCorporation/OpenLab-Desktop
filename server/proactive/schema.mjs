// Tables of the proactive agent (docs/proactive-agent.md). Same rule as db.mjs:
// never edit a released migration, append a new one.
import { originOf } from '../connectors/websearch.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';

const addColumn = (db, table, col, def) => {
  const cols = db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};

export const PROACTIVE_MIGRATIONS = [
  {
    version: 8,
    name: 'proactive-foundation',
    up(db) {
      // Encrypted values that belong to no existing table (Telegram token, GitHub token).
      db.exec('CREATE TABLE IF NOT EXISTS secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)');
      addColumn(db, 'scheduled_tasks', 'skill_ids_json', "TEXT DEFAULT '[]'");
      addColumn(db, 'scheduled_tasks', 'execution_mode', "TEXT DEFAULT 'Auto'");
      addColumn(db, 'scheduled_tasks', 'updated_at', "TEXT DEFAULT ''");
      // Connector permissions were stored as write:false but never applied. They are now:
      // keep what these two connectors could do until today (every write still asks first).
      db.prepare(`UPDATE connectors SET permissions_json = '{"read":true,"write":true}' WHERE id IN ('shell', 'http_rest')`).run();
    },
  },
  {
    version: 9,
    name: 'durable-runs',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS agent_runs (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          source_id TEXT DEFAULT '',
          parent_run_id TEXT DEFAULT NULL,
          title TEXT DEFAULT '',
          status TEXT NOT NULL,
          priority INTEGER DEFAULT 0,
          trigger TEXT DEFAULT 'manual',
          dedupe_key TEXT DEFAULT NULL,
          scheduled_for TEXT DEFAULT NULL,
          started_at TEXT DEFAULT NULL,
          finished_at TEXT DEFAULT NULL,
          heartbeat_at TEXT DEFAULT NULL,
          lease_owner TEXT DEFAULT NULL,
          lease_expires_at TEXT DEFAULT NULL,
          attempt INTEGER DEFAULT 1,
          max_attempts INTEGER DEFAULT 3,
          next_retry_at TEXT DEFAULT NULL,
          timeout_ms INTEGER DEFAULT 600000,
          conversation_id TEXT DEFAULT '',
          project_id TEXT DEFAULT NULL,
          model TEXT DEFAULT '',
          route_reason TEXT DEFAULT '',
          input_json TEXT DEFAULT '{}',
          state_enc TEXT DEFAULT '',
          output_text TEXT DEFAULT '',
          nothing_new INTEGER DEFAULT 0,
          unavailable_json TEXT DEFAULT '[]',
          error_code TEXT DEFAULT '',
          error_message TEXT DEFAULT '',
          cost_usd REAL DEFAULT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_runs_dedupe ON agent_runs(dedupe_key) WHERE dedupe_key IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_runs_status ON agent_runs(status, next_retry_at);
        CREATE INDEX IF NOT EXISTS idx_runs_source ON agent_runs(source_id, created_at);
        CREATE TABLE IF NOT EXISTS agent_run_steps (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          type TEXT NOT NULL,
          name TEXT DEFAULT '',
          status TEXT NOT NULL,
          side_effect INTEGER DEFAULT 0,
          input_json_redacted TEXT DEFAULT '',
          output_json_redacted TEXT DEFAULT '',
          started_at TEXT NOT NULL,
          finished_at TEXT DEFAULT NULL,
          error_message TEXT DEFAULT '',
          FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_steps_run ON agent_run_steps(run_id, seq);
      `);
      addColumn(db, 'scheduled_tasks', 'timeout_ms', 'INTEGER DEFAULT 600000');
      addColumn(db, 'scheduled_tasks', 'max_attempts', 'INTEGER DEFAULT 3');
      addColumn(db, 'scheduled_tasks', 'max_cost_usd', 'REAL DEFAULT 0');
      // The old history moves into the new table; task_runs itself is left as it was.
      db.exec(`
        INSERT OR IGNORE INTO agent_runs (id, kind, source_id, title, status, trigger, started_at, finished_at, conversation_id, output_text, error_message, cost_usd, created_at, updated_at)
        SELECT r.id, 'scheduled_task', r.task_id, COALESCE(t.name, ''),
               CASE r.status WHEN 'success' THEN 'succeeded' WHEN 'error' THEN 'failed' ELSE 'interrupted' END,
               r.trigger, r.started_at, r.finished_at, r.conversation_id,
               CASE r.status WHEN 'success' THEN r.output ELSE '' END,
               CASE r.status WHEN 'success' THEN '' ELSE r.output END,
               r.cost_usd, r.started_at, COALESCE(r.finished_at, r.started_at)
        FROM task_runs r LEFT JOIN scheduled_tasks t ON t.id = r.task_id;
      `);
    },
  },
  {
    version: 10,
    name: 'approvals',
    up(db) {
      // args_enc: the exact arguments (shown on the computer, checked when they run), encrypted.
      // Everything else here is redacted.
      db.exec(`
        CREATE TABLE IF NOT EXISTS approvals (
          id TEXT PRIMARY KEY,
          run_id TEXT DEFAULT NULL,
          call_key TEXT DEFAULT '',
          conversation_id TEXT DEFAULT '',
          tool_name TEXT NOT NULL,
          tool_class TEXT NOT NULL,
          execution_mode TEXT DEFAULT 'Auto',
          args_json_redacted TEXT NOT NULL,
          args_enc TEXT NOT NULL,
          args_hash TEXT NOT NULL,
          reason TEXT DEFAULT '',
          status TEXT NOT NULL,
          requested_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          decided_at TEXT DEFAULT NULL,
          decided_by TEXT DEFAULT NULL,
          decision_scope TEXT DEFAULT 'once',
          result_json_redacted TEXT DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status, expires_at);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_approvals_call ON approvals(run_id, call_key) WHERE run_id IS NOT NULL;
        CREATE TABLE IF NOT EXISTS tool_grants (
          id TEXT PRIMARY KEY,
          tool_name TEXT NOT NULL,
          scope_type TEXT NOT NULL,
          scope_id TEXT DEFAULT '',
          constraints_json TEXT DEFAULT '{}',
          max_uses INTEGER DEFAULT NULL,
          uses_count INTEGER DEFAULT 0,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          revoked_at TEXT DEFAULT NULL
        );
      `);
    },
  },
  {
    version: 11,
    name: 'notifications',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT DEFAULT '',
          priority TEXT DEFAULT 'normal',
          status TEXT NOT NULL,
          dedupe_key TEXT DEFAULT NULL,
          count INTEGER DEFAULT 1,
          source_type TEXT DEFAULT '',
          source_id TEXT DEFAULT '',
          run_id TEXT DEFAULT NULL,
          conversation_id TEXT DEFAULT '',
          approval_id TEXT DEFAULT NULL,
          payload_json TEXT DEFAULT 'null',
          feedback TEXT DEFAULT '',
          scheduled_for TEXT DEFAULT NULL,
          sent_at TEXT DEFAULT NULL,
          read_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(dedupe_key, created_at);
        CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications(status, scheduled_for);
        CREATE TABLE IF NOT EXISTS notification_deliveries (
          id TEXT PRIMARY KEY,
          notification_id TEXT NOT NULL,
          channel TEXT NOT NULL,
          status TEXT NOT NULL,
          attempt INTEGER DEFAULT 0,
          last_error TEXT DEFAULT '',
          external_ref TEXT DEFAULT '',
          next_attempt_at TEXT NOT NULL,
          sent_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_deliveries_due ON notification_deliveries(status, next_attempt_at);
        CREATE TABLE IF NOT EXISTS channel_callbacks (
          token_hash TEXT PRIMARY KEY,
          approval_id TEXT NOT NULL,
          chat_id TEXT NOT NULL,
          may_allow INTEGER DEFAULT 0,
          expires_at TEXT NOT NULL,
          used_at TEXT DEFAULT NULL
        );
      `);
      addColumn(db, 'scheduled_tasks', 'notify_policy', "TEXT DEFAULT 'changes'");
    },
  },
  {
    version: 12,
    name: 'goals-and-memory',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS goals (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT DEFAULT '',
          status TEXT DEFAULT 'active',
          priority INTEGER DEFAULT 0,
          project_id TEXT DEFAULT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          completed_at TEXT DEFAULT NULL
        );
        CREATE TABLE IF NOT EXISTS tracked_items (
          id TEXT PRIMARY KEY,
          goal_id TEXT DEFAULT NULL,
          kind TEXT DEFAULT 'follow_up',
          title TEXT NOT NULL,
          details TEXT DEFAULT '',
          status TEXT DEFAULT 'open',
          due_at TEXT DEFAULT NULL,
          next_check_at TEXT DEFAULT NULL,
          last_checked_at TEXT DEFAULT NULL,
          action TEXT DEFAULT 'notify',
          prompt TEXT DEFAULT '',
          source_conversation_id TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_items_due ON tracked_items(status, next_check_at);
        CREATE TABLE IF NOT EXISTS memories (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          content TEXT NOT NULL,
          status TEXT DEFAULT 'active',
          sensitive INTEGER DEFAULT 0,
          confidence REAL DEFAULT 1,
          source_type TEXT DEFAULT 'user',
          source_id TEXT DEFAULT '',
          valid_from TEXT DEFAULT NULL,
          valid_until TEXT DEFAULT NULL,
          supersedes_id TEXT DEFAULT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT DEFAULT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_memories_status ON memories(status, deleted_at);
      `);
    },
  },
  {
    version: 13,
    name: 'event-sources',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS event_sources (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          config_json_redacted TEXT NOT NULL,
          enabled INTEGER DEFAULT 1,
          poll_interval_ms INTEGER NOT NULL,
          action TEXT DEFAULT 'inbox',
          prompt TEXT DEFAULT '',
          project_id TEXT DEFAULT NULL,
          next_poll_at TEXT DEFAULT NULL,
          last_polled_at TEXT DEFAULT NULL,
          last_error TEXT DEFAULT NULL,
          errors INTEGER DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS events (
          id TEXT PRIMARY KEY,
          source_id TEXT NOT NULL,
          external_id TEXT DEFAULT '',
          dedupe_key TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          summary TEXT DEFAULT '',
          url TEXT DEFAULT '',
          occurred_at TEXT DEFAULT NULL,
          detected_at TEXT NOT NULL,
          status TEXT NOT NULL,
          FOREIGN KEY (source_id) REFERENCES event_sources(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_events_source ON events(source_id, status);
        CREATE INDEX IF NOT EXISTS idx_events_date ON events(detected_at);
        CREATE TABLE IF NOT EXISTS event_watermarks (
          source_id TEXT PRIMARY KEY,
          cursor_json TEXT DEFAULT '{}',
          etag TEXT DEFAULT '',
          last_modified TEXT DEFAULT '',
          content_hash TEXT DEFAULT '',
          updated_at TEXT NOT NULL,
          FOREIGN KEY (source_id) REFERENCES event_sources(id) ON DELETE CASCADE
        );
      `);
    },
  },
  {
    version: 14,
    name: 'run-cost-estimate',
    up(db) {
      addColumn(db, 'agent_runs', 'cost_estimated', 'REAL DEFAULT NULL');
      db.exec('CREATE INDEX IF NOT EXISTS idx_runs_parent ON agent_runs(parent_run_id)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_runs_started ON agent_runs(started_at)');
    },
  },
  {
    version: 15,
    name: 'markdown-workspace',
    up(db) {
      // Whose memory it is: '' is shared by every agent.
      addColumn(db, 'memories', 'agent_id', "TEXT DEFAULT ''");
      addColumn(db, 'memories', 'project_id', "TEXT DEFAULT ''");
      addColumn(db, 'goals', 'agent_id', "TEXT DEFAULT ''");
      addColumn(db, 'tracked_items', 'agent_id', "TEXT DEFAULT ''");
      // What OpenLab last saw of each Markdown file. The files are the reference: this can be built again.
      db.exec(`
        CREATE TABLE IF NOT EXISTS workspace_files (
          path TEXT PRIMARY KEY,
          hash TEXT NOT NULL,
          mtime INTEGER DEFAULT 0,
          size INTEGER DEFAULT 0,
          content TEXT DEFAULT '',
          seen_at TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS workspace_fts USING fts5(path UNINDEXED, content);
      `);
    },
  },
  {
    version: 16,
    name: 'agents',
    up(db) {
      // Name, mission and personality are copies of agents/<id>/*.md, for when the files are away.
      // folders_json and tools_json: null means "those of OpenLab", a list is a limit.
      db.exec(`
        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          avatar TEXT DEFAULT '',
          mission TEXT DEFAULT '',
          personality TEXT DEFAULT '',
          model TEXT DEFAULT '',
          fallback_model TEXT DEFAULT '',
          locality TEXT DEFAULT 'any',
          project_ids_json TEXT DEFAULT '[]',
          folders_json TEXT DEFAULT 'null',
          tools_json TEXT DEFAULT 'null',
          skill_ids_json TEXT DEFAULT '[]',
          execution_mode TEXT DEFAULT 'Auto',
          shared_memory INTEGER DEFAULT 1,
          daily_cap_usd REAL DEFAULT 0,
          proactivity_json TEXT DEFAULT '{}',
          state_json TEXT DEFAULT '{}',
          conversation_id TEXT DEFAULT '',
          template TEXT DEFAULT '',
          status TEXT DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          archived_at TEXT DEFAULT NULL
        );
      `);
      addColumn(db, 'conversations', 'agent_id', "TEXT DEFAULT ''");
      // Work of an agent: opened from its history, not listed with the conversations.
      addColumn(db, 'conversations', 'hidden', 'INTEGER DEFAULT 0');
      addColumn(db, 'conversations', 'read_at', "TEXT DEFAULT ''");
      // Why an agent spoke by itself.
      addColumn(db, 'messages', 'meta_json', "TEXT DEFAULT ''");
      for (const t of ['agent_runs', 'scheduled_tasks', 'event_sources', 'notifications']) addColumn(db, t, 'agent_id', "TEXT DEFAULT ''");
      db.exec('CREATE INDEX IF NOT EXISTS idx_runs_agent ON agent_runs(agent_id, created_at)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_conversations_agent ON conversations(agent_id)');
    },
  },
  {
    version: 17,
    name: 'channels',
    up(db) {
      // channel_log says what happened, never what was said. The outbox is emptied as it is sent.
      db.exec(`
        CREATE TABLE IF NOT EXISTS channel_sessions (
          id TEXT PRIMARY KEY,
          channel TEXT NOT NULL,
          chat_id TEXT NOT NULL,
          thread_id TEXT DEFAULT '',
          kind TEXT NOT NULL,
          title TEXT DEFAULT '',
          agent_id TEXT DEFAULT '',
          conversation_id TEXT DEFAULT '',
          allowed INTEGER DEFAULT 0,
          members TEXT DEFAULT 'owner',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (channel, chat_id, thread_id)
        );
        CREATE TABLE IF NOT EXISTS channel_outbox (
          id TEXT PRIMARY KEY,
          channel TEXT NOT NULL,
          chat_id TEXT NOT NULL,
          thread_id TEXT DEFAULT '',
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL,
          attempt INTEGER DEFAULT 0,
          next_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_outbox_due ON channel_outbox(status, next_at);
        CREATE TABLE IF NOT EXISTS channel_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel TEXT NOT NULL,
          at TEXT NOT NULL,
          direction TEXT NOT NULL,
          event TEXT NOT NULL,
          detail TEXT DEFAULT ''
        );
      `);
      addColumn(db, 'channel_callbacks', 'channel', "TEXT DEFAULT 'telegram'");
    },
  },
  {
    version: 18,
    name: 'agent-decisions',
    up(db) {
      // Why an agent spoke, or kept quiet.
      db.exec(`
        CREATE TABLE IF NOT EXISTS agent_decisions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          agent_id TEXT DEFAULT '',
          at TEXT NOT NULL,
          trigger TEXT DEFAULT '',
          action TEXT NOT NULL,
          reason TEXT DEFAULT '',
          outcome TEXT NOT NULL,
          topic TEXT DEFAULT '',
          confidence REAL DEFAULT NULL,
          cost_usd REAL DEFAULT NULL,
          run_id TEXT DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_decisions_agent ON agent_decisions(agent_id, at);
      `);
    },
  },
  {
    version: 19,
    name: 'web-search-trust',
    up(db) {
      // Searches an agent may send for one answer.
      addColumn(db, 'agents', 'max_searches', 'INTEGER DEFAULT 5');
      // What the searches of a run gave, for the messaging applications.
      addColumn(db, 'agent_runs', 'search_json', "TEXT DEFAULT ''");
      // hidden: forgotten by the user, only counted until the end of the day.
      db.exec(`
        CREATE TABLE IF NOT EXISTS search_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          at TEXT NOT NULL,
          agent_id TEXT DEFAULT '',
          conversation_id TEXT DEFAULT '',
          run_id TEXT DEFAULT '',
          engine TEXT DEFAULT '',
          query TEXT DEFAULT '',
          status TEXT NOT NULL,
          results INTEGER DEFAULT 0,
          latency_ms INTEGER DEFAULT 0,
          cost_usd REAL DEFAULT NULL,
          detail TEXT DEFAULT '',
          hidden INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_search_log_at ON search_log(at);
      `);
      // The SearXNG address in use until today was typed by the user: it stays allowed in local-only mode.
      const row = db.prepare("SELECT config_json FROM connectors WHERE id = 'web_search'").get();
      const cfg = JSON.parse(row?.config_json || '{}');
      if (cfg.searxngUrl && isPrivateHostUrl(cfg.searxngUrl))
        db.prepare("UPDATE connectors SET config_json = ? WHERE id = 'web_search'").run(JSON.stringify({ ...cfg, searxngConfirmed: originOf(cfg.searxngUrl) }));
    },
  },
  {
    version: 20,
    name: 'skill-packages',
    up(db) {
      // package_json: a skill that comes from elsewhere, with its source, its hash and what it asks for.
      addColumn(db, 'skills', 'package_json', "TEXT DEFAULT ''");
      // 1: also used in the ordinary chats. Off until the user says so.
      addColumn(db, 'skills', 'everywhere', 'INTEGER DEFAULT 0');
      db.exec(`
        CREATE TABLE IF NOT EXISTS skill_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          at TEXT NOT NULL,
          skill_id TEXT NOT NULL,
          name TEXT DEFAULT '',
          event TEXT NOT NULL,
          agent_id TEXT DEFAULT '',
          conversation_id TEXT DEFAULT '',
          run_id TEXT DEFAULT '',
          detail TEXT DEFAULT ''
        );
      `);
    },
  },
];
