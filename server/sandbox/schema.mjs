// The boxes, what ran in them, and the files the user kept. Never edit a released migration: append a new one.
export const SANDBOX_MIGRATIONS = [
  {
    version: 29,
    name: 'sandbox',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS sandbox_boxes (
          id TEXT PRIMARY KEY,
          owner TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          used_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sandbox_runs (
          id TEXT PRIMARY KEY,
          box_id TEXT NOT NULL,
          owner TEXT NOT NULL,
          conversation_id TEXT DEFAULT '',
          agent_id TEXT DEFAULT '',
          run_id TEXT DEFAULT '',
          author TEXT DEFAULT '',
          model TEXT DEFAULT '',
          why TEXT DEFAULT '',
          language TEXT NOT NULL,
          code TEXT NOT NULL,
          isolation TEXT NOT NULL,
          limits_json TEXT NOT NULL,
          hosts_json TEXT DEFAULT '[]',
          requests_json TEXT DEFAULT '[]',
          files_json TEXT DEFAULT '[]',
          status TEXT NOT NULL,
          reason TEXT DEFAULT '',
          exit_code INTEGER,
          ms INTEGER DEFAULT 0,
          peak_memory INTEGER DEFAULT 0,
          output TEXT DEFAULT '',
          started_at TEXT NOT NULL,
          finished_at TEXT DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_sandbox_runs ON sandbox_runs(owner, started_at);
        CREATE TABLE IF NOT EXISTS kept_files (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          size INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          project_id TEXT DEFAULT '',
          origin TEXT NOT NULL,
          origin_id TEXT DEFAULT '',
          model TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
      `);
    },
  },
];
