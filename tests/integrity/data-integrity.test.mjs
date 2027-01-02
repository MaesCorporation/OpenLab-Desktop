// Data integrity under failures: crashes, full disk, locked database,
// corruption, interrupted migration, restore, legacy import.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { LocalDB, MIGRATIONS, SCHEMA_VERSION } from '../../server/db.mjs';
import { createBackup, listBackups, quickCheck, scheduleRestore, writeFileAtomic } from '../../server/storage/backups.mjs';
import { tempDir } from '../security/helpers.mjs';

const require = createRequire(import.meta.url);
const { portableDir, resolveDataDir } = require('../../electron/data-dir.cjs');
const APP = require('../../openlab.config.json');

const dbFile = (dir) => path.join(dir, APP.databaseFile);
const countMessages = (db) => db.db.prepare('SELECT count(*) AS n FROM messages').get().n;
const countFts = (db) => db.db.prepare('SELECT count(*) AS n FROM messages_fts').get().n;

function sqliteCode(err) {
  return `${err?.errcode ?? ''} ${err?.errstr ?? ''} ${err?.message ?? ''}`;
}

describe('the order of the migrations', () => {
  it('follows their numbers, whatever part of OpenLab brings them', () => {
    const order = MIGRATIONS.map((m) => m.version);
    expect(order).toEqual([...new Set(order)].sort((a, b) => a - b));
    expect(SCHEMA_VERSION).toBe(Math.max(...order));
  });
});

describe('crash safety (SIGKILL during writes)', () => {
  it('never loses a committed message and never corrupts the database', async () => {
    const dir = tempDir();
    let lastCommitted = 0;
    for (let round = 0; round < 8; round++) {
      const child = spawn(process.execPath, [path.join(__dirname, 'writer-child.mjs'), dir], { stdio: ['ignore', 'pipe', 'ignore'] });
      let buf = '';
      child.stdout.on('data', (c) => {
        buf += c;
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const l of lines) if (l.trim()) lastCommitted = Math.max(lastCommitted, Number(l));
      });
      // On a busy computer, the writer may not have created the database yet.
      for (let i = 0; i < 200 && !fs.existsSync(dbFile(dir)); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 300 + Math.floor(Math.random() * 400)));
      child.kill('SIGKILL');
      await new Promise((r) => child.on('exit', r));

      expect(quickCheck(dbFile(dir))).toBe('ok');
      const db = new LocalDB(dir);
      const n = countMessages(db);
      expect(n).toBeGreaterThanOrEqual(lastCommitted);
      // addMessage is transactional: message and search index stay in sync.
      expect(countFts(db)).toBe(n);
      db.close();
    }
    expect(lastCommitted).toBeGreaterThan(0);
  }, 60_000);
});

describe('full disk', () => {
  it('fails cleanly with SQLITE_FULL, keeps earlier data and the index consistent', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    const conv = db.createConversation({ title: 'full' });
    db.addMessage({ conversation_id: conv.id, role: 'user', content: 'avant' });
    const pages = db.db.prepare('PRAGMA page_count').get().page_count;
    db.db.exec(`PRAGMA max_page_count = ${pages + 3}`);
    let error = null;
    for (let i = 0; i < 200 && !error; i++) {
      try {
        db.addMessage({ conversation_id: conv.id, role: 'user', content: 'y'.repeat(20_000) });
      } catch (e) {
        error = e;
      }
    }
    expect(error).not.toBeNull();
    expect(sqliteCode(error)).toMatch(/full|13/i);
    expect(countFts(db)).toBe(countMessages(db));
    db.close();
    expect(quickCheck(dbFile(dir))).toBe('ok');
    const again = new LocalDB(dir);
    expect(again.db.prepare("SELECT count(*) AS n FROM messages WHERE content = 'avant'").get().n).toBe(1);
    again.close();
  });
});

