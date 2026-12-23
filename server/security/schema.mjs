// What the local account keeps besides its password. Never edit a released migration: append a new one.
export const ACCOUNT_MIGRATIONS = [
  {
    version: 28,
    name: 'account-comfort',
    up(db) {
      const has = new Set(
        db
          .prepare('PRAGMA table_info(local_account)')
          .all()
          .map((c) => c.name)
      );
      // stay_open: not asked again on this computer. on_sleep: locked with the computer. system_unlock: its own check is enough.
      for (const c of ['stay_open', 'on_sleep', 'system_unlock']) if (!has.has(c)) db.exec(`ALTER TABLE local_account ADD COLUMN ${c} INTEGER DEFAULT 0`);
      db.exec(
        "CREATE TABLE IF NOT EXISTS account_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, event TEXT NOT NULL, by_what TEXT NOT NULL DEFAULT '')"
      );
    },
  },
];
