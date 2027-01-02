import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { SecretBox, maskSecret, OS_PREFIX, VAULT_PREFIX } from './security/secretbox.mjs';
import { APP, env } from './config.mjs';
import { createBackup, dailyBackupDue, prepareDatabaseFile, rotateBackups } from './storage/backups.mjs';
import { tr } from './i18n.mjs';
import { AI_MIGRATIONS } from './ai/schema.mjs';
import { PROACTIVE_MIGRATIONS } from './proactive/schema.mjs';
import { PROJECT_MIGRATIONS } from './projects/schema.mjs';
import { IMPORT_MIGRATIONS } from './imports/schema.mjs';
import { API_MIGRATIONS } from './api/schema.mjs';
import { BROWSER_MIGRATIONS } from './browser/schema.mjs';
import { AGENT_MIGRATIONS } from './agents/schema.mjs';
import { SANDBOX_MIGRATIONS } from './sandbox/schema.mjs';
import { RESEARCH_MIGRATIONS } from './storage/old-studies.mjs';
import { ACCOUNT_MIGRATIONS } from './security/schema.mjs';

/** Standalone/dev default. The desktop app always passes its own folder (userData/openlab). */
const DEFAULT_DATA_DIR = env('DATA_DIR') || path.join(os.homedir(), `.${APP.id}-dev`);

/**
 * Databases created by older builds used another file name in the same folder:
 * rename them (with their -wal/-shm companions, which SQLite ties to the name).
 */
function adoptLegacyDatabaseFile(dataDir) {
  const target = path.join(dataDir, APP.databaseFile);
  if (fs.existsSync(target)) return null;
  for (const legacyName of APP.legacy.databaseFiles) {
    const legacy = path.join(dataDir, legacyName);
    if (!fs.existsSync(legacy)) continue;
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(legacy + suffix)) fs.renameSync(legacy + suffix, target + suffix);
    }
    return legacyName;
  }
  return null;
}

export function ensureDataDir(dir = DEFAULT_DATA_DIR) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * Versioned migrations, tracked with `PRAGMA user_version`.
 * Version 1 is the baseline schema created by `initSchema()` (idempotent, so
 * databases created before migrations existed are upgraded in place).
 * Never edit a released migration: append a new one.
 */
export const MIGRATIONS = [
  { version: 1, name: 'baseline', up() {} },
  {
    version: 2,
    name: 'security-defaults',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          device_type TEXT DEFAULT 'browser',
          token_hash TEXT NOT NULL UNIQUE,
          ip_address TEXT DEFAULT '',
          user_agent TEXT DEFAULT '',
          revoked INTEGER DEFAULT 0,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL
        );
      `);
      // The shell connector used to be enabled without the user's consent: turn it off.
      db.prepare("UPDATE connectors SET enabled = 0, status = 'disconnected' WHERE id = 'shell'").run();
      // The filesystem connector used to grant the whole home directory by default.
      const fsRow = db.prepare("SELECT config_json FROM connectors WHERE id = 'filesystem'").get();
      if (fsRow) {
        const cfg = JSON.parse(fsRow.config_json || '{}');
        const paths = Array.isArray(cfg.allowedPaths) ? cfg.allowedPaths : [];
        if (paths.length === 1 && path.resolve(paths[0]) === path.resolve(os.homedir())) {
          cfg.allowedPaths = [];
          db.prepare("UPDATE connectors SET config_json = ? WHERE id = 'filesystem'").run(JSON.stringify(cfg));
        }
      }
      // Remote control is now opt-in and uses per-device tokens: drop the shared token.
      const remoteRow = db.prepare("SELECT value FROM settings WHERE key = 'remote'").get();
      if (remoteRow) {
        const remote = JSON.parse(remoteRow.value || '{}');
        delete remote.token;
        delete remote.port;
        delete remote.tunnelUrl;
        remote.enabled = false;
        db.prepare("UPDATE settings SET value = ? WHERE key = 'remote'").run(JSON.stringify(remote));
      }
    },
  },
];

MIGRATIONS.push({
  version: 3,
  name: 'local-account',
  up(db) {
    // Optional local account (app lock). Holds no password: only the vault key
    // wrapped under scrypt(password) and scrypt(recovery code), both OS-encrypted.
    db.exec(`
      CREATE TABLE IF NOT EXISTS local_account (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        username TEXT NOT NULL,
        email TEXT DEFAULT '',
        kdf_json TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        recovery_salt TEXT NOT NULL,
        vault_by_password TEXT NOT NULL,
        vault_by_recovery TEXT NOT NULL,
        auto_lock_minutes INTEGER DEFAULT 15,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  },
});

MIGRATIONS.push({
  version: 4,
  name: 'usage-accounting',
  up(db) {
    const addColumn = (table, col, def) => {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    };
    // Prices are frozen at request time so history stays right when prices change.
    addColumn('usage_logs', 'tokens_cache_read', 'INTEGER DEFAULT 0');
    addColumn('usage_logs', 'tokens_cache_write', 'INTEGER DEFAULT 0');
    addColumn('usage_logs', 'tokens_reasoning', 'INTEGER DEFAULT 0');
    addColumn('usage_logs', 'price_in', 'REAL DEFAULT NULL');
    addColumn('usage_logs', 'price_out', 'REAL DEFAULT NULL');
    addColumn('usage_logs', 'price_cache_read', 'REAL DEFAULT NULL');
    addColumn('usage_logs', 'price_cache_write', 'REAL DEFAULT NULL');
    addColumn('usage_logs', 'price_source', "TEXT DEFAULT 'unknown'");
    addColumn('usage_logs', 'cost_known', 'INTEGER DEFAULT 1');
    addColumn('usage_logs', 'is_estimated', 'INTEGER DEFAULT 0');
    addColumn('usage_logs', 'source', "TEXT DEFAULT 'chat'");
    addColumn('usage_logs', 'message_id', "TEXT DEFAULT ''");
    // Rows written by the old fixed-tariff code have wrong costs: mark them estimated.
    db.exec("UPDATE usage_logs SET is_estimated = 1, price_source = 'legacy' WHERE price_in IS NULL AND is_local = 0");
    db.exec('CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_logs(created_at)');
    addColumn('messages', 'usage_json', "TEXT DEFAULT ''");

    // vLLM as a first-class local provider; local/cloud kind on every provider.
    db.prepare(
      "INSERT OR IGNORE INTO providers (id, name, type, base_url, api_key, enabled, config_json) VALUES ('vllm', 'vLLM (Local)', 'openai-compat', 'http://127.0.0.1:8000/v1', '', 1, '{\"kind\":\"local\"}')"
    ).run();
    const kinds = { ollama: 'local', lmstudio: 'local', llamacpp: 'local', vllm: 'local', custom: 'local' };
    for (const row of db.prepare('SELECT id, config_json FROM providers').all()) {
      const cfg = JSON.parse(row.config_json || '{}');
      if (!cfg.kind) {
        cfg.kind = kinds[row.id] || 'cloud';
        db.prepare('UPDATE providers SET config_json = ? WHERE id = ?').run(JSON.stringify(cfg), row.id);
      }
    }
    db.prepare("UPDATE providers SET name = 'Endpoint compatible OpenAI' WHERE id = 'custom' AND name LIKE 'Endpoint Personnalis%'").run();
  },
});

