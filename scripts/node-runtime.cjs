// The Node program shipped next to the application, for the closed boxes (server/sandbox). The application itself never
// acts as Node (see the fuses in electron-builder.config.cjs), so the programs of the models need one of their own.
// Official archive, version and SHA-256 written in vendor.lock.json. Called by electron-builder before each package.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { node } = require('../vendor.lock.json');

const root = path.join(__dirname, '..');
const OS = { win32: 'win', darwin: 'darwin', linux: 'linux' };
const FOLDER = { win32: 'win', darwin: 'mac', linux: 'linux' }; // the names electron-builder gives to ${os}

async function fetchNode(platform, arch) {
  const entry = node.archives[`${OS[platform]}-${arch}`];
  if (!entry) throw new Error(`[node-runtime] no pinned Node for ${platform} ${arch}`);
  const to = path.join(root, 'runtime', `${FOLDER[platform]}-${arch}`);
  const stamp = path.join(to, 'VERSION');
  const mark = `${node.version} ${entry.sha256}\n`;
  try {
    if (fs.readFileSync(stamp, 'utf-8') === mark) return to;
  } catch {
    // not fetched yet
  }

  const res = await fetch(node.from + entry.file);
  if (!res.ok) throw new Error(`[node-runtime] ${entry.file}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  const digest = crypto.createHash('sha256').update(data).digest('hex');
  if (digest !== entry.sha256) throw new Error(`[node-runtime] ${entry.file}: unexpected hash ${digest}, refused`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-node-'));
  try {
    // CodeQL js/http-to-file-access, accepted by the owner (.github/codeql/accepted.json): the hash is checked just above.
    fs.writeFileSync(path.join(work, entry.file), data);
    const name = entry.file.replace(/\.(zip|tar\.gz)$/, '');
    const bin = platform === 'win32' ? 'node.exe' : 'bin/node';
    // The tar of Windows reads zip files; the one of Git Bash does not.
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    execFileSync(tar, ['-xf', entry.file, `${name}/${bin}`, `${name}/LICENSE`], { cwd: work });
    fs.rmSync(to, { recursive: true, force: true });
    fs.mkdirSync(to, { recursive: true });
    fs.copyFileSync(path.join(work, name, ...bin.split('/')), path.join(to, path.basename(bin)));
    fs.copyFileSync(path.join(work, name, 'LICENSE'), path.join(to, 'LICENSE'));
    if (platform !== 'win32') fs.chmodSync(path.join(to, 'node'), 0o755);
    fs.writeFileSync(stamp, mark);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`[node-runtime] ${entry.file} (${digest.slice(0, 12)}…)`);
  return to;
}

/** electron-builder hook. */
module.exports = (context) => fetchNode(context.electronPlatformName, { 1: 'x64', 3: 'arm64' }[context.arch]);
module.exports.fetchNode = fetchNode;
