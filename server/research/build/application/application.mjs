// The applications that OpenLab made: where each one lives, how it runs, and how it is shown.
//
//   <data of OpenLab>/applications/<name>/application   the project, opened to the user; its `data/` holds what they wrote
//   <data of OpenLab>/applications/<name>/.openlab      what OpenLab needs beside it: its runner, its trials
//   <data of OpenLab>/applications/.packages            the packages already downloaded, by fingerprint: once for all
//
// It always runs in a closed box: no network, no key, nothing of the user but its own folder. It opens no port there: OpenLab
// opens one on 127.0.0.1 and hands each request over. Its window is another profile than OpenLab's, and only reaches that port.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from '../../../config.mjs';
import { tr } from '../../../i18n.mjs';
import { nodePath, runBoxed } from '../../../sandbox/platform.mjs';
import { fail } from '../../common.mjs';

export const REGISTRY = 'registry.npmjs.org';
const BUILD = { seconds: 600, memoryMb: 2048, processes: 32, diskMb: 1024 };
const SERVE = { memoryMb: 768, processes: 12, cpu: 50, diskMb: 2048 };
const MOST = 2 * 1024 * 1024;
const PATIENCE = 30_000;
const nameOfPackage = (sum) => `${Buffer.from(String(sum).replace(/^sha512-/, ''), 'base64').toString('hex')}.tgz`;

export class Applications {
  /**
   * @param {object} p
   * @param {object} p.sandbox
   * @param {null | {ask:(op:string, args:object, ms?:number) => Promise<any>}} p.window  the windows of the desktop application
   * @param {null | ((folder:string) => void)} p.openFolder
   * @param {(id:string) => void} p.onChange  an application was opened, stopped or has ended
   * @param {(p:object) => Promise<object>} [p.launch]  runs a program in a box: only the tests give another one
   */
  constructor({ dataDir, sandbox, window = null, openFolder = null, onChange = () => {}, launch = runBoxed, hunt = env('HUNT') === '1' }) {
    // hunt: the critic looks for a case that breaks each file. Asleep: in five readings it never changed anything (RESULTS.md).
    Object.assign(this, { sandbox, window, openFolder, onChange, launch, hunt });
    this.root = path.join(dataDir, 'applications');
    this.packages = path.join(this.root, '.packages');
    /** Those that run now: id of the study → { url, stop, over }. */
    this.live = new Map();
  }

  // --- Its folder ---------------------------------------------------------------------------------------------