MIGRATIONS.push({
  version: 5,
  name: 'rag-scheduler-search',
  up(db) {
    const addColumn = (table, col, def) => {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    };
    addColumn('project_chunks', 'embed_kind', "TEXT DEFAULT 'hash'");
    addColumn('scheduled_tasks', 'timezone', "TEXT DEFAULT ''");
    addColumn('scheduled_tasks', 'catch_up', 'INTEGER DEFAULT 0');
    db.exec(`
      CREATE TABLE IF NOT EXISTS task_runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        trigger TEXT DEFAULT 'manual',
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT DEFAULT NULL,
        output TEXT DEFAULT '',
        conversation_id TEXT DEFAULT '',
        cost_usd REAL DEFAULT NULL,
        FOREIGN KEY (task_id) REFERENCES scheduled_tasks(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_task_runs_task ON task_runs(task_id, started_at);
    `);
    // The old "@daily at 9h" custom syntax is plain cron for croner; nothing to convert.
    // Web search: say honestly what DuckDuckGo instant answers are.
    db.prepare(
      "UPDATE connectors SET name = 'Recherche web', description = 'Recherche web via SearXNG (votre instance), Brave Search ou Tavily. Par défaut : réponses instantanées DuckDuckGo, encyclopédiques seulement (ce n’est pas un moteur de recherche complet).' WHERE id = 'web_search'"
    ).run();
  },
});

MIGRATIONS.push({
  version: 6,
  name: 'reasoning-output-budget',
  up(db) {
    // Reasoning models spend their thinking out of the same output budget (OpenRouter docs:
    // reasoning tokens count against max_tokens). The old default of 4096 left no room for
    // a full page after the thinking: raise it, but only where it was never changed.
    const row = db.prepare("SELECT value FROM settings WHERE key = 'assistant'").get();
    if (!row) return;
    const a = JSON.parse(row.value || '{}');
    if (a.maxTokens === 4096) {
      a.maxTokens = 16384;
      db.prepare("UPDATE settings SET value = ? WHERE key = 'assistant'").run(JSON.stringify(a));
    }
  },
});

MIGRATIONS.push({
  version: 7,
  name: 'output-budget-auto',
  up(db) {
    // No response limit by default (0 = Auto: the model's own maximum), like Open WebUI and
    // LibreChat. Only the former defaults are changed; a limit the user chose is kept.
    const row = db.prepare("SELECT value FROM settings WHERE key = 'assistant'").get();
    if (!row) return;
    const a = JSON.parse(row.value || '{}');
    if (a.maxTokens === 4096 || a.maxTokens === 16384) {
      a.maxTokens = 0;
      db.prepare("UPDATE settings SET value = ? WHERE key = 'assistant'").run(JSON.stringify(a));
    }
  },
});

MIGRATIONS.push(...PROACTIVE_MIGRATIONS, ...PROJECT_MIGRATIONS, ...IMPORT_MIGRATIONS, ...API_MIGRATIONS, ...BROWSER_MIGRATIONS, ...AGENT_MIGRATIONS, ...ACCOUNT_MIGRATIONS, ...RESEARCH_MIGRATIONS, ...SANDBOX_MIGRATIONS, ...AI_MIGRATIONS);

// Each part of OpenLab brings its own: they run in the order of their numbers, not of this list.
MIGRATIONS.sort((a, b) => a.version - b.version);

/** 'venice:deepseek-v4' → 'venice'. */
const providerOf = (model) => (String(model || '').includes(':') ? model.slice(0, model.indexOf(':')) : '');
const QUIET = ['pinned', 'project_id', 'model', 'provider', 'reasoning_effort', 'execution_mode', 'settings'];

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

const PROJECT_STATUS = ['active', 'paused', 'done'];

export class LocalDB {
  /**
   * @param {string} dataDir
   * @param {{ secretBox?: SecretBox, migrations?: typeof MIGRATIONS }} [opts]
   */
  constructor(dataDir = DEFAULT_DATA_DIR, opts = {}) {
    this.dataDir = ensureDataDir(dataDir);
    this.adoptedLegacyFile = adoptLegacyDatabaseFile(this.dataDir);
    this.dbPath = path.join(this.dataDir, APP.databaseFile);
    this.secretBox = opts.secretBox || SecretBox.fromKeyFile(this.dataDir);
    this.migrations = opts.migrations || MIGRATIONS;
    this.txDepth = 0;
    /** Password vault (local account), open only after a successful login. */
    this.vaultBox = null;
    /** Messages for the UI produced while opening (restore, recovery, backup). */
    this.notices = prepareDatabaseFile(this.dataDir, this.dbPath);
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    // NORMAL + WAL: committed transactions survive an application crash; at worst the
    // last ones are lost on an OS crash / power cut, never corrupted.
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.backupBeforeMigrations();
    this.initSchema();
    this.seedDefaults();
    this.runMigrations();
    this.encryptStoredKeys();
  }

  getSchemaVersion() {
    return this.db.prepare('PRAGMA user_version').get().user_version;
  }

  /** Snapshot an existing database before it is upgraded. */
  backupBeforeMigrations() {
    const target = this.migrations[this.migrations.length - 1].version;
    const current = this.getSchemaVersion();
    const hasTables = this.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get().n > 0;
    if (!hasTables || current >= target) return;
    const file = createBackup(this.db, this.dataDir, `pre-v${target}`);
    rotateBackups(this.dataDir);
    const name = path.basename(file);
    this.notices.push({
      id: 'pre-migration-backup',
      level: 'info',
      get message() {
        return tr(`Sauvegarde créée avant la mise à jour de la base : ${name}.`, `Backup created before the database update: ${name}.`);
      },
    });
  }

  runMigrations() {
    const current = this.getSchemaVersion();
    for (const m of this.migrations) {
      if (m.version <= current) continue;
      this.db.exec('BEGIN IMMEDIATE');
      try {
        m.up(this.db);
        this.db.exec(`PRAGMA user_version = ${m.version}`);
        this.db.exec('COMMIT');
      } catch (err) {
        try {
          if (this.db.isTransaction !== false) this.db.exec('ROLLBACK');
        } catch {
          // already rolled back by SQLite
        }
        throw new Error(tr(`Migration ${m.version} (${m.name}) échouée : ${err.message}`, `Migration ${m.version} (${m.name}) failed: ${err.message}`));
      }
    }
  }

