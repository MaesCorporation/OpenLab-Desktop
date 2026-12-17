// The API of OpenLab for other programs (scripts, Claude Code, a phone shortcut…), under /api/v1/.
//
// A token is made by the user, on the computer, for one use: it has a name, the abilities it was given and
// nothing else, an end, and every call it makes is written down. It never reads a key, a password or a file,
// and it never acts by itself: what an agent does on its behalf asks for consent like everything else.
// Only on this computer, unless the user opens it to the remote access too.
import crypto from 'node:crypto';
import { proactivity, redactText } from '../proactive/policy.mjs';
import { parseNaturalSchedule, previewSchedule } from '../scheduler/cron.mjs';
import { tr } from '../i18n.mjs';

/** What a token may be given. Nothing else exists. */
export const SCOPES = ['agents:read', 'agents:talk', 'tasks:write', 'approvals:ask', 'activity:read', 'memory:read', 'documents:read'];
export const PREFIX = 'olk_';
const PER_MINUTE = 60;
const fail = (status, message) => Object.assign(new Error(message), { status });
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export class ApiTokens {
  constructor({ db, onChange = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, onChange });
    this.recent = new Map(); // token id -> times of the calls of the last minute
  }

  list() {
    return this.sql
      .prepare('SELECT id, name, scopes_json, hint, remote, created_at, expires_at, last_used_at, revoked_at FROM api_tokens ORDER BY created_at DESC')
      .all()
      .map(({ scopes_json, ...t }) => ({ ...t, remote: Boolean(t.remote), scopes: JSON.parse(scopes_json) }));
  }

  /** @returns {{token:string, item:object}} the token is shown here, and never again */
  create({ name, scopes, days = 90, remote = false }) {
    const label = text(name, 80);
    if (!label) throw fail(400, tr('Donnez un nom au jeton : à quoi va-t-il servir ?', 'Give the token a name: what is it for?'));
    const wanted = [...new Set(Array.isArray(scopes) ? scopes : [])];
    if (!wanted.length || wanted.some((s) => !SCOPES.includes(s))) throw fail(400, tr('Choisissez ce que ce jeton peut faire.', 'Choose what this token may do.'));
    const token = `${PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
    const id = crypto.randomUUID();
    const life = Number(days);
    const expires = life > 0 ? iso(Date.now() + Math.min(life, 365) * 86_400_000) : null;
    this.sql
      .prepare('INSERT INTO api_tokens (id, name, scopes_json, token_hash, hint, remote, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, label, JSON.stringify(wanted), sha256(token), token.slice(-4), remote ? 1 : 0, iso(), expires);
    this.onChange();
    return { token, item: this.list().find((t) => t.id === id) };
  }

  revoke(id) {
    const { changes } = this.sql.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(iso(), String(id));
    if (!changes) throw fail(404, tr('Jeton introuvable.', 'Token not found.'));
    this.onChange();
  }

  /** The token of a request, if it is one, still valid, and allowed from where it comes. */
  check(header, { remote }) {
    const value = String(header || '').replace(/^Bearer\s+/i, '');
    if (!value.startsWith(PREFIX)) return null;
    const row = this.sql.prepare('SELECT * FROM api_tokens WHERE token_hash = ?').get(sha256(value));
    if (!row) throw fail(401, tr('Jeton inconnu.', 'Unknown token.'));
    if (row.revoked_at) throw fail(401, tr('Ce jeton a été révoqué.', 'This token was revoked.'));
    if (row.expires_at && row.expires_at < iso()) throw fail(401, tr('Ce jeton a expiré.', 'This token expired.'));
    if (remote && !row.remote) throw fail(403, tr('Ce jeton ne sert que sur cet ordinateur.', 'This token only works on this computer.'));
    const now = Date.now();
    const calls = (this.recent.get(row.id) || []).filter((t) => now - t < 60_000);
    if (calls.length >= PER_MINUTE) throw fail(429, tr('Trop d’appels : 60 par minute au plus.', 'Too many calls: 60 a minute at most.'));
    calls.push(now);
    this.recent.set(row.id, calls);
    return { id: row.id, name: row.name, scopes: JSON.parse(row.scopes_json) };
  }

  log(tokenId, { method, path, status, ms }) {
    this.sql.prepare('INSERT INTO api_log (token_id, at, method, path, status, ms) VALUES (?, ?, ?, ?, ?, ?)').run(tokenId, iso(), method, path.slice(0, 200), status, ms);
    this.sql.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(iso(), tokenId);
    // A journal, not an archive: the last 5000 calls.
    this.sql.prepare('DELETE FROM api_log WHERE id <= (SELECT MAX(id) FROM api_log) - 5000').run();
    this.onChange();
  }

  journal(limit = 100) {
    return this.sql.prepare('SELECT l.at, l.method, l.path, l.status, l.ms, t.name FROM api_log l LEFT JOIN api_tokens t ON t.id = l.token_id ORDER BY l.id DESC LIMIT ?').all(limit);
  }
}

/**
 * @param {object} deps everything the abilities need, nothing more
 * @returns {(r:{method:string, path:string[], query:URLSearchParams, body:()=>Promise<object>, token:{id:string,name:string,scopes:string[]}}) => Promise<object|null>}
 */
export function createApiRoutes({ db, agents, queue, scheduler, approvals, memory, rag, secrets }) {
  const sql = db.db;
  const need = (token, scope) => {
    if (!token.scopes.includes(scope)) throw fail(403, tr(`Ce jeton n’a pas le droit « ${scope} ».`, `This token does not have “${scope}”.`));
  };
  const agentOf = (id) => {
    const a = agents.list().find((x) => x.id === id || x.name.toLowerCase() === String(id).toLowerCase());
    if (!a) throw fail(404, tr('Agent introuvable.', 'Agent not found.'));
    return a;
  };
  const hide = (v) => redactText(v, secrets());
  const messages = (conversationId, since) =>
    sql
      .prepare("SELECT id, role, content, meta_json, created_at FROM messages WHERE conversation_id = ? AND created_at > ? AND role IN ('user', 'assistant') ORDER BY created_at, rowid LIMIT 200")
      .all(conversationId, since || '')
      .map(({ meta_json, content, ...m }) => {
        const meta = meta_json ? JSON.parse(meta_json) : {};
        return { ...m, content: hide(content), ...(meta.proactive ? { proactive: true, why: hide(meta.why || '') } : {}), ...(meta.api ? { from: meta.api } : {}) };
      });

  return async ({ method, path: [what, id, action], query, body, token }) => {
    const get = method === 'GET';
    const post = method === 'POST';
    if (get && what === 'agents' && !id) {
      need(token, 'agents:read');
      return { agents: agents.list().map((a) => ({ id: a.id, name: a.name, mission: a.mission.split('\n')[0].slice(0, 300), status: a.status, projects: a.project_ids })) };
    }
    if (get && what === 'projects' && !id) {
      need(token, 'agents:read');
      return { projects: db.listProjects().map((p) => ({ id: p.id, name: p.name, goal: p.goal, status: p.status })) };
    }
    if (what === 'agents' && id && action === 'messages') {
      need(token, 'agents:talk');
      const a = agentOf(id);
      const conversationId = agents.conversation(a.id);
      if (get) return { agent: a.id, messages: messages(conversationId, query.get('since') || '') };
      if (!post) return null;
      if (a.status !== 'active') throw fail(409, tr('Cet agent est en pause ou archivé.', 'This agent is paused or archived.'));
      if (proactivity(db).paused) throw fail(409, tr('OpenLab est en pause.', 'OpenLab is paused.'));
      const said = text((await body()).text, 20_000);
      if (!said) throw fail(400, tr('Message vide.', 'Empty message.'));
      const message = db.addMessage({ conversation_id: conversationId, role: 'user', content: said, meta: { api: token.name } });
      agents.onSaid(conversationId, message);
      // Like a message from the phone: the same conversation, the same consent for what has an effect.
      const run = queue.enqueue({ kind: 'channel_message', title: `API · ${a.name}`, trigger: 'api', agentId: a.id, conversationId, priority: 2, input: { prompt: said, audience: 'private', reply: null, api: token.name } });
      return { message: { id: message.id, created_at: message.created_at }, run: run?.id || null };
    }
    if (get && what === 'runs' && id) {
      need(token, 'agents:talk');
      const r = queue.get(String(id));
      if (!r || r.trigger !== 'api') throw fail(404, tr('Exécution introuvable.', 'Run not found.'));
      return { run: { id: r.id, status: r.status, finished_at: r.finished_at, error: r.status === 'failed' ? hide(r.error_message) : '', answer: r.status === 'succeeded' ? hide(r.output_text) : '' } };
    }
    if (post && what === 'tasks' && !id) {
      need(token, 'tasks:write');
      const b = await body();
      const a = agentOf(b.agent);
      const prompt = text(b.prompt, 8000);
      if (!prompt) throw fail(400, tr('Consigne de la tâche requise.', 'Instruction of the task required.'));
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const said = text(b.schedule, 200);
      const cron = parseNaturalSchedule(said)?.cron || said;
      const p = previewSchedule(cron, timezone, 1);
      if (!p.ok) throw fail(400, tr('Quand ? Par exemple « tous les lundis à 9h », ou une expression cron.', 'When? For example “every monday at 9am”, or a cron expression.'));
      const task = scheduler.saveTask({ name: text(b.name, 120) || prompt.slice(0, 60), prompt, cron_expr: cron, timezone, agent_id: a.id, notify_policy: 'changes' });
      return { task: { id: task.id, name: task.name, next_run_at: task.next_run_at } };
    }
    if (what === 'approvals') {
      need(token, 'approvals:ask');
      if (post && !id) {
        const b = await body();
        const title = text(b.title, 200);
        if (!title) throw fail(400, tr('Que demandez-vous ?', 'What do you ask?'));
        const row = approvals.ask({ runId: `api:${token.id}`, callKey: crypto.randomUUID(), tool: 'api_question', args: { from: token.name, title, details: text(b.details, 2000) }, toolClass: 'write', reason: tr(`« ${token.name} » demande : ${title}`, `“${token.name}” asks: ${title}`) });
        return { approval: { id: row.approvalId, status: 'pending' } };
      }
      if (get && id) {
        const row = approvals.get(String(id));
        if (!row || row.run_id !== `api:${token.id}`) throw fail(404, tr('Demande introuvable.', 'Request not found.'));
        return { approval: { id: row.id, status: { approved: 'allowed', executing: 'allowed', executed: 'allowed', denied: 'denied', expired: 'expired' }[row.status] || 'pending' } };
      }
    }
    if (get && what === 'activity' && !id) {
      need(token, 'activity:read');
      const month = new Date();
      month.setDate(1);
      month.setHours(0, 0, 0, 0);
      return {
        runs: queue.list({ limit: 30 }).map((r) => ({ id: r.id, title: hide(r.title), status: r.status, agent: r.agent_id, started_at: r.started_at, finished_at: r.finished_at, cost_usd: r.cost_usd })),
        cost_usd: { month: db.getMonthCostUsd() },
        paused: proactivity(db).paused,
      };
    }
    if (get && what === 'memory' && !id) {
      need(token, 'memory:read');
      // What is marked sensitive stays on the computer, as for an online model.
      return { memories: memory.search(text(query.get('q'), 300), 10, { cloud: true }).map(({ id: mid, kind, content, updated_at }) => ({ id: mid, kind, content: hide(content), updated_at })) };
    }
    if (get && what === 'projects' && id && action === 'search') {
      need(token, 'documents:read');
      if (!db.hasProject(String(id))) throw fail(404, tr('Projet introuvable.', 'Project not found.'));
      const hits = await rag.queryProject(String(id), text(query.get('q'), 500), 6);
      return { results: hits.map((h) => ({ document: h.filename, excerpt: hide(h.content), score: Number(h.score.toFixed(3)) })) };
    }
    return null;
  };
}