describe('locked database', () => {
  it('waits, then reports SQLITE_BUSY without damage; writes resume once unlocked', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    const conv = db.createConversation({ title: 'lock' });
    db.db.exec('PRAGMA busy_timeout = 200');
    const other = new DatabaseSync(dbFile(dir));
    other.exec('BEGIN EXCLUSIVE');
    let error = null;
    try {
      db.addMessage({ conversation_id: conv.id, role: 'user', content: 'pendant le verrou' });
    } catch (e) {
      error = e;
    }
    expect(error).not.toBeNull();
    expect(sqliteCode(error)).toMatch(/busy|locked|5/i);
    other.exec('ROLLBACK');
    other.close();
    db.addMessage({ conversation_id: conv.id, role: 'user', content: 'après' });
    expect(countMessages(db)).toBe(1);
    db.close();
    expect(quickCheck(dbFile(dir))).toBe('ok');
  });
});

function corrupt(file) {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r+');
  // Overwrite the header and a chunk of the first pages.
  fs.writeSync(fd, Buffer.alloc(Math.min(size, 8192), 0x5a), 0, Math.min(size, 8192), 0);
  fs.closeSync(fd);
}

describe('corruption recovery', () => {
  it('moves a corrupt database aside and restores the newest valid backup', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    const conv = db.createConversation({ title: 'sauvegardée' });
    db.addMessage({ conversation_id: conv.id, role: 'user', content: 'dans la sauvegarde' });
    createBackup(db.db, dir, 'daily');
    db.close();
    corrupt(dbFile(dir));

    const recovered = new LocalDB(dir);
    expect(recovered.notices.map((n) => n.id)).toContain('recovered');
    expect(recovered.listConversations().map((c) => c.title)).toContain('sauvegardée');
    expect(fs.readdirSync(path.join(dir, 'corrupt')).length).toBeGreaterThan(0);
    recovered.close();
  });

  it('without a backup, keeps the corrupt file aside and starts empty (never deletes it)', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    db.createConversation({ title: 'perdue' });
    db.close();
    corrupt(dbFile(dir));
    const fresh = new LocalDB(dir);
    expect(fresh.notices.map((n) => n.id)).toContain('recovered-empty');
    expect(fresh.listConversations()).toHaveLength(0);
    const kept = fs.readdirSync(path.join(dir, 'corrupt')).filter((f) => f.endsWith('.sqlite'));
    expect(kept.length).toBe(1);
    fresh.close();
  });
});

describe('migrations', () => {
  it('backs up before migrating and rolls back an interrupted migration', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    db.createConversation({ title: 'avant migration' });
    db.close();

    const failing = [
      ...MIGRATIONS,
      {
        version: SCHEMA_VERSION + 1,
        name: 'boom',
        up(raw) {
          raw.exec("UPDATE conversations SET title = 'modifiée'");
          throw new Error('panne simulée');
        },
      },
    ];
    expect(() => new LocalDB(dir, { migrations: failing })).toThrow(/panne simulée/);
    expect(listBackups(dir).some((b) => b.reason === `pre-v${SCHEMA_VERSION + 1}`)).toBe(true);

    const after = new LocalDB(dir);
    expect(after.getSchemaVersion()).toBe(SCHEMA_VERSION);
    expect(after.listConversations()[0].title).toBe('avant migration');
    after.close();
  });
});

describe('restore from a backup', () => {
  it('applies a scheduled restore at next start and keeps the replaced database', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    db.createConversation({ title: 'A' });
    const file = createBackup(db.db, dir, 'manual');
    db.createConversation({ title: 'B' });
    scheduleRestore(dir, path.basename(file));
    db.close();

    const restored = new LocalDB(dir);
    expect(restored.notices.map((n) => n.id)).toContain('restored');
    expect(restored.listConversations().map((c) => c.title)).toEqual(['A']);
    expect(listBackups(dir).some((b) => b.reason === 'before-restore')).toBe(true);
    restored.close();
  });

  it('refuses to schedule an unreadable backup', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    const file = createBackup(db.db, dir, 'manual');
    db.close();
    corrupt(file);
    expect(() => scheduleRestore(dir, path.basename(file))).toThrow(/illisible/);
  });
});

