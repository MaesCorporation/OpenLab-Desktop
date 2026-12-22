// Requests for consent, and permissions with a limited scope.
//
// In the chat the model waits for the answer. In a run without a user the request is stored,
// the run is put to sleep, and the answer (minutes or days later, after a restart or not) wakes it.
// One consent runs one call, once.
import crypto from 'node:crypto';
import path from 'node:path';
import { ApprovalBroker, askedEachTime } from '../security/policy.mjs';
import { isAllowedByRoots } from '../security/paths.mjs';
import { HIDDEN, proactivity, redact } from './policy.mjs';
import { tr } from '../i18n.mjs';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const iso = (ms = Date.now()) => new Date(ms).toISOString();

/** Same text for the same arguments, whatever the order of the keys. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}
export const argsHash = (tool, args) =>
  crypto
    .createHash('sha256')
    .update(`${tool}\n${canonical(args || {})}`)
    .digest('hex');

// --- Scopes -------------------------------------------------------------------------------

/** Characters that let one command run another: a prefix must never cover them. */
const SHELL_META = /[;&|<>`$(){}[\]^%!"'\\\r\n]/;

const urlOf = (args) => {
  try {
    return new URL(args?.url);
  } catch {
    return null;
  }
};
const methodOf = (args) => String(args?.method || 'GET').toUpperCase();

/**
 * Does this call stay inside the limits of a permission? Unknown limits refuse.
 *   { hash }                          exactly the same arguments
 *   { commandPrefix }                 commands starting with these words, and nothing chained
 *   { cwd }                           this working folder
 *   { hosts, methods, pathPrefix }    HTTP requests to these hosts
 *   { roots }                         files inside these folders
 *   { args: { field: value|[…] } }    these arguments have one of these values
 */
export function withinConstraints(tool, args = {}, c = {}) {
  return Object.entries(c).every(([key, want]) => {
    if (key === 'hash') return argsHash(tool, args) === want;
    if (key === 'commandPrefix') {
      const cmd = String(args.command || '').trim();
      return Boolean(want) && !SHELL_META.test(cmd) && (cmd === want || cmd.startsWith(`${want} `));
    }
    if (key === 'cwd') return path.resolve(String(args.cwd || process.cwd())) === path.resolve(want);
    if (key === 'hosts') return want.includes(urlOf(args)?.host);
    if (key === 'methods') return want.includes(methodOf(args));
    if (key === 'pathPrefix') return Boolean(urlOf(args)?.pathname.startsWith(want));
    if (key === 'roots') return isAllowedByRoots(want, String(args.filePath || args.dirPath || ''));
    if (key === 'args') return Object.entries(want).every(([k, v]) => (Array.isArray(v) ? v : [v]).some((x) => canonical(x) === canonical(args[k])));
    return false;
  });
}

/** Limits proposed for "allow again": the same action, or actions of the same kind. */
export function constraintsFor(tool, args = {}, breadth = 'exact') {
  if (breadth === 'similar') {
    if (tool === 'connector_http_fetch' && urlOf(args)) return { hosts: [urlOf(args).host], methods: [methodOf(args)] };
    if (tool === 'connector_shell_exec') {
      const cmd = String(args.command || '').trim();
      if (cmd && !SHELL_META.test(cmd)) return { commandPrefix: cmd.split(/\s+/).slice(0, 2).join(' '), ...(args.cwd ? { cwd: args.cwd } : {}) };
    }
    if (tool.startsWith('connector_fs_')) return { roots: [tool === 'connector_fs_list' ? args.dirPath : path.dirname(String(args.filePath || ''))] };
    if (tool.startsWith('mcp__')) return {};
    // This script of this skill, in this folder, and not a later version of it.
    if (tool.startsWith('skill_exec_') && args.sha256) return { args: { script: args.script, cwd: args.cwd, sha256: args.sha256 } };
  }
  return { hash: argsHash(tool, args) };
}

function describe(c) {
  if (c.hash) return tr('exactement la même action', 'exactly the same action');
  if (c.commandPrefix) return tr(`commandes « ${c.commandPrefix} … »`, `commands “${c.commandPrefix} …”`);
  if (c.hosts) return `${(c.methods || []).join(', ')} ${c.hosts.join(', ')}${c.pathPrefix || ''}`.trim();
  if (c.roots) return c.roots.join(', ');
  if (c.args?.sha256) return tr(`script « ${c.args.script} », tant qu’il ne change pas`, `script “${c.args.script}”, as long as it does not change`);
  if (c.args)
    return Object.entries(c.args)
      .map(([k, v]) => `${k} = ${Array.isArray(v) ? v.join(' / ') : v}`)
      .join(', ');
  return tr('tous les arguments', 'any arguments');
}

// --- Store --------------------------------------------------------------------------------

export class ApprovalStore extends ApprovalBroker {
  /**
   * @param {object} deps
   * @param {() => string[]} deps.secrets
   * @param {(payload:object, forDevice:Function) => void} deps.broadcast
   * @param {(row:object) => void} [deps.onAsked]   a run without a user needs an answer
   * @param {(row:object) => void} [deps.onDecided]
   */
  constructor({ db, broadcast, secrets = () => [], onAsked = () => {}, onDecided = () => {}, timeoutMs }) {
    super({ timeoutMs, broadcast: () => {} });
    Object.assign(this, { store: db, sql: db.db, send: broadcast, secrets, onAsked, onDecided });
    // Nobody waits any more for the questions asked by the chat before the restart.
    this.sql.prepare("UPDATE approvals SET status = 'expired', decided_at = ? WHERE status = 'pending' AND run_id IS NULL").run(iso());
    // A consent being used when OpenLab stopped: never used again.
    this.sql.prepare("UPDATE approvals SET status = 'failed' WHERE status = 'executing'").run();
  }

  // --- What each client may see and do ---

  /** Classes of actions a paired device may allow: 'all', 'read' or 'none'. */
  _deviceMay(toolClass) {
    const rule = proactivity(this.store).deviceApprovals;
    return rule === 'all' || (rule === 'read' && ['read', 'egress'].includes(toolClass));
  }

  /**
   * The computer sees the exact call. Others see it without its secrets, and then cannot accept
   * it: a dangerous text could hide behind what looks like a password.
   * @param {'desktop'|'device'|'telegram'} viewer
   */
  view(row, viewer = 'desktop') {
    const exact = JSON.parse(this.store.secretBox.decrypt(row.args_enc) || 'null');
    const hidden = row.args_json_redacted.includes(HIDDEN);
    const run = row.run_id ? this.sql.prepare('SELECT r.title, r.agent_id, a.name AS agent_name FROM agent_runs r LEFT JOIN agents a ON a.id = r.agent_id WHERE r.id = ?').get(row.run_id) : null;
    return {
      id: row.id,
      runId: row.run_id,
      runTitle: run?.title || '',
      agentId: run?.agent_id || '',
      agentName: run?.agent_name || '',
      conversationId: row.conversation_id,
      tool: row.tool_name,
      toolClass: row.tool_class,
      executionMode: row.execution_mode,
      reason: row.reason,
      args: viewer === 'desktop' && exact ? exact : JSON.parse(row.args_json_redacted),
      canAllow: viewer === 'desktop' || (!hidden && (viewer === 'telegram' || this._deviceMay(row.tool_class))),
      status: row.status,
      createdAt: row.requested_at,
      expiresAt: row.expires_at,
      decidedAt: row.decided_at,
      decidedBy: row.decided_by,
      result: row.result_json_redacted,
    };
  }

  get(id) {
    return this.sql.prepare('SELECT * FROM approvals WHERE id = ?').get(id) || null;
  }

  list(viewer = 'desktop') {
    return this.sql
      .prepare("SELECT * FROM approvals WHERE status = 'pending' ORDER BY requested_at")
      .all()
      .filter((r) => viewer !== 'device' || this._deviceMay(r.tool_class))
      .map((r) => this.view(r, viewer));
  }

  history(limit = 100) {
    return this.sql
      .prepare("SELECT * FROM approvals WHERE status != 'pending' ORDER BY COALESCE(decided_at, requested_at) DESC LIMIT ?")
      .all(limit)
      .map((r) => this.view(r));
  }

  // --- Asking ---

  _insert({ id = `appr_${crypto.randomUUID()}`, runId = null, callKey = '', conversationId = '', tool, args, toolClass, executionMode = 'Auto', reason = '', expiresAt }) {
    this.sql
      .prepare(
        `INSERT INTO approvals (id, run_id, call_key, conversation_id, tool_name, tool_class, execution_mode, args_json_redacted, args_enc, args_hash, reason, status, requested_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        id,
        runId,
        callKey,
        conversationId || '',
        tool,
        toolClass,
        executionMode,
        JSON.stringify(redact(args, this.secrets())),
        this.store.secretBox.encrypt(JSON.stringify(args)),
        argsHash(tool, args),
        reason,
        iso(),
        expiresAt
      );
    const row = this.get(id);
    this.send({ type: 'tool_approval_required', approval: this.view(row) }, () =>
      this._deviceMay(toolClass) ? { type: 'tool_approval_required', approval: this.view(row, 'device') } : null
    );
    return row;
  }

  /** Chat: resolves when the user answers, or refuses after the delay. */
  async request(info, abortSignal) {
    const row = this._insert({ ...info, expiresAt: iso(Date.now() + this.timeoutMs) });
    const decision = await super.request({ ...info, id: row.id }, abortSignal);
    // No answer (delay, Stop button): the request is closed all the same.
    if (this._close(row.id, 'expired')) this._announce(row.id, 'deny');
    if (decision === 'allow') this.sql.prepare("UPDATE approvals SET status = 'executed' WHERE id = ?").run(row.id);
    return decision;
  }

  /**
   * Run without a user. Called again with the same `callKey` when the run goes on.
   * A question already asked is answered by its own consent; a lasting permission only avoids new ones.
   * @returns {{allowed?:boolean, reason?:string, pending?:boolean, approvalId?:string}}
   */
  ask({ runId, callKey, conversationId, tool, args, toolClass, executionMode, reason, why = '', scope = {} }) {
    let row = this.sql.prepare('SELECT * FROM approvals WHERE run_id = ? AND call_key = ?').get(runId, callKey);
    if (!row) {
      // An act in a web page is asked each time: a lasting permission does not answer for it.
      if (executionMode !== 'Demander' && !askedEachTime(tool, args) && this.useGrant({ tool, args, scope })) return { allowed: true };
      const hours = Math.max(1, Number(proactivity(this.store).approvalHours) || 24);
      row = this._insert({ runId, callKey, conversationId, tool, args, toolClass, executionMode, reason: [reason, why].filter(Boolean).join(' '), expiresAt: iso(Date.now() + hours * 3600_000) });
      this.onAsked(row);
    }
    const approvalId = row.id;
    if (row.args_hash !== argsHash(tool, args))
      return { allowed: false, approvalId, reason: tr('Cette action n’est pas celle qui a été acceptée.', 'This action is not the one that was accepted.') };
    if (row.status === 'pending') return { pending: true, approvalId };
    if (row.status === 'approved') {
      // Used up before the tool starts: a crash from here on can lose the action, never repeat it.
      const { changes } = this.sql.prepare("UPDATE approvals SET status = 'executing' WHERE id = ? AND status = 'approved'").run(row.id);
      if (changes) return { allowed: true, approvalId };
    }
    const said = {
      denied: tr("L'utilisateur a refusé cette action.", 'The user denied this action.'),
      expired: tr("L'utilisateur n'a pas répondu à temps.", 'The user did not answer in time.'),
    };
    return { allowed: false, approvalId, reason: said[row.status] || tr('Cet accord a déjà servi.', 'This consent was already used.') };
  }

  /** Result of an accepted action, for the history. */
  executed(id, ok, output) {
    this.sql
      .prepare("UPDATE approvals SET status = ?, result_json_redacted = ? WHERE id = ? AND status = 'executing'")
      .run(ok ? 'executed' : 'failed', String(redact(String(output ?? ''), this.secrets())).slice(0, 4000), id);
  }

  // --- Answering ---

  _close(id, status, by = null, scope = 'once') {
    return (
      this.sql
        .prepare("UPDATE approvals SET status = ?, decided_at = ?, decided_by = ?, decision_scope = ? WHERE id = ? AND status = 'pending'")
        .run(status, iso(), by, scope, id).changes > 0
    );
  }

  _announce(id, decision) {
    const p = { type: 'tool_approval_resolved', id, decision };
    this.send(p, () => p);
  }

  /**
   * @param {string} id
   * @param {{decision:string, by:'desktop'|'paired_device'|'telegram', grant?:object}} answer
   *   `grant` { breadth: 'exact'|'similar', scope: 'global'|'project'|'task', days, maxUses } also allows the next ones
   * @returns {boolean} false when it was already answered, or too late
   */
  decide(id, { decision, by = 'desktop', grant = null }) {
    const row = this.get(id);
    if (!row || row.status !== 'pending') return false;
    if (row.expires_at <= iso()) {
      this.expire();
      return false;
    }
    const allow = decision === 'allow';
    const viewer = { desktop: 'desktop', telegram: 'telegram', discord: 'telegram', slack: 'telegram', whatsapp: 'telegram' }[by] || 'device';
    if (allow && !this.view(row, viewer).canAllow) throw httpError(403, tr('Cette action s’accepte sur l’ordinateur.', 'This action can only be allowed on the computer.'));
    if (allow && grant) {
      if (by !== 'desktop') throw httpError(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
      this._grantFrom(row, grant);
    }
    if (!this._close(id, allow ? 'approved' : 'denied', by, allow && grant ? 'scoped_grant' : 'once')) return false;
    this._announce(id, allow ? 'allow' : 'deny');
    super.resolve(id, allow ? 'allow' : 'deny');
    this.onDecided(this.get(id));
    return true;
  }

  /** Requests nobody answered in time: their run goes on and says so. */
  expire() {
    for (const row of this.sql.prepare("SELECT * FROM approvals WHERE status = 'pending' AND expires_at <= ?").all(iso())) this._drop(row);
  }

  /** The run is over: its questions have no object any more. */
  dropFor(runId) {
    for (const row of this.sql.prepare("SELECT * FROM approvals WHERE status IN ('pending', 'approved') AND run_id = ?").all(runId)) this._drop(row);
  }

  _drop(row) {
    this.sql.prepare("UPDATE approvals SET status = 'expired', decided_at = ? WHERE id = ?").run(iso(), row.id);
    this._announce(row.id, 'deny');
    super.resolve(row.id, 'deny');
    this.onDecided(this.get(row.id));
  }

  // --- Permissions with a scope ---

  _context(scope) {
    if (!scope.conversationId || (scope.projectId && scope.agentId)) return scope;
    const conv = this.sql.prepare('SELECT project_id, agent_id FROM conversations WHERE id = ?').get(scope.conversationId);
    return { ...scope, projectId: scope.projectId || conv?.project_id || null, agentId: scope.agentId || conv?.agent_id || '' };
  }

  _grantFrom(row, { breadth, scope = 'global', days, maxUses }) {
    const args = JSON.parse(this.store.secretBox.decrypt(row.args_enc));
    if (askedEachTime(row.tool_name, args)) throw httpError(400, tr('Cette action se demande à chaque fois : aucun accord durable.', 'This action is asked each time: no lasting permission.'));
    const run = row.run_id ? this.sql.prepare('SELECT source_id, project_id, agent_id FROM agent_runs WHERE id = ?').get(row.run_id) : null;
    const ctx = this._context({ conversationId: row.conversation_id, projectId: run?.project_id, taskId: run?.source_id, agentId: run?.agent_id });
    const scopeId = { project: ctx.projectId, task: ctx.taskId, agent: ctx.agentId }[scope] || '';
    if (scope !== 'global' && !scopeId) throw httpError(400, tr('Cette portée n’existe pas ici.', 'This scope does not exist here.'));
    return this.addGrant({ tool: row.tool_name, scope, scopeId, constraints: constraintsFor(row.tool_name, args, breadth), days, maxUses });
  }

  addGrant({ tool, scope = 'global', scopeId = '', constraints = {}, days = 30, maxUses = null }) {
    if (!['global', 'project', 'task', 'goal', 'agent'].includes(scope)) throw httpError(400, tr('Portée inconnue.', 'Unknown scope.'));
    const id = `grant_${crypto.randomUUID()}`;
    const until = iso(Date.now() + Math.min(365, Math.max(1, Number(days) || 30)) * 86400_000);
    this.sql
      .prepare('INSERT INTO tool_grants (id, tool_name, scope_type, scope_id, constraints_json, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, tool, scope, scopeId || '', JSON.stringify(constraints), Number(maxUses) > 0 ? Math.floor(Number(maxUses)) : null, until, iso());
    return id;
  }

  /** @returns {boolean} true when a permission covers this call; it is then used once */
  useGrant({ tool, args, scope = {} }) {
    const ctx = this._context(scope);
    const rows = this.sql
      .prepare('SELECT * FROM tool_grants WHERE tool_name = ? AND revoked_at IS NULL AND expires_at > ? AND (max_uses IS NULL OR uses_count < max_uses)')
      .all(tool, iso());
    for (const g of rows) {
      const here = { global: true, project: g.scope_id === ctx.projectId, task: g.scope_id === ctx.taskId, goal: g.scope_id === ctx.goalId, agent: Boolean(ctx.agentId) && g.scope_id === ctx.agentId }[g.scope_type];
      if (!here || !withinConstraints(tool, args, JSON.parse(g.constraints_json))) continue;
      const { changes } = this.sql
        .prepare('UPDATE tool_grants SET uses_count = uses_count + 1 WHERE id = ? AND revoked_at IS NULL AND (max_uses IS NULL OR uses_count < max_uses)')
        .run(g.id);
      if (changes) return true;
    }
    return false;
  }

  /** Permissions in force. The old "always allow" of a whole tool is listed with them, marked as such. */
  grants() {
    const legacy = Object.entries(this.store.getSetting('toolPermissions', {}) || {})
      .filter(([, v]) => v === 'always')
      .map(([tool]) => ({ id: `legacy:${tool}`, tool, legacy: true, scope: 'global', scopeName: '', summary: describe({}), usesCount: null, maxUses: null, expiresAt: null }));
    const rows = this.sql.prepare('SELECT * FROM tool_grants WHERE revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC').all(iso());
    const nameOf = (g) => {
      const [table, col] = { project: ['projects', 'name'], task: ['scheduled_tasks', 'name'], goal: ['goals', 'title'], agent: ['agents', 'name'] }[g.scope_type] || [];
      return table ? this.sql.prepare(`SELECT ${col} AS name FROM ${table} WHERE id = ?`).get(g.scope_id)?.name || '' : '';
    };
    return [
      ...legacy,
      ...rows.map((g) => ({
        id: g.id,
        tool: g.tool_name,
        legacy: false,
        scope: g.scope_type,
        scopeId: g.scope_id,
        scopeName: nameOf(g),
        summary: describe(JSON.parse(g.constraints_json)),
        usesCount: g.uses_count,
        maxUses: g.max_uses,
        expiresAt: g.expires_at,
      })),
    ];
  }

  revoke(id) {
    if (id.startsWith('legacy:')) {
      const { [id.slice(7)]: _gone, ...rest } = this.store.getSetting('toolPermissions', {}) || {};
      this.store.setSetting('toolPermissions', rest);
      return true;
    }
    return this.sql.prepare('UPDATE tool_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(iso(), id).changes > 0;
  }

  /** Every lasting permission of one tool. */
  revokeTool(tool) {
    this.revoke(`legacy:${tool}`);
    this.sql.prepare('UPDATE tool_grants SET revoked_at = ? WHERE tool_name = ? AND revoked_at IS NULL').run(iso(), tool);
  }

  /** An "always allow" without limits becomes a permission that ends, is counted and can be revoked. */
  convertLegacy(id) {
    const tool = id.replace(/^legacy:/, '');
    if ((this.store.getSetting('toolPermissions', {}) || {})[tool] !== 'always') throw httpError(404, tr('Autorisation introuvable.', 'Permission not found.'));
    this.store.tx(() => {
      this.addGrant({ tool, days: 30 });
      this.revoke(`legacy:${tool}`);
    });
  }

  revokeAll() {
    for (const g of this.grants()) this.revoke(g.id);
  }
}
