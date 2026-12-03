// Database backups, integrity checks and recovery.
//
// - Consistent snapshots with `VACUUM INTO` (safe while the database is open).
// - A backup before every schema migration, plus a daily one, with rotation.
// - On startup: `PRAGMA quick_check`. A corrupt database is moved aside (never
//   deleted) and the newest valid backup is restored automatically.
// - Restoring a backup chosen by the user is scheduled and applied at the next
//   start, before the database is opened.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { tr } from '../i18n.mjs';
const SIDE_FILES = ['', '-wal', '-shm'];

function stamp(d = new Date()) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
}

export function backupsDir(dataDir) {
  const dir = path.join(dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Snapshot `db` into backups/<prefix>-<timestamp>-<reason>.sqlite. Returns the file path. */
export function createBackup(db, dataDir, reason, prefix = 'openlab') {
  const safeReason = String(reason).replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
  const file = path.join(backupsDir(dataDir), `${prefix}-${stamp()}-${safeReason}.sqlite`);
  if (fs.existsSync(file)) fs.rmSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}

/** @returns {{file:string, name:string, reason:string, size:number, createdAt:string}[]} newest first */
export function listBackups(dataDir) {
  const dir = backupsDir(dataDir);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sqlite'))
    .map((name) => {
      const st = fs.statSync(path.join(dir, name));
      const m = name.match(/-(\d{8}-\d{6})-(.+)\.sqlite$/);
      return { file: path.join(dir, name), name, reason: m ? m[2] : 'manual', size: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/** Keep the newest `keep` backups for each reason family (daily, pre-migration…). */
export function rotateBackups(dataDir, { keepDaily = 7, keepOther = 5 } = {}) {
  const groups = new Map();
  for (const b of listBackups(dataDir)) {
    const family = b.reason.startsWith('pre-v') ? 'pre-migration' : b.reason;
    if (!groups.has(family)) groups.set(family, []);
    groups.get(family).push(b);
  }
  for (const [family, items] of groups) {
    const keep = family === 'daily' ? keepDaily : keepOther;
    for (const b of items.slice(keep)) fs.rmSync(b.file, { force: true });
  }
}

/** True when the newest daily backup is older than `maxAgeMs` (or missing). */
export function dailyBackupDue(dataDir, maxAgeMs = 24 * 3600_000) {
  const latest = listBackups(dataDir).find((b) => b.reason === 'daily');
  return !latest || Date.now() - Date.parse(latest.createdAt) > maxAgeMs;
}

/** `ok` or the first problem reported by SQLite. */
export function quickCheck(dbFile) {
  let db;
  try {
    db = new DatabaseSync(dbFile, { readOnly: true });
    const row = db.prepare('PRAGMA quick_check').get();
    const value = row ? Object.values(row)[0] : 'no result';
    return value === 'ok' ? 'ok' : String(value);
  } catch (err) {
    return err?.message || String(err);
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

function moveDbAside(dbFile, destBase) {
  for (const s of SIDE_FILES) {
    if (fs.existsSync(dbFile + s)) fs.renameSync(dbFile + s, destBase + s);
  }
}

function copyBackupInto(backupFile, dbFile) {
  for (const s of ['-wal', '-shm']) fs.rmSync(dbFile + s, { force: true });
  const tmp = `${dbFile}.restoring`;
  fs.copyFileSync(backupFile, tmp);
  fs.renameSync(tmp, dbFile);
}

const PENDING = 'restore-pending.json';

/** Ask for `backupName` to be restored at next start. */
export function scheduleRestore(dataDir, backupName) {
  const b = listBackups(dataDir).find((x) => x.name === backupName);
  if (!b) throw Object.assign(new Error(tr('Sauvegarde introuvable.', 'Backup not found.')), { status: 404 });
  const check = quickCheck(b.file);
  if (check !== 'ok') throw Object.assign(new Error(tr(`Sauvegarde illisible : ${check}`, `Unreadable backup: ${check}`)), { status: 409 });
  writeJsonAtomic(path.join(dataDir, PENDING), { backup: b.name, requestedAt: new Date().toISOString() });
  return b;
}

/**
 * Runs before the database is opened.
 * 1. Applies a scheduled restore (the current database is kept in backups/).
 * 2. Checks integrity; a corrupt database is moved to corrupt/ and the newest
 *    valid backup is restored. Without a valid backup, a fresh database is created.
 * @returns {{level:string, id:string, message:string}[]} notices for the UI
 */
export function prepareDatabaseFile(dataDir, dbFile) {
  const notices = [];
  const pendingFile = path.join(dataDir, PENDING);
  if (fs.existsSync(pendingFile)) {
    try {
      const { backup } = JSON.parse(fs.readFileSync(pendingFile, 'utf-8'));
      const b = listBackups(dataDir).find((x) => x.name === backup);
      if (b && quickCheck(b.file) === 'ok') {
        if (fs.existsSync(dbFile)) moveDbAside(dbFile, path.join(backupsDir(dataDir), `openlab-${stamp()}-before-restore.sqlite`));
        copyBackupInto(b.file, dbFile);
        notices.push({ id: 'restored', level: 'info', message: tr(`Sauvegarde restaurée : ${b.name}.`, `Backup restored: ${b.name}.`) });
      } else {
        notices.push({
          id: 'restore-failed',
          level: 'error',
          message: tr(`Restauration annulée : sauvegarde ${backup} introuvable ou illisible.`, `Restore cancelled: backup ${backup} missing or unreadable.`),
        });
      }
    } finally {
      fs.rmSync(pendingFile, { force: true });
    }
  }

  if (fs.existsSync(dbFile)) {
    const check = quickCheck(dbFile);
    if (check !== 'ok') {
      const corruptDir = path.join(dataDir, 'corrupt');
      fs.mkdirSync(corruptDir, { recursive: true });
      const aside = path.join(corruptDir, `openlab-${stamp()}.sqlite`);
      moveDbAside(dbFile, aside);
      const valid = listBackups(dataDir).find((b) => quickCheck(b.file) === 'ok');
      if (valid) {
        copyBackupInto(valid.file, dbFile);
        notices.push({
          id: 'recovered',
          level: 'warning',
          get message() {
            return tr(
              `La base était endommagée (${check}). Elle a été mise de côté dans ${aside} et la sauvegarde ${valid.name} a été restaurée.`,
              `The database was damaged (${check}). It was set aside in ${aside} and the backup ${valid.name} was restored.`
            );
          },
        });
      } else {
        notices.push({
          id: 'recovered-empty',
          level: 'error',
          get message() {
            return tr(
              `La base était endommagée (${check}) et aucune sauvegarde valide n'existe. Elle a été mise de côté dans ${aside} ; une base vide a été créée.`,
              `The database was damaged (${check}) and no valid backup exists. It was set aside in ${aside}; an empty database was created.`
            );
          },
        });
      }
    }
  }
  return notices;
}

/** Write a file atomically: temp file in the same folder, fsync, rename. */
export function writeFileAtomic(file, data, { mode } = {}) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  const fd = fs.openSync(tmp, 'w', mode);
  try {
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

export function writeJsonAtomic(file, value) {
  writeFileAtomic(file, JSON.stringify(value, null, 2));
}
