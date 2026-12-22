// The Python shipped next to the application, with the libraries that programs written by models ask for: Word, Excel,
// PowerPoint, PDF, tables, charts, statistics. Nobody has to install anything, and a box needs no network for them.
// Every archive has its version and its SHA-256 in python.lock.json. Called by electron-builder before each package.
//   node scripts/python-runtime.cjs            prepares it for this computer
//   node scripts/python-runtime.cjs --update   looks for the latest versions, then review the diff of python.lock.json
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const LOCK = path.join(root, 'python.lock.json');
const FOLDER = { win32: 'win', darwin: 'mac', linux: 'linux' }; // the names electron-builder gives to ${os}
const WANTED = [
  'python-docx openpyxl XlsxWriter xlrd python-pptx pypdf fpdf2 reportlab', // documents
  'numpy pandas matplotlib seaborn scipy scikit-learn sympy tabulate', // figures
  'pillow qrcode lxml beautifulsoup4 requests PyYAML Markdown Jinja2', // pictures, pages, texts
  'av', // sounds and videos the window cannot read by itself
]
  .join(' ')
  .split(' ');
const SYSTEMS = {
  'win32-x64': { triple: 'x86_64-pc-windows-msvc', tags: ['win_amd64'] },
  'win32-arm64': { triple: 'aarch64-pc-windows-msvc', tags: ['win_arm64'] },
  'darwin-x64': { triple: 'x86_64-apple-darwin', tags: ['10_13', '10_15', '11_0', '12_0'].map((v) => `macosx_${v}_x86_64`) },
  'darwin-arm64': { triple: 'aarch64-apple-darwin', tags: ['11_0', '12_0', '14_0'].map((v) => `macosx_${v}_arm64`) },
  'linux-x64': { triple: 'x86_64-unknown-linux-gnu', tags: ['manylinux2014', 'manylinux_2_17', 'manylinux_2_27', 'manylinux_2_28'].map((v) => `${v}_x86_64`) },
};
/** Never used by a program in a box: its own tests, its windows, its headers. */
const LEFT_OUT = /^(tests?|idlelib|tkinter|turtledemo|include|libs|tcl|tcl\d.*|tk\d.*|itcl.*|thread\d.*|man|pkgconfig)$/;

/** Python itself, and its libraries: nothing is taken from anywhere else. */
const OFFICIAL = /^https:\/\/(github\.com\/astral-sh\/python-build-standalone|files\.pythonhosted\.org)\//;

/** Stops at the first address that is not official, and at the first file without its SHA-256. */
function checked(python, wheels) {
  const files = [...Object.values(python.archives).map((a) => ({ url: python.from + a.file, sha256: a.sha256 })), ...wheels];
  for (const f of files) {
    if (!OFFICIAL.test(f.url)) throw new Error(`[python-runtime] ${f.url}: not an official address, refused`);
    if (!/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error(`[python-runtime] ${f.url}: no SHA-256, refused`);
  }
}

async function download(url, sha256) {
  if (!OFFICIAL.test(url)) throw new Error(`[python-runtime] ${url}: not an official address, refused`);
  for (let turn = 1; ; turn++) {
    try {
      // CodeQL js/file-access-to-http, accepted by the owner for this line only (.github/codeql/accepted.json).
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = Buffer.from(await res.arrayBuffer());
      const digest = crypto.createHash('sha256').update(data).digest('hex');
      if (digest !== sha256) throw Object.assign(new Error(`unexpected hash ${digest}, refused`), { final: true });
      return data;
    } catch (err) {
      if (err.final || turn === 3) throw new Error(`[python-runtime] ${url}: ${err.message}`);
      await new Promise((r) => setTimeout(r, turn * 2000));
    }
  }
}

/** Folders and files that no program needs, taken out. */
function trim(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && LEFT_OUT.test(e.name)) fs.rmSync(p, { recursive: true, force: true });
    else if (e.isDirectory()) trim(p);
    else if (/^(_tkinter|tcl\d|tk\d).*\.(pyd|dll|so|dylib)$|\.(pdb|lib|a)$/i.test(e.name)) fs.rmSync(p, { force: true });
  }
}

// Told by its program, not by its folder: on a Mac, “Lib” and “lib” are the same one.
const siteOf = (dir, version) =>
  fs.existsSync(path.join(dir, 'python.exe'))
    ? path.join(dir, 'Lib', 'site-packages')
    : path.join(dir, 'lib', `python${version.split('.').slice(0, 2).join('.')}`, 'site-packages');
const programOf = (dir) => [path.join(dir, 'python.exe'), path.join(dir, 'bin', 'python3')].find((f) => fs.existsSync(f));

