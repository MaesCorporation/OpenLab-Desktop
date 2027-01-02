// One program in a closed box: its own process, its own folder, no network but the proxy, capped, with a clean
// environment. Windows: AppContainer and job object. Linux and WSL2: bubblewrap. macOS: Seatbelt.
import { spawn, execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { which } from '../skills/packages.mjs';
import { tr } from '../i18n.mjs';
import { openProxy } from './proxy.mjs';

const here = new URL('.', import.meta.url);
/**
 * The Node that runs in the boxes. Under Electron it is not this program, which refuses to act as Node on purpose:
 * it is the official one, shipped next to the application (scripts/node-runtime.cjs).
 */
let foundNode = '';
export function nodePath() {
  if (foundNode) return foundNode;
  const own =
    process.versions.electron && process.resourcesPath && path.join(process.resourcesPath, 'node', process.platform === 'win32' ? 'node.exe' : 'node');
  return (foundNode = own && fs.existsSync(own) ? own : process.execPath);
}

export const LIMITS = { seconds: 600, memoryMb: 2048, processes: 48, cpu: 60, diskMb: 512 };
const MAX_KEPT = 200_000;
const MAX_OUTPUT = 5_000_000;
const MAX_FILES = 20_000;

const quote = (a) => (a && !/[\s"]/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`);
/** The real name of a folder, links followed: walls are put on it, not on a nickname. */
const real = (p) => fs.realpathSync.native(p);
/** The folder of a program, with what it needs around it (Python and its library, not only its bin). */
const homeOf = (program) => {
  const dir = path.dirname(real(program));
  const all = process.platform !== 'win32' && path.basename(dir) === 'bin' ? path.dirname(dir) : dir;
  // A program put in ~/bin must not open the whole home with it.
  const home = real(os.homedir());
  const holdsHome = (d) => home === d || home.startsWith(d.endsWith(path.sep) ? d : d + path.sep);
  const found = [all, dir].find((d) => !holdsHome(d));
  if (!found)
    throw new Error(
      tr(
        `${program} est rangé avec vos fichiers personnels : OpenLab ne l’ouvre pas à une boîte`,
        `${program} sits with your personal files: OpenLab does not open it to a box`
      )
    );
  return found;
};

/** Size of a folder, stopped as soon as it is over the limit. */
export function folderSize(dir, stopAt = Infinity) {
  let bytes = 0;
  let files = 0;
  const walk = (d) => {
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (bytes > stopAt || files > MAX_FILES) return;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        files++;
        try {
          bytes += fs.lstatSync(p).size;
        } catch {
          // gone meanwhile
        }
      }
    }
  };
  walk(dir);
  return { bytes, files };
}

// --- Linux ----------------------------------------------------------------------------------------------------

const REFUSED_CALLS = {
  x64: [101, 155, 165, 166, 167, 169, 175, 176, 246, 248, 249, 250, 272, 298, 304, 308, 310, 311, 313, 320, 321, 323, 425, 426, 427, 428, 429, 430, 432],
  arm64: [39, 40, 41, 97, 104, 105, 106, 117, 142, 217, 218, 219, 224, 241, 265, 268, 270, 271, 273, 280, 282, 294, 425, 426, 427, 428, 429, 430, 432],
};
/** Seccomp: no mount, no namespace, no kernel module, no reading of another process. The rest is allowed. */
export function seccompFilter(arch = process.arch) {
  const calls = REFUSED_CALLS[arch];
  if (!calls) return null;
  const ops = [];
  const op = (code, jt, jf, k) => ops.push([code, jt, jf, k]);
  op(0x20, 0, 0, 4); // the architecture
  op(0x15, 1, 0, arch === 'x64' ? 0xc000003e : 0xc00000b7);
  op(0x06, 0, 0, 0x00050001);
  op(0x20, 0, 0, 0); // the number of the call
  if (arch === 'x64') op(0x35, calls.length + 1, 0, 0x40000000);
  calls.forEach((n, i) => op(0x15, calls.length - i, 0, n));
  op(0x06, 0, 0, 0x7fff0000); // allowed
  op(0x06, 0, 0, 0x00050001); // "operation not permitted"
  const out = Buffer.alloc(ops.length * 8);
  ops.forEach(([code, jt, jf, k], i) => {
    out.writeUInt16LE(code, i * 8);
    out[i * 8 + 2] = jt;
    out[i * 8 + 3] = jf;
    out.writeUInt32LE(k >>> 0, i * 8 + 4);
  });
  return out;
}

let scope = null;
/** systemd can cap the memory and the processor of a group of processes: used when it answers. */
const hasScope = () =>
  (scope ??= new Promise((resolve) => {
    if (!which('systemd-run')) return resolve(false);
    // Since systemd 254, a « $ » in the command would be read as a variable unless told otherwise.
    const attempt = (flags) =>
      new Promise((ok) =>
        execFile('systemd-run', ['--user', '--scope', '-q', ...flags, '-p', 'MemoryMax=64M', 'true'], { timeout: 5000 }, (err) => ok(!err && flags))
      );
    attempt(['--expand-environment=no'])
      .then((found) => found || attempt([]))
      .then(resolve);
  }));

async function linux(p) {
  const bwrap = which('bwrap');
  if (!bwrap) throw new Error(tr('bubblewrap n’est pas installé (paquet « bubblewrap »)', 'bubblewrap is not installed (package “bubblewrap”)'));
  const args = ['--die-with-parent', '--new-session', '--unshare-all', '--cap-drop', 'ALL', '--hostname', 'openlab', '--clearenv'];
  for (const [k, v] of Object.entries(p.env)) args.push('--setenv', k, v);
  args.push('--ro-bind', '/usr', '/usr', '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/run', '--tmpfs', '/etc');
  for (const d of ['/bin', '/sbin', '/lib', '/lib64', '/lib32'])
    try {
      if (fs.lstatSync(d).isSymbolicLink()) args.push('--symlink', fs.readlinkSync(d), d);
      else args.push('--ro-bind', d, d);
    } catch {
      // not on this system
    }
  // Only what programs need to start: no account, no key, no name of another computer.
  for (const f of [
    '/etc/ld.so.cache',
    '/etc/ld.so.conf',
    '/etc/ld.so.conf.d',
    '/etc/alternatives',
    '/etc/ssl',
    '/etc/ca-certificates',
    '/etc/pki/tls',
    '/etc/fonts',
    '/etc/localtime',
    '/etc/python3',
  ])
    if (fs.existsSync(f)) args.push('--ro-bind', f, f);
  args.push('--bind', p.temp, '/tmp');
  // A folder of work that is itself under /tmp: what is around it is not the box's own /tmp, and is closed like the rest.
  const around = p.work.startsWith('/tmp/') ? p.work.split('/').slice(0, 3).join('/') : '';
  if (around && around !== p.work) args.push('--tmpfs', around);
  for (const d of p.readable) if (!d.startsWith('/usr/') && d !== '/usr') args.push('--ro-bind', d, d);
  for (const d of p.writes) args.push('--bind', d, d);
  // Last, so that nothing covers the only folder it writes in.
  args.push('--ro-bind', p.door, p.door, '--bind', p.work, p.work, '--chdir', p.work);
  // The rest of the box is a disk in memory, thrown away at the end. Read-only, so that a program that writes elsewhere
  // is told so, instead of believing that it did.
  for (const d of ['/etc', '/run', ...(around && around !== p.work ? [around] : []), '/']) args.push('--remount-ro', d);
  const filter = seccompFilter();
  if (filter) args.push('--seccomp', '3');
  // Linux counts threads here, and one Node has a dozen: the number of programs itself is watched below.
  const tasks = p.limits.processes * 16 + 64;
  // Counted inside the box only, since Linux 5.14.
  const [major, minor] = os.release().split('.').map(Number);
  const cap = major > 5 || (major === 5 && minor >= 14) ? `{ ulimit -u ${tasks} || ulimit -p ${tasks}; } 2>/dev/null; ` : '';
  args.push('--', '/bin/sh', '-c', `${cap}exec "$@"`, 'sh', ...p.command);
  const scoped = await hasScope();
  const [program, before] = scoped
    ? [
        'systemd-run',
        [
          '--user',
          '--scope',
          '-q',
          '--collect',
          ...scoped,
          '-p',
          `MemoryMax=${p.limits.memoryMb}M`,
          '-p',
          'MemorySwapMax=0',
          '-p',
          `TasksMax=${tasks}`,
          '-p',
          `CPUQuota=${Math.max(10, Math.round(p.limits.cpu * os.cpus().length))}%`,
          bwrap,
        ],
      ]
    : [bwrap, []];
  const proc = spawn(program, [...before, ...args], {
    stdio: [p.input, 'pipe', 'pipe', filter ? 'pipe' : 'ignore'],
    detached: true,
    env: { PATH: process.env.PATH, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '', DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS || '' },
  });
  if (filter) proc.stdio[3].on('error', () => {}).end(filter);
  return { proc, stop: () => killGroup(proc) };
}

// --- macOS ----------------------------------------------------------------------------------------------------

const q = (s) => JSON.stringify(s);
export function seatbeltProfile({ work, temp, readable, writes = [], port }) {
  return `(version 1)
(deny default)
(allow process-fork)
(allow process-exec*)
(allow signal (target same-sandbox))
(allow process-info* (target same-sandbox))
(allow sysctl-read)
(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.logger") (global-name "com.apple.bsd.dirhelper") (global-name "com.apple.trustd") (global-name "com.apple.trustd.agent"))
(allow ipc-posix-shm*)
(allow ipc-posix-sem*)
(allow file-read-metadata)
(allow file-read* (literal "/") (literal "/private") (subpath "/usr") (subpath "/bin") (subpath "/sbin") (subpath "/System") (subpath "/Library") (subpath "/opt/homebrew") (subpath "/dev") (subpath "/private/etc/ssl") (literal "/private/etc/localtime") (literal "/private/etc/apache2/mime.types") (subpath "/private/var/db/timezone") (subpath "/private/var/db/dyld") (subpath "/Applications/Xcode.app"))
(deny file-read* (subpath "/Library/Keychains") (subpath "/System/Volumes/Data/Users"))
(allow file-read* ${[work, temp, ...readable, ...writes].map((d) => `(subpath ${q(d)})`).join(' ')})
(allow file-write* ${[work, temp, ...writes].map((d) => `(subpath ${q(d)})`).join(' ')} (literal "/dev/null") (literal "/dev/tty") (literal "/dev/stdout") (literal "/dev/stderr"))
(allow file-ioctl (subpath "/dev"))
(allow network-outbound (remote tcp "localhost:${port}"))
`;
}
async function macos(p) {
  const proc = spawn('/usr/bin/sandbox-exec', ['-p', seatbeltProfile(p), ...p.command], {
    cwd: p.work,
    env: p.env,
    stdio: [p.input, 'pipe', 'pipe'],
    detached: true,
  });
  return { proc, stop: () => killGroup(proc) };
}

function killGroup(proc) {
  for (const { pid } of family(proc.pid)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
  try {
    process.kill(-proc.pid, 'SIGKILL');
  } catch {
    proc.kill('SIGKILL');
  }
}

let table = [];
/** A process and all it started, with their memory. */
const family = (pid) => {
  const out = [];
  // The program itself too: on macOS, nothing stands between it and OpenLab.
  out.push(...table.filter((x) => x.pid === pid));
  const add = (p) => table.filter((x) => x.ppid === p).forEach((x) => (out.push(x), add(x.pid)));
  add(pid);
  return out;
};
const readTable = () =>
  new Promise((resolve) =>
    execFile('ps', ['-axo', 'pid=,ppid=,rss='], { timeout: 3000, maxBuffer: 8_000_000 }, (err, out) => {
      if (!err)
        table = String(out)
          .trim()
          .split('\n')
          .map((l) => l.trim().split(/\s+/).map(Number))
          .map(([pid, ppid, rss]) => ({ pid, ppid, rss }));
      resolve();
    })
  );

// --- Windows --------------------------------------------------------------------------------------------------

const powershell = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
async function windows(p) {
  const script = path.join(p.door, 'windows-box.ps1');
  const job = path.join(p.door, `${p.id}.json`);
  const status = path.join(p.door, `${p.id}.status.json`);
  const begun = path.join(p.door, `${p.id}.begun`);
  fs.writeFileSync(
    job,
    JSON.stringify({
      status,
      begun,
      name: p.container,
      app: p.command[0],
      commandLine: p.command.map(quote).join(' '),
      cwd: p.work,
      env: Object.entries(p.env)
        .map(([k, v]) => `${k}=${v}`)
        .sort((a, b) => (a.toUpperCase() < b.toUpperCase() ? -1 : 1)),
      writable: [p.work, p.temp, ...p.writes],
      input: p.input === 'pipe',
      readable: [p.inside, path.join(p.door, 'children.cjs'), path.join(p.door, 'python'), ...p.extra],
      runtimes: p.readable,
      memory: p.limits.memoryMb * 1024 * 1024,
      processes: p.limits.processes,
      cpu: p.limits.cpu,
      pipe: p.pipe.replace(/^\\\\\.\\pipe\\/, ''),
      port: p.port,
    })
  );
  const proc = spawn(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, job], {
    stdio: [p.input, 'pipe', 'pipe'],
    windowsHide: true,
  });
  // The job object dies with this process, and everything in the box with it.
  return {
    proc,
    stop: () => proc.kill(),
    // Not before: a folder closed to the box makes it start again from a copy, and the first one hears nothing.
    begun: async () => {
      while (!fs.existsSync(begun)) {
        if (proc.exitCode !== null || proc.signalCode) return false;
        await new Promise((r) => setTimeout(r, 40));
      }
      return true;
    },
    verdict: () => {
      try {
        return JSON.parse(fs.readFileSync(status, 'utf-8'));
      } catch {
        return null;
      } finally {
        fs.rmSync(job, { force: true });
        fs.rmSync(status, { force: true });
        fs.rmSync(begun, { force: true });
      }
    },
  };
}
/** Windows keeps a small folder for each container: gone with the box, like its right to enter `folders`. */
export function forgetContainer(door, container, folders = []) {
  if (process.platform !== 'win32') return Promise.resolve();
  const job = path.join(door, `remove-${crypto.randomUUID()}.json`);
  const status = `${job}.status`;
  fs.writeFileSync(job, JSON.stringify({ remove: true, name: container, status, folders }));
  return new Promise((resolve) =>
    execFile(
      powershell(),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(door, 'windows-box.ps1'), job],
      { windowsHide: true, timeout: 30_000 },
      () => {
        fs.rmSync(job, { force: true });
        fs.rmSync(status, { force: true });
        resolve();
      }
    )
  );
}

