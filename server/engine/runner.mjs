// Runs one llama-server process at a time, reachable only from this computer with a random key.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { listenOnFreePort } from '../security/ports.mjs';
import { tr } from '../i18n.mjs';

const bad = (status, message) => Object.assign(new Error(message), { status });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function freePort() {
  const s = await listenOnFreePort(() => net.createServer());
  const { port } = s.address();
  await new Promise((resolve) => s.close(resolve));
  return port;
}

/** Only what a program needs to start: no token of the user's shell reaches the engine. */
function engineEnv(exeDir, key) {
  const env = { LLAMA_API_KEY: key };
  for (const k of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'windir', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'XDG_RUNTIME_DIR', 'VK_ICD_FILENAMES', 'LANG'])
    if (process.env[k]) env[k] = process.env[k];
  if (process.platform === 'linux') env.LD_LIBRARY_PATH = exeDir;
  return env;
}

export class ModelRunner {
  /**
   * @param {{exe:()=>string|null, runFile:string, extraArgs:(id:string)=>string[]|Promise<string[]>, command:(exe:string, args:string[])=>[string, string[]]}} opts
   */
  constructor({ exe, runFile, extraArgs, command }) {
    this.exe = exe;
    this.runFile = runFile;
    this.extraArgs = extraArgs;
    this.command = command;
    this.current = null; // running llama-server
    this.waiters = [];
    this.closed = false;
    this.cleanup = this._stopLeftover();
  }

  /**
   * Loads a model if needed and reserves it. One model is in memory at a time: asking for
   * another one waits for the current answers to finish. Call `release()` when done.
   * @returns {Promise<{base_url:string, api_key:string, release:()=>void}>}
   */
  async acquire(id, file, signal) {
    if (!fs.existsSync(file)) throw bad(400, tr('Ce modèle n’est plus installé.', 'This model is no longer installed.'));
    await this.cleanup;
    // Loaded otherwise than asked now (its sight was added since): it is loaded again.
    const extra = await this.extraArgs(id);
    const same = (run) => run?.id === id && run.extra.join() === extra.join();
    for (;;) {
      signal?.throwIfAborted();
      if (this.closed) throw bad(503, tr('OpenLab se ferme.', 'OpenLab is closing.'));
      if (same(this.current) && !this.current.exited && !this.current.stopping) break;
      if (!this.current || this.current.exited || (!this.current.users && !this.current.stopping)) {
        const previous = this.current;
        // Set synchronously: another request arriving now waits for this one.
        this.current = { id, extra, users: 0, exited: false, stopping: false };
        this.current.ready = this._start(this.current, file, previous);
        this.current.ready.catch(() => {});
        break;
      }
      await this._changed(signal);
    }
    const run = this.current;
    run.users++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      run.users--;
      this._wake();
    };
    const onAbort = {};
    const aborted = signal && new Promise((_, reject) => signal.addEventListener('abort', (onAbort.fn = () => reject(signal.reason)), { once: true }));
    try {
      await (aborted ? Promise.race([run.ready, aborted]) : run.ready);
    } catch (err) {
      release();
      throw err;
    } finally {
      if (onAbort.fn) signal.removeEventListener('abort', onAbort.fn);
    }
    return { base_url: `http://127.0.0.1:${run.port}/v1`, api_key: run.key, release };
  }

  _wake() {
    for (const w of this.waiters.splice(0)) w();
  }

  _changed(signal) {
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }

  async _start(run, file, previous) {
    try {
      if (previous) await this._kill(previous);
      const exe = this.exe();
      if (!exe) throw bad(409, tr('Moteur absent : réinstallez un modèle dans Paramètres › Modèles locaux.', 'Engine missing: install a model again in Settings › Local models.'));
      run.port = await freePort();
      run.key = crypto.randomBytes(24).toString('hex');
      const [cmd, args] = this.command(exe, [
        '--model', file, '--alias', run.id,
        '--host', '127.0.0.1', '--port', String(run.port), '--cors-origins', 'localhost',
        '--parallel', '1', ...run.extra,
        // Gives the memory back after 10 idle minutes; the next message reloads the model.
        '--sleep-idle-seconds', '600', '--offline', '--no-ui',
      ]);
      // Closed, or replaced by another model, while waiting above: start nothing.
      if (this.closed || this.current !== run) throw bad(503, tr('Chargement du modèle annulé.', 'Model loading cancelled.'));
      const proc = spawn(cmd, args, { cwd: path.dirname(exe), env: engineEnv(path.dirname(exe), run.key), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      run.proc = proc;
      let log = '';
      proc.stderr.on('data', (d) => (log = (log + d).slice(-4000)));
      run.done = new Promise((resolve) => {
        const end = () => {
          run.exited = true;
          this._wake();
          resolve();
        };
        proc.once('exit', end);
        proc.once('error', (err) => {
          log += err.message;
          end();
        });
      });
      if (proc.pid) fs.writeFileSync(this.runFile, JSON.stringify({ pid: proc.pid, port: run.port, key: run.key }), { mode: 0o600 });
      // Large models on a slow disk take minutes to load.
      for (const end = Date.now() + 10 * 60_000; Date.now() < end; await sleep(250)) {
        if (run.exited) {
          console.warn('[OpenLab engine]', log.trim().split('\n').slice(-8).join('\n'));
          throw bad(
            502,
            /memory|alloc/i.test(log)
              ? tr('Mémoire insuffisante pour ce modèle. Choisissez-en un plus petit.', 'Not enough memory for this model. Choose a smaller one.')
              : tr('Le moteur n’a pas pu charger ce modèle.', 'The engine could not load this model.')
          );
        }
        const ok = await fetch(`http://127.0.0.1:${run.port}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
        if (ok && !run.exited) return;
      }
      throw bad(504, tr('Le modèle met trop de temps à se charger.', 'The model takes too long to load.'));
    } catch (err) {
      await this._kill(run);
      run.exited = true;
      this._wake();
      throw err;
    }
  }

  async _kill(run) {
    if (!run.proc || run.exited) return;
    run.stopping = true;
    run.proc.kill();
    const forced = setTimeout(() => run.proc.kill('SIGKILL'), 5000);
    await run.done;
    clearTimeout(forced);
    fs.rmSync(this.runFile, { force: true });
  }

  async stop() {
    const run = this.current;
    if (!run) return;
    await this._kill(run);
    if (this.current === run) this.current = null;
  }

  /** An engine left running by a crash of OpenLab: recognised by its own key, then stopped. */
  async _stopLeftover() {
    let run;
    try {
      run = JSON.parse(fs.readFileSync(this.runFile, 'utf-8'));
    } catch {
      return;
    }
    const ours = await fetch(`http://127.0.0.1:${Number(run.port)}/v1/models`, { headers: { Authorization: `Bearer ${run.key}` }, signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
    const other = ours && (await fetch(`http://127.0.0.1:${Number(run.port)}/v1/models`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false));
    if (ours && !other) {
      try {
        process.kill(run.pid);
      } catch {
        // already gone
      }
    }
    fs.rmSync(this.runFile, { force: true });
  }

  async close() {
    this.closed = true;
    this._wake();
    await this.stop();
  }
}
