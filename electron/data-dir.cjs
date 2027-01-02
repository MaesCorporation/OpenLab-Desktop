// Resolves the data folder (userData/<dataDirName>) and, on first launch,
// imports data written by older builds. Legacy folders are COPIED, never
// moved or deleted: the user can always go back to them.
const fs = require('fs');
const os = require('os');
const path = require('path');

function newestMtime(dir, files) {
  let best = 0;
  for (const f of files) {
    for (const suffix of ['', '-wal']) {
      try {
        best = Math.max(best, fs.statSync(path.join(dir, f + suffix)).mtimeMs);
      } catch {
        // missing file
      }
    }
  }
  return best;
}

/** Legacy data folders that contain a database, newest first. */
function findLegacyDataDirs(cfg, { appData, home }) {
  const dirs = [];
  for (const folder of cfg.legacy.appDataFolders) {
    for (const name of cfg.legacy.dataDirNames) dirs.push(path.join(appData, folder, name));
  }
  for (const h of cfg.legacy.homeFolders) dirs.push(path.join(home, h));
  const dbNames = [cfg.databaseFile, ...cfg.legacy.databaseFiles];
  return dirs
    .filter((d) => dbNames.some((f) => fs.existsSync(path.join(d, f))))
    .map((d) => ({ dir: d, mtime: newestMtime(d, dbNames) }))
    .sort((a, b) => b.mtime - a.mtime);
}

/**
 * @param {object} cfg       openlab.config.json
 * @param {object} p
 * @param {string} p.userData  app.getPath('userData')
 * @param {string} p.appData   app.getPath('appData')
 * @param {string} [p.home]
 * @param {boolean} [p.allowImport] false for isolated test profiles
 * @returns {{dataDir:string, importedFrom:string|null, otherLegacyDirs:string[]}}
 */
function resolveDataDir(cfg, { userData, appData, home = os.homedir(), allowImport = true }) {
  const dataDir = path.join(userData, cfg.dataDirName);
  const hasDb = [cfg.databaseFile, ...cfg.legacy.databaseFiles].some((f) => fs.existsSync(path.join(dataDir, f)));
  if (hasDb || !allowImport) {
    fs.mkdirSync(dataDir, { recursive: true });
    return { dataDir, importedFrom: null, otherLegacyDirs: [] };
  }

  const legacy = findLegacyDataDirs(cfg, { appData, home }).filter((l) => path.resolve(l.dir) !== path.resolve(dataDir));
  fs.mkdirSync(dataDir, { recursive: true });
  if (legacy.length === 0) return { dataDir, importedFrom: null, otherLegacyDirs: [] };

  const source = legacy[0].dir;
  // Copy into a temporary folder first, then rename: a crash mid-copy never
  // leaves a half-imported database in the real data folder.
  const staging = `${dataDir}.import-${Date.now()}`;
  fs.cpSync(source, staging, { recursive: true, errorOnExist: false });
  for (const entry of fs.readdirSync(staging)) {
    fs.renameSync(path.join(staging, entry), path.join(dataDir, entry));
  }
  fs.rmSync(staging, { recursive: true, force: true });
  fs.writeFileSync(
    path.join(dataDir, 'IMPORTED_FROM.txt'),
    `Données copiées depuis ${source} le ${new Date().toISOString()}.\nLe dossier d'origine n'a pas été modifié.\n`
  );
  return { dataDir, importedFrom: source, otherLegacyDirs: legacy.slice(1).map((l) => l.dir) };
}

const PORTABLE_FOLDER = 'OpenLab-Donnees';

/**
 * Unzipped on a USB stick or in a folder, without being installed: the data stays beside the program. Installed (its
 * uninstaller is there), it goes in the folder of the user as always. In a folder that cannot be written, nothing is
 * tried again nor left behind: the folder of the user is used.
 * @param {{platform?:string, exe:string, packaged:boolean, folder?:string}} p
 * @returns {string} the folder, or '' for an installed application
 */
function portableDir({ platform = process.platform, exe, packaged, folder = PORTABLE_FOLDER }) {
  if (platform !== 'win32' || !packaged) return '';
  const here = path.dirname(exe);
  const dir = path.join(here, folder);
  try {
    if (fs.readdirSync(here).some((f) => /^uninstall .*\.exe$/i.test(f))) return '';
    const made = !fs.existsSync(dir);
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.essai-${process.pid}`);
    try {
      fs.writeFileSync(probe, '');
      fs.rmSync(probe);
    } catch {
      if (made) fs.rmdirSync(dir);
      return '';
    }
    return dir;
  } catch {
    return '';
  }
}

module.exports = { portableDir, resolveDataDir, findLegacyDataDirs };