  /** Run `fn` atomically. Re-entrant (nested calls use savepoints). */
  tx(fn) {
    const depth = this.txDepth++;
    const sp = `sp_${depth}`;
    this.db.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
    try {
      const out = fn();
      this.db.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
      return out;
    } catch (err) {
      // SQLite may already have rolled back by itself (SQLITE_FULL, SQLITE_IOERR…):
      // never let a failing ROLLBACK hide the original error.
      try {
        if (this.db.isTransaction !== false) {
          this.db.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}`);
          if (depth > 0) this.db.exec(`RELEASE ${sp}`);
        }
      } catch {
        // transaction already gone
      }
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  /** Daily snapshot with rotation; called at startup and periodically. */
  maybeDailyBackup() {
    const cfg = this.getSetting('backups', {}) || {};
    if (cfg.enabled === false) return null;
    if (!dailyBackupDue(this.dataDir)) return null;
    const file = createBackup(this.db, this.dataDir, 'daily');
    rotateBackups(this.dataDir, { keepDaily: Number(cfg.keepDaily) || 7 });
    return file;
  }

  close() {
    try {
      this.db.close();
    } catch {
      // already closed
    }
  }

  /** Encrypt any API key still stored in clear text (older databases). Idempotent. */
  encryptStoredKeys() {
    const rows = this.db.prepare("SELECT id, api_key FROM providers WHERE api_key IS NOT NULL AND api_key != ''").all();
    const upd = this.db.prepare('UPDATE providers SET api_key = ? WHERE id = ?');
    for (const r of rows) {
      if (!r.api_key.startsWith(OS_PREFIX) && !r.api_key.startsWith(VAULT_PREFIX)) upd.run(this.secretBox.encrypt(r.api_key), r.id);
    }
    // MCP environment values and headers. They use the OS key, not the account vault:
    // servers start with the computer, before anyone unlocks OpenLab.
    let sealed = 0;
    for (const r of this.db.prepare('SELECT id, env_json, headers_json FROM mcp_servers').all()) {
      const seal = (json) => {
        const map = JSON.parse(json || '{}');
        for (const [k, v] of Object.entries(map)) {
          if (!v || this.secretBox.isEncrypted(v)) continue;
          map[k] = this.secretBox.encrypt(String(v));
          sealed++;
        }
        return JSON.stringify(map);
      };
      this.db.prepare('UPDATE mcp_servers SET env_json = ?, headers_json = ? WHERE id = ?').run(seal(r.env_json), seal(r.headers_json), r.id);
    }
    if (sealed) {
      // The old pages of the file still hold the clear text until SQLite rewrites them.
      this.db.exec('VACUUM');
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    }
  }

  /** Values kept outside any table of their own (Telegram token…), encrypted with the OS key. '' removes. */
  setSecret(name, value) {
    if (!value) this.db.prepare('DELETE FROM secrets WHERE name = ?').run(name);
    else this.db.prepare('INSERT OR REPLACE INTO secrets (name, value, updated_at) VALUES (?, ?, ?)').run(name, this.secretBox.encrypt(value), new Date().toISOString());
  }

  getSecret(name) {
    const row = this.db.prepare('SELECT value FROM secrets WHERE name = ?').get(name);
    return row ? this.secretBox.decrypt(row.value) : '';
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        base_url TEXT NOT NULL,
        api_key TEXT DEFAULT '',
        enabled INTEGER DEFAULT 1,
        config_json TEXT DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        system_prompt TEXT DEFAULT '',
        default_model TEXT DEFAULT '',
        folder_path TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_documents (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        file_path TEXT DEFAULT '',
        mime_type TEXT DEFAULT 'text/plain',
        content TEXT NOT NULL,
        chunks_count INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS project_chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        vector_json TEXT NOT NULL,
        FOREIGN KEY (document_id) REFERENCES project_documents(id) ON DELETE CASCADE,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        project_id TEXT DEFAULT NULL,
        mode TEXT DEFAULT 'chat',
        model TEXT DEFAULT '',
        provider TEXT DEFAULT '',
        reasoning_effort TEXT DEFAULT 'Moyen',
        execution_mode TEXT DEFAULT 'Auto',
        icon_type TEXT DEFAULT 'chat',
        pinned INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        model TEXT DEFAULT '',
        provider TEXT DEFAULT '',
        tokens_in INTEGER DEFAULT 0,
        tokens_out INTEGER DEFAULT 0,
        cost_usd REAL DEFAULT 0,
        tool_calls_json TEXT DEFAULT '[]',
        attachments_json TEXT DEFAULT '[]',
        created_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        message_id UNINDEXED,
        conversation_id UNINDEXED,
        content
      );

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        message_id TEXT DEFAULT '',
        title TEXT NOT NULL,
        type TEXT NOT NULL,
        language TEXT DEFAULT 'html',
        current_version INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS artifact_versions (
        id TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (artifact_id) REFERENCES artifacts(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS mcp_servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        transport TEXT NOT NULL DEFAULT 'stdio',
        command TEXT DEFAULT '',
        args_json TEXT DEFAULT '[]',
        env_json TEXT DEFAULT '{}',
        url TEXT DEFAULT '',
        headers_json TEXT DEFAULT '{}',
        enabled INTEGER DEFAULT 1,
        auto_start INTEGER DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS connectors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT DEFAULT '',
        config_json TEXT DEFAULT '{}',
        permissions_json TEXT DEFAULT '{}',
        enabled INTEGER DEFAULT 0,
        status TEXT DEFAULT 'disconnected',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        instructions TEXT NOT NULL,
        triggers_json TEXT DEFAULT '[]',
        scripts_json TEXT DEFAULT '[]',
        connectors_json TEXT DEFAULT '[]',
        enabled INTEGER DEFAULT 1,
        is_builtin INTEGER DEFAULT 0,
        folder_path TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scheduled_tasks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        prompt TEXT NOT NULL,
        cron_expr TEXT NOT NULL,
        project_id TEXT DEFAULT NULL,
        model TEXT DEFAULT '',
        enabled INTEGER DEFAULT 1,
        last_run_at TEXT DEFAULT NULL,
        next_run_at TEXT DEFAULT NULL,
        last_status TEXT DEFAULT 'idle',
        last_output TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_logs (
        id TEXT PRIMARY KEY,
        conversation_id TEXT DEFAULT '',
        model TEXT NOT NULL,
        provider TEXT NOT NULL,
        is_local INTEGER DEFAULT 0,
        tokens_in INTEGER DEFAULT 0,
        tokens_out INTEGER DEFAULT 0,
        cost_usd REAL DEFAULT 0,
        latency_ms INTEGER DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        device_name TEXT NOT NULL,
        device_type TEXT DEFAULT 'browser',
        ip_address TEXT DEFAULT '',
        user_agent TEXT DEFAULT '',
        token TEXT NOT NULL,
        active INTEGER DEFAULT 1,
        last_seen_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  seedDefaults() {
    const now = new Date().toISOString();

    const defaultSettings = {
      profile: {
        fullName: '',
        nickname: '',
        role: '',
        email: '',
        avatarInitials: '',
        avatarColor: '#4B5563',
      },
      appearance: {
        theme: 'dark',
        accentColor: 'neutral',
        fontFamily: 'Inter',
        editorialFont: 'Newsreader',
        fontSize: 'medium',
        compactMode: false,
        traces: 'summary', // 'hidden' | 'summary' | 'detailed'
      },
      assistant: {
        globalInstructions:
          "Tu es un assistant IA précis, structuré et efficace. Réponds en français par défaut sauf demande contraire. Lorsque tu génères du code complet, des applications React, du HTML, du SVG ou des diagrammes Mermaid, encapsule-les proprement pour qu'ils s'affichent dans le panneau d'Artéfacts.",
        temperature: 0.7,
        maxTokens: 0,
        reasoningEffort: '',
        defaultModel: 'ollama:llama3.2',
        executionMode: 'Auto',
      },
      capabilities: {
        artifactsEnabled: true,
        codeExecutionEnabled: true,
        mcpEnabled: true,
        ragEnabled: true,
        voiceEnabled: true,
        webSearchEnabled: true,
      },
      notifications: {
        taskCompletion: true,
        soundEnabled: false,
        desktopAlerts: true,
      },
      privacy: {
        localOnlyMode: false,
        storeHistoryLocally: true,
      },
      wellness: {
        lateNightReminder: true,
        breakIntervalMinutes: 90,
      },
      remote: {
        enabled: false,
        tunnelProvider: 'none', // 'none' | 'cloudflare'
      },
      backups: {
        enabled: true,
        keepDaily: 7,
      },
      toolPermissions: {},
      codeWorkspace: {
        activeFolder: '',
        autoApproveReads: true,
        requireDiffApproval: true,
      },
    };

    const insertSetting = this.db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [key, val] of Object.entries(defaultSettings)) {
      insertSetting.run(key, JSON.stringify(val));
    }

    const defaultProviders = [
      { id: 'ollama', name: 'Ollama (Local)', type: 'ollama', base_url: 'http://127.0.0.1:11434', api_key: '', enabled: 1 },
      { id: 'lmstudio', name: 'LM Studio (Local)', type: 'openai-compat', base_url: 'http://127.0.0.1:1234/v1', api_key: 'lm-studio', enabled: 1 },
      { id: 'llamacpp', name: 'llama.cpp Server (Local)', type: 'openai-compat', base_url: 'http://127.0.0.1:8080/v1', api_key: '', enabled: 0 },
      { id: 'openrouter', name: 'OpenRouter', type: 'openrouter', base_url: 'https://openrouter.ai/api/v1', api_key: '', enabled: 1 },
      { id: 'anthropic', name: 'Anthropic', type: 'anthropic', base_url: 'https://api.anthropic.com/v1', api_key: '', enabled: 1 },
      { id: 'openai', name: 'OpenAI', type: 'openai', base_url: 'https://api.openai.com/v1', api_key: '', enabled: 1 },
      { id: 'gemini', name: 'Google Gemini', type: 'gemini', base_url: 'https://generativelanguage.googleapis.com/v1beta', api_key: '', enabled: 1 },
      { id: 'venice', name: 'Venice AI', type: 'venice', base_url: 'https://api.venice.ai/api/v1', api_key: '', enabled: 1 },
      { id: 'groq', name: 'Groq', type: 'openai-compat', base_url: 'https://api.groq.com/openai/v1', api_key: '', enabled: 1 },
      { id: 'mistral', name: 'Mistral AI', type: 'openai-compat', base_url: 'https://api.mistral.ai/v1', api_key: '', enabled: 1 },
      { id: 'deepseek', name: 'DeepSeek', type: 'openai-compat', base_url: 'https://api.deepseek.com/v1', api_key: '', enabled: 1 },
      { id: 'custom', name: 'Endpoint Personnalisé (OpenAI)', type: 'openai-compat', base_url: 'http://127.0.0.1:8000/v1', api_key: '', enabled: 0 },
    ];

    const insertProvider = this.db.prepare(
      'INSERT OR IGNORE INTO providers (id, name, type, base_url, api_key, enabled) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const p of defaultProviders) {
      insertProvider.run(p.id, p.name, p.type, p.base_url, p.api_key, p.enabled);
    }

    // Seed built-in Connectors
    const defaultConnectors = [
      {
        id: 'filesystem',
        name: 'Système de fichiers local',
        category: 'Système',
        description: 'Lecture, écriture, recherche et listing sécurisé dans les dossiers autorisés.',
        enabled: 1,
        status: 'connected',
        config_json: JSON.stringify({ allowedPaths: [] }),
      },
      {
        id: 'shell',
        name: 'Terminal & Commandes Locales',
        category: 'Système',
        description: 'Exécution de commandes PowerShell / Bash, chacune soumise à votre approbation.',
        enabled: 0,
        status: 'disconnected',
        config_json: JSON.stringify({}),
      },
      {
        id: 'web_search',
        name: 'Recherche Web (DuckDuckGo / API)',
        category: 'Web & Données',
        description: 'Recherche web instantanée et récupération de contenu de pages sans clé API obligatoire.',
        enabled: 1,
        status: 'connected',
        config_json: JSON.stringify({ engine: 'duckduckgo' }),
      },
      {
        id: 'http_rest',
        name: 'Client API REST & Webhooks',
        category: 'Intégrations',
        description: 'Appels HTTP/REST avec authentification Bearer/API Key et déclenchement de webhooks.',
        enabled: 1,
        status: 'connected',
        config_json: JSON.stringify({ timeoutMs: 15000 }),
      },
      {
        id: 'clipboard',
        name: 'Presse-papiers & Notifications OS',
        category: 'Productivité',
        description: 'Lire/écrire le presse-papiers et envoyer des notifications système natives.',
        enabled: 1,
        status: 'connected',
        config_json: JSON.stringify({}),
      },
      {
        id: 'sqlite_inspector',
        name: 'Inspecteur SQLite Local',
        category: 'Bases de données',
        description: 'Exécuter des requêtes SQL en lecture seule ou écriture sur des bases SQLite locales.',
        enabled: 0,
        status: 'disconnected',
        config_json: JSON.stringify({ dbPath: '' }),
      },
    ];

    const insertConnector = this.db.prepare(
      'INSERT OR IGNORE INTO connectors (id, name, category, description, config_json, permissions_json, enabled, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const c of defaultConnectors) {
      insertConnector.run(c.id, c.name, c.category, c.description, c.config_json, '{"read":true,"write":false}', c.enabled, c.status, now);
    }

    // Seed built-in Skills
    const defaultSkills = [
      {
        id: 'skill-architect',
        name: 'Architecte Full-Stack',
        description: 'Conçoit des architectures logicielles modulaires, schémas SQLite et APIs robustes.',
        instructions:
          'Analyse les besoins système, propose une architecture en couches claire (Frontend, API, Données), vérifie les contraintes de sécurité et génère des diagrammes Mermaid + code complet.',
        triggers: ['/architect', 'architecture', 'conception système'],
        connectors: ['filesystem'],
        enabled: 1,
        is_builtin: 1,
      },
      {
        id: 'skill-react-artifact',
        name: 'Studio Artéfact React & Tailwind',
        description: 'Crée des interfaces interactives React + Tailwind + Lucide compilées en direct.',
        instructions:
          'Génère un composant React complet et autonome dans un bloc ```tsx (ou ```jsx) utilisant Tailwind CSS et lucide-react, avec des données réalistes, des animations fluides et un design soigné.',
        triggers: ['/ui', '/artifact', 'interface react', 'dashboard'],
        connectors: [],
        enabled: 1,
        is_builtin: 1,
      },
      {
        id: 'skill-code-reviewer',
        name: 'Auditeur & Refactoring Code',
        description: 'Inspecte un dépôt local, détecte les failles de sécurité et propose des diffs propres.',
        instructions:
          'Lis les fichiers du workspace actif via les outils de fichiers, identifie les bugs, goulots d’étranglement et problèmes de sécurité, puis propose des corrections précises.',
        triggers: ['/review', 'audit code', 'refactor'],
        connectors: ['filesystem', 'shell'],
        enabled: 1,
        is_builtin: 1,
      },
    ];

    const insertSkill = this.db.prepare(
      'INSERT OR IGNORE INTO skills (id, name, description, instructions, triggers_json, scripts_json, connectors_json, enabled, is_builtin, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const s of defaultSkills) {
      insertSkill.run(
        s.id,
        s.name,
        s.description,
        s.instructions,
        JSON.stringify(s.triggers),
        '[]',
        JSON.stringify(s.connectors),
        s.enabled,
        s.is_builtin,
        '',
        now,
        now
      );
    }
  }

  // --- Settings ---
  getSetting(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value);
    } catch {
      return fallback;
    }
  }

  getAllSettings() {
    const rows = this.db.prepare('SELECT key, value FROM settings').all();
    const result = {};
    for (const r of rows) {
      try {
        result[r.key] = JSON.parse(r.value);
      } catch {
        result[r.key] = r.value;
      }
    }
    return result;
  }

  setSetting(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  }

  // --- Providers ---
  setVaultBox(box) {
    this.vaultBox = box;
  }

  hasLocalAccount() {
    try {
      return Boolean(this.db.prepare('SELECT 1 FROM local_account WHERE id = 1').get());
    } catch {
      return false;
    }
  }

  /** Decrypts a stored key whatever its layer; '' when it cannot be read (vault closed). */
  _readKey(stored) {
    if (!stored) return '';
    if (stored.startsWith(VAULT_PREFIX)) return this.vaultBox ? this.vaultBox.decrypt(stored) : '';
    if (stored.startsWith(OS_PREFIX)) return this.secretBox.decrypt(stored);
    return stored; // legacy plaintext (encrypted at startup)
  }

  /** Encrypts with the vault when a local account exists, otherwise with the OS key. */
  _writeKey(plain) {
    if (!plain) return '';
    if (this.hasLocalAccount()) {
      if (!this.vaultBox) throw Object.assign(new Error(tr('OpenLab est verrouillé.', 'OpenLab is locked.')), { status: 423 });
      return this.vaultBox.encrypt(plain);
    }
    return this.secretBox.encrypt(plain);
  }

  secretValues() {
    return this.db.prepare('SELECT value FROM secrets').all().map((r) => this.secretBox.decrypt(r.value));
  }

  /** Re-encrypt every readable provider key under the vault (account created or unlocked). */
  migrateProviderKeysToVault() {
    if (!this.vaultBox) return;
    const rows = this.db.prepare("SELECT id, api_key FROM providers WHERE api_key IS NOT NULL AND api_key != ''").all();
    const upd = this.db.prepare('UPDATE providers SET api_key = ? WHERE id = ?');
    for (const r of rows) {
      if (r.api_key.startsWith(VAULT_PREFIX)) continue;
      const plain = this._readKey(r.api_key);
      if (plain) upd.run(this.vaultBox.encrypt(plain), r.id);
    }
  }

  /** Back to the OS-protected key (account removed). */
  migrateProviderKeysToOs() {
    const rows = this.db.prepare("SELECT id, api_key FROM providers WHERE api_key LIKE 'enc:v2:%'").all();
    const upd = this.db.prepare('UPDATE providers SET api_key = ? WHERE id = ?');
    for (const r of rows) upd.run(this.secretBox.encrypt(this._readKey(r.api_key)), r.id);
    // Connector keys saved while the account existed are in the vault too.
    for (const c of this.db.prepare("SELECT id, config_json FROM connectors WHERE config_json LIKE '%enc:v2:%'").all()) {
      const cfg = JSON.parse(c.config_json);
      if (cfg.apiKeyEnc) cfg.apiKeyEnc = this.secretBox.encrypt(this._readKey(cfg.apiKeyEnc));
      for (const k of Object.keys(cfg.apiKeysEnc || {})) cfg.apiKeysEnc[k] = this.secretBox.encrypt(this._readKey(cfg.apiKeysEnc[k]));
      this.db.prepare('UPDATE connectors SET config_json = ? WHERE id = ?').run(JSON.stringify(cfg), c.id);
    }
  }

  /** Forgotten password and recovery code: these keys are unrecoverable, drop them. */
  deleteVaultProviderKeys() {
    this.db.prepare("UPDATE providers SET api_key = '' WHERE api_key LIKE 'enc:v2:%'").run();
  }

  /** Internal use only (router, catalog): API keys are decrypted. Never send this to a client. */
  listProviders() {
    return this.db.prepare('SELECT * FROM providers').all().map((p) => ({
      ...p,
      api_key: this._readKey(p.api_key),
      key_locked: Boolean(p.api_key) && p.api_key.startsWith(VAULT_PREFIX) && !this.vaultBox,
      enabled: Boolean(p.enabled),
      config: JSON.parse(p.config_json || '{}'),
    }));
  }

  /** Safe for clients: keys replaced by a mask and a `has_key` flag. */
  listProvidersPublic() {
    return this.listProviders().map(({ api_key, config_json, key_locked, ...p }) => ({
      ...p,
      api_key: '',
      api_key_masked: key_locked ? '🔒' : maskSecret(api_key),
      has_key: Boolean(api_key) || key_locked,
    }));
  }

  /**
   * `api_key` semantics: undefined → keep the stored key; '' → remove it; anything else → replace it.
   */
  upsertProvider(p) {
    const existing = this.db.prepare('SELECT api_key FROM providers WHERE id = ?').get(p.id);
    let storedKey = existing?.api_key || '';
    if (typeof p.api_key === 'string') storedKey = p.api_key.trim() ? this._writeKey(p.api_key.trim()) : '';
    this.db
      .prepare(
        'INSERT OR REPLACE INTO providers (id, name, type, base_url, api_key, enabled, config_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(p.id, p.name, p.type, p.base_url, storedKey, p.enabled ? 1 : 0, JSON.stringify(p.config || {}));
  }

  // --- Conversations & Messages ---
  listConversations(limit = 50) {
    return this.db
      .prepare(
        `SELECT c.*, a.name AS agent_name, a.avatar AS agent_avatar, a.status AS agent_status,
                CASE WHEN c.agent_id = '' THEN 0 ELSE (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'assistant' AND m.created_at > c.read_at) END AS unread
         FROM conversations c LEFT JOIN agents a ON a.id = c.agent_id AND c.agent_id != ''
         WHERE c.hidden = 0 ORDER BY c.pinned DESC, c.updated_at DESC LIMIT ?`
      )
      .all(limit)
      .map((c) => ({ ...c, pinned: Boolean(c.pinned), folder: JSON.parse(c.settings_json || '{}').folder?.path || '' }));
  }

  /** Everything in it was seen by the user. @returns {boolean} false when it already was */
  markConversationRead(id) {
    return this.db.prepare("UPDATE conversations SET read_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conversations.id AND m.role = 'assistant' AND m.created_at > conversations.read_at)").run(new Date().toISOString(), id).changes > 0;
  }

  getConversation(id) {
    const conv = this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    if (!conv) return null;
    const messages = this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(id)
      .map((m) => ({
        ...m,
        tool_calls: JSON.parse(m.tool_calls_json || '[]'),
        usage: m.usage_json ? JSON.parse(m.usage_json) : null,
        attachments: JSON.parse(m.attachments_json || '[]'),
        meta: m.meta_json ? JSON.parse(m.meta_json) : null,
      }));
    return { ...conv, pinned: Boolean(conv.pinned), settings: JSON.parse(conv.settings_json || '{}'), messages };
  }

  createConversation(data) {
    const now = new Date().toISOString();
    const id = data.id || crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO conversations (id, title, project_id, mode, model, provider, reasoning_effort, execution_mode, icon_type, pinned, agent_id, hidden, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        data.title || 'Nouvelle discussion',
        data.project_id || null,
        data.mode || 'chat',
        data.model || '',
        data.provider || providerOf(data.model),
        data.reasoning_effort || 'Moyen',
        data.execution_mode || 'Auto',
        data.icon_type || 'chat',
        data.pinned ? 1 : 0,
        data.agent_id || '',
        data.hidden ? 1 : 0,
        now,
        now
      );
    if (data.project_id) this.logProject(data.project_id, 'conversation_added', data.title || 'Nouvelle discussion', id);
    return this.getConversation(id);
  }

  updateConversation(id, patch) {
    const existing = this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    if (patch.project_id !== undefined && (patch.project_id || null) !== (existing.project_id || null)) this._moveConversation(existing, patch.project_id || null);
    if (patch.model && patch.provider === undefined) patch = { ...patch, provider: providerOf(patch.model) };
    const settings = patch.settings ? JSON.stringify({ ...JSON.parse(existing.settings_json || '{}'), ...patch.settings }) : existing.settings_json;
    this.db
      .prepare(
        `UPDATE conversations SET title = ?, project_id = ?, mode = ?, model = ?, provider = ?, reasoning_effort = ?, execution_mode = ?, icon_type = ?, pinned = ?, settings_json = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        patch.title ?? existing.title,
        patch.project_id !== undefined ? patch.project_id || null : existing.project_id,
        patch.mode ?? existing.mode,
        patch.model ?? existing.model,
        patch.provider ?? existing.provider,
        patch.reasoning_effort ?? existing.reasoning_effort,
        patch.execution_mode ?? existing.execution_mode,
        patch.icon_type ?? existing.icon_type,
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned,
        settings,
        // Pinning, filing or setting it up is not activity: the conversation keeps its place in time.
        Object.keys(patch).every((k) => QUIET.includes(k)) ? existing.updated_at : now,
        id
      );
    return this.getConversation(id);
  }

  /** Its artifacts follow it, unless they were put somewhere else. */
  _moveConversation(conv, to) {
    const from = conv.project_id || null;
    this.db.prepare('UPDATE artifacts SET project_id = ? WHERE conversation_id = ? AND project_id IS ?').run(to, conv.id, from);
    if (from) this.logProject(from, 'conversation_removed', conv.title, conv.id);
    if (to) this.logProject(to, 'conversation_added', conv.title, conv.id);
  }

  /** The messages go. The artifacts stay: in their project, or among all the artifacts. */
  deleteConversation(id) {
    this.tx(() => {
      this.db.prepare('DELETE FROM harness_turns WHERE conversation_id = ?').run(id);
      const conv = this.db.prepare('SELECT title, project_id FROM conversations WHERE id = ?').get(id);
      if (conv) {
        this.db
          .prepare("UPDATE artifacts SET conversation_id = '', message_id = '', origin_title = ?, project_id = COALESCE(project_id, ?) WHERE conversation_id = ?")
          .run(conv.title, conv.project_id, id);
        if (conv.project_id) this.logProject(conv.project_id, 'conversation_deleted', conv.title, id);
      }
      this.db.prepare('DELETE FROM messages_fts WHERE conversation_id = ?').run(id);
      this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    });
  }

  addMessage(msg) {
    const now = new Date().toISOString();
    const id = msg.id || crypto.randomUUID();
    this.tx(() => this._insertMessage(id, msg, now));
    return { ...msg, id, created_at: now };
  }

  /** What a model saw in a joined file, kept with the message as soon as it is known. */
  noteSeen(conversationId, attachmentId, seen) {
    for (const m of this.db.prepare('SELECT id, attachments_json FROM messages WHERE conversation_id = ? AND instr(attachments_json, ?) > 0').all(conversationId, attachmentId)) {
      const list = JSON.parse(m.attachments_json).map((a) => (a.id === attachmentId ? { ...a, seen } : a));
      this.db.prepare('UPDATE messages SET attachments_json = ? WHERE id = ?').run(JSON.stringify(list), m.id);
    }
  }

  /** Edited or retried message: the old ones go and the new one arrives together, or nothing changes. */
  replaceMessages(oldIds, msg) {
    const now = new Date().toISOString();
    this.tx(() => {
      for (const id of oldIds) {
        this.db.prepare('DELETE FROM messages_fts WHERE message_id = ?').run(id);
        this.db.prepare('DELETE FROM messages WHERE id = ?').run(id);
        this.db.prepare('DELETE FROM harness_turns WHERE id = ?').run(id);
      }
      this._insertMessage(msg.id, msg, now);
    });
  }

  _insertMessage(id, msg, now) {
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, role, content, model, provider, tokens_in, tokens_out, cost_usd, tool_calls_json, attachments_json, usage_json, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        msg.conversation_id,
        msg.role,
        msg.content,
        msg.model || '',
        msg.provider || '',
        msg.tokens_in || 0,
        msg.tokens_out || 0,
        msg.cost_usd || 0,
        JSON.stringify(msg.tool_calls || []),
        JSON.stringify(msg.attachments || []),
        msg.usage ? JSON.stringify(msg.usage) : '',
        msg.meta ? JSON.stringify(msg.meta) : '',
        now
      );
    this.db
      .prepare('INSERT INTO messages_fts (message_id, conversation_id, content) VALUES (?, ?, ?)')
      .run(id, msg.conversation_id, msg.content);
    this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, msg.conversation_id);
  }