/** A wheel is a zip: its files go to site-packages, those of its .data folder too. */
async function unpackWheel(data, site) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(data);
  for (const f of Object.values(zip.files)) {
    const name = f.name.replace(/^[^/]+\.data\/(purelib|platlib)\//, '');
    if (f.dir || /^[^/]+\.data\//.test(name)) continue;
    const to = path.join(site, ...name.split('/'));
    if (!to.startsWith(site + path.sep)) throw new Error(`[python-runtime] ${f.name}: outside, refused`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, await f.async('nodebuffer'));
  }
}

async function fetchPython(platform = process.platform, arch = process.arch) {
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf-8'));
  checked(lock.python, lock.wheels);
  const key = `${platform}-${arch}`;
  const archive = lock.python.archives[key];
  if (!archive) throw new Error(`[python-runtime] no pinned Python for ${key}`);
  const wheels = lock.wheels.filter((w) => !w.on || w.on.includes(key));
  const to = path.join(root, 'runtime-python', `${FOLDER[platform]}-${arch}`);
  const mark = `${lock.python.version} ${crypto
    .createHash('sha256')
    .update(JSON.stringify([archive, wheels, LEFT_OUT.source]))
    .digest('hex')}\n`;
  try {
    if (fs.readFileSync(path.join(to, 'VERSION'), 'utf-8') === mark) return to;
  } catch {
    // not prepared yet
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-python-'));
  try {
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    execFileSync(tar, ['-xzf', '-', '-C', work], {
      input: await download(lock.python.from + archive.file, archive.sha256),
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    const dir = path.join(work, 'python');
    const site = siteOf(dir, lock.python.version);
    for (let i = 0; i < wheels.length; i += 8) await Promise.all(wheels.slice(i, i + 8).map(async (w) => unpackWheel(await download(w.url, w.sha256), site)));
    trim(dir);
    // Read-only once shipped: compiled here, or each program would do it again.
    const host = platform === process.platform && arch === process.arch ? dir : await fetchPython();
    execFileSync(programOf(host), ['-I', '-m', 'compileall', '-q', '-j', '0', '--invalidation-mode', 'unchecked-hash', path.dirname(site)], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    // What a program can import, to know when the Python of the user is needed (server/sandbox/python.mjs).
    const names = execFileSync(programOf(host), ['-I', '-c', 'import sys; print(*sorted(sys.stdlib_module_names))'], { encoding: 'utf-8' }).trim().split(/\s+/);
    const theirs = fs
      .readdirSync(site)
      .filter((n) => !n.includes('.dist-info'))
      .map((n) => n.split('.')[0]);
    const all = new Set([...names.filter((n) => !/^(_?tkinter|turtle|turtledemo|idlelib)$/.test(n)), ...theirs]);
    fs.writeFileSync(path.join(dir, 'MODULES.txt'), `${[...all].filter(Boolean).sort().join('\n')}\n`);
    fs.writeFileSync(path.join(dir, 'VERSION'), mark);
    fs.writeFileSync(
      path.join(dir, 'LIBRARIES.txt'),
      `${wheels.map((w) => `${w.name} ${w.version} (${w.license || 'see its dist-info folder'})`).join('\n')}\n`
    );
    fs.rmSync(to, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(dir, to, { recursive: true, verbatimSymlinks: true });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`[python-runtime] Python ${lock.python.version} and ${wheels.length} libraries for ${key}`);
  return to;
}

/** For the maintainer: the latest Python 3.13 and the latest wheels that exist for every system. */
async function update() {
  const release = await (await fetch('https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest')).json();
  const python = { version: '', from: `https://github.com/astral-sh/python-build-standalone/releases/download/${release.tag_name}/`, archives: {} };
  const all = new Map();
  for (const [key, { triple, tags }] of Object.entries(SYSTEMS)) {
    const found = release.assets.find((a) => a.name.startsWith('cpython-3.13.') && a.name.endsWith(`-${triple}-install_only_stripped.tar.gz`));
    python.version = /cpython-([\d.]+)/.exec(found.name)[1];
    python.archives[key] = { file: found.name, sha256: found.digest.replace('sha256:', '') };
    const report = execFileSync(
      process.platform === 'win32' ? 'python' : 'python3',
      ['-X', 'utf8', '-m', 'pip', 'install', '--dry-run', '--quiet', '--ignore-installed', '--report', '-', '--target', 'none', '--only-binary=:all:']
        .concat(['--python-version', '3.13', '--implementation', 'cp', '--abi', 'cp313', '--abi', 'abi3', '--abi', 'none'])
        .concat(
          tags.flatMap((t) => ['--platform', t]),
          WANTED
        ),
      { maxBuffer: 1e9 }
    );
    for (const { download_info: d, metadata: m } of JSON.parse(report).install) {
      const w = all.get(d.url) || {
        name: m.name,
        version: m.version,
        license: m.license_expression || (m.license && m.license.length < 40 ? m.license : ''),
        url: d.url,
        sha256: d.archive_info.hashes.sha256,
        on: [],
      };
      w.on.push(key);
      all.set(d.url, w);
    }
  }
  const wheels = [...all.values()].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.url.localeCompare(b.url));
  for (const w of wheels) if (w.on.length === Object.keys(SYSTEMS).length) delete w.on;
  const $comment = 'Python and its libraries for the closed boxes. Exact versions, each file checked against its SHA-256 (scripts/python-runtime.cjs).';
  checked(python, wheels);
  // CodeQL js/http-to-file-access, accepted by the owner for this line only (.github/codeql/accepted.json).
  fs.writeFileSync(LOCK, `${JSON.stringify({ $comment, python, wheels }, null, 2)}\n`);
  console.log(`[python-runtime] python.lock.json: Python ${python.version}, ${new Set(wheels.map((w) => w.name)).size} libraries`);
}

/** electron-builder hook. */
module.exports = (context) => fetchPython(context.electronPlatformName, { 1: 'x64', 3: 'arm64' }[context.arch]);
Object.assign(module.exports, { fetchPython, checked, download, unpackWheel });
if (require.main === module)
  (process.argv.includes('--update') ? update() : fetchPython()).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
