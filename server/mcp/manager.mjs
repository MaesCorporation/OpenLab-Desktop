import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { writeFileAtomic } from '../storage/backups.mjs';
import { tr } from '../i18n.mjs';
import { capability, HIDDEN, isLocalOnly } from '../proactive/policy.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';
import { filesIn, freshIn } from '../files/folder.mjs';
import { forgetContainer, runBoxed } from '../sandbox/platform.mjs';
import { cleanHost, looksPrivate } from '../sandbox/proxy.mjs';
import { NO_HURRY } from '../ai/patience.mjs';
import { HUGGING_FACE, knownFor, knownTool } from './huggingface.mjs';
import { checkFolder, commandHash, plainEnv, plan, readBox, wantedFolders } from './boxed.mjs';

const RPC_TIMEOUT_MS = 15_000;
const CALL_TIMEOUT_MS = 60_000;
/** The first start of a server may fetch its packages. */
const FIRST_TIMEOUT_MS = 90_000;
const BOX_LIMITS = { memoryMb: 2048, processes: 48, cpu: 60, diskMb: 1024 };
/** Waits before the 1st, 2nd and 3rd restart of a server that died by itself. */
const RESTART_DELAYS_MS = [2_000, 10_000, 60_000];
const PING_EVERY_MS = 60_000;
/** Stop leaves what is being done without waiting for it. */
const stoppable = (work, signal) =>
  !signal
    ? work
    : new Promise((ok, no) => {
        const stop = () => no(signal.reason || new Error('AbortError'));
        if (signal.aborted) stop();
        signal.addEventListener('abort', stop, { once: true });
        work.then(ok, no).finally(() => signal.removeEventListener('abort', stop));
      });

const parseMap = (json) => {
  const v = JSON.parse(json || '{}');
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v, k)]));

/** True if `cmd` is an existing path or is found in PATH (with PATHEXT on Windows). */
export function commandExists(cmd, env = process.env) {
  if (!cmd) return false;
  if (cmd.includes('/') || cmd.includes('\\')) return fs.existsSync(cmd);
  const exts = process.platform === 'win32' ? ['', ...(env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')] : [''];
  for (const dir of (env.PATH || env.Path || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      try {
        if (fs.statSync(path.join(dir, cmd + ext)).isFile()) return true;
      } catch {
        // not here
      }
    }
  }
  return false;
}

/**
 * Environment variables that change which program runs or what it loads. An imported
 * config could otherwise show a harmless command while running something else.
 */
const DANGEROUS_ENV = /^(PATH|PATHEXT|COMSPEC|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PERL5OPT|PERL5LIB|RUBYOPT|BASH_ENV|ENV|LD_.*|DYLD_.*)$/i;

/** Keeps only string env values whose names do not hijack the launched program. */
export function sanitizeImportedEnv(env) {
  const kept = {};
  const dropped = [];
  if (!env || typeof env !== 'object' || Array.isArray(env)) return { env: kept, dropped };
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) || DANGEROUS_ENV.test(k)) dropped.push(k);
    else kept[k] = v;
  }
  return { env: kept, dropped };
}

/** The version asked for over HTTP; the server answers with the one it speaks. */
const HTTP_VERSION = '2025-06-18';

