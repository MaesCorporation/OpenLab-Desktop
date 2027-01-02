// A trial build, installed beside a real OpenLab without touching it: another name, another identifier, another
// data folder and port, and no migration of older folders (it never reads nor copies the data of another OpenLab).
// No update either: a local build carries no update file.
// With a version that says no « essai » (1.3.0), the real OpenLab is built, with its own name and data: to be tried before
// it is published, still without an update file.
// Usage: node scripts/build-essai.mjs [--arch x64|arm64] [--version 1.3.0-essai-1]
import fs from 'node:fs';
import os from 'node:os';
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
const real = Boolean(version) && !/essai/.test(version);
const trial = real ? cfg : {
  ...cfg,
  name: `${cfg.name} Essai`,
  id: `${cfg.id}-essai`,
  appId: `${cfg.appId}.essai`,
  dataDirName: `${cfg.dataDirName}-essai`,
  defaultPort: cfg.defaultPort + 10,
  legacy: { ...cfg.legacy, dataDirNames: [], appDataFolders: [], homeFolders: [], databaseFiles: [] },
};
/** The portable zip again, as one folder with a word beside it: the program was lost among eighteen files. */
function portable() {
  const out = path.join(root, 'release', 'essai');
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  for (const name of fs.readdirSync(out).filter((n) => /-Portable-.*\.zip$/.test(n))) {
    const zip = path.join(out, name);
    const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'portable-'));
    fs.mkdirSync(path.join(dir, trial.name));
    execFileSync(tar, ['-xf', zip, '-C', path.join(dir, trial.name)], { stdio: 'inherit' });
    if (!fs.existsSync(path.join(dir, trial.name, `${trial.name}.exe`))) throw new Error('Le lanceur manque dans la version portable.');
    const text = [
      `${trial.name} pour Windows, sans installation`,
      '',
      '1. Décompressez tout : clic droit sur le fichier .zip, puis « Extraire tout ».',
      `2. Ouvrez le dossier « ${trial.name} ».`,
      `3. Lancez « ${trial.name} » (type : Application).`,
      '',
      'Si Windows affiche « Windows a protégé votre ordinateur » : Informations complémentaires, puis Exécuter quand même.',
      'Vos données restent dans ce dossier, sous « OpenLab-Donnees ».',
      '',
    ];
    // With its mark, so that the old Notepad reads the accents.
    fs.writeFileSync(path.join(dir, 'LISEZ-MOI.txt'), `\ufeff${text.join('\r\n')}`);
    fs.rmSync(zip);
    execFileSync(tar, ['-a', '-cf', zip, '-C', dir, 'LISEZ-MOI.txt', trial.name], { stdio: 'inherit' });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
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
  if (process.platform === 'win32') portable();
} finally {
  fs.writeFileSync(file, original);
}
console.log(`Build ${real ? 'OpenLab' : 'd’essai'} prêt dans release/essai : « ${trial.name} », données dans le dossier « ${trial.dataDirName} », port ${trial.defaultPort}.`);
