// Tables of the imports. Never edit a released migration: append a new one.
export const IMPORT_MIGRATIONS = [
  {
    version: 22,
    name: 'imports',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS imports (
          id TEXT PRIMARY KEY,
          source TEXT NOT NULL,
          filename TEXT DEFAULT '',
          at TEXT NOT NULL,
          counts_json TEXT DEFAULT '{}',
          undone_at TEXT DEFAULT ''
        );
        -- What came in, under the name it had there (external_id) and the one it has here (local_id).
        CREATE TABLE IF NOT EXISTS import_items (
          import_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          external_id TEXT NOT NULL,
          local_id TEXT NOT NULL,
          PRIMARY KEY (kind, local_id),
          FOREIGN KEY (import_id) REFERENCES imports(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_import_items ON import_items(import_id);
      `);
    },
  },
];