describe('legacy data', () => {
  it('renames an old database file in place, with its WAL', () => {
    const dir = tempDir();
    const old = new DatabaseSync(path.join(dir, 'claude_local.sqlite'));
    old.exec('CREATE TABLE t(x); INSERT INTO t VALUES (1);');
    old.close();
    const db = new LocalDB(dir);
    expect(db.adoptedLegacyFile).toBe('claude_local.sqlite');
    expect(fs.existsSync(path.join(dir, 'claude_local.sqlite'))).toBe(false);
    expect(db.db.prepare('SELECT x FROM t').get().x).toBe(1);
    db.close();
  });

  it('imports the newest legacy folder by copy, never touching the original', () => {
    const appData = tempDir();
    const home = tempDir();
    const userData = path.join(appData, 'OpenLab');
    const older = path.join(home, '.claude-desktop-local');
    const newer = path.join(appData, 'openlab-desktop', 'claude-local-data');
    for (const [d, title] of [
      [older, 'ancienne'],
      [newer, 'récente'],
    ]) {
      fs.mkdirSync(d, { recursive: true });
      const raw = new DatabaseSync(path.join(d, 'claude_local.sqlite'));
      raw.exec(`CREATE TABLE marker(v TEXT); INSERT INTO marker VALUES ('${title}');`);
      raw.close();
    }
    const past = new Date(Date.now() - 86400_000);
    fs.utimesSync(path.join(older, 'claude_local.sqlite'), past, past);

    const res = resolveDataDir(APP, { userData, appData, home });
    expect(res.importedFrom).toBe(newer);
    expect(res.otherLegacyDirs).toEqual([older]);
    expect(fs.existsSync(path.join(newer, 'claude_local.sqlite'))).toBe(true);
    const db = new LocalDB(res.dataDir);
    expect(db.db.prepare('SELECT v FROM marker').get().v).toBe('récente');
    db.close();
    expect(fs.existsSync(path.join(res.dataDir, 'IMPORTED_FROM.txt'))).toBe(true);

    // Second launch: nothing imported again.
    expect(resolveDataDir(APP, { userData, appData, home }).importedFrom).toBeNull();
  });

  it('unzipped on Windows, the data stays beside the program; installed or read-only, it does not', () => {
    const here = tempDir();
    const at = (more = {}) => portableDir({ platform: 'win32', exe: path.join(here, 'OpenLab.exe'), packaged: true, ...more });
    expect(at()).toBe(path.join(here, 'OpenLab-Donnees'));
    expect(fs.readdirSync(path.join(here, 'OpenLab-Donnees'))).toEqual([]);
    expect(at({ platform: 'linux' })).toBe('');
    expect(at({ packaged: false })).toBe('');
    fs.writeFileSync(path.join(here, 'Uninstall OpenLab.exe'), '');
    expect(at()).toBe('');
    // Nothing is left in a folder that cannot be written: here, a file stands where the folder should be.
    const locked = tempDir();
    fs.writeFileSync(path.join(locked, 'OpenLab-Donnees'), '');
    expect(portableDir({ platform: 'win32', exe: path.join(locked, 'OpenLab.exe'), packaged: true })).toBe('');
    expect(portableDir({ platform: 'win32', exe: path.join(locked, 'absent', 'OpenLab.exe'), packaged: true })).toBe('');
    expect(fs.existsSync(path.join(locked, 'absent'))).toBe(false);
  });

  it('isolated test profiles never import real data', () => {
    const appData = tempDir();
    const legacy = path.join(appData, 'claude-desktop-local', 'claude-local-data');
    fs.mkdirSync(legacy, { recursive: true });
    new DatabaseSync(path.join(legacy, 'claude_local.sqlite')).close();
    const res = resolveDataDir(APP, { userData: path.join(appData, 'x'), appData, home: tempDir(), allowImport: false });
    expect(res.importedFrom).toBeNull();
  });
});

describe('atomic file writes', () => {
  it('replaces content in one step and leaves no temp files', () => {
    const dir = tempDir();
    const f = path.join(dir, 'config.json');
    writeFileAtomic(f, '{"v":1}');
    writeFileAtomic(f, '{"v":2}');
    expect(fs.readFileSync(f, 'utf-8')).toBe('{"v":2}');
    expect(fs.readdirSync(dir)).toEqual(['config.json']);
  });
});

describe('daily backups', () => {
  it('creates one per day at most and rotates them', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    expect(db.maybeDailyBackup()).not.toBeNull();
    expect(db.maybeDailyBackup()).toBeNull();
    expect(listBackups(dir).filter((b) => b.reason === 'daily')).toHaveLength(1);
    db.close();
  });
});

void os;
