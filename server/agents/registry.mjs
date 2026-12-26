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
import { cleanFreedom, neverMore, ruleOf, siteOf, withinSites } from './freedom.mjs';
import { docsOf, FORMS, fieldsOf, holderOf, readDoc, withFields, writeDoc } from './files.mjs';
import { cleanOptions, fill, optionsGuide, tighter } from './options.mjs';
import { diffLines } from '../skills/diff.mjs';
import { hashOf } from '../workspace/workspace.mjs';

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
    const { project_ids_json, folders_json, tools_json, skill_ids_json, proactivity_json, state_json, flow_json, helpers_json, perms_json, freedom_json, options_json, files_json, ...a } = r;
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
      options: cleanOptions(JSON.parse(options_json || '{}')),
      seen: JSON.parse(files_json || '{}'),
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

  /**
   * Its files and its fields, brought together. A file changed by hand gives its fields; a field changed while the
   * folder was away goes to the file; both changed: nothing is written, the two versions are kept for the user to choose.
   */
  _identity(a) {
    const ready = this.workspace?.ready();
    let now = a;
    const seen = { ...a.seen };
    const conflicts = [];
    const learnt = [];
    if (ready)
      for (const doc of docsOf(a)) {
        const text = this.workspace.readText(doc.path);
        if (text === null) continue;
        const hash = hashOf(text);
        const mine = fieldsOf(doc.kind, holderOf(now, doc));
        const read = readDoc(doc.kind, redactText(text, this.secrets()));
        const theirs = read.fields;
        const settled = () => (seen[doc.key] = hash);
        if (JSON.stringify(mine) === JSON.stringify(theirs)) settled();
        else if (!seen[doc.key]) {
          // Written before the files held every field: what is not in it was not taken out of it.
          const kept = Object.fromEntries(Object.entries(theirs).filter(([k]) => k === FORMS[doc.kind].head || k === FORMS[doc.kind].body || read.given.includes(k)));
          now = withFields(now, doc, kept);
          if (JSON.stringify(mine) !== JSON.stringify(fieldsOf(doc.kind, holderOf(now, doc)))) learnt.push(FORMS[doc.kind].file);
        } else if (!a.seen.away) {
          now = withFields(now, doc, theirs);
          learnt.push(FORMS[doc.kind].file);
          settled();
        } else if (seen[doc.key] === hash) {
          this.workspace._write(doc.path, writeDoc(doc.kind, mine, text));
          seen[doc.key] = hashOf(this.workspace.readText(doc.path) ?? '');
        } else conflicts.push({ key: doc.key, path: doc.path, mine: writeDoc(doc.kind, mine), theirs: text });
      }
    if (ready && seen.away && !conflicts.length) delete seen.away;
    if (JSON.stringify(seen) !== JSON.stringify(a.seen)) this.sql.prepare('UPDATE agents SET files_json = ? WHERE id = ?').run(JSON.stringify(seen), a.id);
    now = { ...now, seen };
    if (learnt.length) {
      // `ask`, not `null`: a specialist without a mission is not one.
      now.helpers = cleanHelpers(now.helpers);
      now.options = cleanOptions(now.options);
      this._store(a.id, now);
      if (Object.keys(a.seen).length)
        this._keepVersion(a.id, a, tr(`${[...new Set(learnt)].join(', ')} modifié à la main`, `${[...new Set(learnt)].join(', ')} changed by hand`));
    }
    const versions = Object.fromEntries(docsOf(now).map((d) => [d.key, this._mark(now, d)]));
    return {
      ...now,
      /** What it answers with: its own model, else the default one. '' when none fits. */
      effective_model: now.model || this.defaultFor(now),
      /** Version of what the form shows: see save(). One for each file, and one for all. */
      versions,
      version: hashOf(JSON.stringify([versions.AGENT, versions.SOUL])).slice(0, 16),
      conflicts,
    };
  }

  _mark(a, doc) {
    return hashOf(JSON.stringify(fieldsOf(doc.kind, holderOf(a, doc)))).slice(0, 12);
  }

  /** The files of an agent as they would be with these fields, saved or not. `texts`: what its user is writing. */
  docs(spec, texts = {}) {
    return docsOf(spec).map((doc) => {
      const there = spec.id && this.workspace?.ready() ? this.workspace.readText(doc.path) : null;
      const fields = fieldsOf(doc.kind, holderOf(spec, doc));
      const now = writeDoc(doc.kind, fields, texts[doc.key] ?? there ?? '');
      return { key: doc.key, path: doc.path, helper: doc.helper, exists: there !== null, updatedAt: there === null ? null : this.workspace.changedAt(doc.path), text: now, saved: there, changes: there !== null && there !== now ? diffLines(there, now) : null };
    });
  }

  /** Two versions of a file, one from the fields and one from the folder: the user chose. */
  settle(id, key, keep) {
    const a = this.need(id);
    const doc = docsOf(a).find((d) => d.key === key);
    const text = doc && this.workspace.readText(doc.path);
    if (!doc || text === null || !a.conflicts.some((c) => c.key === key)) return a;
    if (keep === 'mine') {
      this.workspace._write(doc.path, writeDoc(doc.kind, fieldsOf(doc.kind, holderOf(a, doc))));
      const hash = hashOf(this.workspace.readText(doc.path));
      this.sql.prepare('UPDATE agents SET files_json = ? WHERE id = ?').run(JSON.stringify({ ...a.seen, [key]: hash }), id);
    } else {
      const next = withFields(a, doc, readDoc(doc.kind, text).fields);
      this.sql.prepare('UPDATE agents SET files_json = ? WHERE id = ?').run(JSON.stringify({ ...a.seen, [key]: hashOf(text) }), id);
      this._store(id, next);
      this._keepVersion(id, a, tr(`${FORMS[doc.kind].file} : version du fichier gardée`, `${FORMS[doc.kind].file}: version of the file kept`));
    }
    this.onChange();
    return this.need(id);
  }

  /** The fields that its files hold, and only those. */
  _store(id, a) {
    this.sql
      .prepare('UPDATE agents SET name = ?, mission = ?, personality = ?, system = ?, tool_notes = ?, helpers_json = ?, options_json = ? WHERE id = ?')
      .run(a.name, a.mission, a.personality, a.system, a.tool_notes, JSON.stringify(cleanHelpers(a.helpers)), JSON.stringify(cleanOptions(a.options)), id);
  }

  // --- Writing ------------------------------------------------------------------------------

  /**
   * Creates an agent, or changes the fields given.
   * @param {object} p `version`, `versions`: what the form showed. When a file changed since and the form changes it too,
   *   nothing is written: both versions go back to the user. `files`: the texts as they were written, comments included.
   */
  save(p) {
    const before = p.id ? this.need(p.id) : null;
    if (before && p.versions) p = this._withFiles(p, before);
    const name = p.name === undefined ? before?.name : text(p.name, 80).replace(/\s+/g, ' ');
    if (!name) throw httpError(400, tr('Nom requis.', 'Name required.'));
    const mission = p.mission === undefined ? before?.mission || '' : text(p.mission, 4000);
    const personality = p.personality === undefined ? before?.personality || '' : text(p.personality, 4000);
    const system = p.system === undefined ? before?.system || '' : text(p.system, 8000);
    const tool_notes = p.tool_notes === undefined ? before?.tool_notes || '' : text(p.tool_notes, 4000);
    const options = cleanOptions({ ...(before?.options || {}), ...(p.options || {}) });
    const helpers = p.helpers === undefined ? before?.helpers || [] : cleanHelpers(p.helpers);
    const flow = cleanFlow(p.flow === undefined ? before?.flow || [] : p.flow, helpers);
    this.workspace?.assertNoSecret(
      [name, mission, personality, system, tool_notes, ...flow.map((b) => b.text), ...helpers.flatMap((h) => [h.mission, h.personality, h.when, h.does]), JSON.stringify(options, null, 1), ...Object.values(p.files || {})].join('\n')
    );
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
      tool_notes,
      options_json: JSON.stringify(options),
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
    this._writeFiles(id, p.files);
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
    const { id, version, versions, conflicts, seen, status, created_at, updated_at, archived_at, conversation_id, effective_model, sort_order, ...spec } = a;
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
  restore(id, n, key = '') {
    const row = this.sql.prepare('SELECT spec_json FROM agent_versions WHERE agent_id = ? AND n = ?').get(id, Number(n));
    if (!row) throw httpError(404, tr('Version introuvable.', 'Version not found.'));
    // How it was, never freer than it is now: a freedom taken back does not return with an old version.
    const now = this.need(id);
    const old = JSON.parse(row.spec_json);
    if (key) {
      // One file of that version, on what it is today.
      const doc = docsOf(now).find((d) => d.key === key);
      const from = doc && holderOf({ ...old, id }, doc);
      if (!from) throw httpError(404, tr('Ce fichier n’existait pas dans cette version.', 'This file did not exist in that version.'));
      const { name, mission, personality, system, tool_notes, options, helpers } = withFields(now, doc, fieldsOf(doc.kind, from));
      return this.save({ id, name, mission, personality, system, tool_notes, options, helpers, note: tr(`${FORMS[doc.kind].file} de la version ${n}`, `${FORMS[doc.kind].file} of version ${n}`) });
    }
    const perms = Object.fromEntries(Object.entries(old.perms || {}).filter(([k, v]) => v?.rule !== 'always' || now.perms[k]?.rule === 'always'));
    const { execution_mode: _mode, ...rest } = old;
    // A limit set since stays, and a version older than the finer settings had none of them.
    const options = tighter(old.options, now.options);
    return this.save({ ...rest, options, perms, freedom: neverMore(old.freedom || { level: _mode === 'Plan' ? 'read' : 'ask' }, now.freedom), id, note: tr(`Retour à la version ${n}`, `Back to version ${n}`) });
  }

  /** First start with the files that hold every field: what was only in the database is written in them. */
  adoptFiles() {
    if (!this.workspace?.ready()) return;
    for (const { id } of this.sql.prepare("SELECT id FROM agents WHERE COALESCE(files_json, '{}') = '{}'").all()) {
      this.get(id);
      this._writeFiles(id);
    }
  }

  /** Every file that does not say the same as the fields. The others are left as their user wrote them. */
  _writeFiles(id, texts = {}) {
    const a = this.raw(id);
    const ws = this.workspace;
    if (!ws?.ready()) {
      // Its files are out of reach: said to them when they come back.
      if (ws?.config().enabled) this.sql.prepare('UPDATE agents SET files_json = ? WHERE id = ?').run(JSON.stringify({ ...a.seen, away: true }), id);
      return;
    }
    const seen = { ...a.seen };
    for (const doc of docsOf(a)) {
      const there = ws.readText(doc.path);
      const fields = fieldsOf(doc.kind, holderOf(a, doc));
      if (doc.kind === 'TESTS' && there === null && !fields.scenarios.length) continue;
      const next = writeDoc(doc.kind, fields, texts?.[doc.key] ?? there ?? '');
      if (next !== there) ws._write(doc.path, next, 'you');
      seen[doc.key] = hashOf(next);
    }
    this.sql.prepare('UPDATE agents SET files_json = ? WHERE id = ?').run(JSON.stringify(seen), id);
    ws.ensure(this._file(id, 'MEMORY'), `# ${tr(`Mémoire de ${a.name}`, `Memory of ${a.name}`)}\n\n<!-- ${tr('Une ligne par souvenir. Les autres agents ne la lisent pas.', 'One line for each memory. The other agents do not read it.')} -->\n`);
  }

  /** A form opened before a file changed. What the form did not touch follows the file; the rest is for the user to say. */
  _withFiles(p, before) {
    const { next, conflicts } = this.merge(p, before);
    if (conflicts.length)
      throw httpError(
        409,
        tr('Un fichier de cet agent a changé pendant que vous écriviez. Choisissez la version à garder.', 'A file of this agent changed while you were writing. Choose the version to keep.'),
        { data: { conflict: true, conflicts, versions: before.versions } }
      );
    const { name, mission, personality, system, tool_notes, options, helpers } = next;
    return { ...p, name, mission, personality, system, tool_notes, options, helpers, version: undefined };
  }

  /**
   * A form opened on some versions of the files, and the files as they are now. What only the folder changed is
   * followed; what both changed is given back in two versions.
   */
  merge(p, before) {
    const wanted = { ...before, ...p, options: cleanOptions({ ...before.options, ...(p.options || {}) }), helpers: p.helpers === undefined ? before.helpers : cleanHelpers(p.helpers) };
    let next = wanted;
    const conflicts = [];
    const followed = [];
    for (const doc of docsOf(wanted)) {
      const opened = p.versions[doc.key];
      const now = before.versions[doc.key];
      if (!opened || !now || opened === now) continue;
      const mine = this._mark(wanted, doc);
      if (mine === now) continue;
      const theirs = fieldsOf(doc.kind, holderOf(before, doc));
      if (mine === opened) {
        next = withFields(next, doc, theirs);
        followed.push(doc.key);
      } else
        conflicts.push({
          key: doc.key,
          path: doc.path,
          mine: writeDoc(doc.kind, fieldsOf(doc.kind, holderOf(wanted, doc)), p.files?.[doc.key] || ''),
          theirs: this.workspace?.readText(doc.path) ?? writeDoc(doc.kind, theirs),
          fields: theirs,
        });
    }
    return { next, conflicts, followed };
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
    const { id: _id, version: _v, versions: _w, ...a } = this.need(id);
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
    // The two searches of a study (server/research/seek.mjs) are the web search, under another name.
    if (/^study_(?:search|read)$/.test(name)) name = 'connector_web_search';
    if (ruleOf(agent.perms, name).rule === 'deny') return tr('Cet outil est interdit à cet agent.', 'This tool is forbidden to this agent.');
    const site = agent.options?.blocked_sites?.length && args.url ? siteOf(args.url).replace(/:\d+$/, '') : '';
    if (site && withinSites(site, agent.options.blocked_sites)) return tr(`${site} est un site interdit à cet agent.`, `${site} is a site forbidden to this agent.`);
    if (agent.tools && !agent.tools.some((t) => name === t || (/[_]$/.test(t) && name.startsWith(t)))) return tr('Cet outil n’est pas autorisé pour cet agent.', 'This tool is not allowed for this agent.');
    if (agent.folders && name.startsWith('connector_fs_')) {
      const target = args.filePath || args.dirPath;
      if (!agent.folders.length || (target && !isAllowedByRoots(agent.folders, String(target)))) return tr('Ce dossier n’est pas autorisé pour cet agent.', 'This folder is not allowed for this agent.');
    }
    if (name === 'connector_fs_write' && agent.options?.read_only?.length && isAllowedByRoots(agent.options.read_only, String(args.filePath || '')))
      return tr('Ce dossier est en lecture seule pour cet agent.', 'This folder is read only for this agent.');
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
    const clean = (v) => redactText(fill(v, a), this.secrets());
    const h = agent.helper;
    if (h)
      return [
        tr(`[Tu es « ${h.name} », un spécialiste qui aide l'agent « ${a.name} » d'OpenLab.]`, `[You are “${h.name}”, a specialist who helps the agent “${a.name}” of OpenLab.]`),
        clean(h.mission),
        h.personality && `${tr('Ta personnalité :', 'Your personality:')}\n${clean(h.personality)}`,
        clean(optionsGuide(a.options, { helper: true })),
      ]
        .filter(Boolean)
        .join('\n\n');
    return [
      tr(`[Tu es « ${a.name} », un agent d'OpenLab.]`, `[You are “${a.name}”, an agent of OpenLab.]`),
      a.mission && `${tr('Ta mission :', 'Your mission:')}\n${clean(a.mission)}`,
      a.personality && `${tr('Ta personnalité :', 'Your personality:')}\n${clean(a.personality)}`,
      a.system && `${tr('Tes consignes :', 'Your instructions:')}\n${clean(a.system)}`,
      !agent.inFlow && clean(flowGuide(a.flow)),
      a.tool_notes && `${tr('Tes outils :', 'Your tools:')}\n${clean(a.tool_notes)}`,
      clean(optionsGuide(a.options)),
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
