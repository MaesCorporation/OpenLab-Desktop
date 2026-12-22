// The agents: who they are, what they may use, and the conversation the user has with each of them.
//
// Who they are is written in Markdown (agents/<id>/AGENT.md, SOUL.md, TOOLS.md) and read again from
// there. What they may do is in the database: a text file never gives a permission.
import crypto from 'node:crypto';
import { DEFAULT_SEARCHES } from '../ai/toolguard.mjs';
import { levelOf } from '../ai/reasoning.mjs';
import { isAllowedByRoots } from '../security/paths.mjs';
import { redactText } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';
import { cleanFlow, cleanHelpers, cleanPerms, flowGuide, withoutAlways } from './spec.mjs';
import { cleanFreedom, neverMore, ruleOf } from './freedom.mjs';
import { hashOf } from '../workspace/workspace.mjs';
import { visible } from '../workspace/markdown.mjs';

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const iso = () => new Date().toISOString();
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const strings = (v, max = 200) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].slice(0, max) : []);

export const LEVELS = ['discreet', 'balanced', 'eager'];
export const LOCALITY = ['any', 'local', 'cloud'];
/** Off until the user turns it on. */
const PROACTIVITY = { enabled: false, level: 'balanced', mode: 'observe', intervalMinutes: 60, from: '08:00', to: '21:00', quiet: { enabled: false, from: '22:00', to: '08:00' } };
/** Tools every agent has: its own memory, and handing over a reading. */
const ALWAYS = /^(memory_|note_add$|goal_list$|tracked_item_|follow_up_|delegate_task$|skill_read$|media_look$)/;

const slug = (name) =>
  `${
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'agent'
  }-${crypto.randomBytes(2).toString('hex')}`;

const hhmm = (v, fallback) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : fallback);

