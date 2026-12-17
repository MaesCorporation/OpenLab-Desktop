// Projects: the list on one side, everything about the chosen one on the other.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileText, FolderKanban, MessageSquare, Plus, Search, Trash2, Upload } from 'lucide-react';
import type { Agent, AIModel, Conversation, Project, ScheduledTask } from '../types';
import { toBase64 } from '../lib/attachments';
import { api } from '../services/api';
import { tx } from '../i18n';
import { AgentAvatar } from './agents/shared';
import { Sure } from './dialog';
import { ProjectKnowledgeSearch } from './ProjectKnowledgeSearch';
import { fmtDate } from './proactive/RunCard';
import { btn, EmptyState, field, panel, ScreenHeader, Tabs } from './ui';

interface ProjectsViewProps {
  projects: Project[];
  models: AIModel[];
  agents: Agent[];
  conversations: Conversation[];
  tasks: ScheduledTask[];
  onRefresh: (projects: Project[]) => void;
  onStartProjectChat: (projectId: string) => void;
  onOpenConversation: (id: string) => void;
  onOpenTasks: () => void;
}

type Part = 'instructions' | 'documents' | 'agents' | 'activity';
const ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.xml,.html,.htm,.js,.ts,.tsx,.jsx,.py,.java,.go,.rs,.c,.cpp,.cs,.php,.rb,.sh,.sql,.log';
const blank = (): Partial<Project> => ({ name: '', description: '', system_prompt: '', default_model: '' });

