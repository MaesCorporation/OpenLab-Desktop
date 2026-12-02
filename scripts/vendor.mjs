// Fetches the exact library files listed in vendor.lock.json into vendor/,
// verifying each against its SHA-256. Uses `npm pack` (registry tarball,
// itself integrity-checked by npm) so these React 18 UMD builds never enter
// node_modules next to the app's React 19.
//
//   npm run vendor             → fetch missing files, fail on any hash mismatch
//   npm run vendor -- --update → (re)compute hashes into vendor.lock.json (review the diff!)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lockFile = path.join(root, 'vendor.lock.json');
const outDir = path.join(root, 'vendor');
const update = process.argv.includes('--update');
const lock = JSON.parse(fs.readFileSync(lockFile, 'utf-8'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

fs.mkdirSync(outDir, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-vendor-'));
let changed = false;
let failed = false;

try {
  for (const entry of lock.files) {
    const target = path.join(outDir, entry.out);
    if (!update && entry.sha256 && fs.existsSync(target) && sha256(target) === entry.sha256) continue;

    const packDir = path.join(work, entry.out);
    fs.mkdirSync(packDir);
    const out = execFileSync(npm, ['pack', entry.spec, '--json', '--pack-destination', packDir], {
      cwd: work,
      encoding: 'utf-8',
      shell: process.platform === 'win32',
    });
    const [{ filename }] = JSON.parse(out);
    execFileSync('tar', ['-xzf', filename, `package/${entry.path}`], { cwd: packDir });
    const extracted = path.join(packDir, 'package', ...entry.path.split('/'));
    const digest = sha256(extracted);

    if (update) {
      if (entry.sha256 !== digest) changed = true;
      entry.sha256 = digest;
    } else if (!entry.sha256) {
      console.error(`[vendor] ${entry.out}: aucun hash dans vendor.lock.json (lancez npm run vendor -- --update et relisez le diff).`);
      failed = true;
      continue;
    } else if (digest !== entry.sha256) {
      console.error(`[vendor] ${entry.out}: hash inattendu ${digest} (attendu ${entry.sha256}). Fichier refusé.`);
      failed = true;
      continue;
    }
    fs.copyFileSync(extracted, target);
    console.log(`[vendor] ${entry.out} ← ${entry.spec} (${digest.slice(0, 12)}…)`);
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

if (update && changed) {
  fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
  console.log('[vendor] vendor.lock.json mis à jour : relisez le diff avant de commiter.');
}
if (failed) process.exit(1);
