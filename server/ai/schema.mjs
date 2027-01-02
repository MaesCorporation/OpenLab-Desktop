// Who answered, and what it was worth. Never edit a released migration: append a new one.
// 35 to 42 were used by builds that were tried and never released: a database that met them must still take this one.
import { isPrivateHostUrl } from '../security/netguard.mjs';

const addColumn = (db, table, col, def) => {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};

export const AI_MIGRATIONS = [
  {
    version: 43,
    name: 'usage-routes',
    up(db) {
      // 'local' | 'api' | 'subscription': a subscription is neither free nor billed by the token.
      addColumn(db, 'usage_logs', 'route', "TEXT DEFAULT ''");
      // What was sent before the last part of the request, to see why a provider's cache is used or missed.
      addColumn(db, 'usage_logs', 'prefix_hash', "TEXT DEFAULT ''");
      addColumn(db, 'usage_logs', 'prefix_chars', 'INTEGER DEFAULT 0');
      addColumn(db, 'usage_logs', 'tools_sent', 'INTEGER DEFAULT 0');
      addColumn(db, 'usage_logs', 'rounds', 'INTEGER DEFAULT 0');

      // What was really exchanged for each question (harness/turns.mjs).
      db.exec(`CREATE TABLE IF NOT EXISTS harness_turns (
          id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, state TEXT NOT NULL, sent TEXT DEFAULT '', rounds_json TEXT DEFAULT '[]', snapshot_json TEXT DEFAULT '', updated_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_harness_turns ON harness_turns(conversation_id);`);
      // What belongs to one conversation and to no other: the folder it may use, its budget, its session…
      addColumn(db, 'conversations', 'settings_json', "TEXT DEFAULT '{}'");

      // A provider was "local" by its name, or because it was the custom one, even at an address of the internet (Venice…).
      const online = [];
      for (const p of db.prepare('SELECT id, base_url, config_json FROM providers').all()) {
        const { kind, ...cfg } = JSON.parse(p.config_json || '{}');
        const isPublic = URL.canParse(p.base_url) && !isPrivateHostUrl(p.base_url);
        if (isPublic) online.push(p.id);
        if (kind === 'local' && (isPublic || p.id === 'custom')) db.prepare('UPDATE providers SET config_json = ? WHERE id = ?').run(JSON.stringify(cfg), p.id);
      }
      // What it answered was counted as local and free. Its price of that day is not known: it is said, not made up.
      const wrong = "is_local = 1 AND provider = ?";
      for (const id of online) {
        for (const { message_id } of db.prepare(`SELECT message_id FROM usage_logs WHERE ${wrong} AND message_id != ''`).all(id)) {
          const row = db.prepare('SELECT usage_json FROM messages WHERE id = ?').get(message_id);
          if (!row?.usage_json) continue;
          const usage = { ...JSON.parse(row.usage_json), costUsd: null, costKnown: false, costSource: 'unknown', priceSource: 'unknown', price: null };
          db.prepare('UPDATE messages SET usage_json = ? WHERE id = ?').run(JSON.stringify(usage), message_id);
        }
        db.prepare(
          `UPDATE usage_logs SET is_local = 0, cost_usd = 0, cost_known = 0, price_source = 'unknown', price_in = NULL, price_out = NULL, price_cache_read = NULL, price_cache_write = NULL WHERE ${wrong}`
        ).run(id);
      }
      db.exec("UPDATE usage_logs SET route = CASE WHEN is_local = 1 THEN 'local' ELSE 'api' END WHERE route = ''");
    },
  },
];
