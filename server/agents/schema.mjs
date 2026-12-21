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
];
