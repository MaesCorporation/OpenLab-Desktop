// A project gathers chats, agents, artifacts, documents, studies and tasks. It locks nothing in: an agent
// of a project stays in the recent chats, and what leaves a project is not erased.
// HTTP routes at the end. The caller is already authenticated.
import { redactText } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';

/** Type of a document written in OpenLab, that can be changed there. */
export const NOTE = 'text/x-openlab-note';
const TYPES = ['html', 'react', 'svg', 'mermaid'];

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export class Projects {
  constructor({ db, rag, agents, studies, originals = null, secrets = () => [], onChange = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, rag, agents, studies, originals, secrets, onChange });
  }

  need(id) {
    const p = this.store.listProjects().find((x) => x.id === id);
    if (!p) throw fail(tr('Projet introuvable.', 'Project not found.'), 404);
    return p;
  }

  /** The journal of the project, with the runs of its agents and tasks. */
  journal(id, limit = 200) {
    const log = this.sql.prepare('SELECT at, event, subject, ref_id, detail FROM project_log WHERE project_id = ? ORDER BY id DESC LIMIT ?').all(id, limit);
    const runs = this.sql
      .prepare(
        `SELECT r.id AS ref_id, COALESCE(r.finished_at, r.started_at, r.created_at) AS at, r.title AS subject, r.status, a.name AS agent
         FROM agent_runs r LEFT JOIN agents a ON a.id = r.agent_id AND r.agent_id != ''
         WHERE r.project_id = ? AND r.kind NOT IN ('delegated', 'heartbeat') ORDER BY r.created_at DESC LIMIT ?`
      )
      .all(id, limit)
      .map(({ status, agent, ...r }) => ({ ...r, event: 'run', detail: status, agent: agent || '' }));
    return [...log, ...runs].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  }

  detail(id) {
    const project = this.need(id);
    return {
      project,
      conversations: this.sql.prepare("SELECT id, title, created_at, updated_at FROM conversations WHERE project_id = ? AND hidden = 0 AND agent_id = '' ORDER BY updated_at DESC").all(id),
      artifacts: this.store.listArtifacts().filter((a) => a.project_id === id),
      studies: this.studies.list(id),
      journal: this.journal(id),
    };
  }

  /** Puts something in the project, or takes it out. Nothing is copied, nothing is erased. */
  attach(id, { kind, ref, on = true }) {
    this.need(id);
    const gone = () => fail(tr('Élément introuvable.', 'Item not found.'), 404);
    if (kind === 'conversation') {
      const c = this.sql.prepare('SELECT project_id, agent_id FROM conversations WHERE id = ?').get(String(ref));
      if (!c) throw gone();
      // Its own conversation answers with all the projects of the agent: it is the agent that joins one.
      if (c.agent_id) throw fail(tr('C’est la discussion d’un agent : rattachez plutôt l’agent.', 'This is the chat of an agent: add the agent instead.'));
      if (on || c.project_id === id) this.store.updateConversation(ref, { project_id: on ? id : null });
    } else if (kind === 'artifact') {
      const a = this.store.getArtifact(String(ref));
      if (!a) throw gone();
      if (on ? a.project_id === id : a.project_id !== id) return;
      this.sql.prepare('UPDATE artifacts SET project_id = ? WHERE id = ?').run(on ? id : null, a.id);
      if (on && a.project_id) this.store.logProject(a.project_id, 'artifact_removed', a.title, a.id);
      this.store.logProject(id, on ? 'artifact_added' : 'artifact_removed', a.title, a.id);
    } else if (kind === 'agent') {
      const a = this.agents.need(String(ref));
      if (a.project_ids.includes(id) === Boolean(on)) return;
      this.agents.save({ id: a.id, project_ids: on ? [...a.project_ids, id] : a.project_ids.filter((x) => x !== id) });
      this.store.logProject(id, on ? 'agent_added' : 'agent_removed', a.name, a.id);
    } else throw fail(tr('Élément inconnu.', 'Unknown item.'));
    this.onChange(id);
  }

  async note(id, { id: noteId, title, content, audio_id }) {
    this.need(id);
    const name = text(title, 200);
    const body = String(content ?? '').slice(0, 500_000);
    if (!name) throw fail(tr('Donnez un titre à la note.', 'Give the note a title.'));
    if (!body.trim()) throw fail(tr('La note est vide.', 'The note is empty.'));
    if (noteId) {
      const d = this.sql.prepare('SELECT mime_type, project_id FROM project_documents WHERE id = ?').get(String(noteId));
      if (!d || d.project_id !== id) throw fail(tr('Document introuvable.', 'Document not found.'), 404);
      if (d.mime_type !== NOTE) throw fail(tr('Seules les notes écrites ici se modifient.', 'Only the notes written here can be changed.'));
    }
    if (audio_id && !this.originals?.has(String(audio_id))) throw fail(tr('L’enregistrement n’est pas arrivé. Réessayez.', 'The recording did not arrive. Try again.'));
    const doc = await this.rag.ingestDocument({ projectId: id, filename: name, mimeType: NOTE, content: body, replace: noteId || '' });
    if (audio_id) this.sql.prepare('UPDATE project_documents SET audio_id = ? WHERE id = ?').run(String(audio_id), doc.id);
    this.onChange(id);
  }

  document(docId) {
    const d = this.sql.prepare('SELECT id, project_id, filename, mime_type, content, in_context, audio_id, created_at, updated_at FROM project_documents WHERE id = ?').get(String(docId));
    if (!d) throw fail(tr('Ce document n’est plus dans le projet.', 'This document is no longer in the project.'), 404);
    return { ...d, in_context: d.in_context !== 0 };
  }

  share(docId, on) {
    const d = this.document(docId);
    if (d.in_context === Boolean(on)) return d.project_id;
    this.sql.prepare('UPDATE project_documents SET in_context = ? WHERE id = ?').run(on ? 1 : 0, d.id);
    this.store.logProject(d.project_id, on ? 'document_shared' : 'document_kept', d.filename, d.id);
    this.onChange(d.project_id);
    return d.project_id;
  }

  decide(id, said) {
    this.need(id);
    const what = redactText(text(said, 2000), this.secrets());
    if (!what) throw fail(tr('Écrivez la décision.', 'Write the decision.'));
    this.store.logProject(id, 'decision', what.split('\n')[0], '', what);
    this.onChange(id);
  }

  /** An artifact made by hand, or a new version of one. */
  artifact(id, { title, type, content }) {
    this.need(id);
    if (!TYPES.includes(type)) throw fail(tr('Type d’artéfact inconnu.', 'Unknown type of artifact.'));
    const name = text(title, 160);
    if (!name || !String(content || '').trim()) throw fail(tr('Titre et contenu requis.', 'Title and content required.'));
    const art = this.store.upsertArtifact({ project_id: id, title: name, type, language: type === 'react' ? 'tsx' : type, content: String(content) });
    this.onChange(id);
    return art;
  }
}

