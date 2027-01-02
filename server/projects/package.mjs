// A project in one file: to keep it, to move it to another computer, or to share it.
//
// Out: no key, no path of this computer, no output of a tool (they can quote private files).
// In: nothing is written before the user saw what the file holds. Everything gets a new id, so that a
// file never changes what is already there.
import crypto from 'node:crypto';
import { cleanAttachments } from '../ai/attachments.mjs';
import { redactText } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';
import { measuredReport, titled } from '../storage/old-studies.mjs';
import { NOTE } from './projects.mjs';

const FORMAT = 'openlab-project';
const VERSION = 1;
const PREVIEW_MS = 30 * 60_000;
const MAX = { conversations: 2000, messages: 100_000, documents: 1000, artifacts: 2000, studies: 200 };

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const text = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);
const date = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date().toISOString());
const TYPES = ['html', 'react', 'svg', 'mermaid'];

export class ProjectPackages {
  constructor({ db, rag, agents, secrets = () => [], onChange = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, rag, agents, secrets, onChange });
    this.previews = new Map();
  }

  // --- Out -------------------------------------------------------------------------------------------

  export(id) {
    const p = this.store.listProjects().find((x) => x.id === id);
    if (!p) throw fail(tr('Projet introuvable.', 'Project not found.'), 404);
    const known = this.secrets();
    const hide = (v) => redactText(v, known);
    const conversations = this.sql
      .prepare("SELECT id FROM conversations WHERE project_id = ? AND agent_id = '' ORDER BY created_at")
      .all(id)
      .map(({ id: cid }) => this.store.getConversation(cid))
      .map((c) => ({
        id: c.id,
        title: hide(c.title),
        created_at: c.created_at,
        updated_at: c.updated_at,
        messages: c.messages.map((m) => ({
          role: m.role,
          content: hide(m.content),
          model: m.model,
          created_at: m.created_at,
          // A picture travels with its message. The copy of a video stays on this computer.
          attachments: m.attachments.map(({ id: _id, stored: _stored, ...a }) => (typeof a.textContent === 'string' ? { ...a, textContent: hide(a.textContent) } : a)),
          ...(m.meta?.documents ? { documents: m.meta.documents.map((d) => ({ ...d, title: hide(d.title), excerpt: hide(d.excerpt) })) } : {}),
          ...(m.meta?.search?.sources?.length ? { sources: m.meta.search.sources } : {}),
        })),
      }));
    const data = {
      format: FORMAT,
      version: VERSION,
      exported_at: new Date().toISOString(),
      project: Object.fromEntries(['name', 'description', 'goal', 'status', 'color', 'system_prompt'].map((k) => [k, hide(p[k] || '')])),
      documents: this.sql
        .prepare('SELECT id, filename, mime_type, content, in_context, created_at FROM project_documents WHERE project_id = ? ORDER BY created_at')
        .all(id)
        .map((d) => ({ ...d, filename: hide(d.filename), content: hide(d.content), in_context: d.in_context !== 0 })),
      conversations,
      artifacts: this.store
        .listArtifacts()
        .filter((a) => a.project_id === id)
        .map((a) => ({ id: a.id, conversation_id: a.conversation_id, title: hide(a.title), type: a.type, language: a.language, created_at: a.created_at, updated_at: a.updated_at, versions: a.versions.map((v) => ({ version: v.version, content: hide(v.content), created_at: v.created_at })) })),
      // Said for information: an agent has its own memory and its own rights, it does not travel.
      agents: this.agents.list().filter((a) => a.project_ids.includes(id)).map((a) => ({ name: hide(a.name), mission: hide(a.mission) })),
      journal: this.sql.prepare('SELECT at, event, subject, detail FROM project_log WHERE project_id = ? ORDER BY id').all(id).map((l) => ({ ...l, subject: hide(l.subject), detail: hide(l.detail) })),
    };
    const name = p.name
      .normalize('NFD')
      .replace(/[^\w -]+/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase();
    this.store.logProject(id, 'exported', p.name);
    this.onChange(id);
    return { filename: `${name || 'projet'}.openlab.json`, data };
  }

  // --- In --------------------------------------------------------------------------------------------

  /** What the file holds, without writing anything. */
  preview(raw) {
    let data = raw;
    if (typeof raw === 'string') {
      try {
        data = JSON.parse(raw.replace(/^﻿/, ''));
      } catch {
        throw fail(tr('Ce fichier est abîmé, ou n’est pas un projet OpenLab.', 'This file is damaged, or is not an OpenLab project.'), 422);
      }
    }
    if (data?.format !== FORMAT || !data.project || typeof data.project !== 'object') throw fail(tr('Ce fichier n’est pas un projet OpenLab.', 'This file is not an OpenLab project.'), 422);
    if (!(Number(data.version) <= VERSION)) throw fail(tr('Ce projet vient d’une version plus récente d’OpenLab. Mettez OpenLab à jour.', 'This project comes from a newer version of OpenLab. Update OpenLab.'), 422);

    const skipped = [];
    const skip = (what, why) => skipped.push({ what: text(what, 160) || '?', why });
    const damaged = tr('illisible', 'cannot be read');
    const keep = (name, clean) => {
      const all = list(data[name]);
      if (all.length > MAX[name]) skip(`${all.length - MAX[name]}`, tr('au-delà de la limite', 'over the limit'));
      return all.slice(0, MAX[name]).flatMap((x) => {
        const out = clean(x);
        if (!out) skip(x.title || x.filename, damaged);
        return out ? [out] : [];
      });
    };
    let messages = 0;
    const p = data.project;
    const cleaned = {
      project: { name: text(p.name, 160).trim() || tr('Projet importé', 'Imported project'), description: text(p.description, 2000), goal: text(p.goal, 4000), status: p.status, color: /^[a-z]{0,12}$/.test(p.color || '') ? p.color || '' : '', system_prompt: text(p.system_prompt, 50_000) },
      documents: keep('documents', (d) => typeof d.content === 'string' && d.content.trim() && text(d.filename) && { id: text(d.id, 80), filename: text(d.filename, 260), mime_type: text(d.mime_type, 100), content: d.content, in_context: d.in_context !== false }),
      conversations: keep('conversations', (c) => {
        const rows = list(c.messages).filter((m) => ['user', 'assistant'].includes(m.role) && typeof m.content === 'string');
        messages += rows.length;
        return rows.length && messages <= MAX.messages && { id: text(c.id, 80), title: text(c.title).trim() || 'Discussion', created_at: date(c.created_at), updated_at: date(c.updated_at), messages: rows };
      }),
      artifacts: keep('artifacts', (a) => {
        const versions = list(a.versions).filter((v) => typeof v.content === 'string' && v.content);
        return TYPES.includes(a.type) && versions.length && { conversation_id: text(a.conversation_id, 80), title: text(a.title).trim() || 'Artéfact', type: a.type, language: text(a.language, 20) || 'html', versions };
      }),
    };
    // A file of an older OpenLab: its measured studies cannot be run any more, their answers are kept as a page to read.
    cleaned.artifacts.push(
      ...keep('studies', (s) => {
        try {
          const def = JSON.parse(s.definition);
          const results = list(s.results).filter((r) => typeof r?.answer === 'string').slice(0, 1000);
          const title = text(s.title, 160).trim() || tr('Ancienne étude', 'Old study');
          const body = measuredReport({ frozen_at: text(s.frozen_at, 40), frozen_hash: text(s.frozen_hash, 64) }, def, results);
          return body && { conversation_id: '', title, type: 'markdown', language: 'markdown', versions: [{ content: titled(title, text(def.question, 4000), body) }] };
        } catch {
          return null;
        }
      })
    );
    for (const [k, v] of this.previews) if (v.expires < Date.now()) this.previews.delete(k);
    const token = crypto.randomBytes(16).toString('hex');
    this.previews.set(token, { ...cleaned, expires: Date.now() + PREVIEW_MS });
    return {
      token,
      exported_at: date(data.exported_at),
      project: cleaned.project,
      documents: cleaned.documents.map((d) => ({ title: d.filename, chars: d.content.length })),
      conversations: cleaned.conversations.map((c) => ({ title: c.title, messages: c.messages.length, updated_at: c.updated_at })),
      artifacts: cleaned.artifacts.map((a) => ({ title: a.title, type: a.type, versions: a.versions.length })),
      agents: list(data.agents).slice(0, 50).map((a) => text(a.name, 80)),
      skipped,
    };
  }

  /** @param {{token:string, name?:string, parts?:string[]}} p `parts`: what the user kept */
  async import({ token, name, parts = ['documents', 'conversations', 'artifacts'] }) {
    const d = this.previews.get(String(token || ''));
    if (!d || d.expires < Date.now()) throw fail(tr('Cet aperçu a expiré : choisissez de nouveau le fichier.', 'This preview has expired: choose the file again.'), 410);
    this.previews.delete(token);
    const want = (k) => Array.isArray(parts) && parts.includes(k);
    const { sql, store } = this;
    const projectId = crypto.randomUUID();
    const docIds = new Map();
    store.saveProject({ ...d.project, id: projectId, name: text(name, 160).trim() || d.project.name });
    try {
      if (want('documents'))
        for (const x of d.documents) {
          const doc = await this.rag.ingestDocument({ projectId, filename: x.filename, mimeType: x.mime_type === NOTE ? NOTE : x.mime_type || 'text/plain', content: x.content, inContext: x.in_context });
          if (x.id) docIds.set(x.id, doc.id);
        }
      store.tx(() => {
        const convIds = new Map();
        if (want('conversations'))
          for (const c of d.conversations) {
            const id = crypto.randomUUID();
            convIds.set(c.id, id);
            store.createConversation({ id, title: c.title, project_id: projectId, icon_type: 'project' });
            for (const m of c.messages) {
              const documents = list(m.documents).slice(0, 10).map((x) => ({ id: docIds.get(x.id) || '', title: text(x.title, 260), excerpt: text(x.excerpt, 1500) }));
              const sources = list(m.sources).filter((x) => /^https?:\/\//.test(x.url || '')).slice(0, 5).map((x) => ({ title: text(x.title), domain: text(x.domain, 120), url: x.url.slice(0, 2000) }));
              const meta = { ...(documents.length ? { documents } : {}), ...(sources.length ? { search: { status: 'ok', engine: '', searches: 1, message: '', sources } } : {}) };
              let attachments = [];
              try {
                attachments = cleanAttachments(m.attachments || []).map((a) => ({ ...a, id: crypto.randomUUID() }));
              } catch {
                // the text of the message is what matters
              }
              store._insertMessage(crypto.randomUUID(), { conversation_id: id, role: m.role, content: m.content, model: text(m.model), attachments, ...(Object.keys(meta).length ? { meta } : {}) }, date(m.created_at));
            }
            sql.prepare('UPDATE conversations SET created_at = ?, updated_at = ? WHERE id = ?').run(c.created_at, c.updated_at, id);
          }
        if (want('artifacts'))
          for (const a of d.artifacts) {
            const id = crypto.randomUUID();
            for (const v of a.versions) store.upsertArtifact({ id, conversation_id: convIds.get(a.conversation_id) || '', project_id: projectId, title: a.title, type: a.type, language: a.language, content: v.content });
          }
      });
    } catch (err) {
      // All of it, or nothing.
      store.tx(() => {
        for (const table of ['conversations', 'artifacts']) sql.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(projectId);
        store.deleteProject(projectId);
      });
      throw err;
    }
    store.logProject(projectId, 'imported', d.project.name);
    this.onChange(projectId);
    return projectId;
  }
}