  /**
   * Full-text search. Each result carries `snippet`: an excerpt where matches are
   * wrapped in \u0001 … \u0002 (control characters never typed by users), so the UI
   * can highlight them as text without ever interpreting HTML.
   */
  searchMessages(query) {
    if (!query || !query.trim()) return [];
    // Found by its name first: the one in the list, which may be in none of its messages once it was renamed.
    const inside = this._searchContents(query);
    const named = this.searchTitles(query).map((n) => inside.find((r) => r.conversation_id === n.conversation_id) || n);
    return [...named, ...inside.filter((r) => !named.includes(r))].slice(0, 30);
  }

  searchTitles(query, limit = 6) {
    const bare = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const words = bare(query).match(/[\p{L}\p{N}_]+/gu) || [];
    if (!words.length) return [];
    const found = [];
    for (const c of this.db.prepare('SELECT id, title, updated_at FROM conversations WHERE hidden = 0 ORDER BY updated_at DESC').iterate()) {
      const own = bare(c.title).match(/[\p{L}\p{N}_]+/gu) || [];
      if (!words.every((w) => own.some((o) => o.startsWith(w)))) continue;
      const m = this.db.prepare('SELECT id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY rowid DESC LIMIT 1').get(c.id);
      if (!m) continue;
      found.push({ message_id: m.id, conversation_id: c.id, conversation_title: c.title, role: m.role, content: m.content, created_at: m.created_at, snippet: m.content.replace(/\s+/g, ' ').slice(0, 120) });
      if (found.length >= limit) break;
    }
    return found;
  }

