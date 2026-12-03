import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeFileAtomic } from '../storage/backups.mjs';
import { tr } from '../i18n.mjs';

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
  constructor(db, onUpdate = () => {}) {
    this.db = db;
    this.onUpdate = onUpdate;
    this.processes = new Map(); // id -> { proc, status, tools, resources, prompts, logs, nextId, pending, buffer }
    this.configPath = path.join(this.db.dataDir, 'mcp_config.json');
  }

  async init() {
    const servers = this.listServers();
    for (const s of servers) {
      if (s.enabled && s.auto_start) {
        this.startServer(s.id).catch((err) => {
          console.warn(`[MCP] Auto-start failed for ${s.name}:`, err.message);
        });
      }
    }
  }

  listServers() {
    return this.db.db
      .prepare('SELECT * FROM mcp_servers ORDER BY created_at ASC')
      .all()
      .map((row) => {
        const runtime = this.processes.get(row.id);
        return {
          ...row,
          args: JSON.parse(row.args_json || '[]'),
          env: JSON.parse(row.env_json || '{}'),
          headers: JSON.parse(row.headers_json || '{}'),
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
    this.db.db
      .prepare(
        `INSERT OR REPLACE INTO mcp_servers (id, name, transport, command, args_json, env_json, url, headers_json, enabled, auto_start, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM mcp_servers WHERE id = ?), ?))`
      )
      .run(
        id,
        srv.name,
        srv.transport || 'stdio',
        srv.command || '',
        JSON.stringify(srv.args || []),
        JSON.stringify(srv.env || {}),
        srv.url || '',
        JSON.stringify(srv.headers || {}),
        srv.enabled !== false ? 1 : 0,
        srv.auto_start !== false ? 1 : 0,
        id,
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

  exportConfigFile() {
    const servers = this.listServers();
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
    rt.logs.push({ ts: new Date().toISOString(), level, msg: String(msg).slice(0, 1000) });
    if (rt.logs.length > 200) rt.logs.shift();
  }

  async startServer(id) {
    const server = this.listServers().find((s) => s.id === id);
    if (!server) throw Object.assign(new Error('Serveur MCP introuvable'), { status: 404 });
    this.stopServer(id);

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
    };
    this.processes.set(id, runtime);
    this.onUpdate();

    try {
      if (server.transport === 'stdio') {
        await this._startStdio(runtime, server);
      } else {
        await this._startHttpOrSse(runtime, server);
      }
      runtime.status = 'running';
      this._appendLog(id, 'info', `Serveur MCP "${server.name}" connecté (${runtime.tools.length} outils).`);
    } catch (err) {
      runtime.status = 'error';
      this._appendLog(id, 'error', err.message || String(err));
      throw err;
    } finally {
      this.onUpdate();
    }
  }

  stopServer(id) {
    const rt = this.processes.get(id);
    if (!rt) return;
    if (rt.proc) {
      try {
        rt.proc.kill();
      } catch {
        // ignore
      }
    }
    for (const [, p] of rt.pending) {
      p.reject(new Error(tr('Serveur MCP arrêté', 'MCP server stopped')));
    }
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

    proc.on('exit', (code) => {
      runtime.status = code === 0 ? 'stopped' : 'error';
      this._appendLog(runtime.id, 'info', `Processus terminé (code ${code})`);
      this.onUpdate();
    });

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

  _rpcStdio(runtime, method, params, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const id = runtime.nextId++;
      const timer = setTimeout(() => {
        runtime.pending.delete(id);
        reject(new Error(`Timeout MCP (${method})`));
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
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(server.headers || {}) };
    const initRes = await fetch(server.url, {
      method: 'POST',
      headers,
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

  async _rpcHttp(runtime, server, method, params) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(server.headers || {}) };
    const res = await fetch(server.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: runtime.nextId++, method, params }),
    });
    const text = await res.text();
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
        if (rt.server.transport === 'stdio') {
          return this._rpcStdio(rt, 'tools/call', { name: rawName, arguments: args });
        } else {
          return this._rpcHttp(rt, rt.server, 'tools/call', { name: rawName, arguments: args });
        }
      }
    }
    throw new Error(`Outil MCP introuvable: ${fullToolName}`);
  }
}
