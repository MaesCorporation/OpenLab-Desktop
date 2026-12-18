// Tables of the projects. Never edit a released migration: append a new one.
const addColumn = (db, table, name, type) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
};

export const PROJECT_MIGRATIONS = [
  {
    version: 21,
    name: 'projects',
    up(db) {
      addColumn(db, 'projects', 'goal', "TEXT DEFAULT ''");
      addColumn(db, 'projects', 'status', "TEXT DEFAULT 'active'");
      addColumn(db, 'projects', 'color', "TEXT DEFAULT ''");
      // 0: kept in the project, never given to a model.
      addColumn(db, 'project_documents', 'in_context', 'INTEGER DEFAULT 1');
      addColumn(db, 'project_documents', 'updated_at', "TEXT DEFAULT ''");
      // The sound of a voice note, kept with the originals (server/storage/originals.mjs).
      addColumn(db, 'project_documents', 'audio_id', "TEXT DEFAULT ''");

      // An artifact used to be erased with its conversation. Both tables are written again without that
      // link: dropping the old one first would erase its versions, which still point to it.
      const before = db.prepare('SELECT (SELECT COUNT(*) FROM artifacts) AS a, (SELECT COUNT(*) FROM artifact_versions) AS v').get();
      db.exec(`
        CREATE TABLE artifacts_next (
          id TEXT PRIMARY KEY,
          conversation_id TEXT DEFAULT '',
          message_id TEXT DEFAULT '',
          title TEXT NOT NULL,
          type TEXT NOT NULL,
          language TEXT DEFAULT 'html',
          current_version INTEGER DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          project_id TEXT DEFAULT NULL,
          origin_title TEXT DEFAULT ''
        );
        INSERT INTO artifacts_next (id, conversation_id, message_id, title, type, language, current_version, created_at, updated_at, project_id)
          SELECT a.id, a.conversation_id, a.message_id, a.title, a.type, a.language, a.current_version, a.created_at, a.updated_at,
                 (SELECT c.project_id FROM conversations c JOIN projects p ON p.id = c.project_id WHERE c.id = a.conversation_id)
          FROM artifacts a;
        CREATE TABLE artifact_versions_next (
          id TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL,
          version INTEGER NOT NULL,
          content TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (artifact_id) REFERENCES artifacts_next(id) ON DELETE CASCADE
        );
        INSERT INTO artifact_versions_next (id, artifact_id, version, content, created_at)
          SELECT id, artifact_id, version, content, created_at FROM artifact_versions;
        DROP TABLE artifact_versions;
        DROP TABLE artifacts;
        ALTER TABLE artifacts_next RENAME TO artifacts;
        ALTER TABLE artifact_versions_next RENAME TO artifact_versions;
        CREATE INDEX IF NOT EXISTS idx_artifacts_project ON artifacts(project_id);
        CREATE INDEX IF NOT EXISTS idx_versions_artifact ON artifact_versions(artifact_id, version);
      `);
      const after = db.prepare('SELECT (SELECT COUNT(*) FROM artifacts) AS a, (SELECT COUNT(*) FROM artifact_versions) AS v').get();
      if (before.a !== after.a || before.v !== after.v) throw new Error(`artifacts: ${before.a}/${before.v} -> ${after.a}/${after.v}`);

      db.exec(`
        -- What happened in a project. Runs of agents are read from their own table.
        CREATE TABLE IF NOT EXISTS project_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id TEXT NOT NULL,
          at TEXT NOT NULL,
          event TEXT NOT NULL,
          subject TEXT DEFAULT '',
          ref_id TEXT DEFAULT '',
          detail TEXT DEFAULT '',
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_project_log ON project_log(project_id, at);

        -- definition_json is frozen by the first run: its hash is then in frozen_hash.
        CREATE TABLE IF NOT EXISTS studies (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          title TEXT NOT NULL,
          definition_json TEXT NOT NULL,
          status TEXT DEFAULT 'draft',
          message TEXT DEFAULT '',
          frozen_at TEXT DEFAULT '',
          frozen_hash TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS study_results (
          id TEXT PRIMARY KEY,
          study_id TEXT NOT NULL,
          model TEXT NOT NULL,
          case_id TEXT NOT NULL,
          turn INTEGER NOT NULL,
          at TEXT NOT NULL,
          answer TEXT DEFAULT '',
          error TEXT DEFAULT '',
          latency_ms INTEGER DEFAULT 0,
          tokens_out INTEGER DEFAULT 0,
          cost_usd REAL DEFAULT NULL,
          sources_json TEXT DEFAULT '[]',
          rating TEXT DEFAULT '',
          UNIQUE (study_id, model, case_id, turn),
          FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE
        );
      `);
    },
  },
];
