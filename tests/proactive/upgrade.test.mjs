// A database of the published version (1.0.1, schema 7) opens with the proactive agent and loses nothing.
import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { LocalDB, MIGRATIONS, SCHEMA_VERSION } from '../../server/db.mjs';
import { proactivity } from '../../server/proactive/policy.mjs';
import { tempDir } from '../security/helpers.mjs';

it('upgrades a version 7 database, after a backup', () => {
  const dir = tempDir();
  const old = new LocalDB(dir, { migrations: MIGRATIONS.filter((m) => m.version <= 7) });
  expect(old.getSchemaVersion()).toBe(7);
  const project = { id: 'p' }; // written as that version did
  const conv = { id: 'c' };
  old.db.exec("INSERT INTO projects (id, name, system_prompt, created_at, updated_at) VALUES ('p', 'P', 'rule', '2026-01-01', '2026-01-01')");
  old.db.exec("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c', 'Avant', '2026-01-01', '2026-01-01'); INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES ('m', 'c', 'user', 'bonjour', '2026-01-01')");
  old.setSetting('toolPermissions', { mcp__x__y: 'always', connector_shell_exec: 'deny' });
  old.setSetting('privacy', { localOnlyMode: false, storeHistoryLocally: true, anonymizeLogs: true });
  old.db.exec(`INSERT INTO scheduled_tasks (id, name, prompt, cron_expr, project_id, model, created_at) VALUES ('t', 'Veille', 'p', '0 9 * * *', '${project.id}', 'ollama:x', '2026-01-01');
    INSERT INTO task_runs (id, task_id, status, started_at, finished_at, output, cost_usd) VALUES ('r1', 't', 'success', '2026-01-02', '2026-01-02', 'résultat', 0.5), ('r2', 't', 'running', '2026-01-03', NULL, '', NULL)`);
  old.close();

  const db = new LocalDB(dir);
  expect(db.getSchemaVersion()).toBe(SCHEMA_VERSION);
  expect(db.getConversation(conv.id).messages[0].content).toBe('bonjour');
  expect(db.getSetting('toolPermissions')).toEqual({ mcp__x__y: 'always', connector_shell_exec: 'deny' });
  expect(db.db.prepare("SELECT name, project_id, execution_mode, notify_policy, timeout_ms FROM scheduled_tasks WHERE id = 't'").get()).toEqual({ name: 'Veille', project_id: project.id, execution_mode: 'Auto', notify_policy: 'changes', timeout_ms: 600000 });
  expect(db.db.prepare('SELECT id, status, output_text, cost_usd FROM agent_runs ORDER BY id').all()).toEqual([
    { id: 'r1', status: 'succeeded', output_text: 'résultat', cost_usd: 0.5 },
    { id: 'r2', status: 'interrupted', output_text: '', cost_usd: null },
  ]);
  expect(db.db.prepare('SELECT COUNT(*) AS n FROM task_runs').get().n).toBe(2);
  // Nothing new starts, spends or reaches out until the user turns it on.
  expect(proactivity(db)).toMatchObject({ paused: false, heartbeat: { enabled: false }, delegation: { enabled: false }, routing: { mode: 'manual', fallback: false } });
  db.close();
  expect(fs.readdirSync(path.join(dir, 'backups')).some((f) => f.includes(`pre-v${SCHEMA_VERSION}`))).toBe(true);
  new LocalDB(dir).close(); // and opens again
});
