import React, { useRef, useState } from 'react';
import { ProjectKnowledgeSearch } from './ProjectKnowledgeSearch';
import { FolderKanban, Plus, Trash2, Upload, FileText, MessageSquare } from 'lucide-react';
import type { AIModel, Project } from '../types';
import { api } from '../services/api';

import { tx } from '../i18n';
interface ProjectsViewProps {
  projects: Project[];
  models: AIModel[];
  onRefresh: (projects: Project[]) => void;
  onStartProjectChat: (projectId: string) => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  models,
  onRefresh,
  onStartProjectChat,
}) => {
  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadTargetId, setUploadTargetId] = useState<string | null>(null);

  const handleSave = async () => {
    if (!editing?.name?.trim()) return;
    const res = await api.saveProject(editing);
    onRefresh(res.projects);
    setEditing(null);
  };

  const handleDelete = async (id: string) => {
    const res = await api.deleteProject(id);
    onRefresh(res.projects);
  };

  const [uploadState, setUploadState] = useState<{ busy: boolean; message: string; error: boolean }>({ busy: false, message: '', error: false });

  /** PDF/DOCX travel as base64 (text extracted by the backend); text files as text. */
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !uploadTargetId) return;
    setUploadState({ busy: true, message: '', error: false });
    const notes: string[] = [];
    let error = false;
    for (const file of files) {
      try {
        const binary = /\.(pdf|docx)$/i.test(file.name);
        let payload: Record<string, string>;
        if (binary) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          payload = { filename: file.name, mimeType: file.type, dataBase64: btoa(bin) };
        } else {
          payload = { filename: file.name, mimeType: file.type || 'text/plain', content: await file.text() };
        }
        const res: any = await api.uploadProjectDoc(uploadTargetId, payload);
        onRefresh(res.projects);
        const d = res.document;
        notes.push(
          tx(
            `${file.name} : ${d.chunksCount} passages indexés${d.pages ? `, ${d.pages} page(s)` : ''}${d.fallback ? ' (Ollama indisponible : embeddings locaux utilisés)' : ''}`,
            `${file.name}: ${d.chunksCount} passages indexed${d.pages ? `, ${d.pages} page(s)` : ''}${d.fallback ? ' (Ollama unavailable: built-in embeddings used)' : ''}`
          )
        );
      } catch (err: any) {
        error = true;
        notes.push(`${file.name} : ${err.message || err}`);
      }
    }
    setUploadState({ busy: false, message: notes.join('\n'), error });
    e.target.value = '';
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-editorial text-3xl text-[var(--text-primary)]">{tx('Projets & RAG Local', 'Projects & local RAG')}</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {tx('Espaces de travail avec prompt système dédié (Preset) et base vectorielle locale embarquée.', 'Workspaces with their own system prompt (preset) and a built-in local vector store.')}
            </p>
          </div>
          <button
            onClick={() => setEditing({ name: '', description: '', system_prompt: '', default_model: '' })}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" /> {tx('Nouveau projet', 'New project')}
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.xml,.html,.htm,.js,.ts,.tsx,.jsx,.py,.java,.go,.rs,.c,.cpp,.cs,.php,.rb,.sh,.sql,.log"
          className="hidden"
          onChange={handleFileUpload}
        />
        {(uploadState.busy || uploadState.message) && (
          <div role="status" className={`p-3 rounded-xl text-xs whitespace-pre-line border ${uploadState.error ? 'border-amber-500/40 text-[var(--warning)]' : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'}`}>
            {uploadState.busy ? tx('Extraction et indexation en cours…', 'Extracting and indexing…') : uploadState.message}
          </div>
        )}

        {editing && (
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {editing.id ? tx('Modifier le projet', 'Edit the project') : tx('Créer un projet', 'Create a project')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">{tx('Nom du projet', 'Project name')}</label>
                <input
                  value={editing.name || ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                  placeholder={tx('Ex. : Architecture Backend Rust', 'E.g. Rust backend architecture')}
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">{tx('Modèle par défaut (Preset)', 'Default model (preset)')}</label>
                <select
                  value={editing.default_model || ''}
                  onChange={(e) => setEditing({ ...editing, default_model: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                >
                  <option value="">{tx('Modèle global par défaut', 'Global default model')}</option>
                  {models.map((m) => (
                    <option key={m.fullId} value={m.fullId}>
                      {m.name} ({m.providerName})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Description</label>
              <input
                value={editing.description || ''}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">{tx('Prompt Système (Instructions du projet)', 'System prompt (project instructions)')}</label>
              <textarea
                rows={4}
                value={editing.system_prompt || ''}
                onChange={(e) => setEditing({ ...editing, system_prompt: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                placeholder={tx('Instructions spécifiques injectées automatiquement…', 'Specific instructions added automatically…')}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl bg-[var(--bg-main)] text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {tx('Annuler', 'Cancel')}
              </button>
              <button
                onClick={handleSave}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-sm text-[var(--accent-fg)] font-medium"
              >
                {tx('Enregistrer', 'Save')}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => (
            <div key={p.id} className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <FolderKanban className="w-5 h-5 text-[var(--accent)]" />
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">{p.name}</h3>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setEditing(p)}
                      className="text-xs px-2 py-1 rounded bg-[var(--bg-main)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {tx('Éditer', 'Edit')}
                    </button>
                    <button
                      onClick={() => handleDelete(p.id)}
                      aria-label={`${tx('Supprimer', 'Delete')} ${p.name}`}
                      className="p-1.5 rounded hover:bg-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {p.description && <p className="text-xs text-[var(--text-secondary)] mt-2">{p.description}</p>}

                {/* RAG Documents */}
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>
                      {tx('Documents indexés (RAG) :', 'Indexed documents (RAG):')} {p.documents.length}
                    </span>
                    <button
                      onClick={() => {
                        setUploadTargetId(p.id);
                        fileRef.current?.click();
                      }}
                      className="flex items-center gap-1 text-[var(--accent)] hover:underline"
                    >
                      <Upload className="w-3 h-3" /> {tx('Ajouter (PDF, DOCX, TXT, MD, CSV…)', 'Add (PDF, DOCX, TXT, MD, CSV…)')}
                    </button>
                  </div>
                  {p.documents.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] text-xs"
                    >
                      <span className="flex items-center gap-1.5 truncate text-[var(--text-secondary)]">
                        <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        {d.filename}
                        <span className="text-[10px] text-[var(--text-muted)]">({d.chunks_count} chunks)</span>
                      </span>
                      <button
                        onClick={async () => {
                          const res = await api.deleteProjectDoc(d.id);
                          onRefresh(res.projects);
                        }}
                        className="text-[var(--text-muted)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {p.documents.length > 0 && <ProjectKnowledgeSearch projectId={p.id} />}
                </div>
              </div>

              <button
                onClick={() => onStartProjectChat(p.id)}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-[var(--bg-main)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--accent)]" /> {tx('Ouvrir une discussion dans ce projet', 'Start a chat in this project')}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