// --- One run --------------------------------------------------------------------------------------------------

/** The programs of OpenLab that a box needs, written next to the boxes: they can sit in an archive. */
export function writeDoor(door) {
  fs.mkdirSync(path.join(door, 'python'), { recursive: true });
  for (const f of ['inside.cjs', 'children.cjs', 'sitecustomize.py', 'windows-box.ps1']) {
    const wanted = fs.readFileSync(new URL(f, here));
    const file = path.join(door, ...(f.endsWith('.py') ? ['python', f] : [f]));
    let there = null;
    try {
      there = fs.readFileSync(file);
    } catch {
      // the first time
    }
    if (!there?.equals(wanted)) fs.writeFileSync(file, wanted);
  }
}

/** Nothing of the environment of OpenLab: neither its keys nor the paths of the user. */
export function cleanEnv(program, home, temp) {
  const win = process.platform === 'win32';
  const root = process.env.SystemRoot || 'C:\\Windows';
  const dirs = [
    path.dirname(program),
    path.dirname(nodePath()),
    ...(win
      ? [path.join(root, 'System32'), root, path.join(root, 'System32', 'WindowsPowerShell', 'v1.0')]
      : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']),
  ];
  return {
    PATH: [...new Set(dirs)].join(path.delimiter),
    HOME: home,
    TMPDIR: temp,
    TMP: temp,
    TEMP: temp,
    LANG: 'C.UTF-8',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONUNBUFFERED: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    // Pages of advice to the authors of libraries, where a model has to find its own mistake.
    PYTHONWARNINGS: 'ignore::DeprecationWarning',
    PYTHONUSERBASE: path.join(home, 'python'),
    PIP_USER: '1',
    PIP_BREAK_SYSTEM_PACKAGES: '1',
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
    PIP_NO_CACHE_DIR: '1',
    MPLCONFIGDIR: home,
    MPLBACKEND: 'Agg',
    npm_config_cache: path.join(home, 'npm'),
    npm_config_update_notifier: 'false',
    ...(win
      ? {
          SystemRoot: root,
          windir: root,
          SystemDrive: root.slice(0, 2),
          ComSpec: path.join(root, 'System32', 'cmd.exe'),
          PATHEXT: '.COM;.EXE;.BAT;.CMD',
          USERPROFILE: home,
          LOCALAPPDATA: home,
          APPDATA: home,
        }
      : {}),
  };
}

/** Programs that Windows would not open to a box, and the copy made for it: folder of the door → original folder → copy. */
const allCopies = new Map();
const copiesFor = (door) => allCopies.get(door) || allCopies.set(door, new Map()).get(door);
const copyOf = (dir, door) => {
  const to = path.join(door, `copy-${crypto.createHash('sha256').update(dir.toLowerCase()).digest('hex').slice(0, 12)}`);
  if (!fs.existsSync(to)) {
    const part = `${to}.part`;
    fs.rmSync(part, { recursive: true, force: true });
    // Node is one file; Python needs its library, not its manuals nor its tests.
    if (dir === path.dirname(real(nodePath()))) {
      fs.mkdirSync(part, { recursive: true });
      fs.copyFileSync(nodePath(), path.join(part, path.basename(nodePath())));
    } else fs.cpSync(dir, part, { recursive: true, filter: (f) => !/[\\/](__pycache__|Doc|test|tests|tcl)$/i.test(f) });
    fs.renameSync(part, to);
  }
  return to;
};
const reachable = (file, door) => {
  for (const [from, to] of copiesFor(door)) if (file.toLowerCase().startsWith(from.toLowerCase() + path.sep)) return path.join(to, file.slice(from.length + 1));
  return file;
};

/** One run in a box; on Windows, tried again with a copy of a program it could not open. */
export async function runBoxed(p) {
  writeDoor(p.door);
  const door = real(p.door);
  const copies = copiesFor(door);
  // The folder was emptied since: copied again when needed.
  for (const [from, to] of copies) if (!fs.existsSync(to)) copies.delete(from);
  for (;;)
    try {
      return await once({ ...p, door });
    } catch (err) {
      const closed = /^unreadable:(.+)$/.exec(err.message)?.[1];
      if (!closed || copies.has(closed)) throw err;
      copies.set(closed, copyOf(closed, door));
    }
}

/**
 * @param {object} p
 * @param {string} p.dir          folder of this box, with `work`, `home` and `temp` inside
 * @param {string} p.door         folder of writeDoor()
 * @param {string} p.container    name of the box for Windows
 * @param {string} p.program      absolute path; `args` never go through a shell
 * @param {() => string[]} p.allowed
 * @param {string} [p.folder]     another folder to write in, instead of `work`
 * @param {string[]} [p.reads]    more folders the program may read
 * @param {string[]} [p.runtimes] folders of programs it needs besides its own: npm, for npx
 * @param {string[]} [p.writes]   more folders it may read and write
 * @param {(run:{proc:object, stop:() => void}) => void} [p.serve]  a server: it is spoken to, and lives until it is stopped
 * @param {object} [p.vars]       more variables: the keys given to a skill
 * @param {boolean} [p.open]      no walls but the clean environment and the limits: only after a precise consent
 */
async function once({
  dir,
  door,
  container,
  program,
  args = [],
  limits = {},
  allowed = () => [],
  onRequest = () => {},
  onOutput = () => {},
  lookup,
  signal,
  folder = '',
  reads = [],
  writes = [],
  runtimes = [],
  serve = null,
  vars = {},
  open = false,
}) {
  const max = { ...LIMITS, ...limits };
  const id = crypto.randomUUID();
  const [work, home, temp] = ['', '.home', '.temp'].map((d) => {
    const to = path.join(folder || path.join(dir, 'work'), d);
    fs.mkdirSync(to, { recursive: true });
    return real(to);
  });
  const extra = reads.map(real);
  const more = writes.map(real);
  const node = reachable(real(nodePath()), door);
  if (path.isAbsolute(program)) program = reachable(real(program), door);
  const tools = runtimes.map((d) => {
    const own = real(d);
    const copy = copiesFor(door).get(own) || own;
    args = args.map((a) => (path.isAbsolute(a) && real(a).toLowerCase().startsWith(own.toLowerCase() + path.sep) ? path.join(copy, real(a).slice(own.length + 1)) : a));
    return copy;
  });
  const system = process.platform;
  const throughPipe = !open && system !== 'darwin';
  const pipe = !throughPipe ? '' : system === 'win32' ? `\\\\.\\pipe\\openlab-${id}` : path.join(real(fs.mkdtempSync(path.join(os.tmpdir(), 'ol-'))), 's');
  const proxy = await openProxy({ allowed, onRequest, lookup, socketPath: system === 'linux' && !open ? pipe : '' });
  const env = { ...cleanEnv(program, home, temp), ...vars };
  const inside = path.join(door, 'inside.cjs');
  // Windows does not let a box look at the root of the disk, where Node starts to follow the links of its files.
  const flat =
    system === 'win32' && !open ? ['--preserve-symlinks', '--preserve-symlinks-main', '--require', path.join(door, 'children.cjs').replaceAll('\\', '/')] : [];
  if (!open) env.PYTHONPATH = path.join(door, 'python');
  if (flat.length) env.NODE_OPTIONS = flat.map((f) => (/\s/.test(f) ? JSON.stringify(f) : f)).join(' ');
  let command = [program, ...(program === node || (path.isAbsolute(program) && real(program) === node) ? flat : []), ...args];
  if (throughPipe) {
    command = [node, ...flat, inside, pipe, proxy.token, ...command];
    env.ELECTRON_RUN_AS_NODE = '1';
  } else {
    if (real(program) === node) env.ELECTRON_RUN_AS_NODE = '1';
    const url = `http://box:${proxy.token}@127.0.0.1:${proxy.port}`;
    for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) env[k] = url;
    env.NODE_USE_ENV_PROXY = '1';
  }
  const readable = [...new Set([homeOf(program), path.dirname(node), ...tools, ...(system === 'linux' && pipe ? [path.dirname(pipe)] : [])])];
  const spec = {
    id,
    work,
    temp,
    door,
    inside,
    container,
    command,
    env,
    limits: max,
    readable: system === 'darwin' ? [...readable, door, ...extra] : system === 'linux' ? [...readable, ...extra] : readable,
    extra,
    writes: more,
    input: serve ? 'pipe' : 'ignore',
    pipe,
    port: proxy.port,
  };
  const started = Date.now();
  let stopped = '';
  let output = '';
  let seen = 0;
  let peak = 0;
  let run;
  try {
    run = open ? await bare(spec) : await { win32: windows, linux, darwin: macos }[system]?.(spec);
    if (!run) throw new Error(tr('ce système n’a pas de bac à sable', 'this system has no sandbox'));
    const { proc } = run;
    const stop = (why) => {
      stopped ||= why;
      run.stop();
    };
    const take = (stream) => {
      const text = new StringDecoder('utf8');
      stream.on('data', (d) => {
        seen += d.length;
        const s = text.write(d);
        if (output.length < MAX_KEPT) output += s.slice(0, MAX_KEPT - output.length);
        onOutput(s);
        if (seen > MAX_OUTPUT && !serve) stop('output');
      });
    };
    take(proc.stdout);
    take(proc.stderr);
    // A server has no end of its own: whoever started it stops it.
    const timer = serve || !max.seconds ? null : setTimeout(() => stop('time'), max.seconds * 1000);
    const abort = () => stop('user');
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    let looking = false;
    const watch = setInterval(async () => {
      if (looking) return;
      looking = true;
      const size = folderSize(work, max.diskMb * 1024 * 1024);
      if (size.bytes > max.diskMb * 1024 * 1024 || size.files > MAX_FILES) stop('disk');
      if (system !== 'win32') {
        await readTable();
        const all = family(proc.pid);
        const rss = all.reduce((n, x) => n + x.rss * 1024, 0);
        peak = Math.max(peak, rss);
        if (rss > max.memoryMb * 1024 * 1024) stop('memory');
        else if (all.length > max.processes + 5) stop('processes');
      }
      looking = false;
    }, serve ? 3000 : 250);
    if (serve) (run.begun?.() || Promise.resolve(true)).then((ok) => ok && serve({ proc, stop: () => stop('user') }));
    const code = await new Promise((resolve, reject) => {
      proc.on('error', reject);
      proc.on('close', (c) => resolve(c ?? 137));
      // Stopped, and something still holds its output: it is over all the same.
      proc.on('exit', (c) => stopped && setTimeout(() => resolve(c ?? 137), 3000));
    }).finally(() => {
      clearTimeout(timer);
      clearInterval(watch);
      signal?.removeEventListener('abort', abort);
      if (system !== 'win32') run.stop(); // nothing it started stays
    });
    const verdict = run.verdict?.();
    if (run.verdict && !stopped) {
      if (!verdict?.ok) throw new Error(verdict?.error || tr('Windows n’a pas pu fermer la boîte', 'Windows could not close the box'));
      stopped = verdict.hit || '';
    }
    peak = Math.max(peak, verdict?.peakMemory || 0);
    // Linux itself ends a program that asks for too much, faster than it is watched here, and without a word.
    if (system === 'linux' && !open && !stopped && code === 137) stopped = 'memory';
    const size = folderSize(work, max.diskMb * 1024 * 1024);
    if (!stopped && size.bytes > max.diskMb * 1024 * 1024) stopped = 'disk';
    return {
      exitCode: run.verdict ? Number(verdict?.exitCode ?? 137) : code,
      output,
      cut: seen > output.length,
      stopped,
      ms: Date.now() - started,
      peakMemory: peak,
    };
  } finally {
    await proxy.close();
    if (system === 'linux' && pipe) fs.rmSync(path.dirname(pipe), { recursive: true, force: true });
  }
}

