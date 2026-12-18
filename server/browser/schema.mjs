// The journal of OpenLab's browser. Never edit a released migration: append a new one.
export const BROWSER_MIGRATIONS = [
  {
    version: 24,
    name: 'browser-log',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS browser_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          at TEXT NOT NULL,
          agent_id TEXT DEFAULT '',
          conversation_id TEXT DEFAULT '',
          run_id TEXT DEFAULT '',
          tool TEXT NOT NULL,
          tab INTEGER DEFAULT 0,
          url TEXT DEFAULT '',
          target TEXT DEFAULT '',
          outcome TEXT NOT NULL,
          consent TEXT DEFAULT '',
          detail TEXT DEFAULT '',
          shot TEXT DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_browser_log ON browser_log(at);
        CREATE INDEX IF NOT EXISTS idx_browser_log_run ON browser_log(run_id);
      `);
    },
  },
];
