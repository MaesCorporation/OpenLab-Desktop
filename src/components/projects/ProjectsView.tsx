// Projects: the list, then one project on its own page.
import type { StudyPlace } from '../studies/StudiesView';
import React, { useEffect, useRef, useState } from 'react';
import { FolderKanban, Plus, Search, Upload } from 'lucide-react';
import type { Agent, AIModel, Artifact, Conversation, Project, ProjectPreview, ProjectStatus, ScheduledTask } from '../../types';
import { api, getCredentials } from '../../services/api';
import { tx } from '../../i18n';
import { fmtDate } from '../proactive/RunCard';
import { btn, EmptyState, field, panel, Screen } from '../ui';
import { ImportProject } from './ImportProject';
import { ProjectForm } from './ProjectForm';
import { ProjectPage } from './ProjectPage';
import { Failure, ProjectIcon, STATUS, STATUSES } from './shared';

export interface ProjectsViewProps {
  /** The project on the screen, or null for the list. */
  openId: string | null;
  onOpen: (id: string | null) => void;
  projects: Project[];
  models: AIModel[];
  agents: Agent[];
  conversations: Conversation[];
  artifacts: Artifact[];
  tasks: ScheduledTask[];
  version: number;
  onRefresh: (projects: Project[]) => void;
  /** `text`: already written in the composer. */
  onStartChat: (projectId: string, text?: string) => void;
  onOpenConversation: (id: string) => void;
  onOpenArtifact: (art: Artifact) => void;
  onOpenTasks: () => void;
  onOpenStudy: (place: StudyPlace) => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = (props) => {
  const { projects, models, openId, onOpen, onRefresh } = props;
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState<ProjectPreview | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | ProjectStatus>('all');
  const file = useRef<HTMLInputElement>(null);
  const desktop = getCredentials().kind === 'app';

  // "New project", from the sidebar or the command palette.
  useEffect(() => {
    const create = () => {
      onOpen(null);
      setPreview(null);
      setCreating(true);
    };
    window.addEventListener('openlab:new-project', create);
    return () => window.removeEventListener('openlab:new-project', create);
  }, [onOpen]);

  const open = projects.find((p) => p.id === openId);
  if (open) return <ProjectPage key={open.id} {...props} project={open} onBack={() => onOpen(null)} />;

  const done = (list: Project[], id: string) => {
    onRefresh(list);
    setCreating(false);
    setPreview(null);
    onOpen(id);
  };
  const q = query.trim().toLowerCase();
  const shown = projects.filter((p) => (status === 'all' || p.status === status) && (!q || `${p.name} ${p.description} ${p.goal}`.toLowerCase().includes(q)));
  const create = (
    <button onClick={() => setCreating(true)} className={btn.primary} data-testid="new-project">
      <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouveau projet', 'New project')}
    </button>
  );

  return (
    <Screen
      title={tx('Projets', 'Projects')}
      context={tx('Discussions, agents, documents, artéfacts et études réunis autour d’un même sujet.', 'Chats, agents, documents, artifacts and studies gathered around one subject.')}
      testId="projects"
      actions={
        !creating &&
        !preview && (
          <>
            {desktop && (
              <button onClick={() => file.current?.click()} disabled={reading} className={btn.secondary} data-testid="import-project">
                <Upload className="w-4 h-4" aria-hidden="true" /> {tx('Importer', 'Import')}
              </button>
            )}
            {create}
          </>
        )
      }
    >
      <input
        ref={file}
        type="file"
        accept=".json"
        className="hidden"
        data-testid="project-file"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setError('');
          setReading(true);
          try {
            setPreview(await api.previewProject(await f.text()));
          } catch (err: any) {
            setError(`${f.name} : ${err.message || err}`);
          } finally {
            setReading(false);
          }
        }}
      />
      <Failure message={error} />
      {preview ? (
        <ImportProject preview={preview} onCancel={() => setPreview(null)} onDone={done} />
      ) : creating ? (
        <section className={`${panel} p-4`} aria-labelledby="new-project">
          <h2 id="new-project" className="text-base font-semibold text-[var(--text-primary)] mb-3">
            {tx('Nouveau projet', 'New project')}
          </h2>
          <ProjectForm models={models} onCancel={() => setCreating(false)} onSaved={done} />
        </section>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-7 h-7" />}
          title={tx('Aucun projet pour le moment', 'No project yet')}
          action={
            <>
              {create}
              {desktop && (
                <button onClick={() => window.dispatchEvent(new Event('openlab:import-chats'))} className={btn.secondary}>
                  {tx('Venir de ChatGPT ou Claude', 'Move from ChatGPT or Claude')}
                </button>
              )}
            </>
          }
        >
          {tx('Un projet garde ensemble tout ce qui concerne un sujet. Vos discussions actuelles ne changent pas.', 'A project keeps together everything about one subject. Your current chats do not change.')}
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-48">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Nom ou objectif…', 'Name or goal…')} aria-label={tx('Rechercher un projet', 'Search a project')} className={`${field} !pl-8`} />
            </div>
            <select value={status} onChange={(e) => setStatus(e.target.value as 'all' | ProjectStatus)} aria-label={tx('État', 'State')} className={`${field} !w-auto`}>
              <option value="all">{tx('Tous les états', 'All states')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS[s]}
                </option>
              ))}
            </select>
          </div>
          {shown.length === 0 ? (
            <p className="px-2 text-[13px] text-[var(--text-secondary)]">{tx('Aucun projet ne correspond.', 'No project matches.')}</p>
          ) : (
            <ul>
              {shown.map((p) => (
                <li key={p.id} className="border-b border-[var(--border-subtle)] last:border-0">
                  <button onClick={() => onOpen(p.id)} data-testid="project-line" className="w-full flex items-center gap-3 px-2 py-3 text-left rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]">
                    <ProjectIcon color={p.color} className="w-5 h-5" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-[var(--text-primary)] truncate">{p.name}</span>
                      {(p.goal || p.description) && <span className="block text-xs text-[var(--text-secondary)] truncate">{p.goal || p.description}</span>}
                    </span>
                    <span className="shrink-0 text-right text-xs text-[var(--text-secondary)]">
                      {p.status !== 'active' && <span className="block">{STATUS[p.status]}</span>}
                      <span className="block">{fmtDate(p.activity_at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Screen>
  );
};