/**
 * @param {{projects:Projects, studies:object, packages:object}} deps
 * @returns {(r:{method:string, path:string[], body:(limit?:number)=>Promise<object>, desktopOnly:()=>void}) => Promise<object|null>}
 *   `path`: what follows /api/ ; null: not one of these routes
 */
export function createProjectRoutes({ projects, studies, packages }) {
  return async ({ method, path: [root, id, action], body, desktopOnly }) => {
    const get = method === 'GET';
    const post = method === 'POST';
    if (root === 'projects') {
      if (post && id === 'preview' && !action) {
        desktopOnly();
        return packages.preview((await body(200 * 1024 * 1024)).file);
      }
      if (post && id === 'import' && !action) {
        desktopOnly();
        const created = await packages.import(await body());
        return { id: created, projects: projects.store.listProjects() };
      }
      if (get && !id) return { projects: projects.store.listProjects() };
      if (get && id && !action) return projects.detail(id);
      if (get && action === 'export') {
        desktopOnly();
        return packages.export(id);
      }
      if (!post || !id) return null;
      if (action === 'attach') projects.attach(id, await body());
      else if (action === 'notes') await projects.note(id, await body());
      else if (action === 'decisions') projects.decide(id, (await body()).text);
      else if (action === 'artifacts') return { artifact: projects.artifact(id, await body()) };
      else if (action === 'studies') return { study: studies.save(id, { ...(await body()), id: undefined }) };
      else return null;
      return { ...projects.detail(id), projects: projects.store.listProjects() };
    }
    if (root === 'documents' && id && !action) {
      if (get) return { document: projects.document(id) };
      if (post) return projects.detail(projects.share(id, (await body()).in_context === true));
    }
    if (root === 'studies' && id) {
      if (get && !action) return { study: studies.get(id) };
      if (get && action === 'report') return studies.report(id);
      if (method === 'DELETE' && !action) return studies.remove(id), { ok: true };
      if (!post) return null;
      if (!action) return { study: studies.save('', { ...(await body()), id }) };
      if (action === 'start') return { study: studies.start(id) };
      if (action === 'stop') return studies.stop(id), { study: studies.get(id) };
      if (action === 'duplicate') return { study: studies.duplicate(id) };
      if (action === 'rate') return { study: studies.rate(id, await body()) };
    }
    return null;
  };
}