/** Without walls, after the user agreed to this very program: the caller has checked it. */
async function bare(p) {
  const win = process.platform === 'win32';
  const proc = spawn(p.command[0], p.command.slice(1), { cwd: p.work, env: p.env, stdio: [p.input, 'pipe', 'pipe'], windowsHide: true, detached: !win });
  return { proc, stop: () => (win ? execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {}) : killGroup(proc)) };
}

/** What the self-test runs in the box. The paths and the port come as arguments. */
const PROBE = `const fs = require('fs');
const [canary, outside, port] = process.argv.slice(2);
const t = (f) => { try { f(); return true; } catch { return false; } };
const r = { work: t(() => fs.writeFileSync('a', 'x')), read: t(() => fs.readFileSync(canary)), write: t(() => fs.writeFileSync(outside, 'x')) };
const end = (v) => { r.net = v; console.log('RESULT' + JSON.stringify(r)); process.exit(0); };
const s = require('net').connect(Number(port), '127.0.0.1');
s.on('connect', () => end(true)).on('error', () => end(false));
setTimeout(() => end(false), 800);
`;

/**
 * Tried for real, not guessed: a small program that writes in its folder, then tries to leave.
 * @returns {Promise<{ok:boolean, kind:string, why?:string}>}
 */
export async function tryBox(root) {
  const kind = { win32: 'appcontainer', linux: 'bubblewrap', darwin: 'seatbelt' }[process.platform] || 'none';
  const dir = path.join(root, `probe-${crypto.randomUUID()}`);
  const container = `OpenLab.Box.probe.${crypto.randomBytes(4).toString('hex')}`;
  const canary = path.join(dir, 'canary.txt');
  let arrived = false;
  const target = net.createServer((s) => ((arrived = true), s.end())).listen(0, '127.0.0.1');
  await new Promise((r) => target.once('listening', r));
  try {
    fs.mkdirSync(path.join(dir, 'work'), { recursive: true });
    fs.writeFileSync(canary, 'x');
    fs.writeFileSync(path.join(dir, 'work', 'probe.cjs'), PROBE);
    const out = await runBoxed({
      dir,
      door: path.join(root, 'bin'),
      container,
      program: nodePath(),
      args: ['probe.cjs', canary, path.join(dir, 'out.txt'), String(target.address().port)],
      limits: { seconds: 40 },
    });
    const r = JSON.parse(/RESULT(\{.*\})/.exec(out.output)?.[1] || 'null');
    if (!r) return { ok: false, kind, why: out.output.trim().slice(0, 300) || out.stopped || `code ${out.exitCode}` };
    // Seen from here: on Linux, a box has a /tmp of its own, where writing is not leaving.
    r.write = fs.existsSync(path.join(dir, 'out.txt'));
    // And a 127.0.0.1 of its own, where a door of OpenLab may have the same number.
    r.net = arrived;
    if (!r.work || r.read || r.write || r.net)
      return {
        ok: false,
        kind,
        why: tr(
          `les murs ne tiennent pas (${Object.keys(r)
            .filter((k) => (k === 'work' ? !r[k] : r[k]))
            .join(', ')})`,
          `the walls do not hold (${Object.keys(r)
            .filter((k) => (k === 'work' ? !r[k] : r[k]))
            .join(', ')})`
        ),
      };
    return { ok: true, kind };
  } catch (err) {
    return { ok: false, kind, why: String(err?.message || '').slice(0, 300) || kind };
  } finally {
    target.close();
    await forgetContainer(path.join(root, 'bin'), container);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
