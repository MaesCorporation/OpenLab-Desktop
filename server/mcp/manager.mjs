import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeFileAtomic } from '../storage/backups.mjs';
import { tr } from '../i18n.mjs';
import { capability, HIDDEN, isLocalOnly } from '../proactive/policy.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';

const RPC_TIMEOUT_MS = 15_000;
const CALL_TIMEOUT_MS = 60_000;
/** Waits before the 1st, 2nd and 3rd restart of a server that died by itself. */
const RESTART_DELAYS_MS = [2_000, 10_000, 60_000];
const PING_EVERY_MS = 60_000;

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

export class MCPManager {
  constructor(db, onUpdate = () => {}, { restartDelaysMs = RESTART_DELAYS_MS, pingEveryMs = PING_EVERY_MS } = {}) {
    this.db = db;
    this.onUpdate = onUpdate;
    this.restartDelaysMs = restartDelaysMs;
    this.pingEveryMs = pingEveryMs;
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
      .map(({ args_json, env_json, headers_json, ...row }) => {
        const runtime = this.processes.get(row.id);
        return {
          ...row,
          args: JSON.parse(args_json || '[]'),
          env: masked(env_json),
          headers: masked(headers_json),
          enabled: Boolean(row.enabled),
          auto_start: Boolean(row.auto_start),
          status: runtime?.status || 'stopped',
          tools: runtime?.tools || [],
          resources: runtime?.resources || [],
          prompts: runtime?.prompts || [],
          logs: runtime?.logs || [],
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

  deleteServer(id) {
    this.stopServer(id);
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

  async _startStdio(runtime, server) {
    if (!server.command) throw new Error('Commande stdio manquante');
    const env = { ...process.env, ...(server.env || {}) };
    if (!commandExists(server.command, env)) {
      const hint = /^npx(\.cmd)?$/i.test(server.command)
        ? ' Installez Node.js (https://nodejs.org), qui fournit npx.'
        : /^uvx?(\.exe)?$/i.test(server.command)
          ? ' Installez uv (https://docs.astral.sh/uv/), qui fournit uvx.'
          : '';
      throw new Error(`Commande « ${server.command} » introuvable sur cet ordinateur.${hint}`);
    }
    const proc = spawn(server.command, server.args || [], {
      env,
      shell: process.platform === 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    runtime.proc = proc;

    proc.stdout.on('data', (chunk) => {
      runtime.buffer += chunk.toString('utf-8');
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
      this._appendLog(runtime.id, 'stderr', chunk.toString('utf-8').trim());
    });

    const gone = (reason) => {
      if (runtime.status === 'starting') this._release(runtime, reason);
      else this._died(runtime, reason);
    };
    proc.on('exit', (code) => gone(`Processus terminé (code ${code})`));
    // Without these two, a server that cannot start or closes its input would crash the backend.
    proc.on('error', (err) => gone(err.message));
    proc.stdin.on('error', () => {});

    await this._rpcStdio(runtime, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'openlab-desktop', version: '1.0.0' },
    });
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
      const timer = setTimeout(() => {
        runtime.pending.delete(id);
        reject(Object.assign(new Error(`Timeout MCP (${method})`), { unreachable: true }));
      }, timeoutMs);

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
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(server.headers || {}) };
    const initRes = await fetch(server.url, {
      method: 'POST',
      headers,
      signal: AbortSignal.any([runtime.abort.signal, AbortSignal.timeout(RPC_TIMEOUT_MS)]),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: runtime.nextId++,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'openlab-desktop', version: '1.0.0' },
        },
      }),
    });
    if (!initRes.ok) throw new Error(`HTTP ${initRes.status} sur ${server.url}`);

    const toolsRes = await this._rpcHttp(runtime, server, 'tools/list', {}).catch(() => ({ tools: [] }));
    runtime.tools = (toolsRes?.tools || []).map((t) => ({ ...t, serverId: server.id, serverName: server.name }));
  }

  async _rpcHttp(runtime, server, method, params, timeoutMs = RPC_TIMEOUT_MS) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(server.headers || {}) };
    let text;
    try {
      const res = await fetch(server.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: runtime.nextId++, method, params }),
        signal: AbortSignal.any([runtime.abort.signal, AbortSignal.timeout(timeoutMs)]),
      });
      text = await res.text();
    } catch (err) {
      const why = err.name === 'TimeoutError' ? `Timeout MCP (${method})` : err.message;
      throw Object.assign(new Error(why), { unreachable: true });
    }
    if (text.startsWith('data:')) {
      const line = text.split('\n').find((l) => l.startsWith('data:'));
      const json = JSON.parse(line.slice(5).trim());
      if (json.error) throw new Error(json.error.message);
      return json.result;
    }
    const json = JSON.parse(text);
    if (json.error) throw new Error(json.error.message);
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
        });
      }
    }
    return tools;
  }

  async callTool(fullToolName, args) {
    for (const [, rt] of this.processes) {
      if (rt.status !== 'running') continue;
      const prefix = `mcp__${rt.server.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`;
      if (fullToolName.startsWith(prefix)) {
        const rawName = fullToolName.slice(prefix.length);
        this._appendLog(rt.id, 'info', `Appel outil: ${rawName}`);
        return this._rpc(rt, 'tools/call', { name: rawName, arguments: args }, CALL_TIMEOUT_MS);
      }
    }
    throw new Error(`Outil MCP introuvable: ${fullToolName}`);
  }
}