export const ProjectsView: React.FC<ProjectsViewProps> = ({ projects, models, agents, conversations, tasks, onRefresh, onStartProjectChat, onOpenConversation, onOpenTasks }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const open = projects.find((p) => p.id === openId) || null;

  // "New project" in the command palette.
  useEffect(() => {
    const create = () => setCreating(true);
    window.addEventListener('openlab:new-project', create);
    return () => window.removeEventListener('openlab:new-project', create);
  }, []);

  const q = query.trim().toLowerCase();
  const shown = projects.filter((p) => !q || `${p.name} ${p.description}`.toLowerCase().includes(q));
  const detail = creating || open;

  return (
    <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-6" data-testid="projects">
      <div className="max-w-5xl mx-auto space-y-5">
        <ScreenHeader
          title={tx('Projets', 'Projects')}
          context={tx('Des consignes et des documents réunis pour un même travail. Tout est indexé sur cet ordinateur.', 'Instructions and documents gathered for one piece of work. Everything is indexed on this computer.')}
          actions={
            <button onClick={() => setCreating(true)} className={btn.primary}>
              <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouveau projet', 'New project')}
            </button>
          }
        />
        {projects.length === 0 && !creating ? (
          <EmptyState
            icon={<FolderKanban className="w-7 h-7" />}
            title={tx('Aucun projet pour le moment', 'No project yet')}
            action={
              <button onClick={() => setCreating(true)} className={btn.primary}>
                {tx('Créer le premier', 'Create the first one')}
              </button>
            }
          >
            {tx('Un projet donne les mêmes consignes et les mêmes documents à toutes ses discussions.', 'A project gives the same instructions and documents to all of its chats.')}
          </EmptyState>
        ) : (
          <div className="flex gap-6">
            <div className={`${detail ? 'hidden lg:block' : ''} w-full lg:w-64 shrink-0 space-y-2`}>
              {projects.length > 6 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Filtrer…', 'Filter…')} aria-label={tx('Filtrer les projets', 'Filter projects')} className={`${field} !pl-8`} />
                </div>
              )}
              <ul className="space-y-0.5">
                {shown.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => {
                        setCreating(false);
                        setOpenId(p.id);
                      }}
                      aria-current={!creating && openId === p.id ? 'true' : undefined}
                      data-testid="project-line"
                      className={`w-full text-left px-3 py-2 rounded-[var(--radius-control)] ${!creating && openId === p.id ? 'bg-[var(--bg-surface)]' : 'hover:bg-[var(--bg-surface)]'}`}
                    >
                      <span className="block text-sm font-medium text-[var(--text-primary)] truncate">{p.name}</span>
                      <span className="block text-xs text-[var(--text-secondary)] truncate">{p.description || (p.documents.length ? tx(`${p.documents.length} document(s)`, `${p.documents.length} document(s)`) : tx('Aucun document', 'No document'))}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {shown.length === 0 && <p className="px-3 text-[13px] text-[var(--text-secondary)]">{tx('Aucun projet ne correspond.', 'No project matches.')}</p>}
            </div>
            <div className={`${detail ? '' : 'hidden lg:block'} flex-1 min-w-0`}>
              {detail && (
                <button
                  onClick={() => {
                    setCreating(false);
                    setOpenId(null);
                  }}
                  className={`${btn.ghost} lg:hidden mb-2`}
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Tous les projets', 'All projects')}
                </button>
              )}
              {creating ? (
                <section className={`${panel} p-4`} aria-labelledby="new-project">
                  <h2 id="new-project" className="text-base font-semibold text-[var(--text-primary)] mb-3">
                    {tx('Nouveau projet', 'New project')}
                  </h2>
                  <ProjectForm
                    project={blank()}
                    models={models}
                    onCancel={() => setCreating(false)}
                    onSaved={(list, id) => {
                      onRefresh(list);
                      setCreating(false);
                      setOpenId(id);
                    }}
                  />
                </section>
              ) : open ? (
                <ProjectDetail
                  key={open.id}
                  project={open}
                  models={models}
                  agents={agents.filter((a) => a.status !== 'archived' && a.project_ids?.includes(open.id))}
                  conversations={conversations.filter((c) => c.project_id === open.id)}
                  tasks={tasks.filter((t) => t.project_id === open.id)}
                  onRefresh={onRefresh}
                  onChat={() => onStartProjectChat(open.id)}
                  onOpenConversation={onOpenConversation}
                  onOpenTasks={onOpenTasks}
                />
              ) : (
                <p className="py-12 text-center text-[13px] text-[var(--text-secondary)]">{tx('Choisissez un projet dans la liste.', 'Choose a project in the list.')}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const ProjectForm: React.FC<{ project: Partial<Project>; models: AIModel[]; onSaved: (list: Project[], id: string) => void; onCancel?: () => void }> = ({ project, models, onSaved, onCancel }) => {
  const [draft, setDraft] = useState(project);
  const [state, setState] = useState<'' | 'busy' | 'saved'>('');
  const [error, setError] = useState('');
  const set = (patch: Partial<Project>) => {
    setDraft({ ...draft, ...patch });
    setState('');
  };
  const changed = (['name', 'description', 'system_prompt', 'default_model'] as const).some((k) => (draft[k] || '') !== (project[k] || ''));
  const label = 'block text-[13px] font-medium text-[var(--text-primary)] space-y-1';
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft.name?.trim()) return setError(tx('Donnez un nom au projet.', 'Give the project a name.'));
        setState('busy');
        setError('');
        try {
          const res = await api.saveProject(draft);
          setState('saved');
          onSaved(res.projects, res.project.id);
        } catch (err: any) {
          setState('');
          setError(err.message || String(err));
        }
      }}
    >
      <label className={label}>
        {tx('Nom', 'Name')}
        <input value={draft.name || ''} onChange={(e) => set({ name: e.target.value })} className={`${field} font-normal`} />
      </label>
      <label className={label}>
        Description
        <input value={draft.description || ''} onChange={(e) => set({ description: e.target.value })} className={`${field} font-normal`} />
      </label>
      <label className={label}>
        {tx('Consignes', 'Instructions')}
        <span className="block font-normal text-[var(--text-secondary)]">{tx('Données au modèle dans toutes les discussions de ce projet.', 'Given to the model in every chat of this project.')}</span>
        <textarea rows={6} value={draft.system_prompt || ''} onChange={(e) => set({ system_prompt: e.target.value })} className={`${field} font-normal`} />
      </label>
      <label className={label}>
        {tx('Modèle', 'Model')}
        <select value={draft.default_model || ''} onChange={(e) => set({ default_model: e.target.value })} className={`${field} font-normal`}>
          <option value="">{tx('Celui par défaut', 'The default one')}</option>
          {models.map((m) => (
            <option key={m.fullId} value={m.fullId}>
              {m.name} · {m.providerName}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        {state === 'saved' && !changed && (
          <span role="status" className="text-[13px] text-[var(--text-secondary)]">
            {tx('Enregistré', 'Saved')}
          </span>
        )}
        {onCancel && (
          <button type="button" onClick={onCancel} className={btn.secondary}>
            {tx('Annuler', 'Cancel')}
          </button>
        )}
        <button type="submit" disabled={state === 'busy' || !changed} className={btn.primary}>
          {tx('Enregistrer', 'Save')}
        </button>
      </div>
    </form>
  );
};

const ProjectDetail: React.FC<{
  project: Project;
  models: AIModel[];
  agents: Agent[];
  conversations: Conversation[];
  tasks: ScheduledTask[];
  onRefresh: (projects: Project[]) => void;
  onChat: () => void;
  onOpenConversation: (id: string) => void;
  onOpenTasks: () => void;
}> = ({ project: p, models, agents, conversations, tasks, onRefresh, onChat, onOpenConversation, onOpenTasks }) => {
  const [part, setPart] = useState<Part>('instructions');
  return (
    <article className="space-y-4" data-testid="project-detail">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 basis-48 min-w-0 text-base font-semibold text-[var(--text-primary)] truncate">{p.name}</h2>
        <button onClick={onChat} className={btn.primary}>
          <MessageSquare className="w-4 h-4" aria-hidden="true" /> {tx('Nouvelle discussion', 'New chat')}
        </button>
        <Sure
          label={tx('Supprimer', 'Delete')}
          ariaLabel={`${tx('Supprimer', 'Delete')} ${p.name}`}
          iconOnly
          icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
          confirm={tx('Supprimer le projet', 'Delete the project')}
          consequence={tx(
            'Ses consignes et ses documents indexés sont effacés d’OpenLab, sans retour possible. Vos discussions et vos fichiers d’origine restent.',
            'Its instructions and indexed documents are erased from OpenLab, for good. Your chats and your original files stay.'
          )}
          onConfirm={async () => onRefresh((await api.deleteProject(p.id)).projects)}
        />
      </header>
      <Tabs<Part>
        label={p.name}
        value={part}
        onChange={setPart}
        tabs={[
          { id: 'instructions', label: tx('Consignes', 'Instructions') },
          { id: 'documents', label: 'Documents', count: p.documents.length },
          { id: 'agents', label: 'Agents', count: agents.length },
          { id: 'activity', label: tx('Activité', 'Activity'), count: conversations.length + tasks.length },
        ]}
      />
      {part === 'instructions' && <ProjectForm key={p.updated_at} project={p} models={models} onSaved={(list) => onRefresh(list)} />}
      {part === 'documents' && <Documents project={p} onRefresh={onRefresh} />}
      {part === 'agents' &&
        (agents.length === 0 ? (
          <EmptyState title={tx('Aucun agent ne travaille dans ce projet', 'No agent works in this project')}>
            {tx('Dans la page d’un agent, onglet Réglages, cochez ce projet pour qu’il lise ses documents.', 'In the page of an agent, Settings tab, tick this project so that it can read its documents.')}
          </EmptyState>
        ) : (
          <ul>
            {agents.map((a) => (
              <li key={a.id} className="border-b border-[var(--border-subtle)] last:border-0">
                <button onClick={() => onOpenConversation(a.conversation_id)} className="w-full flex items-center gap-3 px-2 py-2.5 text-left rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]">
                  <AgentAvatar agent={a} size={28} />
                  <span className="min-w-0">
                    <span className="block text-sm text-[var(--text-primary)]">{a.name}</span>
                    <span className="block text-xs text-[var(--text-secondary)] truncate">{a.mission}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
      {part === 'activity' &&
        (conversations.length + tasks.length === 0 ? (
          <EmptyState
            title={tx('Rien pour le moment', 'Nothing yet')}
            action={
              <button onClick={onChat} className={btn.secondary}>
                {tx('Commencer une discussion', 'Start a chat')}
              </button>
            }
          >
            {tx('Les discussions et les tâches de ce projet apparaissent ici.', 'The chats and tasks of this project show up here.')}
          </EmptyState>
        ) : (
          <ul>
            {conversations.map((c) => (
              <li key={c.id} className="border-b border-[var(--border-subtle)] last:border-0">
                <button onClick={() => onOpenConversation(c.id)} className="w-full flex items-baseline justify-between gap-3 px-2 py-2.5 text-left rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]">
                  <span className="text-sm text-[var(--text-primary)] truncate">{c.title}</span>
                  <span className="shrink-0 text-xs text-[var(--text-secondary)]">{fmtDate(c.updated_at)}</span>
                </button>
              </li>
            ))}
            {tasks.map((t) => (
              <li key={t.id} className="border-b border-[var(--border-subtle)] last:border-0">
                <button onClick={onOpenTasks} className="w-full flex items-baseline justify-between gap-3 px-2 py-2.5 text-left rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]">
                  <span className="text-sm text-[var(--text-primary)] truncate">
                    {tx('Tâche', 'Task')} · {t.name}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--text-secondary)]">{t.enabled ? `${tx('prochaine :', 'next:')} ${fmtDate(t.next_run_at)}` : tx('en pause', 'paused')}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </article>
  );
};

const Documents: React.FC<{ project: Project; onRefresh: (projects: Project[]) => void }> = ({ project: p, onRefresh }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy: boolean; message: string; error: boolean }>({ busy: false, message: '', error: false });

  /** PDF/DOCX travel as base64 (text extracted by the backend); text files as text. */
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setState({ busy: true, message: '', error: false });
    const notes: string[] = [];
    let error = false;
    for (const file of files) {
      try {
        const payload = /\.(pdf|docx)$/i.test(file.name)
          ? { filename: file.name, mimeType: file.type, dataBase64: await toBase64(file) }
          : { filename: file.name, mimeType: file.type || 'text/plain', content: await file.text() };
        const res: any = await api.uploadProjectDoc(p.id, payload);
        onRefresh(res.projects);
        const d = res.document;
        notes.push(
          tx(
            `${file.name} : ${d.chunksCount} passages indexés${d.pages ? `, ${d.pages} page(s)` : ''}${d.fallback ? ' (Ollama indisponible : recherche locale simplifiée)' : ''}`,
            `${file.name}: ${d.chunksCount} passages indexed${d.pages ? `, ${d.pages} page(s)` : ''}${d.fallback ? ' (Ollama unavailable: simpler local search)' : ''}`
          )
        );
      } catch (err: any) {
        error = true;
        notes.push(`${file.name}${tx(' :', ':')} ${err.message || err}`);
      }
    }
    setState({ busy: false, message: notes.join('\n'), error });
  };

  return (
    <div className="space-y-3">
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          await upload(files);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[var(--text-secondary)]">{tx('PDF, Word, texte, tableaux CSV ou code.', 'PDF, Word, text, CSV tables or code.')}</p>
        <button onClick={() => fileRef.current?.click()} disabled={state.busy} className={btn.secondary}>
          <Upload className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter des documents', 'Add documents')}
        </button>
      </div>
      {(state.busy || state.message) && (
        <p role="status" className={`${panel} p-3 text-[13px] whitespace-pre-line ${state.error ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}>
          {state.busy ? tx('Lecture et indexation en cours…', 'Reading and indexing…') : state.message}
        </p>
      )}
      {p.documents.length === 0 ? (
        <EmptyState icon={<FileText className="w-7 h-7" />} title={tx('Aucun document', 'No document')}>
          {tx('Ajoutez des fichiers : vos discussions y trouveront leurs réponses, avec la source.', 'Add files: your chats will find their answers there, with the source.')}
        </EmptyState>
      ) : (
        <>
          <ProjectKnowledgeSearch projectId={p.id} />
          <ul>
            {p.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-b border-[var(--border-subtle)] last:border-0">
                <FileText className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                <span className="flex-1 min-w-0 text-sm text-[var(--text-primary)] truncate">{d.filename}</span>
                <span className="text-xs text-[var(--text-secondary)]">{tx(`${d.chunks_count} passages`, `${d.chunks_count} passages`)}</span>
                <Sure
                  label={tx('Retirer', 'Remove')}
                  ariaLabel={`${tx('Retirer', 'Remove')} ${d.filename}`}
                  iconOnly
                  icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                  confirm={tx('Retirer', 'Remove')}
                  consequence={tx('Le projet ne connaîtra plus ce document. Votre fichier d’origine reste où il est.', 'The project will not know this document any more. Your original file stays where it is.')}
                  onConfirm={async () => onRefresh((await api.deleteProjectDoc(d.id)).projects)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};
