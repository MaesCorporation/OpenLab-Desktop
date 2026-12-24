// Studies led by a team: the shared file of each study is a journal of events. Never edit a released migration:
// append a new one.
export const RESEARCH_MIGRATIONS = [
  {
    version: 26,
    name: 'research',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS research (
          id TEXT PRIMARY KEY,
          project_id TEXT DEFAULT '',
          parent_id TEXT DEFAULT '',
          title TEXT NOT NULL,
          question TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          awaiting TEXT DEFAULT '',
          level TEXT DEFAULT 'balanced',
          orchestrator TEXT DEFAULT 'rules',
          orchestrator_model TEXT DEFAULT '',
          team_json TEXT NOT NULL DEFAULT '[]',
          use_json TEXT NOT NULL DEFAULT '{}',
          steps_json TEXT NOT NULL DEFAULT '[]',
          report_json TEXT NOT NULL DEFAULT '{}',
          artifact_id TEXT DEFAULT '',
          cap_usd REAL DEFAULT 0,
          max_minutes INTEGER DEFAULT 0,
          spent_usd REAL DEFAULT 0,
          cost_unknown INTEGER DEFAULT 0,
          elapsed_ms INTEGER DEFAULT 0,
          note TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          started_at TEXT DEFAULT '',
          finished_at TEXT DEFAULT '',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS research_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          study_id TEXT NOT NULL,
          at TEXT NOT NULL,
          kind TEXT NOT NULL,
          author TEXT DEFAULT '',
          target TEXT DEFAULT '',
          body TEXT DEFAULT '',
          data_json TEXT DEFAULT '{}',
          FOREIGN KEY (study_id) REFERENCES research(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS research_sources (
          study_id TEXT NOT NULL,
          n INTEGER NOT NULL,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          url TEXT DEFAULT '',
          snippet TEXT DEFAULT '',
          content TEXT DEFAULT '',
          found_by TEXT DEFAULT '',
          status TEXT DEFAULT 'added',
          at TEXT NOT NULL,
          PRIMARY KEY (study_id, n),
          FOREIGN KEY (study_id) REFERENCES research(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS research_files (
          study_id TEXT NOT NULL,
          name TEXT NOT NULL,
          author TEXT DEFAULT '',
          content TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (study_id, name),
          FOREIGN KEY (study_id) REFERENCES research(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS research_teams (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          team_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_research_events ON research_events(study_id, id);
        CREATE INDEX IF NOT EXISTS idx_research_project ON research(project_id);
      `);
    },
  },
  {
    version: 36,
    name: 'research_bases',
    up(db) {
      const has = new Set(
        db
          .prepare('PRAGMA table_info(research_sources)')
          .all()
          .map((c) => c.name)
      );
      // Where each source comes from, when it was published and read, and whether the text is whole or a summary.
      for (const c of ['base', 'published', 'read_at', 'extent', 'doi'])
        if (!has.has(c)) db.exec(`ALTER TABLE research_sources ADD COLUMN ${c} TEXT DEFAULT ''`);
      db.exec(`
        CREATE TABLE IF NOT EXISTS research_bases (
          id TEXT PRIMARY KEY,
          kind TEXT DEFAULT '',
          name TEXT DEFAULT '',
          enabled INTEGER,
          key_enc TEXT DEFAULT '',
          config_json TEXT DEFAULT '{}',
          last_ok TEXT DEFAULT '',
          last_error TEXT DEFAULT '',
          last_error_at TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 37,
    name: 'research_specialists',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS research_specialists (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          card_json TEXT NOT NULL,
          documents_json TEXT NOT NULL DEFAULT '[]',
          trial_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 38,
    name: 'research_facts',
    up(db) {
      const has = db
        .prepare('PRAGMA table_info(research)')
        .all()
        .some((c) => c.name === 'from_id');
      // The study a result was made from, when it is one.
      if (!has) db.exec("ALTER TABLE research ADD COLUMN from_id TEXT DEFAULT ''");
      // `n` is said F12 and never given twice in a study. `value` is empty for a fact without a figure. `before_json`: its
      // earlier versions; `deps_json`: the numbers of the facts it was added up from.
      db.exec(`
        CREATE TABLE IF NOT EXISTS research_facts (
          study_id TEXT NOT NULL,
          n INTEGER NOT NULL,
          key TEXT DEFAULT '',
          label TEXT NOT NULL,
          value REAL,
          unit TEXT DEFAULT '',
          date TEXT DEFAULT '',
          sources_json TEXT NOT NULL DEFAULT '[]',
          passage TEXT DEFAULT '',
          status TEXT NOT NULL,
          origin TEXT DEFAULT '',
          how TEXT DEFAULT '',
          why TEXT DEFAULT '',
          deps_json TEXT NOT NULL DEFAULT '[]',
          version INTEGER NOT NULL DEFAULT 1,
          before_json TEXT NOT NULL DEFAULT '[]',
          gone INTEGER NOT NULL DEFAULT 0,
          at TEXT NOT NULL,
          PRIMARY KEY (study_id, n),
          FOREIGN KEY (study_id) REFERENCES research(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_research_from ON research(from_id);
      `);
    },
  },
  {
    version: 39,
    name: 'research_recipes',
    up(db) {
      // The recipes of the user, made here or imported: data only.
      db.exec(`
        CREATE TABLE IF NOT EXISTS research_recipes (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          recipe_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
];
