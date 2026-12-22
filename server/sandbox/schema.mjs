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
  {
    version: 30,
    name: 'freedom',
    up(db) {
      // `freedom_json`: how far it goes alone, and the limits its user set.
      for (const table of ['agents', 'research']) {
        const has = db
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .some((c) => c.name === 'freedom_json');
        if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN freedom_json TEXT DEFAULT ''`);
      }
      // What was done, asked or refused under that freedom, and the money spent under the cap.
      db.exec(`
        CREATE TABLE IF NOT EXISTS free_actions (
          id TEXT PRIMARY KEY,
          at TEXT NOT NULL,
          subject_kind TEXT NOT NULL,
          subject_id TEXT NOT NULL,
          author TEXT DEFAULT '',
          tool TEXT NOT NULL,
          what TEXT DEFAULT '',
          args TEXT DEFAULT '',
          decision TEXT NOT NULL,
          reason TEXT DEFAULT '',
          conversation_id TEXT DEFAULT '',
          run_id TEXT DEFAULT '',
          amount REAL DEFAULT 0,
          payee TEXT DEFAULT '',
          paid INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_free_actions ON free_actions(subject_kind, subject_id, at);
      `);
    },
  },
  {
    version: 31,
    name: 'mcp_boxes',
    up(db) {
      // What the user opened to a local MCP server: { hosts, folders, outside }. Nothing: a closed box.
      const has = db
        .prepare('PRAGMA table_info(mcp_servers)')
        .all()
        .some((c) => c.name === 'box_json');
      if (!has) db.exec("ALTER TABLE mcp_servers ADD COLUMN box_json TEXT DEFAULT ''");
      db.exec(`
        CREATE TABLE IF NOT EXISTS mcp_hosts (
          server_id TEXT NOT NULL,
          host TEXT NOT NULL,
          port INTEGER NOT NULL,
          ok INTEGER NOT NULL,
          why TEXT DEFAULT '',
          count INTEGER DEFAULT 1,
          last_at TEXT NOT NULL,
          PRIMARY KEY (server_id, host, port, ok)
        );
      `);
    },
  },
  {
    version: 32,
    name: 'made_files',
    up(db) {
      // The files an answer made, joined to it. `owner` is a chat, a study or a run; `previous_id` the version before.
      db.exec(`
        CREATE TABLE IF NOT EXISTS made_files (
          id TEXT PRIMARY KEY,
          owner TEXT NOT NULL,
          message_id TEXT DEFAULT '',
          name TEXT NOT NULL,
          size INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          version INTEGER DEFAULT 1,
          previous_id TEXT DEFAULT '',
          author TEXT DEFAULT '',
          model TEXT DEFAULT '',
          run_id TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_made_files ON made_files(owner, name, version);
      `);
    },
  },
  {
    version: 33,
    name: 'file_versions',
    up(db) {
      // `by_user`: changed by the user in OpenLab. `draft`: a try of an answer, shown apart and left out of the Library.
      const add = (table, column, type) => {
        const has = db
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .some((c) => c.name === column);
        if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      };
      add('kept_files', 'version', 'INTEGER DEFAULT 1');
      add('kept_files', 'previous_id', "TEXT DEFAULT ''");
      add('kept_files', 'author', "TEXT DEFAULT ''");
      add('kept_files', 'by_user', 'INTEGER DEFAULT 0');
      add('made_files', 'by_user', 'INTEGER DEFAULT 0');
      add('made_files', 'draft', 'INTEGER DEFAULT 0');
      // The words of a file, for the search; and who opened, changed or took it, never what it holds.
      db.exec(`
        CREATE TABLE IF NOT EXISTS file_texts (id TEXT PRIMARY KEY, text TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS file_journal (file_id TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL, who TEXT DEFAULT '');
        CREATE INDEX IF NOT EXISTS idx_file_journal ON file_journal(file_id);
        CREATE INDEX IF NOT EXISTS idx_made_previous ON made_files(previous_id);
        CREATE INDEX IF NOT EXISTS idx_kept_previous ON kept_files(previous_id);
      `);
    },
  },
];
