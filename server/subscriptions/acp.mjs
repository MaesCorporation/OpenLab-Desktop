// The client side of the Agent Client Protocol, version 1: one official program, started by OpenLab, spoken to line by line
// (JSON-RPC, one message a line). It signs in by itself, with its own window: no key and no token ever goes through here.
// https://agentclientprotocol.com/protocol/v1
import { spawn } from 'node:child_process';
import { cleanEnv, killTree } from '../harness/shell.mjs';
import { tr } from '../i18n.mjs';

const MAX_LINE = 32_000_000;
export const AUTH_REQUIRED = -32000;
/** Where the programs of the user keep their things, when the user moved them. No key among these. */
export const ownPlaces = (from = process.env) => Object.fromEntries(['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH'].filter((k) => from[k]).map((k) => [k, from[k]]));

export class Acp {
  /**
   * @param {{command:string[], cwd:string, env?:Record<string,string>, onUpdate?:(sessionId:string, update:object)=>void,
   *   onAsk?:(method:string, params:object)=>Promise<object>, onNote?:(method:string, params:object)=>void, onExit?:()=>void}} p
   *   `env`: added to a clean environment, which holds no key: a subscription never becomes a bill by accident
   */
  constructor({ command, cwd, env = {}, onUpdate = () => {}, onAsk = null, onNote = () => {}, onExit = () => {} }) {
    Object.assign(this, { onUpdate, onAsk, onNote, waiting: new Map(), seq: 0, closed: false, said: '' });
    this.proc = spawn(command[0], command.slice(1), { cwd, env: cleanEnv(process.env, { ...ownPlaces(), ...env }), windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '';
    this.proc.stdout.setEncoding('utf-8');
    this.proc.stdout.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > MAX_LINE) return this._end(tr('réponse trop longue', 'answer too long'));
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) this._read(line);
    });
    // Its last words, when it stops: never shown whole, as an address of an account can be there.
    this.proc.stderr.setEncoding('utf-8');
    this.proc.stderr.on('data', (t) => (this.said = (this.said + t).slice(-2000)));
    this.proc.stdin.on('error', () => {});
    this.proc.on('error', (e) => this._end(e.message));
    this.proc.on('exit', (code) => {
      this._end(tr(`le programme s’est arrêté (code ${code})`, `the program stopped (code ${code})`));
      onExit();
    });
  }

  _end(why) {
    if (this.closed) return;
    this.closed = true;
    for (const { reject } of this.waiting.values()) reject(new Error(why));
    this.waiting.clear();
    killTree(this.proc);
  }
  close() {
    this._end(tr('session fermée', 'session closed'));
  }

  _write(message) {
    if (!this.closed) this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  _read(line) {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return; // not a message: some programs greet
    }
    if (!m || typeof m !== 'object') return;
    if (m.method && m.id !== undefined) return void this._answer(m);
    if (m.method === 'session/update') return this.onUpdate(String(m.params?.sessionId || ''), m.params?.update || {});
    if (m.method) return this.onNote(m.method, m.params || {});
    const w = this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id);
    if (m.error) w.reject(Object.assign(new Error(String(m.error.message || 'ACP').slice(0, 500)), { code: m.error.code, data: m.error.data }));
    else w.resolve(m.result || {});
  }

  /** What the program asks of OpenLab. Anything not known is refused, as the protocol wants. */
  async _answer({ id, method, params }) {
    try {
      const result = await this.onAsk?.(method, params || {});
      if (result) return this._write({ id, result });
      this._write({ id, error: { code: -32601, message: 'Method not found' } });
    } catch (e) {
      this._write({ id, error: { code: -32603, message: String(e.message).slice(0, 300) } });
    }
  }

  notify(method, params) {
    this._write({ method, params });
  }

  /** @returns {Promise<any>} */
  request(method, params = {}, { timeout = 60_000 } = {}) {
    if (this.closed) return Promise.reject(new Error(tr('session fermée', 'session closed')));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = timeout ? setTimeout(() => (this.waiting.delete(id), reject(new Error(tr('pas de réponse', 'no answer')))), timeout) : null;
      const done = (f) => (v) => (clearTimeout(timer), f(v));
      this.waiting.set(id, { resolve: done(resolve), reject: done(reject) });
      this._write({ id, method, params });
    });
  }

  /** Files and terminals: the program uses its own, inside its own walls. */
  async start() {
    const r = await this.request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'openlab', title: 'OpenLab', version: '1' } }, { timeout: 45_000 });
    if (r.protocolVersion !== 1) throw new Error(tr('version du protocole non prise en charge', 'version of the protocol not supported'));
    this.can = r.agentCapabilities || {};
    /** It takes words while it works. */
    this.steers = Boolean(r._meta?.steering?.supported || r.agentCapabilities?._meta?.steering?.supported);
    this.auth = (r.authMethods || []).map((m) => m.id);
    return r;
  }
}