  _searchContents(query) {
    const words = query.match(/[\p{L}\p{N}_]+/gu) || [];
    if (words.length) {
      try {
        return this.db
          .prepare(
            `SELECT m.id as message_id, m.conversation_id, c.title as conversation_title, m.role, m.content, m.created_at,
                    snippet(messages_fts, 2, char(1), char(2), '…', 18) as snippet
             FROM messages_fts f
             JOIN messages m ON m.id = f.message_id
             JOIN conversations c ON c.id = m.conversation_id
             WHERE messages_fts MATCH ?
             ORDER BY bm25(messages_fts), m.created_at DESC LIMIT 30`
          )
          .all(words.slice(0, 12).map((w) => `"${w}"*`).join(' '));
      } catch {
        // fall through to LIKE
      }
    }
    const rows = this.db
      .prepare(
        `SELECT m.id as message_id, m.conversation_id, c.title as conversation_title, m.role, m.content, m.created_at
         FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         WHERE m.content LIKE ? OR c.title LIKE ?
         ORDER BY m.created_at DESC LIMIT 30`
      )
      .all(`%${query}%`, `%${query}%`);
    return rows.map((r) => ({ ...r, snippet: likeSnippet(r.content, query) }));
  }

  // --- Artifacts ---
  listArtifacts() {
    const rows = this.db.prepare('SELECT * FROM artifacts ORDER BY updated_at DESC').all();
    return rows.map((a) => ({
      ...a,
      versions: this.db
        .prepare('SELECT * FROM artifact_versions WHERE artifact_id = ? ORDER BY version ASC')
        .all(a.id),
    }));
  }