  /** Only a name this code made: never a path. */
  dir(name) {
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(String(name))) throw fail(tr('Application introuvable.', 'Application not found.'), 404);
    return path.join(this.root, name);
  }
  project(name) {
    return path.join(this.dir(name), 'application');
  }
  /** A file of the project, inside it whatever its name says, and never through a link. */
  file(name, rel) {
    const root = this.project(name);
    const to = path.resolve(root, ...String(rel).split('/'));
    if (!to.startsWith(root + path.sep)) throw fail(tr('Nom de fichier refusé.', 'File name refused.'));
    for (let at = path.dirname(to); at.length > root.length; at = path.dirname(at))
      if (fs.existsSync(at) && fs.lstatSync(at).isSymbolicLink()) throw fail(tr('Nom de fichier refusé.', 'File name refused.'));
    return to;
  }
  read(name, rel) {
    try {
      return fs.readFileSync(this.file(name, rel), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }
  write(name, rel, content) {
    const to = this.file(name, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.rmSync(to, { force: true });
    fs.writeFileSync(to, content, { flag: 'wx' });
  }
  drop(name, rel) {
    fs.rmSync(this.file(name, rel), { force: true });
  }
  /** Every file of the project that is given away: neither packages, nor data, nor private settings. */
  list(name) {
    const root = this.project(name);
    const out = [];
    const walk = (rel) => {
      for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
        const at = rel ? `${rel}/${e.name}` : e.name;
        if (!rel && ['node_modules', 'data', '.env'].includes(e.name)) continue;
        if (e.isDirectory()) walk(at);
        else if (e.isFile() && !/\.(?:db|sqlite)(?:-\w+)?$/i.test(e.name)) out.push(at);
      }
    };
    if (fs.existsSync(root)) walk('');
    return out.sort();
  }

  // --- Making it: what runs in the box ------------------------------------------------------------------------

  /** Why nothing can run here; '' when it can. */
  async closed() {
    if (!this.sandbox.settings().enabled) return tr('Le bac à sable est désactivé dans Paramètres › Bac à sable.', 'The sandbox is turned off in Settings › Sandbox.');
    const state = await this.sandbox.check();
    return state.ok ? '' : tr(`Cet ordinateur ne peut pas fermer la boîte où l’application est essayée${state.why ? ` (${state.why})` : ''}.`, `This computer cannot close the box where the application is tried${state.why ? ` (${state.why})` : ''}.`);
  }
  _prepare(name) {
    const beside = path.join(this.dir(name), '.openlab');
    fs.mkdirSync(beside, { recursive: true });
    // Written again each time: what runs there could have changed it.
    fs.writeFileSync(path.join(beside, 'inside.mjs'), fs.readFileSync(new URL('./inside.mjs', import.meta.url)));
    return beside;
  }
  /**
   * One step in the box. @returns {Promise<{ok:boolean, said:object[], output:string, stopped:string}>} `said`: its lines
   */
  async run(name, what, { files = [], owner, title, why, hosts = [], signal, onLine = () => {} } = {}) {
    this._prepare(name);
    const said = [];
    const r = await this.sandbox.project({
      owner,
      name: title,
      folder: this.dir(name),
      args: ['.openlab/inside.mjs', what, ...files],
      hosts,
      limits: BUILD,
      why,
      code: `${what} ${files.join(' ')}`.trim(),
      signal,
      heard: (text) => {
        for (const l of text.split('\n')) {
          if (!l.startsWith('{')) continue;
          try {
            const o = JSON.parse(l);
            said.push(o);
            onLine(o);
          } catch {
            // something else was printed
          }
        }
      },
    });
    signal?.throwIfAborted();
    for (const x of said) if (x.why) x.why = this.plain(name, x.why);
    return { ok: r.status === 'succeeded', said, output: this.plain(name, r.output || r.message || ''), stopped: r.stopped || '' };
  }
  /** Where it is on this computer is said to nobody, a model least of all: only the place in the project. */
  plain(name, text) {
    const root = this.project(name);
    return [root, pathToFileURL(root).href].flatMap((x) => [`${x}${path.sep}`, `${x}/`]).reduce((s, x) => s.replaceAll(x, ''), text);
  }

  /** The packages of a lock file for this computer that are not here yet. */
  missing(lock) {
    const here = (p) => fs.existsSync(path.join(this.packages, nameOfPackage(p.integrity)));
    const fits = (l, mine) => !l || l.includes(mine);
    return Object.entries(lock.packages).filter(([at, p]) => at && fits(p.os, process.platform) && fits(p.cpu, process.arch) && !here(p) && !(process.platform === 'linux' && /-(?:gnu|musl)$/.test(at)));
  }
  /** Those already downloaded are put beside the project, and the new ones are kept once their fingerprint was compared here. */
  async install(name, o) {
    const beside = path.join(this._prepare(name), 'packages');
    const lock = JSON.parse(this.read(name, 'package-lock.json'));
    const sums = Object.entries(lock.packages).filter(([at]) => at).map(([, p]) => p.integrity);
    fs.mkdirSync(beside, { recursive: true });
    for (const sum of sums) {
      const kept = path.join(this.packages, nameOfPackage(sum));
      if (fs.existsSync(kept)) fs.copyFileSync(kept, path.join(beside, nameOfPackage(sum)));
    }
    const r = await this.run(name, 'install', o);
    fs.mkdirSync(this.packages, { recursive: true });
    for (const sum of sums) {
      const [from, to] = [path.join(beside, nameOfPackage(sum)), path.join(this.packages, nameOfPackage(sum))];
      // What is looked at is what is read: the file is opened once, never through a link, and one that is there stays.
      let at = null;
      try {
        at = fs.openSync(from, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
        const data = fs.fstatSync(at).isFile() ? fs.readFileSync(at) : null;
        if (data && `sha512-${crypto.createHash('sha512').update(data).digest('base64')}` === sum) fs.writeFileSync(to, data, { flag: 'wx' });
      } catch (err) {
        if (!['ENOENT', 'EEXIST', 'ELOOP'].includes(err.code)) throw err;
      } finally {
        if (at !== null) fs.closeSync(at);
      }
    }
    fs.rmSync(beside, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    return r;
  }
  /** The version in use, put aside while another one is tried. Data and packages stay where they are. */
  aside(name) {
    const to = path.join(this.dir(name), '.openlab', 'before');
    fs.rmSync(to, { recursive: true, force: true });
    for (const f of this.list(name)) {
      const at = path.join(to, ...f.split('/'));
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.copyFileSync(this.file(name, f), at);
    }
  }
  /** Puts it back, file by file: what the other one had added goes. */
  back(name) {
    const from = path.join(this.dir(name), '.openlab', 'before');
    if (!fs.existsSync(from)) return;
    for (const f of this.list(name)) this.drop(name, f);
    for (const e of fs.readdirSync(from, { recursive: true, withFileTypes: true }))
      if (e.isFile()) {
        const at = path.join(e.parentPath, e.name);
        const to = this.file(name, path.relative(from, at).split(path.sep).join('/'));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(at, to);
      }
  }
  /** Once the screens are built, nothing needs the packages any more: they can always be put back. */
  tidy(name) {
    fs.rmSync(path.join(this.project(name), 'node_modules'), { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    fs.rmSync(path.join(this.dir(name), '.openlab', 'trial'), { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
  /** An empty folder for the data of a trial, or a copy of the data of the user. */
  trial(name, { copy = false } = {}) {
    const rel = `.openlab/trial/${crypto.randomBytes(4).toString('hex')}`;
    const to = path.join(this.dir(name), ...rel.split('/'));
    fs.mkdirSync(to, { recursive: true });
    const own = path.join(this.project(name), 'data');
    // Whatever its database is called; the copies of the past days stay where they are.
    if (copy && fs.existsSync(own)) fs.cpSync(own, to, { recursive: true, filter: (f) => f !== path.join(own, 'backups') && !fs.lstatSync(f).isSymbolicLink() });
    return rel;
  }
  hasData(name) {
    const own = path.join(this.project(name), 'data');
    return fs.existsSync(own) && fs.readdirSync(own).length > 0;
  }

  // --- Running it ---------------------------------------------------------------------------------------------

  /**
   * Starts its server in the box, and a door on this computer that leads to it.
   * @returns {Promise<{url:string, stop:() => Promise<void>, over:Promise<string>, log:() => string}>}
   */
  async serve(name, { data = 'application/data', port = 0, signal, clock = '' } = {}) {
    const why = await this.closed();
    if (why) throw fail(why, 409);
    this._prepare(name);
    const folder = this.dir(name);
    const end = new AbortController();
    const waiting = new Map();
    let speak = null;
    let log = '';
    let left = '';
    let ready;
    const started = new Promise((resolve) => {
      ready = resolve;
    });
    const hear = (chunk) => {
      left += chunk;
      const lines = left.split('\n');
      left = lines.pop();
      for (const l of lines) {
        let o = null;
        try {
          o = JSON.parse(l);
        } catch {
          log = `${log}${l}\n`.slice(-8000);
          continue;
        }
        if (o.ready) ready(true);
        else {
          waiting.get(o.id)?.(o);
          waiting.delete(o.id);
        }
      }
    };
    const over = this.launch({
      dir: folder,
      folder,
      door: this.sandbox.door,
      container: this.sandbox._container(this.sandbox.boxOf(folder)),
      program: nodePath(),
      args: ['.openlab/inside.mjs', 'serve', data, ...(clock ? [clock] : [])],
      limits: SERVE,
      allowed: () => [],
      signal: signal ? AbortSignal.any([signal, end.signal]) : end.signal,
      serve: ({ proc }) => {
        speak = (o) => proc.stdin.writable && proc.stdin.write(`${JSON.stringify(o)}\n`);
        proc.stdin.on('error', () => {});
        proc.stdout.setEncoding('utf8');
        proc.stdout.on('data', hear);
        proc.stderr.on('data', (d) => {
          log = `${log}${d}`.slice(-8000);
        });
      },
    }).then(
      (r) => (r.stopped && r.stopped !== 'user' ? r.stopped : ''),
      (err) => err.message
    );
    void over.then(() => ready(false));
    const timer = setTimeout(() => ready(false), PATIENCE);
    const ok = await started;
    clearTimeout(timer);
    if (!ok) {
      end.abort();
      const said = await over;
      signal?.throwIfAborted();
      // The error and its place, not the inside of Node: this is what has to be corrected.
      const useful = log.split(/\r?\n/).filter((l) => l.trim() && !/^\s+at |^\s*\^+\s*$|^Node\.js v|^node:|ExperimentalWarning|--trace-warnings/.test(l));
      const why = said || this.plain(name, useful.slice(0, 5).join(' ')).replace(/file:\/\/\/\S*?\/application\//g, '').slice(0, 500);
      throw fail(tr(`L’application n’a pas démarré. ${why}`, `The application did not start. ${why}`).trim(), 502);
    }

    let next = 0;
    const door = http.createServer((req, res) => {
      const pieces = [];
      let size = 0;
      req.on('data', (d) => {
        size += d.length;
        if (size <= MOST) pieces.push(d);
      });
      req.on('error', () => {});
      req.on('end', () => {
        if (size > MOST) return res.writeHead(413).end();
        const id = ++next;
        const late = setTimeout(() => (waiting.delete(id), res.writeHead(504).end()), PATIENCE);
        waiting.set(id, (o) => {
          clearTimeout(late);
          const { 'transfer-encoding': _t, connection: _c, 'keep-alive': _k, 'content-length': _l, ...headers } = o.headers;
          const body = Buffer.from(o.body || '', 'base64');
          res.writeHead(o.status, { ...headers, 'content-length': body.length }).end(req.method === 'HEAD' ? undefined : body);
        });
        speak({ id, method: req.method, url: req.url, headers: req.headers, body: size ? Buffer.concat(pieces).toString('base64') : '' });
      });
    });
    await new Promise((resolve, reject) => door.once('error', reject).listen(port, '127.0.0.1', resolve));
    void over.then(() => {
      door.close();
      door.closeAllConnections();
      for (const answer of waiting.values()) answer({ status: 502, headers: {}, body: '' });
    });
    return {
      port: door.address().port,
      url: `http://127.0.0.1:${door.address().port}/`,
      over,
      log: () => log,
      /** Asked to end by itself first, so that its database is closed. */
      stop: async () => {
        speak({ stop: true });
        const slow = setTimeout(() => end.abort(), 4000);
        await over;
        clearTimeout(slow);
      },
    };
  }

  /** Opened by the user: started if need be, then shown in its own window. */
  async open(id, { name, title }) {
    if (!this.window) throw fail(tr('L’application s’ouvre depuis OpenLab installé sur votre ordinateur. Ici, téléchargez son archive.', 'The application opens from OpenLab installed on your computer. Here, download its archive.'), 409);
    let one = this.live.get(id);
    if (!one) {
      one = await this.serve(name);
      this.live.set(id, one);
      void one.over.then(() => {
        if (this.live.get(id) !== one) return;
        this.live.delete(id);
        void this.window.ask('app-page:hide', { id }).catch(() => {});
        this.onChange(id);
      });
      this.onChange(id);
    }
    await this.window.ask('app-page:show', { id, url: one.url, title });
  }
  async stop(id) {
    const one = this.live.get(id);
    if (!one) return;
    await one.stop();
    // Its end is heard just before: see open().
    await new Promise((r) => setImmediate(r));
  }
  running(id) {
    return this.live.has(id);
  }
  show(name) {
    if (!this.openFolder) throw fail(tr('Le dossier s’ouvre depuis OpenLab installé sur votre ordinateur.', 'The folder opens from OpenLab installed on your computer.'), 409);
    this.openFolder(this.project(name));
  }

  /** The study is deleted. What the user wrote in the application is theirs: with data, the project stays in its folder. */
  async remove(id, name) {
    await this.stop(id);
    if (!name) return;
    const dir = this.dir(name);
    if (!fs.existsSync(dir)) return;
    this.tidy(name);
    if (!this.hasData(name)) await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
  async close() {
    await Promise.allSettled([...this.live.values()].map((x) => x.stop()));
  }

  // --- A page tried by OpenLab --------------------------------------------------------------------------------

  /** A window that nobody sees, on this address only. null: there is no window here. */
  async page(url, { width, height }) {
    if (!this.window) return null;
    const { ask } = this.window;
    const id = await ask('app-page:open', { url, width, height });
    return {
      run: (code, ms = 60_000) => ask('app-page:run', { id, code }, ms),
      size: (w, h) => ask('app-page:size', { id, width: w, height: h }),
      load: () => ask('app-page:load', { id }),
      shot: async () => Buffer.from(await ask('app-page:shot', { id }), 'base64'),
      close: () => ask('app-page:close', { id }).catch(() => {}),
    };
  }
}
