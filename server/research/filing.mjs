// Where the results of a study are kept: its report, the files it handed over, its prototypes and whatever is made from it
// later. They all follow the study into its project.
import { tr } from '../i18n.mjs';
import { fail, text } from './common.mjs';

/** What a result says of the study it comes from: `owner` of a file, `message_id` of an artifact. */
export const markOf = (id) => `study:${id}`;
export const studyOf = (mark) => (String(mark || '').startsWith('study:') ? mark.slice(6) : '');

/** The one answer to « in which project does a result of this study go? ». '' when it has none, or when it was deleted. */
export const projectOfStudy = (sql, id) =>
  sql.prepare('SELECT p.id FROM research r JOIN projects p ON p.id = r.project_id WHERE r.id = ?').get(String(id || ''))?.id || '';

/** The files of the study kept in its project go to the next one, with the document the models read there. */
function moveKept(sql, id, from, to) {
  const kept = sql.prepare("SELECT * FROM kept_files WHERE origin = 'study' AND origin_id = ? AND project_id = ?").all(id, from);
  const mine = new Set(kept.map((k) => k.id));
  const fileOf = sql.prepare('SELECT id FROM kept_files WHERE project_id = ? AND name = ? AND created_at <= ? ORDER BY created_at DESC LIMIT 1');
  // A document of the same name that was there before the file is the user's: it stays.
  const documents = [...new Set(kept.map((k) => k.name))]
    .flatMap((name) => sql.prepare('SELECT id, filename, created_at FROM project_documents WHERE project_id = ? AND filename = ?').all(from, name))
    .map((d) => ({ id: d.id, file: fileOf.get(from, d.filename, d.created_at)?.id }))
    .filter((d) => mine.has(d.file));
  const next = sql.prepare('SELECT 1 FROM kept_files WHERE previous_id = ?');
  const same = sql.prepare('SELECT 1 FROM kept_files WHERE origin_id = ? AND project_id = ? AND name = ? AND sha256 = ?');
  // Already kept in the next project, exactly the same: one is enough.
  const twins = new Set(kept.filter((k) => to && !k.previous_id && !next.get(k.id) && same.get(id, to, k.name, k.sha256)).map((k) => k.id));
  for (const d of documents) {
    if (!to || twins.has(d.file)) sql.prepare('DELETE FROM project_documents WHERE id = ?').run(d.id);
    else
      for (const [table, key] of [
        ['project_documents', 'id'],
        ['project_chunks', 'document_id'],
      ])
        sql.prepare(`UPDATE ${table} SET project_id = ? WHERE ${key} = ?`).run(to, d.id);
  }
  for (const k of kept)
    if (twins.has(k.id)) sql.prepare('DELETE FROM kept_files WHERE id = ?').run(k.id);
    else sql.prepare('UPDATE kept_files SET project_id = ? WHERE id = ?').run(to, k.id);
}

export const filing = {
  /**
   * All its results go with it, or nothing moves. The files that were not kept have no project of their own: theirs is the
   * one of the study. Like the artifacts of a chat, a result the user put in another project stays there.
   */
  setProject(id, projectId) {
    const s = this._row(id);
    const to = String(projectId || '');
    if (to && !this.store.hasProject(to)) throw fail(tr('Projet introuvable.', 'Project not found.'), 404);
    const from = s.project_id || '';
    if (from === to) return;
    this.store.tx(() => {
      // Its first project gives it its documents, as at the launch. After that, the choice of the user is kept.
      this._set(id, { project_id: to, use_json: JSON.stringify({ ...s.use, project: Boolean(to) && (!from || s.use.project) }) });
      this.sql
        .prepare("UPDATE artifacts SET project_id = ? WHERE (id = ? OR message_id = ?) AND COALESCE(project_id, '') IN ('', ?)")
        .run(to || null, s.artifact_id, markOf(id), from);
      if (from) moveKept(this.sql, id, from, to);
      // The results made from it follow it, except one the user put elsewhere.
      for (const r of this.sql.prepare("SELECT id FROM research WHERE from_id = ? AND COALESCE(project_id, '') = ?").all(id, from)) this.setProject(r.id, to);
      this.store.logProject(from, 'team_study_removed', s.title, id);
      this.store.logProject(to, 'team_study_added', s.title, id);
    });
    this.onProject?.(to);
  },

  /** The project the user asked for at the launch. The study is already there: without its project, it goes on all the same. */
  openProject(id, name) {
    const named = text(name, 160);
    if (!named) return;
    try {
      this.store.tx(() => this.setProject(id, this.store.saveProject({ name: named }).id));
    } catch (err) {
      console.warn('[Étude]', err.message);
      this._event(id, 'error', {
        author: 'orchestrator',
        body: tr(
          `Le projet « ${named} » n’a pas pu être créé. L’étude continue sans projet : vous pourrez en choisir un en haut de cette page, tout y sera rangé.`,
          `The project “${named}” could not be created. The study goes on without a project: you can choose one at the top of this page, everything will go there.`
        ),
      });
    }
  },

  /** What it gave. `lost`: the files that nobody kept, which go away with the study. */
  results(id) {
    const s = this._row(id);
    const kept = this.sql.prepare("SELECT * FROM kept_files WHERE origin = 'study' AND origin_id = ? ORDER BY created_at").all(id);
    const made = this.made?.last(markOf(id)) || [];
    const written = this.sql.prepare('SELECT name FROM research_files WHERE study_id = ?').all(id);
    const names = new Set([...made, ...kept].map((f) => f.name));
    const copies = new Set(kept.map((k) => k.sha256));
    return {
      artifacts: this.sql.prepare('SELECT id, title, type FROM artifacts WHERE id = ? OR message_id = ? ORDER BY created_at').all(s.artifact_id, markOf(id)),
      kept: [...new Set(kept.map((k) => k.name))],
      lost: [...made.filter((f) => !copies.has(f.sha256)), ...written.filter((f) => !names.has(f.name))].map((f) => f.name),
    };
  },

  /** Before the study is deleted: what is kept no longer needs it to know its project and where it comes from. */
  _leave(s) {
    const project = projectOfStudy(this.sql, s.id);
    this.sql
      .prepare('UPDATE artifacts SET message_id = ?, origin_title = ? WHERE id = ? OR message_id = ?')
      .run(markOf(s.id), s.title, s.artifact_id, markOf(s.id));
    this.sql.prepare("UPDATE kept_files SET project_id = ? WHERE origin = 'study' AND origin_id = ? AND project_id = ''").run(project, s.id);
    this.store.logProject(project, 'team_study_deleted', s.title, s.id);
  },
};
