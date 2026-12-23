// What an agent keeps besides its identity. Never edit a released migration: append a new one.
export const AGENT_MIGRATIONS = [
  {
    version: 25,
    name: 'agent-reasoning',
    up(db) {
      // How much this agent thinks before it answers; '' is the default of its model.
      if (
        !db
          .prepare('PRAGMA table_info(agents)')
          .all()
          .some((c) => c.name === 'reasoning')
      )
        db.exec("ALTER TABLE agents ADD COLUMN reasoning TEXT DEFAULT ''");
    },
  },
  {
    version: 27,
    name: 'agent-builder',
    up(db) {
      const has = new Set(
        db
          .prepare('PRAGMA table_info(agents)')
          .all()
          .map((c) => c.name)
      );
      // `system`: instructions added to the mission. `flow_json`: its blocks, in order. `helpers_json`: the
      // specialists it can hand work to. `perms_json`: a group of tools → 'read' or 'ask'.
      for (const [name, type] of [
        ['system', "TEXT DEFAULT ''"],
        ['flow_json', "TEXT DEFAULT '[]'"],
        ['helpers_json', "TEXT DEFAULT '[]'"],
        ['perms_json', "TEXT DEFAULT '{}'"],
      ])
        if (!has.has(name)) db.exec(`ALTER TABLE agents ADD COLUMN ${name} ${type}`);
      db.exec(`
        CREATE TABLE IF NOT EXISTS agent_versions (
          agent_id TEXT NOT NULL,
          n INTEGER NOT NULL,
          note TEXT DEFAULT '',
          spec_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (agent_id, n),
          FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS agent_drafts (
          id TEXT PRIMARY KEY,
          spec_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS agent_evals (
          agent_id TEXT PRIMARY KEY,
          cases_json TEXT NOT NULL,
          hash TEXT NOT NULL,
          frozen_at TEXT NOT NULL,
          results_json TEXT DEFAULT '[]',
          FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
        );
      `);
    },
  },
  {
    version: 34,
    name: 'agent-options',
    up(db) {
      const has = new Set(
        db
          .prepare('PRAGMA table_info(agents)')
          .all()
          .map((c) => c.name)
      );
      // `options_json`: the finer settings (options.mjs). `files_json`: what was last seen of each Markdown file.
      for (const [name, type] of [
        ['options_json', "TEXT DEFAULT '{}'"],
        ['files_json', "TEXT DEFAULT '{}'"],
        ['tool_notes', "TEXT DEFAULT ''"],
      ])
        if (!has.has(name)) db.exec(`ALTER TABLE agents ADD COLUMN ${name} ${type}`);
      // Earlier versions of the Markdown files. `author`: 'you' in OpenLab, 'file' changed outside, 'app' by OpenLab.
      db.exec(`
        CREATE TABLE IF NOT EXISTS workspace_history (
          path TEXT NOT NULL,
          n INTEGER NOT NULL,
          at TEXT NOT NULL,
          author TEXT NOT NULL,
          content TEXT NOT NULL,
          PRIMARY KEY (path, n)
        );
      `);
    },
  },
];
