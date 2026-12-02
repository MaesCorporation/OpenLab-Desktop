import React, { useRef, useState } from 'react';
import { ProjectKnowledgeSearch } from './ProjectKnowledgeSearch';
import { FolderKanban, Plus, Trash2, Upload, FileText, MessageSquare } from 'lucide-react';
import type { AIModel, Project } from '../types';
import { api } from '../services/api';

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
        notes.push(`${file.name} : ${d.chunksCount} passages indexés${d.pages ? `, ${d.pages} page(s)` : ''}${d.fallback ? ' (Ollama indisponible : embeddings locaux utilisés)' : ''}`);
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
            <h1 className="font-editorial text-3xl text-[#ececec]">Projets & RAG Local</h1>
            <p className="text-sm text-[#a1a1aa] mt-1">
              Espaces de travail avec prompt système dédié (Preset) et base vectorielle locale embarquée.
            </p>
          </div>
          <button
            onClick={() => setEditing({ name: '', description: '', system_prompt: '', default_model: '' })}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D97757] hover:bg-[#c56647] text-white text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" /> Nouveau projet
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
          <div role="status" className={`p-3 rounded-xl text-xs whitespace-pre-line border ${uploadState.error ? 'border-amber-500/40 text-amber-300' : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'}`}>
            {uploadState.busy ? 'Extraction et indexation en cours…' : uploadState.message}
          </div>
        )}

        {editing && (
          <div className="p-5 rounded-2xl bg-[#262626] border border-[#333333] space-y-4">
            <h2 className="text-base font-semibold text-[#ececec]">
              {editing.id ? 'Modifier le projet' : 'Créer un projet'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#a1a1aa] mb-1">Nom du projet</label>
                <input
                  value={editing.name || ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm text-[#ececec]"
                  placeholder="Ex: Architecture Backend Rust"
                />
              </div>
              <div>
                <label className="block text-xs text-[#a1a1aa] mb-1">Modèle par défaut (Preset)</label>
                <select
                  value={editing.default_model || ''}
                  onChange={(e) => setEditing({ ...editing, default_model: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm text-[#ececec]"
                >
                  <option value="">Modèle global par défaut</option>
                  {models.map((m) => (
                    <option key={m.fullId} value={m.fullId}>
                      {m.name} ({m.providerName})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#a1a1aa] mb-1">Description</label>
              <input
                value={editing.description || ''}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm text-[#ececec]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#a1a1aa] mb-1">Prompt Système (Instructions du projet)</label>
              <textarea
                rows={4}
                value={editing.system_prompt || ''}
                onChange={(e) => setEditing({ ...editing, system_prompt: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm text-[#ececec]"
                placeholder="Instructions spécifiques injectées automatiquement..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl bg-[#191919] text-sm text-[#a1a1aa] hover:text-white"
              >
                Annuler
              </button>
              <button
                onClick={handleSave}
                className="px-4 py-2 rounded-xl bg-[#D97757] hover:bg-[#c56647] text-sm text-white font-medium"
              >
                Enregistrer
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => (
            <div key={p.id} className="p-5 rounded-2xl bg-[#262626] border border-[#333333] flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <FolderKanban className="w-5 h-5 text-[#D97757]" />
                    <h3 className="text-base font-semibold text-[#ececec]">{p.name}</h3>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setEditing(p)}
                      className="text-xs px-2 py-1 rounded bg-[#191919] text-[#a1a1aa] hover:text-white"
                    >
                      Éditer
                    </button>
                    <button
                      onClick={() => handleDelete(p.id)}
                      className="p-1.5 rounded hover:bg-[#333333] text-[#71717a] hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {p.description && <p className="text-xs text-[#a1a1aa] mt-2">{p.description}</p>}

                {/* RAG Documents */}
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#a1a1aa]">
                    <span>Documents indexés (RAG) : {p.documents.length}</span>
                    <button
                      onClick={() => {
                        setUploadTargetId(p.id);
                        fileRef.current?.click();
                      }}
                      className="flex items-center gap-1 text-[#D97757] hover:underline"
                    >
                      <Upload className="w-3 h-3" /> Ajouter (PDF, DOCX, TXT, MD, CSV…)
                    </button>
                  </div>
                  {p.documents.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#191919] text-xs"
                    >
                      <span className="flex items-center gap-1.5 truncate text-[#d4d4d8]">
                        <FileText className="w-3.5 h-3.5 text-[#a1a1aa]" />
                        {d.filename}
                        <span className="text-[10px] text-[#71717a]">({d.chunks_count} chunks)</span>
                      </span>
                      <button
                        onClick={async () => {
                          const res = await api.deleteProjectDoc(d.id);
                          onRefresh(res.projects);
                        }}
                        className="text-[#71717a] hover:text-red-400"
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
                className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-[#191919] hover:bg-[#303030] border border-[#333333] text-xs font-medium text-[#ececec]"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#D97757]" /> Ouvrir une discussion dans ce projet
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