  upsertArtifact(art) {
    return this.tx(() => this._upsertArtifact(art));
  }

  _upsertArtifact(art) {
    const now = new Date().toISOString();
    const existing = art.id ? this.db.prepare('SELECT * FROM artifacts WHERE id = ?').get(art.id) : null;
    if (existing) {
      const current = this.db
        .prepare('SELECT content FROM artifact_versions WHERE artifact_id = ? ORDER BY version DESC LIMIT 1')
        .get(existing.id);
      if (current && current.content === art.content) return this.getArtifact(existing.id); // unchanged
      const nextVersion = existing.current_version + 1;
      this.db
        .prepare('UPDATE artifacts SET title = ?, type = ?, language = ?, current_version = ?, message_id = ?, updated_at = ? WHERE id = ?')
        .run(
          art.title || existing.title,
          art.type || existing.type,
          art.language || existing.language,
          nextVersion,
          art.message_id || existing.message_id,
          now,
          existing.id
        );
      this.db
        .prepare('INSERT INTO artifact_versions (id, artifact_id, version, content, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), existing.id, nextVersion, art.content, now);
      if (existing.project_id) this.logProject(existing.project_id, 'artifact_updated', art.title || existing.title, existing.id, `v${nextVersion}`);
      return this.getArtifact(existing.id);
    } else {
      const id = art.id || crypto.randomUUID();
      const projectId = art.project_id || this.db.prepare('SELECT project_id FROM conversations WHERE id = ?').get(art.conversation_id || '')?.project_id || null;
      this.db
        .prepare(
          'INSERT INTO artifacts (id, conversation_id, message_id, title, type, language, current_version, created_at, updated_at, project_id) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)'
        )
        .run(id, art.conversation_id || '', art.message_id || '', art.title, art.type, art.language || 'html', now, now, projectId);
      this.db
        .prepare('INSERT INTO artifact_versions (id, artifact_id, version, content, created_at) VALUES (?, ?, 1, ?, ?)')
        .run(crypto.randomUUID(), id, art.content, now);
      if (projectId) this.logProject(projectId, 'artifact_added', art.title, id);
      return this.getArtifact(id);
    }
  }

  getArtifact(id) {
    const a = this.db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id);
    if (!a) return null;
    a.versions = this.db.prepare('SELECT * FROM artifact_versions WHERE artifact_id = ? ORDER BY version ASC').all(id);
    return a;
  }

