// The sessions of the Code mode: their folder, what the agent changed in it, and what ran there. Never edit a released
// migration: append a new one.
export const CODE_MIGRATIONS = [
  {
    version: 35,
    name: 'code-sessions',
    up(db) {
      const has = new Set(
        db
          .prepare('PRAGMA table_info(conversations)')
          .all()
          .map((c) => c.name)
      );
      if (!has.has('folder')) db.exec("ALTER TABLE conversations ADD COLUMN folder TEXT DEFAULT ''");
      if (!has.has('archived')) db.exec('ALTER TABLE conversations ADD COLUMN archived INTEGER DEFAULT 0');
      db.exec(`
        CREATE TABLE IF NOT EXISTS code_changes (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          folder TEXT NOT NULL,
          path TEXT NOT NULL,
          summary TEXT DEFAULT '',
          author TEXT NOT NULL,
          existed INTEGER NOT NULL,
          old_text TEXT NOT NULL,
          new_text TEXT NOT NULL,
          lines_json TEXT,
          added INTEGER DEFAULT 0,
          removed INTEGER DEFAULT 0,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          resolved_at TEXT DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_code_changes ON code_changes(conversation_id, created_at);
        CREATE TABLE IF NOT EXISTS code_runs (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          author TEXT NOT NULL,
          command TEXT NOT NULL,
          exit_code INTEGER,
          output TEXT DEFAULT '',
          ms INTEGER DEFAULT 0,
          at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_code_runs ON code_runs(conversation_id, at);
      `);
    },
  },
];