export class AgentRegistry {
  /** @param {{db:object, workspace:import('../workspace/workspace.mjs').Workspace, secrets?:() => string[], onChange?:() => void}} deps */
  constructor({ db, workspace, secrets = () => [], onChange = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, workspace, secrets, onChange });
    if (workspace) workspace.agentIds = () => this.sql.prepare('SELECT id FROM agents').all().map((a) => a.id);
  }

  // --- Reading ------------------------------------------------------------------------------

  _row(r) {
    if (!r) return null;
    const { project_ids_json, folders_json, tools_json, skill_ids_json, proactivity_json, state_json, flow_json, helpers_json, perms_json, freedom_json, ...a } = r;
    return {
      ...a,
      project_ids: JSON.parse(project_ids_json || '[]'),
      folders: JSON.parse(folders_json || 'null'),
      tools: JSON.parse(tools_json || 'null'),
      skill_ids: JSON.parse(skill_ids_json || '[]'),
      shared_memory: Boolean(a.shared_memory),
      system: a.system || '',
      flow: JSON.parse(flow_json || '[]'),
      helpers: JSON.parse(helpers_json || '[]'),
      perms: JSON.parse(perms_json || '{}'),
      // Older agents: what their mode said.
      freedom: cleanFreedom(JSON.parse(freedom_json || 'null') || { level: a.execution_mode === 'Plan' ? 'read' : 'ask' }),
      proactivity: { ...PROACTIVITY, ...JSON.parse(proactivity_json || '{}') },
    };
  }

  /** Without reading the files: for checks done many times. */
  raw(id) {
    return id ? this._row(this.sql.prepare('SELECT * FROM agents WHERE id = ?').get(String(id))) : null;
  }

  get(id) {
    const a = this.raw(id);
    return a && this._identity(a);
  }

  list({ archived = false } = {}) {
    return this.sql
      .prepare(`SELECT * FROM agents ${archived ? '' : "WHERE status != 'archived'"} ORDER BY CASE status WHEN 'archived' THEN 1 ELSE 0 END, created_at`)
      .all()
      .map((r) => this._identity(this._row(r)));
  }

  /** Those that work, without reading their files: called every few seconds. */
  actives() {
    return this.sql.prepare("SELECT * FROM agents WHERE status = 'active'").all().map((r) => this._row(r));
  }

  need(id) {
    const a = this.get(id);
    if (!a) throw httpError(404, tr('Agent introuvable.', 'Agent not found.'));
    return a;
  }

  ofConversation(conversationId) {
    if (!conversationId) return null;
    const c = this.sql.prepare('SELECT agent_id FROM conversations WHERE id = ?').get(conversationId);
    return c?.agent_id ? this.raw(c.agent_id) : null;
  }

  /** Does nothing by itself: paused, archived or gone. */
  held(id) {
    if (!id) return false;
    const a = this.sql.prepare('SELECT status FROM agents WHERE id = ?').get(id);
    return a?.status !== 'active';
  }

  _file(id, name) {
    return `agents/${id}/${name}.md`;
  }

  /** Name, mission, personality and notes about the tools, from the files when they are there. */
  _identity(a) {
    const ready = this.workspace?.ready();
    const file = ready ? this.workspace.readText(this._file(a.id, 'AGENT')) : null;
    if (file !== null) {
      const body = visible(file);
      const title = /^#\s+(.+)$/m.exec(body)?.[1].trim();
      const name = text(title || a.name, 80);
      const mission = text(body.replace(/^#\s+.+$/m, ''), 4000);
      if (name !== a.name || mission !== a.mission) {
        const clean = (v) => redactText(v, this.secrets());
        this.sql.prepare('UPDATE agents SET name = ?, mission = ? WHERE id = ?').run(clean(name), clean(mission), a.id);
        Object.assign(a, { name: clean(name), mission: clean(mission) });
      }
    }
    const read = (n) => (ready ? this.workspace.readText(this._file(a.id, n)) : null);
    const personality = read('SOUL');
    return {
      ...a,
      personality: personality === null ? a.personality : text(visible(personality).replace(/^#\s+.+$/m, ''), 4000),
      tool_notes: text(visible(read('TOOLS') || '').replace(/^#\s+.+$/m, ''), 4000),
      /** What it answers with: its own model, else the default one. '' when none fits. */
      effective_model: a.model || this.defaultFor(a),
      /** Version of what the form shows: see save(). */
      version: hashOf(`${file ?? a.mission}\n---\n${personality ?? a.personality}`).slice(0, 16),
    };
  }

  // --- Writing ------------------------------------------------------------------------------

  /**
   * Creates an agent, or changes the fields given.
   * @param {object} p `version`: what the form showed. When the files changed since, nothing is written.
   */
  save(p) {
    const before = p.id ? this.need(p.id) : null;
    const name = p.name === undefined ? before?.name : text(p.name, 80).replace(/\s+/g, ' ');
    if (!name) throw httpError(400, tr('Nom requis.', 'Name required.'));
    const mission = p.mission === undefined ? before?.mission || '' : text(p.mission, 4000);
    const personality = p.personality === undefined ? before?.personality || '' : text(p.personality, 4000);
    const system = p.system === undefined ? before?.system || '' : text(p.system, 8000);
    const helpers = p.helpers === undefined ? before?.helpers || [] : cleanHelpers(p.helpers);
    const flow = cleanFlow(p.flow === undefined ? before?.flow || [] : p.flow, helpers);
    this.workspace?.assertNoSecret([name, mission, personality, system, ...flow.map((b) => b.text), ...helpers.map((h) => h.mission)].join('\n'));
    const said = name !== before?.name || mission !== before?.mission || personality !== before?.personality;
    if (before && said && p.version && p.version !== before.version)
      throw httpError(409, tr('Les fichiers de cet agent ont changé entre-temps. Rouvrez-le avant de modifier son nom, sa mission ou sa personnalité.', 'The files of this agent changed meanwhile. Open it again before changing its name, mission or personality.'));
    const keep = (key, value) => (p[key] === undefined ? before?.[key] : value);
    const known = new Set(this.store.listProjects().map((x) => x.id));
    // The level decides; a form that only knows the mode still works.
    const freedom = cleanFreedom(
      p.freedom === undefined && p.execution_mode !== undefined && (p.execution_mode === 'Plan') !== (before?.freedom.level === 'read')
        ? { level: p.execution_mode === 'Plan' ? 'read' : 'ask' }
        : p.freedom,
      before?.freedom
    );
    const mode = pick(keep('execution_mode', p.execution_mode), ['Auto', 'Demander', 'Plan'], 'Auto');
    const pro = { ...(before?.proactivity || PROACTIVITY), ...(p.proactivity || {}) };
    const row = {
      name,
      mission,
      personality,
      // 'opennova': the companion packed with the app. Anything else: one emoji or two letters.
      avatar: keep('avatar', p.avatar === 'opennova' ? 'opennova' : [...text(p.avatar, 16)].slice(0, 2).join('')) ?? '',
      model: keep('model', text(p.model, 300)) ?? '',
      fallback_model: keep('fallback_model', text(p.fallback_model, 300)) ?? '',
      reasoning: levelOf(keep('reasoning', p.reasoning)),
      locality: pick(keep('locality', p.locality), LOCALITY, 'any'),
      project_ids_json: JSON.stringify((keep('project_ids', strings(p.project_ids)) || []).filter((x) => known.has(x))),
      folders_json: JSON.stringify(keep('folders', p.folders === null ? null : strings(p.folders)) ?? null),
      tools_json: JSON.stringify(keep('tools', p.tools === null ? null : strings(p.tools)) ?? null),
      skill_ids_json: JSON.stringify(keep('skill_ids', strings(p.skill_ids)) || []),
      execution_mode: { read: 'Plan', ask: mode === 'Plan' ? 'Auto' : mode, free: 'Auto' }[freedom.level],
      freedom_json: JSON.stringify(freedom),
      shared_memory: (p.shared_memory ?? before?.shared_memory ?? true) ? 1 : 0,
      daily_cap_usd: Math.max(0, Number(keep('daily_cap_usd', p.daily_cap_usd)) || 0),
      max_searches: Math.max(1, Math.min(20, Math.round(Number(keep('max_searches', p.max_searches))) || DEFAULT_SEARCHES)),
      proactivity_json: JSON.stringify({
        enabled: pro.enabled === true,
        level: pick(pro.level, LEVELS, 'balanced'),
        mode: pick(pro.mode, ['observe', 'act'], 'observe'),
        intervalMinutes: Math.max(5, Math.min(1440, Math.round(Number(pro.intervalMinutes)) || 60)),
        from: hhmm(pro.from, '08:00'),
        to: hhmm(pro.to, '21:00'),
        // It works, but does not ring: what it says waits in its conversation.
        quiet: { enabled: pro.quiet?.enabled === true, from: hhmm(pro.quiet?.from, '22:00'), to: hhmm(pro.quiet?.to, '08:00') },
      }),
      template: before?.template || text(p.template, 40),
      system,
      flow_json: JSON.stringify(flow),
      helpers_json: JSON.stringify(helpers),
      perms_json: JSON.stringify(p.perms === undefined ? before?.perms || {} : cleanPerms(p.perms)),
      updated_at: iso(),
    };
    const model = row.model && { id: row.model, what: tr('Le modèle choisi', 'The chosen model') };
    const second = row.fallback_model && { id: row.fallback_model, what: tr('Le modèle de secours', 'The fallback model') };
    const inside = [
      ...flow.filter((b) => b.model).map((b) => ({ id: b.model, what: tr('Le modèle d’un bloc', 'The model of a block') })),
      ...helpers.filter((h) => h.model).map((h) => ({ id: h.model, what: tr(`Le modèle de « ${h.name} »`, `The model of “${h.name}”`) })),
    ];
    for (const m of [model, second, ...inside].filter(Boolean)) {
      const local = this.isLocal(m.id);
      if (row.locality === 'local' && !local) throw httpError(400, tr(`${m.what} est en ligne, mais cet agent reste sur l’ordinateur.`, `${m.what} is online, but this agent stays on the computer.`));
      if (row.locality === 'cloud' && local) throw httpError(400, tr(`${m.what} est local, mais cet agent travaille en ligne.`, `${m.what} is local, but this agent works online.`));
    }
    // "On this computer only" without any local model would fail at the first message.
    const asked = p.locality !== undefined || p.model !== undefined || !before;
    if (asked && row.locality === 'local' && !row.model && !this.defaultFor({ locality: 'local', project_ids: JSON.parse(row.project_ids_json) }))
      throw httpError(400, tr('Cet agent reste sur l’ordinateur : choisissez un modèle local.', 'This agent stays on the computer: choose a local model.'));
    const id = before?.id || slug(name);
    const cols = Object.keys(row);
    if (before) this.sql.prepare(`UPDATE agents SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(row), id);
    else this.sql.prepare(`INSERT INTO agents (id, status, created_at, ${cols.join(', ')}) VALUES (?, 'active', ?, ${cols.map(() => '?').join(', ')})`).run(id, iso(), ...Object.values(row));
    if (said) this._writeIdentity(id, { name, mission, personality }, before);
    // Its own conversation follows the level: one started when it only read must not hold it back, nor the reverse.
    if (before && before.execution_mode !== row.execution_mode) this.sql.prepare('UPDATE conversations SET execution_mode = ? WHERE agent_id = ?').run(row.execution_mode, id);
    this._keepVersion(id, before, p.note);
    this.conversation(id);
    if (before && name !== before.name) this.sql.prepare('UPDATE conversations SET title = ? WHERE agent_id = ? AND title = ?').run(name, id, before.name);
    this.onChange();
    return this.get(id);
  }

  // --- Versions -----------------------------------------------------------------------------

  /** What a version keeps: everything the form sets. Its memory, goals and tasks live on their own. */
  _spec(a) {
    const { id, version, status, created_at, updated_at, archived_at, conversation_id, effective_model, tool_notes, sort_order, ...spec } = a;
    return spec;
  }

  _keepVersion(id, before, note = '') {
    const add = this.sql.prepare('INSERT INTO agent_versions (agent_id, n, note, spec_json, created_at) VALUES (?, ?, ?, ?, ?)');
    const last = () => this.sql.prepare('SELECT n, spec_json FROM agent_versions WHERE agent_id = ? ORDER BY n DESC LIMIT 1').get(id);
    // An agent older than the versions: how it was before this change is the first one.
    if (before && !last()) add.run(id, 1, tr('Avant cette modification', 'Before this change'), JSON.stringify(this._spec(before)), iso());
    const spec = JSON.stringify(this._spec(this.get(id)));
    const latest = last();
    if (latest?.spec_json === spec) return;
    add.run(id, (latest?.n || 0) + 1, text(note, 120) || (before ? '' : tr('Création', 'Creation')), spec, iso());
    this.sql.prepare('DELETE FROM agent_versions WHERE agent_id = ? AND n <= ?').run(id, (latest?.n || 0) + 1 - 50);
  }

  versions(id) {
    return this.sql.prepare('SELECT n, note, created_at FROM agent_versions WHERE agent_id = ? ORDER BY n DESC').all(id);
  }

  /** Going back makes a new version: nothing is lost. */
  restore(id, n) {
    const row = this.sql.prepare('SELECT spec_json FROM agent_versions WHERE agent_id = ? AND n = ?').get(id, Number(n));
    if (!row) throw httpError(404, tr('Version introuvable.', 'Version not found.'));
    // How it was, never freer than it is now: a freedom taken back does not return with an old version.
    const now = this.need(id);
    const old = JSON.parse(row.spec_json);
    const perms = Object.fromEntries(Object.entries(old.perms || {}).filter(([k, v]) => v?.rule !== 'always' || now.perms[k]?.rule === 'always'));
    const { execution_mode: _mode, ...rest } = old;
    return this.save({ ...rest, perms, freedom: neverMore(old.freedom || { level: _mode === 'Plan' ? 'read' : 'ask' }, now.freedom), id, note: tr(`Retour à la version ${n}`, `Back to version ${n}`) });
  }

  _writeIdentity(id, { name, mission, personality }, before) {
    if (!this.workspace?.ready()) return;
    const ws = this.workspace;
    ws._write(this._file(id, 'AGENT'), `# ${name}\n\n${mission ? `${mission}\n` : `<!-- ${tr('Sa mission : ce qu’il doit faire, et ce qu’il ne doit pas faire.', 'Its mission: what it must do, and what it must not do.')} -->\n`}`);
    if (!before || personality !== before.personality)
      ws._write(this._file(id, 'SOUL'), `# ${tr('Personnalité', 'Personality')}\n\n${personality ? `${personality}\n` : `<!-- ${tr('Son ton, sa façon de répondre, ses limites.', 'Its tone, its way of answering, its limits.')} -->\n`}`);
    ws.ensure(this._file(id, 'TOOLS'), `# ${tr('Outils', 'Tools')}\n\n<!-- ${tr('Comment il doit se servir de ses outils. Ce texte ne donne aucune autorisation : elles se règlent dans OpenLab.', 'How it should use its tools. This text gives no permission: those are set in OpenLab.')} -->\n`);
    ws.ensure(this._file(id, 'MEMORY'), `# ${tr(`Mémoire de ${name}`, `Memory of ${name}`)}\n\n<!-- ${tr('Une ligne par souvenir. Les autres agents ne la lisent pas.', 'One line for each memory. The other agents do not read it.')} -->\n`);
  }

  setStatus(id, status) {
    const a = this.need(id);
    if (!['active', 'paused', 'archived'].includes(status)) throw httpError(400, tr('État inconnu.', 'Unknown state.'));
    this.sql.prepare('UPDATE agents SET status = ?, archived_at = ?, updated_at = ? WHERE id = ?').run(status, status === 'archived' ? iso() : null, iso(), id);
    // Out of the recent conversations, with everything it said.
    this.sql.prepare('UPDATE conversations SET hidden = ? WHERE id = ?').run(status === 'archived' ? 1 : 0, a.conversation_id);
    this.onChange();
    return this.get(id);
  }

  /** Same settings and same identity, with its own memory, goals and conversation. */
  duplicate(id) {
    const { id: _id, version: _v, ...a } = this.need(id);
    return this.save({ ...a, name: tr(`${a.name} (copie)`, `${a.name} (copy)`).slice(0, 80), proactivity: { ...a.proactivity, enabled: false } });
  }

  /** The conversation with the user. Made again when they deleted it. */
  conversation(id) {
    const a = this.raw(id);
    if (a.conversation_id && this.sql.prepare('SELECT 1 FROM conversations WHERE id = ?').get(a.conversation_id)) return a.conversation_id;
    const conv = this.store.createConversation({ title: a.name, model: a.model, execution_mode: a.execution_mode, agent_id: id, icon_type: 'agent' });
    if (a.status === 'archived') this.sql.prepare('UPDATE conversations SET hidden = 1 WHERE id = ?').run(conv.id);
    this.sql.prepare('UPDATE agents SET conversation_id = ? WHERE id = ?').run(conv.id, id);
    return conv.id;
  }

  // --- Limits, checked by the backend ---------------------------------------------------------

  /** Set by the server: runs on this computer or the local network. */
  isLocal = () => true;
  /** Set by the assembly: the model of an agent that has none of its own. */
  defaultFor = () => '';

  /** Why this agent may not use this tool, or ''. */
  blockedReason(agent, name, args = {}) {
    if (!agent) return '';
    if (agent.status === 'archived') return tr('Cet agent est archivé.', 'This agent is archived.');
    if (ALWAYS.test(name)) return '';
    if (ruleOf(agent.perms, name).rule === 'deny') return tr('Cet outil est interdit à cet agent.', 'This tool is forbidden to this agent.');
    if (agent.tools && !agent.tools.some((t) => name === t || (/[_]$/.test(t) && name.startsWith(t)))) return tr('Cet outil n’est pas autorisé pour cet agent.', 'This tool is not allowed for this agent.');
    if (agent.folders && name.startsWith('connector_fs_')) {
      const target = args.filePath || args.dirPath;
      if (!agent.folders.length || (target && !isAllowedByRoots(agent.folders, String(target)))) return tr('Ce dossier n’est pas autorisé pour cet agent.', 'This folder is not allowed for this agent.');
    }
    return '';
  }

  /** One click: it asks again before acting, from its very next action. */
  takeBack(id) {
    const a = this.need(id);
    return this.save({
      id,
      freedom: { ...a.freedom, level: a.freedom.level === 'read' ? 'read' : 'ask', pay: { ...a.freedom.pay, cap: 0 } },
      perms: withoutAlways(a.perms),
      note: tr('Liberté reprise', 'Freedom taken back'),
    });
  }

  assertModel(agent, fullModelId) {
    if (!agent) return;
    const local = this.isLocal(fullModelId);
    if (agent.locality === 'local' && !local) throw httpError(403, tr(`${agent.name} reste sur cet ordinateur : choisissez un modèle local.`, `${agent.name} stays on this computer: choose a local model.`));
    if (agent.locality === 'cloud' && local) throw httpError(403, tr(`${agent.name} travaille avec un modèle en ligne.`, `${agent.name} works with an online model.`));
  }

  // --- What it says --------------------------------------------------------------------------

  /** The part of the instructions that makes it this agent. */
  instructions(agent) {
    // Tried before it exists: nothing about it is written anywhere yet.
    const a = agent.unsaved ? agent : this.get(agent.id);
    const clean = (v) => redactText(v, this.secrets());
    const h = agent.helper;
    if (h)
      return `${tr(`[Tu es « ${h.name} », un spécialiste qui aide l'agent « ${a.name} » d'OpenLab.]`, `[You are “${h.name}”, a specialist who helps the agent “${a.name}” of OpenLab.]`)}\n\n${clean(h.mission)}`;
    return [
      tr(`[Tu es « ${a.name} », un agent d'OpenLab.]`, `[You are “${a.name}”, an agent of OpenLab.]`),
      a.mission && `${tr('Ta mission :', 'Your mission:')}\n${clean(a.mission)}`,
      a.personality && `${tr('Ta personnalité :', 'Your personality:')}\n${clean(a.personality)}`,
      a.system && `${tr('Tes consignes :', 'Your instructions:')}\n${clean(a.system)}`,
      !agent.inFlow && clean(flowGuide(a.flow)),
      a.tool_notes && `${tr('Tes outils :', 'Your tools:')}\n${clean(a.tool_notes)}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  /**
   * A message it sends by itself, in its conversation with the user.
   * @param {{why:string, trigger:string, runId?:string, costUsd?:number|null, notificationId?:string}} meta shown under the message
   */
  say(id, content, meta) {
    const conversationId = this.conversation(id);
    const message = this.store.addMessage({ conversation_id: conversationId, role: 'assistant', content: redactText(content, this.secrets()), meta: { proactive: true, ...meta } });
    this.onSaid(conversationId, message);
    return message;
  }
  onSaid = () => {};
}
