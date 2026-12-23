// Loaded before a JavaScript program in a Windows box. Windows refuses named pipes there, and Node waits for them
// forever: what a child program prints goes through a file of the box instead. Python does not need this.
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable, Writable } = require('node:stream');

let count = 0;
let folder = null; // of this program only
const temp = () => path.join((folder ??= fs.mkdtempSync(path.join(os.tmpdir(), 'io-'))), String(++count));
// Some versions of Windows do not open the empty device to a box: an empty file does the same.
const nothing = (i) => {
  const file = temp();
  if (i) return fs.openSync(file, 'w');
  fs.writeFileSync(file, '');
  return fs.openSync(file, 'r');
};
const isPipe = (v) => v === undefined || v === null || v === 'pipe' || v === 'overlapped';
const refuse = (what) => Object.assign(new Error(`OpenLab: ${what} is not available in a box on Windows.`), { code: 'ERR_OPENLAB_BOX' });

/** Reads a file that another program is writing. */
function follow(file) {
  const fd = fs.openSync(file, 'r');
  let over = false;
  let timer = null;
  const s = new Readable({
    read() {
      if (!timer) look();
    },
    destroy(err, done) {
      clearTimeout(timer);
      fs.close(fd, () => fs.rm(file, { force: true }, () => done(err)));
    },
  });
  const look = () => {
    timer = null;
    const b = Buffer.alloc(65536);
    const n = fs.readSync(fd, b, 0, b.length, null);
    if (n) s.push(b.subarray(0, n));
    else if (over) s.push(null);
    else timer = setTimeout(look, 25);
  };
  s.finish = () => {
    over = true;
    if (!s.readableFlowing) s.resume();
  };
  return s;
}

const start = cp.ChildProcess.prototype.spawn;
cp.ChildProcess.prototype.spawn = function (options) {
  const given = Array.isArray(options.stdio) ? [...options.stdio] : [options.stdio, options.stdio, options.stdio];
  while (given.length < 3) given.push(undefined);
  if (given.includes('ipc')) throw refuse('a channel between Node programs (fork)');
  const files = [];
  const spare = [];
  const empty = (i) => (spare.push(nothing(i)), spare.at(-1));
  const stdio = given.map((v, i) => {
    if (v === 'ignore') return empty(i);
    if (!isPipe(v)) return v;
    if (i === 0) return empty(0);
    if (i > 2) throw refuse('an extra pipe');
    files[i] = temp();
    return fs.openSync(files[i], 'w');
  });
  let code;
  try {
    code = start.call(this, { ...options, stdio });
  } finally {
    files.forEach((f, i) => f && fs.closeSync(stdio[i]));
    spare.forEach((fd) => fs.closeSync(fd));
  }
  const streams = [null, null, null];
  files.forEach((f, i) => f && (streams[i] = follow(f)));
  if (isPipe(given[0])) streams[0] = new Writable({ write: (_c, _e, done) => done(refuse('writing to a child program')) });
  [this.stdin, this.stdout, this.stderr] = streams;
  this.stdio = streams;
  const emit = this.emit;
  this.emit = function (name, ...args) {
    if (name !== 'close') return emit.call(this, name, ...args);
    const left = streams.slice(1).filter(Boolean);
    let n = left.length;
    if (!n) return emit.call(this, name, ...args);
    for (const s of left) {
      s.once('close', () => --n || emit.call(this, name, ...args));
      s.finish();
    }
    return true;
  };
  return code;
};

const sync = cp.spawnSync;
cp.spawnSync = (file, args, options) => {
  if (!Array.isArray(args)) [args, options] = [[], args];
  options = { ...options };
  const given = Array.isArray(options.stdio) ? [...options.stdio] : [options.stdio, options.stdio, options.stdio];
  const input = options.input;
  delete options.input;
  const files = [];
  const spare = [];
  const empty = (i) => (spare.push(nothing(i)), spare.at(-1));
  const stdio = [0, 1, 2].map((i) => {
    if (given[i] === 'ignore') return empty(i);
    if (!isPipe(given[i])) return given[i];
    if (i === 0 && input === undefined) return empty(0);
    files[i] = temp();
    if (i === 0) fs.writeFileSync(files[i], input);
    return fs.openSync(files[i], i ? 'w' : 'r');
  });
  const r = sync(file, args, { ...options, stdio });
  spare.forEach((fd) => fs.closeSync(fd));
  const read = files.map((f, i) => {
    if (!f) return null;
    fs.closeSync(stdio[i]);
    const b = i ? fs.readFileSync(f) : null;
    fs.rmSync(f, { force: true });
    return b && options.encoding && options.encoding !== 'buffer' ? b.toString(options.encoding) : b;
  });
  r.output = [null, read[1] ?? null, read[2] ?? null];
  [, r.stdout, r.stderr] = r.output;
  return r;
};
const check = (r, command) => {
  if (r.error) throw r.error;
  if (r.status !== 0) throw Object.assign(new Error(`Command failed: ${command}\n${r.stderr || ''}`), r);
  return r.stdout;
};
cp.execFileSync = (file, args, options) => {
  if (!Array.isArray(args)) [args, options] = [[], args];
  return check(cp.spawnSync(file, args, options), [file, ...args].join(' '));
};
cp.execSync = (command, options) => check(cp.spawnSync(command, [], { ...options, shell: options?.shell || true }), command);

// Following links starts at the root of the disk, which Windows does not show to a box. Many servers ask it to know
// whether they are the program being run, and leave without a word when it fails.
const closed = (err) => ['EPERM', 'EACCES'].includes(err?.code);
const plainPath = (p) => {
  const full = path.resolve(p instanceof URL ? require('node:url').fileURLToPath(p) : String(p));
  fs.lstatSync(full); // it must exist
  return full;
};
const realSync = fs.realpathSync;
const realNow = (p, ...rest) => {
  try {
    return realSync(p, ...rest);
  } catch (err) {
    if (!closed(err)) throw err;
    return plainPath(p);
  }
};
realNow.native = (p, ...rest) => {
  try {
    return realSync.native(p, ...rest);
  } catch (err) {
    if (!closed(err)) throw err;
    return plainPath(p);
  }
};
fs.realpathSync = realNow;
const later = (p, options, done = options) => {
  let found;
  let error = null;
  try {
    found = realNow(p, typeof options === 'function' ? undefined : options);
  } catch (err) {
    error = err;
  }
  process.nextTick(done, error, found);
};
later.native = later;
fs.realpath = later;
fs.promises.realpath = async (p, ...rest) => realNow(p, ...rest);
require('node:module').syncBuiltinESMExports();