  deleteArtifact(id) {
    const a = this.db.prepare('SELECT title, project_id FROM artifacts WHERE id = ?').get(id);
    if (!a) return false;
    this.db.prepare('DELETE FROM artifacts WHERE id = ?').run(id);
    if (a.project_id) this.logProject(a.project_id, 'artifact_deleted', a.title, id);
    return true;
  }

  // --- Projects ---
  /** Those that moved last come first. */
  listProjects() {
    const documents = this.db.prepare('SELECT id, project_id, filename, file_path, mime_type, chunks_count, in_context, audio_id, created_at, updated_at FROM project_documents WHERE project_id = ? ORDER BY created_at');
    const activity = this.db.prepare(
      `SELECT MAX(at) AS at FROM (SELECT MAX(updated_at) AS at FROM conversations WHERE project_id = @id UNION ALL SELECT MAX(updated_at) FROM artifacts WHERE project_id = @id
         UNION ALL SELECT MAX(at) FROM project_log WHERE project_id = @id)`
    );
    return this.db
      .prepare('SELECT * FROM projects')
      .all()
      .map((p) => ({
        ...p,
        documents: documents.all(p.id).map((d) => ({ ...d, in_context: d.in_context !== 0, file_id: this.fileOfDocument(d) })),
        activity_at: [p.updated_at, activity.get({ id: p.id }).at].filter(Boolean).sort().at(-1),
      }))
      .sort((a, b) => b.activity_at.localeCompare(a.activity_at));
  }

  /** The file whose words are this document of a project, when it was kept. */
  fileOfDocument({ project_id, filename }) {
    return (
      this.db
        .prepare("SELECT id FROM kept_files k WHERE project_id = ? AND name = ? AND NOT EXISTS (SELECT 1 FROM kept_files n WHERE n.previous_id = k.id) ORDER BY created_at DESC LIMIT 1")
        .get(project_id, filename)?.id || ''
    );
  }

