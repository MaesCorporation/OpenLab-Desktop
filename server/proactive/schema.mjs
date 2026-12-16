// Tables of the proactive agent (docs/proactive-agent.md). Same rule as db.mjs:
// never edit a released migration, append a new one.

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
];