/** The answer to this request, in a body of JSON or in a stream of events: both are allowed, as the server likes. */
export function answerIn({ text, type }, id) {
  const read = (t) => {
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  };
  const found = /event-stream/i.test(type) || /^(?:event|data|id|retry|:)/.test(text.trimStart())
    ? text.split(/\r?\n\r?\n/).map((event) => read(event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n')))
    : [read(text)];
  const all = found.flat().filter((m) => m && typeof m === 'object');
  return all.find((m) => m.id === id && ('result' in m || 'error' in m)) || all.find((m) => 'error' in m) || null;
}

/**
 * What the model reads of a result: many servers give the same thing twice, as an object and as its text, and add counters
 * for programs. Paid twice, it taught nothing more.
 */
export function onlyOnce(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const { _meta, structuredContent, ...rest } = result;
  if (structuredContent === undefined) return rest;
  const texts = (Array.isArray(rest.content) ? rest.content : []).filter((c) => c?.type === 'text');
  const same = texts.some((c) => {
    try {
      return isDeepStrictEqual(JSON.parse(c.text), structuredContent);
    } catch {
      return false;
    }
  });
  if (!same) return { ...rest, structuredContent };
  const others = rest.content.filter((c) => c.type !== 'text');
  // Kept as an object: its text often has thousands of spaces.
  return texts.length === 1 ? { ...rest, content: others, structuredContent } : rest;
}

export class MCPManager {
  constructor(db, onUpdate = () => {}, { restartDelaysMs = RESTART_DELAYS_MS, pingEveryMs = PING_EVERY_MS } = {}) {
    this.db = db;
    this.onUpdate = onUpdate;
    this.restartDelaysMs = restartDelaysMs;
    this.pingEveryMs = pingEveryMs;
    this.sandbox = null; // given by index.mjs: without it, no local server starts
    this.restarts = new Map(); // id -> { count, timer }
    this.processes = new Map(); // id -> { proc, status, tools, resources, prompts, logs, nextId, pending, buffer }
    this.configPath = path.join(this.db.dataDir, 'mcp_config.json');
  }

  /** Starts the auto-start servers. Resolves once each one is connected or has failed. */
  async init() {
    this.exportConfigFile(); // also rewrites a file that older builds filled with secrets
    if (!capability(this.db, 'mcpEnabled')) return;
    await Promise.allSettled(
      this._rows()
        .filter((s) => s.enabled && s.auto_start)
        .map((s) =>
          this.startServer(s.id).catch((err) => {
            console.warn(`[MCP] Auto-start failed for ${s.name}:`, err.message);
          })
        )
    );
  }

  /** Internal: environment values and headers are decrypted. Never send this to a client. */
  _rows() {
    const open = (json) => mapValues(parseMap(json), (v) => this.db.secretBox.decrypt(String(v)));
    return this.db.db
      .prepare('SELECT * FROM mcp_servers ORDER BY created_at, rowid')
      .all()
      .map((row) => ({ ...row, args: JSON.parse(row.args_json || '[]'), env: open(row.env_json), headers: open(row.headers_json), enabled: Boolean(row.enabled), auto_start: Boolean(row.auto_start) }));
  }

  /** Values that must never show up in a log, a step or a notification. */
  secretValues() {
    return this._rows().flatMap((s) => [...Object.values(s.env), ...Object.values(s.headers)]);
  }

  /** The server behind a tool name, running or not. */
  serverOfTool(fullToolName) {
    return this._rows().find((s) => fullToolName.startsWith(`mcp__${s.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`)) || null;
  }

  /** Safe for clients: the names of the variables and headers, never their values. */
  listServers() {
    const masked = (json) => mapValues(parseMap(json), (v) => (v ? HIDDEN : ''));
    return this.db.db
      .prepare('SELECT * FROM mcp_servers ORDER BY created_at, rowid')
      .all()
      .map(({ args_json, env_json, headers_json, box_json, ...row }) => {
        const runtime = this.processes.get(row.id);
        const local = (row.transport || 'stdio') === 'stdio';
        const box = readBox(box_json);
        const args = JSON.parse(args_json || '[]');
        return {
          ...row,
          args,
          env: masked(env_json),
          headers: masked(headers_json),
          enabled: Boolean(row.enabled),
          auto_start: Boolean(row.auto_start),
          status: runtime?.status || 'stopped',
          tools: runtime?.tools || [],
          resources: runtime?.resources || [],
          prompts: runtime?.prompts || [],
          logs: runtime?.logs || [],
          box: local
            ? {
                closed: box.outside !== commandHash({ command: row.command, args }),
                hosts: box.hosts,
                folders: box.folders,
                wanted: wantedFolders({ args }, box),
                reached: this.reached(row.id),
              }
            : null,
        };
      });
  }

  saveServer(srv) {
    const now = new Date().toISOString();
    const id = srv.id || crypto.randomUUID();
    // A masked value sent back by the UI keeps the stored one.
    const before = this._rows().find((s) => s.id === id);
    const seal = (next, prev = {}) => JSON.stringify(mapValues(next || prev, (v, k) => this.db.secretBox.encrypt(v === HIDDEN ? prev[k] || '' : String(v ?? ''))));
    // An update, not a replacement: a new row would move the server to the end of those made at the same time.
    this.db.db
      .prepare(
        `INSERT INTO mcp_servers (id, name, transport, command, args_json, env_json, url, headers_json, enabled, auto_start, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, transport = excluded.transport, command = excluded.command, args_json = excluded.args_json,
           env_json = excluded.env_json, url = excluded.url, headers_json = excluded.headers_json, enabled = excluded.enabled, auto_start = excluded.auto_start`
      )
      .run(
        id,
        srv.name,
        srv.transport || 'stdio',
        srv.command || '',
        JSON.stringify(srv.args || []),
        seal(srv.env, before?.env),
        srv.url || '',
        seal(srv.headers, before?.headers),
        srv.enabled !== false ? 1 : 0,
        srv.auto_start !== false ? 1 : 0,
        now
      );
    this.exportConfigFile();
    this.onUpdate();
    return this.listServers().find((s) => s.id === id);
  }

  /**
   * The servers of Hugging Face, added once and started. One that does not answer stays in the list, and is said.
   * @returns {Promise<{tools:string[], failed:{name:string, error:string}[]}>} `tools`: what to give to an agent
   */
  async addHuggingFace() {
    if (isLocalOnly(this.db)) throw Object.assign(new Error(tr('Mode local uniquement : Hugging Face est en ligne.', 'Local-only mode: Hugging Face is online.')), { status: 403 });
    if (!capability(this.db, 'mcpEnabled')) throw Object.assign(new Error(tr('MCP est désactivé dans Paramètres › Capacités.', 'MCP is turned off in Settings › Capabilities.')), { status: 403 });
    const failed = [];
    const tools = [];
    for (const k of HUGGING_FACE) {
      const row = this._rows().find((s) => s.transport !== 'stdio' && String(s.url || '').replace(/\/$/, '') === k.url) || this.saveServer({ name: k.name, transport: 'http', url: k.url, enabled: true, auto_start: true });
      tools.push(`mcp__${row.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`);
      if (this.processes.get(row.id)?.status === 'running') continue;
      await this.startServer(row.id).catch((e) => failed.push({ name: row.name, error: e.message }));
    }
    return { tools, failed };
  }

  /** Where it went, and where it was refused: kept, without what was said. */
  reached(id) {
    return this.db.db.prepare('SELECT host, port, ok, why, count, last_at FROM mcp_hosts WHERE server_id = ? ORDER BY last_at DESC LIMIT 50').all(id);
  }

  _wentTo(id, { host, port, ok, why = '' }) {
    this.db.db
      .prepare(
        `INSERT INTO mcp_hosts (server_id, host, port, ok, why, count, last_at) VALUES (?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(server_id, host, port, ok) DO UPDATE SET count = count + 1, why = excluded.why, last_at = excluded.last_at`
      )
      .run(id, host, port || 0, ok ? 1 : 0, why, new Date().toISOString());
    if (!ok) this._appendLog(id, 'error', tr(`Site refusé par la boîte : ${host}`, `Site refused by the box: ${host}`));
  }

  /** What the user opens to a local server: folders, sites, or, for this very command, the whole computer. */
  setBox(id, { hosts, folders, outside }) {
    const row = this._rows().find((s) => s.id === id);
    if (!row) throw Object.assign(new Error('Serveur MCP introuvable'), { status: 404 });
    const now = readBox(row.box_json);
    const next = {
      hosts: hosts ? [...new Set(hosts.map(cleanHost).filter(Boolean))].slice(0, 50) : now.hosts,
      folders: folders ? folders.slice(0, 20).map((f) => ({ path: checkFolder(f?.path, this.db.dataDir), write: f?.write === true })) : now.folders,
      outside: outside === undefined ? now.outside : outside ? commandHash(row) : '',
    };
    this.stopServer(id);
    this.db.db.prepare('UPDATE mcp_servers SET box_json = ? WHERE id = ?').run(JSON.stringify(next), id);
    const closed = now.folders.filter((f) => !next.folders.some((n) => n.path === f.path)).map((f) => f.path);
    if (closed.length && this.sandbox) void forgetContainer(this.sandbox.door, this._container(row, now), closed);
    this.onUpdate();
  }

  /** On Windows, the walls follow the name of the box: with other folders, another name, that was never let in elsewhere. */
  _container(server, box = readBox(server.box_json)) {
    return `OpenLab.Box.mcp.${crypto.createHash('sha256').update(JSON.stringify([server.id, box.folders])).digest('hex').slice(0, 24)}`;
  }

  deleteServer(id) {
    const row = this._rows().find((s) => s.id === id);
    this.stopServer(id);
    this.db.db.prepare('DELETE FROM mcp_hosts WHERE server_id = ?').run(id);
    if (row && this.sandbox && (row.transport || 'stdio') === 'stdio') {
      const box = readBox(row.box_json);
      const dir = path.join(this.sandbox.root, 'mcp', id);
      void forgetContainer(this.sandbox.door, this._container(row), box.folders.map((f) => f.path)).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
    }
    this.db.db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
    this.exportConfigFile();
    this.onUpdate();
  }

  /** Server list in the usual mcp_config.json shape. Secret values are left empty, to fill in again. */
  exportConfigFile() {
    const blank = (o) => mapValues(o, () => '');
    const servers = this.listServers().map((s) => ({ ...s, env: blank(s.env), headers: blank(s.headers) }));
    const mcpServers = {};
    for (const s of servers) {
      if (s.transport === 'stdio') {
        mcpServers[s.name] = { command: s.command, args: s.args, env: s.env };
      } else {
        mcpServers[s.name] = { url: s.url, transport: s.transport, headers: s.headers };
      }
    }
    const json = { mcpServers };
    writeFileAtomic(this.configPath, JSON.stringify(json, null, 2));
    return json;
  }

  /**
   * Imports an mcp_config.json. Imported servers are saved but NEVER started
   * automatically (auto_start off): the user sees each command in the list and
   * starts it explicitly (risk X1 of SECURITY_MODEL.md).
   */
  importConfigJson(jsonObj) {
    const map = jsonObj?.mcpServers || jsonObj || {};
    if (!map || typeof map !== 'object' || Array.isArray(map)) throw Object.assign(new Error('Format attendu : { "mcpServers": { … } }'), { status: 400 });
    const imported = [];
    for (const [name, cfg] of Object.entries(map).slice(0, 50)) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (cfg.command !== undefined && typeof cfg.command !== 'string') continue;
      if (cfg.args !== undefined && !(Array.isArray(cfg.args) && cfg.args.every((a) => typeof a === 'string'))) continue;
      const transport = cfg.url ? (cfg.transport || 'sse') : 'stdio';
      const { env, dropped } = sanitizeImportedEnv(cfg.env);
      const saved = this.saveServer({
        name,
        transport,
        command: cfg.command || '',
        args: Array.isArray(cfg.args) ? cfg.args : [],
        env,
        url: cfg.url || '',
        headers: cfg.headers || {},
        enabled: true,
        auto_start: false,
      });
      imported.push(dropped.length ? { ...saved, droppedEnv: dropped } : saved);
    }
    return imported;
  }

  _appendLog(id, level, msg) {
    const rt = this.processes.get(id);
    if (!rt) return;
    let text = String(msg).slice(0, 1000);
    for (const v of [...Object.values(rt.server.env), ...Object.values(rt.server.headers)]) if (v.length >= 6) text = text.split(v).join(HIDDEN);
    rt.logs.push({ ts: new Date().toISOString(), level, msg: text });
    if (rt.logs.length > 200) rt.logs.shift();
  }

  async startServer(id, { restart = false } = {}) {
    const server = this._rows().find((s) => s.id === id);
    if (!server) throw Object.assign(new Error('Serveur MCP introuvable'), { status: 404 });
    if (!capability(this.db, 'mcpEnabled')) throw Object.assign(new Error(tr('MCP est désactivé dans Paramètres › Capacités.', 'MCP is turned off in Settings › Capabilities.')), { status: 403 });
    this.stopServer(id, { keepRestarts: restart });

    const runtime = {
      id,
      server,
      proc: null,
      status: 'starting',
      tools: [],
      resources: [],
      prompts: [],
      logs: [],
      nextId: 1,
      pending: new Map(),
      buffer: '',
      abort: new AbortController(),
      ping: null,
    };
    this.processes.set(id, runtime);
    this.onUpdate();

    try {
      if (server.transport === 'stdio') {
        await this._startStdio(runtime, server);
      } else {
        await this._startHttpOrSse(runtime, server);
      }
      if (this.processes.get(id) !== runtime) throw new Error(tr('Serveur MCP arrêté', 'MCP server stopped'));
      runtime.status = 'running';
      runtime.startedAt = Date.now();
      this._watch(runtime);
      this._appendLog(id, 'info', `Serveur MCP "${server.name}" connecté (${runtime.tools.length} outils).`);
    } catch (err) {
      runtime.status = 'error';
      this._appendLog(id, 'error', err.message || String(err));
      throw err;
    } finally {
      this.onUpdate();
    }
  }

  /** Health check: a server that stops answering twice in a row is restarted. */
  _watch(rt) {
    let missed = 0;
    rt.ping = setInterval(async () => {
      // One at a time, for some: busy with a long work is not dead.
      if (rt.working) return;
      try {
        await this._rpc(rt, 'ping', {}, RPC_TIMEOUT_MS);
        missed = 0;
      } catch (err) {
        // "Method not found" is an answer: the server is alive.
        missed = err.unreachable ? missed + 1 : 0;
        if (missed >= 2) this._died(rt, tr('Le serveur ne répond plus.', 'The server no longer answers.'));
      }
    }, this.pingEveryMs);
    rt.ping.unref?.();
  }

  /** The server stopped by itself: fail what was waiting, then try again a few times. */
  _died(rt, reason) {
    if (this.processes.get(rt.id) !== rt || rt.dead) return;
    const wasRunning = rt.status === 'running';
    rt.dead = true;
    rt.status = 'error';
    this._release(rt, reason);
    this._appendLog(rt.id, 'error', reason);
    this.onUpdate();
    if (!wasRunning) return; // failed while starting: startServer reports it
    const state = this.restarts.get(rt.id) || { count: 0, timer: null };
    if (Date.now() - rt.startedAt > 5 * 60_000) state.count = 0;
    const delay = this.restartDelaysMs[state.count];
    if (delay === undefined) return;
    state.count++;
    state.timer = setTimeout(() => this.startServer(rt.id, { restart: true }).catch(() => {}), delay);
    state.timer.unref?.();
    this.restarts.set(rt.id, state);
  }

  _release(rt, reason) {
    clearInterval(rt.ping);
    rt.abort.abort(new Error(reason));
    for (const [, p] of rt.pending) p.reject(Object.assign(new Error(reason), { unreachable: true }));
    rt.pending.clear();
    try {
      rt.proc?.kill();
    } catch {
      // already gone
    }
  }

  stopAll() {
    for (const id of new Set([...this.processes.keys(), ...this.restarts.keys()])) this.stopServer(id);
  }

  stopServer(id, { keepRestarts = false } = {}) {
    if (!keepRestarts) {
      clearTimeout(this.restarts.get(id)?.timer);
      this.restarts.delete(id);
    }
    const rt = this.processes.get(id);
    if (!rt) return;
    this._release(rt, tr('Serveur MCP arrêté', 'MCP server stopped'));
    rt.status = 'stopped';
    this.processes.delete(id);
    this.onUpdate();
  }

  /** With the rights of the user: only after they agreed to this very command. */
  _spawnOutside(server) {
    const env = { ...plainEnv(), ...(server.env || {}) };
    if (!commandExists(server.command, env)) throw new Error(tr(`Commande « ${server.command} » introuvable sur cet ordinateur.`, `Command “${server.command}” was not found on this computer.`));
    return spawn(server.command, server.args || [], { env, shell: process.platform === 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
  }

  /** In a closed box: its own folder, the sites and folders the user opened, and nothing of the environment of OpenLab. */
  async _openBox(runtime, server, box) {
    const state = this.sandbox ? await this.sandbox.check() : { ok: false, why: '' };
    if (!state.ok)
      throw new Error(
        tr(
          `Cet ordinateur ne peut pas fermer la boîte de ce serveur${state.why ? ` (${state.why})` : ''}. Il n’a pas été lancé.`,
          `This computer cannot close the box of this server${state.why ? ` (${state.why})` : ''}. It was not started.`
        )
      );
    const dir = path.join(this.sandbox.root, 'mcp', server.id);
    const work = path.join(dir, 'work');
    fs.mkdirSync(work, { recursive: true });
    const p = plan(server, work);
    const reads = box.folders.filter((f) => !f.write && fs.existsSync(f.path)).map((f) => f.path);
    const writes = box.folders.filter((f) => f.write && fs.existsSync(f.path)).map((f) => f.path);
    const wanted = wantedFolders(server, box);
    if (wanted.length)
      this._appendLog(server.id, 'info', tr(`Dossier cité par la commande et encore fermé : ${wanted.join(', ')}`, `Folder named by the command and still closed: ${wanted.join(', ')}`));
    // These would change the walls themselves.
    const { NODE_OPTIONS: _n, ELECTRON_RUN_AS_NODE: _e, ...vars } = server.env || {};
    return new Promise((resolve, reject) => {
      const over = runBoxed({
        dir,
        door: this.sandbox.door,
        container: this._container(server, box),
        program: p.program,
        args: p.args,
        runtimes: p.runtimes,
        reads,
        writes,
        vars: { ...p.vars, ...vars },
        limits: BOX_LIMITS,
        allowed: () => (isLocalOnly(this.db) ? box.hosts.filter(looksPrivate) : [...p.hosts, ...box.hosts]),
        lookup: this.sandbox.lookup,
        signal: runtime.abort.signal,
        onRequest: (r) => this._wentTo(server.id, r),
        serve: ({ proc, stop }) => resolve({ stdin: proc.stdin, stdout: proc.stdout, stderr: proc.stderr, on: proc.on.bind(proc), kill: stop, over }),
      }).then(
        (r) => (r.stopped && r.stopped !== 'user' ? tr(`Arrêté par la boîte : ${r.stopped}`, `Stopped by the box: ${r.stopped}`) : ''),
        (err) => (reject(err), err.message)
      );
    });
  }

  async _startStdio(runtime, server) {
    if (!server.command) throw new Error('Commande stdio manquante');
    const box = readBox(server.box_json);
    const boxed = box.outside !== commandHash(server);
    const proc = boxed ? await this._openBox(runtime, server, box) : this._spawnOutside(server);
    runtime.proc = proc;

    // As text: an accent cut between two pieces came out damaged, in what the tool answered.
    proc.stdout.setEncoding?.('utf-8');
    proc.stderr.setEncoding?.('utf-8');
    proc.stdout.on('data', (chunk) => {
      runtime.buffer += chunk;
      const lines = runtime.buffer.split('\n');
      runtime.buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined && runtime.pending.has(msg.id)) {
            const { resolve, reject } = runtime.pending.get(msg.id);
            runtime.pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else resolve(msg.result);
          }
        } catch {
          this._appendLog(runtime.id, 'stdout', line);
        }
      }
    });

    proc.stderr.on('data', (chunk) => {
      this._appendLog(runtime.id, 'stderr', String(chunk).trim());
    });

    const gone = (reason) => {
      if (runtime.status === 'starting') this._release(runtime, reason);
      else this._died(runtime, reason);
    };
    if (boxed)
      proc.over.then((why) => {
        const closed = wantedFolders(server, box);
        const said = runtime.logs.findLast((l) => l.level === 'stderr')?.msg.split('\n').at(-1).slice(0, 200) || '';
        gone(
          why ||
            (closed.length
              ? tr(`Le serveur s’est arrêté. Sa commande cite un dossier que la boîte garde fermé : ${closed.join(', ')}.`, `The server stopped. Its command names a folder the box keeps closed: ${closed.join(', ')}.`)
              : `${tr('Le serveur s’est arrêté', 'The server stopped')}${said ? ` : ${said}` : '.'}`)
        );
      });
    if (!boxed) proc.on('exit', (code) => gone(`Processus terminé (code ${code})`));
    // Without these two, a server that cannot start or closes its input would crash the backend.
    proc.on('error', (err) => gone(err.message));
    proc.stdin.on('error', () => {});

    await this._rpcStdio(runtime, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'openlab-desktop', version: '1.0.0' },
    }, FIRST_TIMEOUT_MS);
    this._notifyStdio(runtime, 'notifications/initialized', {});

    const toolsRes = await this._rpcStdio(runtime, 'tools/list', {}).catch(() => ({ tools: [] }));
    runtime.tools = (toolsRes?.tools || []).map((t) => ({ ...t, serverId: server.id, serverName: server.name }));

    const resList = await this._rpcStdio(runtime, 'resources/list', {}).catch(() => ({ resources: [] }));
    runtime.resources = resList?.resources || [];

    const promptList = await this._rpcStdio(runtime, 'prompts/list', {}).catch(() => ({ prompts: [] }));
    runtime.prompts = promptList?.prompts || [];
  }

  _rpc(rt, method, params, timeoutMs) {
    return rt.server.transport === 'stdio' ? this._rpcStdio(rt, method, params, timeoutMs) : this._rpcHttp(rt, rt.server, method, params, timeoutMs);
  }

  _rpcStdio(runtime, method, params, timeoutMs = RPC_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      const id = runtime.nextId++;
      // 0: a work lasts as long as it needs, Stop ends the wait.
      const timer = timeoutMs
        ? setTimeout(() => {
            runtime.pending.delete(id);
            reject(Object.assign(new Error(`Timeout MCP (${method})`), { unreachable: true }));
          }, timeoutMs)
        : null;

      runtime.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
      runtime.proc.stdin.write(payload);
    });
  }

  _notifyStdio(runtime, method, params) {
    if (!runtime.proc?.stdin) return;
    runtime.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async _startHttpOrSse(runtime, server) {
    if (!server.url) throw new Error('URL MCP manquante');
    if (isLocalOnly(this.db) && !isPrivateHostUrl(server.url)) throw new Error(tr('Mode local uniquement : ce serveur MCP est en ligne.', 'Local-only mode: this MCP server is online.'));
    await this._helloHttp(runtime, server);
    const toolsRes = await this._rpcHttp(runtime, server, 'tools/list', {}).catch(() => ({ tools: [] }));
    runtime.tools = (toolsRes?.tools || []).map((t) => ({ ...t, serverId: server.id, serverName: server.name }));
  }

  /** The greeting of Streamable HTTP: the version both speak, the session if the server keeps one, then "ready". */
  async _helloHttp(runtime, server) {
    runtime.http = {};
    const hello = await this._rpcHttp(runtime, server, 'initialize', { protocolVersion: HTTP_VERSION, capabilities: {}, clientInfo: { name: 'openlab-desktop', version: '1.0.0' } });
    runtime.http.version = hello?.protocolVersion || HTTP_VERSION;
    // Some servers answer nothing else before it. Its own answer is empty, and a refusal changes nothing.
    await this._postHttp(runtime, server, { jsonrpc: '2.0', method: 'notifications/initialized' }, RPC_TIMEOUT_MS).catch(() => {});
  }

  async _postHttp(runtime, server, message, timeoutMs) {
    const known = runtime.http || {};
    const res = await fetch(server.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(known.version ? { 'MCP-Protocol-Version': known.version } : {}),
        ...(known.session ? { 'Mcp-Session-Id': known.session } : {}),
        ...(server.headers || {}),
      },
      body: JSON.stringify(message),
      ...(timeoutMs ? {} : NO_HURRY),
      signal: timeoutMs ? AbortSignal.any([runtime.abort.signal, AbortSignal.timeout(timeoutMs)]) : runtime.abort.signal,
    });
    const session = res.headers.get('mcp-session-id');
    if (session) known.session = session;
    return { status: res.status, ok: res.ok, type: res.headers.get('content-type') || '', text: await res.text() };
  }

  async _rpcHttp(runtime, server, method, params, timeoutMs = RPC_TIMEOUT_MS, again = true) {
    const id = runtime.nextId++;
    let res;
    try {
      res = await this._postHttp(runtime, server, { jsonrpc: '2.0', id, method, params }, timeoutMs);
    } catch (err) {
      const why = err.name === 'TimeoutError' ? `Timeout MCP (${method})` : err.message;
      throw Object.assign(new Error(why), { unreachable: true });
    }
    // The server forgot the session: it is greeted again, once, as the protocol says.
    if (res.status === 404 && runtime.http?.session && again && method !== 'initialize') {
      await this._helloHttp(runtime, server);
      return this._rpcHttp(runtime, server, method, params, timeoutMs, false);
    }
    const json = answerIn(res, id);
    if (json?.error) throw new Error(json.error.message || `MCP ${json.error.code}`);
    if (!json || !res.ok) throw Object.assign(new Error(`HTTP ${res.status} sur ${server.url}`), { down: res.status >= 500 });
    return json.result;
  }

  getAllActiveTools() {
    const tools = [];
    for (const [, rt] of this.processes) {
      if (rt.status !== 'running') continue;
      for (const t of rt.tools) {
        tools.push({
          name: `mcp__${rt.server.name.replace(/[^a-zA-Z0-9_]/g, '_')}__${t.name}`,
          rawName: t.name,
          serverId: rt.id,
          description: `[MCP:${rt.server.name}] ${t.description || t.name}`,
          inputSchema: t.inputSchema || { type: 'object', properties: {} },
          annotations: t.annotations || {},
          source: 'mcp',
          ...knownTool(rt.server, t.name),
        });
      }
    }
    return tools;
  }

  /** Does the server of this tool still answer, while it works? null: not one of ours. */
  async alive(fullToolName) {
    const rt = [...this.processes.values()].find((r) => r.status === 'running' && fullToolName.startsWith(`mcp__${r.server.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`));
    if (!rt) return null;
    return this._rpc(rt, 'ping', {}, RPC_TIMEOUT_MS).then(
      () => true,
      (err) => !err.unreachable
    );
  }

  /** @param {(f:{name:string, file:string}) => void} [onFile] each file the server wrote in its box meanwhile */
  async callTool(fullToolName, args, onFile = () => {}, { signal } = {}) {
    for (const [, rt] of this.processes) {
      if (rt.status !== 'running') continue;
      const prefix = `mcp__${rt.server.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`;
      if (fullToolName.startsWith(prefix)) {
        const rawName = fullToolName.slice(prefix.length);
        this._appendLog(rt.id, 'info', `Appel outil: ${rawName}`);
        const work = rt.proc?.over && this.sandbox ? path.join(this.sandbox.root, 'mcp', rt.id, 'work') : '';
        const before = filesIn(work);
        const known = knownFor(rt.server, rawName);
        rt.working = (rt.working || 0) + 1;
        const asked = this._rpc(rt, 'tools/call', { name: rawName, arguments: known?.ask ? known.ask(args) : args }, known ? CALL_TIMEOUT_MS : 0);
        const out = await stoppable(asked, signal).finally(() => rt.working--).catch((e) => {
          if (!known?.rescue || rt.status !== 'running' || !(e.down || e.unreachable)) throw e;
          this._appendLog(rt.id, 'error', e.message);
          return known.rescue(fetch, args).catch(() => Promise.reject(e));
        });
        for (const f of freshIn(work, before)) onFile(f);
        return known ? known.read(out) : onlyOnce(out);
      }
    }
    throw new Error(`Outil MCP introuvable: ${fullToolName}`);
  }
}