  hasProject(id) {
    return Boolean(id && this.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id));
  }

  /** Creates a project, or changes the fields given. */
  saveProject(p) {
    const now = new Date().toISOString();
    const id = p.id || crypto.randomUUID();
    const before = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    const row = Object.fromEntries(['name', 'description', 'goal', 'status', 'color', 'system_prompt', 'default_model', 'folder_path'].map((k) => [k, p[k] ?? before?.[k] ?? (k === 'status' ? 'active' : '')]));
    if (!PROJECT_STATUS.includes(row.status)) row.status = before?.status || 'active';
    const cols = Object.keys(row);
    this.tx(() => {
      if (before) this.db.prepare(`UPDATE projects SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...Object.values(row), now, id);
      else this.db.prepare(`INSERT INTO projects (id, ${cols.join(', ')}, created_at, updated_at) VALUES (?, ${cols.map(() => '?').join(', ')}, ?, ?)`).run(id, ...Object.values(row), now, now);
      if (!before) this.logProject(id, 'created', row.name);
      else if (before.status !== row.status) this.logProject(id, 'status', row.name, '', row.status);
      else if (cols.some((c) => row[c] !== (before[c] ?? ''))) this.logProject(id, 'changed', row.name);
    });
    return this.listProjects().find((x) => x.id === id);
  }

  /** Its documents, studies and journal go with it. Chats, artifacts, tasks and agents stay, without a project. */
  deleteProject(id) {
    this.tx(() => {
      for (const table of ['conversations', 'artifacts', 'scheduled_tasks']) this.db.prepare(`UPDATE ${table} SET project_id = NULL WHERE project_id = ?`).run(id);
      for (const a of this.db.prepare('SELECT id, project_ids_json FROM agents').all()) {
        const ids = JSON.parse(a.project_ids_json || '[]');
        if (ids.includes(id)) this.db.prepare('UPDATE agents SET project_ids_json = ? WHERE id = ?').run(JSON.stringify(ids.filter((x) => x !== id)), a.id);
      }
      this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    });
  }

  /** One line of the journal of a project. Nothing when the project is gone. */
  logProject(projectId, event, subject = '', refId = '', detail = '') {
    if (!this.hasProject(projectId)) return;
    this.db
      .prepare('INSERT INTO project_log (project_id, at, event, subject, ref_id, detail) VALUES (?, ?, ?, ?, ?, ?)')
      .run(projectId, new Date().toISOString(), event, String(subject).slice(0, 200), refId, String(detail).slice(0, 2000));
  }

  // --- Usage ---
  /**
   * @param {object} e
   * @param {object} e.usage   normalized usage (server/ai/usage.mjs)
   * @param {object|null} e.price  USD per million tokens, frozen in the row
   * @param {{costUsd:number|null, known:boolean}} e.cost
   * @returns {string} row id
   */
  logUsage(e) {
    const id = crypto.randomUUID();
    const u = e.usage || {};
    const p = e.price || null;
    this.db
      .prepare(
        `INSERT INTO usage_logs (id, conversation_id, message_id, model, provider, is_local, tokens_in, tokens_out, tokens_cache_read, tokens_cache_write,
           tokens_reasoning, cost_usd, cost_known, price_in, price_out, price_cache_read, price_cache_write, price_source, is_estimated, source, latency_ms, created_at,
           route, prefix_hash, prefix_chars, tools_sent, rounds)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        e.conversation_id || '',
        e.message_id || '',
        e.model,
        e.provider,
        e.is_local ? 1 : 0,
        u.input || 0,
        u.output || 0,
        u.cacheRead || 0,
        u.cacheWrite || 0,
        u.reasoning || 0,
        e.cost?.costUsd ?? 0,
        e.cost?.known === false ? 0 : 1,
        p && Number.isFinite(p.in) ? p.in : null,
        p && Number.isFinite(p.out) ? p.out : null,
        p && Number.isFinite(p.cacheRead) ? p.cacheRead : null,
        p && Number.isFinite(p.cacheWrite) ? p.cacheWrite : null,
        e.price_source || 'unknown',
        u.estimated ? 1 : 0,
        e.source || 'chat',
        e.latency_ms || 0,
        new Date().toISOString(),
        e.route || (e.is_local ? 'local' : 'api'),
        e.prefix?.hash || '',
        e.prefix?.chars || 0,
        e.prefix?.tools || 0,
        e.rounds || 0
      );
    return id;
  }

  attachUsageToMessage(usageLogId, messageId) {
    if (usageLogId) this.db.prepare('UPDATE usage_logs SET message_id = ? WHERE id = ?').run(messageId, usageLogId);
  }

  /** Start of the current local day / month as ISO strings. */
  static periodStart(period, now = new Date()) {
    const d = new Date(now);
    if (period === 'day') {
      d.setHours(0, 0, 0, 0);
      return d.toISOString();
    }
    if (period === 'month') {
      d.setHours(0, 0, 0, 0);
      d.setDate(1);
      return d.toISOString();
    }
    if (period === '7d' || period === '30d') {
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (period === '7d' ? 6 : 29));
      return d.toISOString();
    }
    return '1970-01-01T00:00:00.000Z';
  }

  conversationCostUsd(id) {
    return this.db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_logs WHERE conversation_id = ?').get(id).c;
  }

  getMonthCostUsd() {
    return this.db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_logs WHERE created_at >= ?').get(LocalDB.periodStart('month')).c;
  }

  /**
   * @param {{period?:'day'|'7d'|'30d'|'month'|'all'}} [opts]
   */
  getUsageStats({ period = '30d' } = {}) {
    const since = LocalDB.periodStart(period);
    const agg = (where, ...params) =>
      this.db
        .prepare(
          `SELECT COUNT(*) AS requests,
             COALESCE(SUM(tokens_in), 0) AS tokens_in,
             COALESCE(SUM(tokens_out), 0) AS tokens_out,
             COALESCE(SUM(tokens_cache_read), 0) AS tokens_cache_read,
             COALESCE(SUM(tokens_cache_write), 0) AS tokens_cache_write,
             COALESCE(SUM(cost_usd), 0) AS cost_usd,
             ${['local', 'api', 'subscription'].map((r) => `COALESCE(SUM(CASE WHEN route = '${r}' THEN tokens_in + tokens_out + tokens_cache_read + tokens_cache_write ELSE 0 END), 0) AS ${r}_tokens`).join(',\n             ')},
             COALESCE(SUM(is_estimated), 0) AS estimated,
             COALESCE(SUM(CASE WHEN cost_known = 0 THEN 1 ELSE 0 END), 0) AS unknown_cost
           FROM usage_logs ${where}`
        )
        .get(...params);

    const summary = agg('WHERE created_at >= ?', since);
    const today = agg('WHERE created_at >= ?', LocalDB.periodStart('day'));
    const month = agg('WHERE created_at >= ?', LocalDB.periodStart('month'));

    const group = (cols) =>
      this.db
        .prepare(
          // By route too: one old line said to be local must not make all the others free.
          `SELECT ${cols}, route, is_local, COUNT(*) AS requests,
             SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out,
             SUM(tokens_cache_read) AS tokens_cache_read, SUM(tokens_cache_write) AS tokens_cache_write,
             SUM(cost_usd) AS cost_usd, SUM(is_estimated) AS estimated,
             SUM(CASE WHEN cost_known = 0 THEN 1 ELSE 0 END) AS unknown_cost
           FROM usage_logs WHERE created_at >= ? GROUP BY ${cols}, route, is_local ORDER BY cost_usd DESC, tokens_in + tokens_out DESC LIMIT 50`
        )
        .all(since);

    // 14 local days, oldest first (bucketed in JS to follow the machine's time zone).
    const days = [];
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i--) {
      const d = new Date(base);
      d.setDate(d.getDate() - i);
      days.push({ day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, start: d.getTime(), local_tokens: 0, api_tokens: 0, subscription_tokens: 0, cost_usd: 0 });
    }
    const rows = this.db
      .prepare('SELECT created_at, route, tokens_in + tokens_out + tokens_cache_read + tokens_cache_write AS t, cost_usd FROM usage_logs WHERE created_at >= ?')
      .all(new Date(days[0].start).toISOString());
    for (const r of rows) {
      const ts = Date.parse(r.created_at);
      for (let i = days.length - 1; i >= 0; i--) {
        if (ts >= days[i].start) {
          days[i][`${r.route}_tokens`] += r.t;
          days[i].cost_usd += r.cost_usd;
          break;
        }
      }
    }

    return {
      period,
      summary,
      today,
      month,
      byDay: days.map(({ start, ...d }) => d),
      byModel: group('provider, model'),
      byProvider: group('provider'),
    };
  }

  // --- Paired devices (Remote Control) ---
  createDevice({ name, device_type = 'browser', token_hash, ip_address = '', user_agent = '' }) {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.db
      .prepare(
        'INSERT INTO devices (id, name, device_type, token_hash, ip_address, user_agent, revoked, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)'
      )
      .run(id, String(name || 'Appareil').slice(0, 80), device_type, token_hash, ip_address, String(user_agent).slice(0, 200), now, now);
    return this.db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
  }

  findDeviceByTokenHash(hash) {
    return this.db.prepare('SELECT * FROM devices WHERE token_hash = ? AND revoked = 0').get(hash) || null;
  }

  touchDevice(id, ip = '') {
    this.db.prepare('UPDATE devices SET last_seen_at = ?, ip_address = ? WHERE id = ?').run(new Date().toISOString(), ip, id);
  }

  /** Never exposes token hashes. */
  listDevices() {
    return this.db
      .prepare(
        'SELECT id, name, device_type, ip_address, user_agent, created_at, last_seen_at FROM devices WHERE revoked = 0 ORDER BY last_seen_at DESC'
      )
      .all();
  }

  revokeDevice(id) {
    this.db.prepare('UPDATE devices SET revoked = 1 WHERE id = ?').run(id);
  }

  revokeAllDevices() {
    this.db.prepare('UPDATE devices SET revoked = 1').run();
  }

  // --- Legacy sessions table (kept for old databases, no longer used for auth) ---
  registerSession(sess) {
    const now = new Date().toISOString();
    const id = sess.id || crypto.randomUUID();
    this.db
      .prepare(
        'INSERT OR REPLACE INTO sessions (id, device_name, device_type, ip_address, user_agent, token, active, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)'
      )
      .run(id, sess.device_name, sess.device_type || 'browser', sess.ip_address || '', sess.user_agent || '', sess.token, now, now);
    return id;
  }

  listSessions() {
    return this.db.prepare('SELECT * FROM sessions WHERE active = 1 ORDER BY last_seen_at DESC').all();
  }

  revokeSession(id) {
    this.db.prepare('UPDATE sessions SET active = 0 WHERE id = ?').run(id);
  }
}

/** Excerpt around the first case-insensitive occurrence, with \u0001/\u0002 markers. */
export function likeSnippet(content, query) {
  const text = String(content || '');
  const q = String(query || '').trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return text.slice(0, 160);
  const from = Math.max(0, i - 60);
  const to = Math.min(text.length, i + q.length + 80);
  return (from > 0 ? '…' : '') + text.slice(from, i) + '\u0001' + text.slice(i, i + q.length) + '\u0002' + text.slice(i + q.length, to) + (to < text.length ? '…' : '');
}
