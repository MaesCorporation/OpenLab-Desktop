// A trial build, installed beside a real OpenLab without touching it: another name, another identifier, another
// data folder and port, and no migration of older folders (it never reads nor copies the data of another OpenLab).
// No update either: a local build carries no update file.
// Usage: node scripts/build-essai.mjs [--arch x64|arm64] [--version 1.3.0-essai-1]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'openlab.config.json');
const arch = process.argv.includes('--arch') ? process.argv[process.argv.indexOf('--arch') + 1] : 'x64';
const version = process.argv.includes('--version') ? process.argv[process.argv.indexOf('--version') + 1] : '';
if (version && !/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(version)) throw new Error(`Version invalide : ${version}`);
const original = fs.readFileSync(file, 'utf-8');
const cfg = JSON.parse(original);
const trial = {
  ...cfg,
  name: `${cfg.name} Essai`,
  id: `${cfg.id}-essai`,
  appId: `${cfg.appId}.essai`,
  dataDirName: `${cfg.dataDirName}-essai`,
  defaultPort: cfg.defaultPort + 10,
  legacy: { ...cfg.legacy, dataDirNames: [], appDataFolders: [], homeFolders: [], databaseFiles: [] },
};
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
try {
  fs.writeFileSync(file, `${JSON.stringify(trial, null, 2)}\n`);
  run('npm', ['run', 'build']);
  const pack = () => run('npx', ['electron-builder', '--config', 'electron-builder.config.cjs', process.platform === 'darwin' ? '--mac' : process.platform === 'win32' ? '--win' : '--linux', `--${arch}`, '--publish', 'never', '-c.directories.output=release/essai', ...(version ? [`-c.extraMetadata.version=${version}`] : [])]);
  // On a Mac, the disk image sometimes cannot be ejected ("Resource busy"), and the whole build is lost: tried again.
  for (let left = process.platform === 'darwin' ? 2 : 0; ; left--) {
    try {
      pack();
      break;
    } catch (e) {
      if (left <= 0) throw e;
      console.log('La fabrication a échoué sur ce Mac : nouvel essai.');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15_000);
    }
  }
} finally {
  fs.writeFileSync(file, original);
}
console.log(`Build d’essai prêt dans release/essai : « ${trial.name} », données dans le dossier « ${trial.dataDirName} », port ${trial.defaultPort}.`);
