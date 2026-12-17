// Tables of the API. Never edit a released migration: append a new one.
export const API_MIGRATIONS = [
  {
    version: 23,
    name: 'api-tokens',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS api_tokens (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          scopes_json TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          hint TEXT NOT NULL,
          remote INTEGER DEFAULT 0,
          created_at TEXT NOT NULL,
          expires_at TEXT DEFAULT NULL,
          last_used_at TEXT DEFAULT NULL,
          revoked_at TEXT DEFAULT NULL
        );
        CREATE TABLE IF NOT EXISTS api_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          token_id TEXT NOT NULL,
          at TEXT NOT NULL,
          method TEXT NOT NULL,
          path TEXT NOT NULL,
          status INTEGER NOT NULL,
          ms INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_api_log ON api_log(token_id, at);
      `);
    },
  },
];
