import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, LayoutGrid, Layers, List, Search, Trash2 } from 'lucide-react';
import { Viewer } from './AttachmentViewer';
import { FilePreview } from './FilePreview';
import type { Agent, AgentRun, Artifact, Conversation, KeptFile, Project } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { ArtifactFrame } from './ArtifactFrame';
import { saveBlob, sizeOf } from '../lib/sandbox';
import { Sure } from './dialog';
import { btn, EmptyState, field, Screen } from './ui';

interface ArtifactsViewProps {
  artifacts: Artifact[];
  conversations: Conversation[];
  onOpenArtifact: (art: Artifact) => void;
  onOpenConversation: (id: string) => void;
  onDelete: (art: Artifact) => Promise<void>;
  agents?: Agent[];
  projects?: Project[];
}

const TYPES = { all: '', html: 'HTML', react: 'React', svg: 'SVG', mermaid: 'Mermaid', files: '', tasks: '' } as const;
const typeLabel = (id: string) => (id === 'tasks' ? tx('Résultats de tâches', 'Task results') : id === 'files' ? tx('Fichiers', 'Files') : TYPES[id as keyof typeof TYPES] || tx('Tous les types', 'All types'));
const LAYOUT_KEY = 'openlab_artifacts_layout';
/** Previews run code: a page of them at a time keeps the screen fluid. */
const PAGE = 24;

/** A live, sandboxed picture of the last version, at half size. */
export const ArtifactThumb: React.FC<{ artifact: Artifact; className?: string }> = ({ artifact: a, className = 'h-36' }) => (
  <div className={`relative overflow-hidden bg-white ${className}`} aria-hidden="true">
    <div className="absolute top-0 left-0 origin-top-left" style={{ width: '200%', height: '200%', transform: 'scale(0.5)' }}>
      <ArtifactFrame kind={a.type} code={a.versions?.at(-1)?.content || ''} title={a.title} inert className="w-full h-full" />
    </div>
  </div>
);

export const ArtifactsView: React.FC<ArtifactsViewProps> = ({ artifacts, conversations, onOpenArtifact, onOpenConversation, onDelete, agents = [], projects = [] }) => {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<keyof typeof TYPES>('all');
  const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'));
  const [count, setCount] = useState(PAGE);
  const [agentId, setAgentId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [runs, setRuns] = useState<AgentRun[]>([]);
  useEffect(() => {
    api
      .listRuns(200)
      .then((r) => setRuns(r.runs.filter((x) => x.status === 'succeeded' && x.output_text?.trim() && x.kind !== 'heartbeat')))
      .catch(() => setRuns([]));
  }, []);
  // Files kept from the boxes (server/storage/kept.mjs).
  const [files, setFiles] = useState<KeptFile[]>([]);
  const [showing, setShowing] = useState<KeptFile | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    const load = () =>
      api
        .keptFiles()
        .then((r) => setFiles(r.files))
        .catch(() => {});
    load();
    window.addEventListener('openlab:files', load);
    return () => window.removeEventListener('openlab:files', load);
  }, []);
  const conv = (id: string) => conversations.find((x) => x.id === id);
  const agentName = (id?: string | null) => (id ? agents.find((a) => a.id === id)?.name || '' : '');
  const projectName = (id?: string | null) => (id ? projects.find((p) => p.id === id)?.name || '' : '');
  /** Agent and project of an item, read from the chat it comes from. */
  const originOf = (conversationId: string, agent?: string) => {
    const c = conv(conversationId);
    return { agent: agent || c?.agent_id || '', project: c?.project_id || '' };
  };
  const fits = (o: { agent: string; project: string }) => (!agentId || o.agent === agentId) && (!projectId || o.project === projectId);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (type === 'tasks' || type === 'files') return [];
    return artifacts.filter((a) => (type === 'all' || a.type === type) && fits(originOf(a.conversation_id)) && (!q || a.title.toLowerCase().includes(q) || (a.versions?.at(-1)?.content || '').toLowerCase().includes(q)));
  }, [artifacts, query, type, agentId, projectId, conversations]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (type !== 'all' && type !== 'tasks') return [];
    return runs.filter((r) => fits(originOf(r.conversation_id, r.agent_id)) && (!q || r.title.toLowerCase().includes(q) || r.output_text.toLowerCase().includes(q)));
  }, [runs, query, type, agentId, projectId, conversations]);
  const keptShown =
    type !== 'all' && type !== 'files'
      ? []
      : files.filter(
          (f) =>
            fits({ agent: originOf(f.origin === 'chat' ? f.origin_id : '').agent, project: f.project_id }) &&
            f.name.toLowerCase().includes(query.trim().toLowerCase())
        );
  const usedAgents = [...new Set([...artifacts.map((a) => originOf(a.conversation_id).agent), ...runs.map((r) => originOf(r.conversation_id, r.agent_id).agent)].filter(Boolean))];
  const usedProjects = [...new Set([...artifacts.map((a) => originOf(a.conversation_id).project), ...files.map((f) => f.project_id)].filter(Boolean))];
  const shown = found.slice(0, count);

  const choose = (l: 'grid' | 'list') => {
    setLayout(l);
    localStorage.setItem(LAYOUT_KEY, l);
  };
  const date = (a: Artifact) => new Date(a.updated_at).toLocaleDateString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', year: 'numeric' });
  const about = (a: Artifact) => {
    const o = originOf(a.conversation_id);
    return [TYPES[a.type], `v${a.current_version}`, date(a), agentName(o.agent), projectName(o.project) && tx(`projet ${projectName(o.project)}`, `project ${projectName(o.project)}`)].filter(Boolean).join(' · ');
  };
  const source = (a: Artifact) => {
    const c = conversations.find((x) => x.id === a.conversation_id);
    if (!a.conversation_id)
      return (
        <span data-testid="artifact-orphan" className="block min-h-6 truncate text-xs text-[var(--text-secondary)]" title={a.origin_title}>
          {a.origin_title ? tx(`Discussion supprimée : « ${a.origin_title} »`, `Deleted chat: “${a.origin_title}”`) : tx('Créé hors discussion', 'Made outside a chat')}
        </span>
      );
    return (
      c && (
        <button onClick={() => onOpenConversation(c.id)} title={tx('Ouvrir la conversation d’origine', 'Open the chat it comes from')} className="max-w-full min-h-6 truncate text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline">
          {tx('De', 'From')} « {c.title} »
        </button>
      )
    );
  };

  const remove = (a: Artifact) => (
    <Sure
      label={tx('Supprimer', 'Delete')}
      ariaLabel={`${tx('Supprimer', 'Delete')} ${a.title}`}
      iconOnly
      icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
      consequence={tx(`« ${a.title} » et toutes ses versions seront effacés, sans retour possible.`, `“${a.title}” and all its versions will be erased, for good.`)}
      onConfirm={() => onDelete(a)}
    />
  );

  return (
    <Screen
      title={tx('Bibliothèque', 'Library')}
      context={tx('Tout ce que vous et vos agents avez créé : pages, composants, images, diagrammes et résultats de tâches. On crée depuis une conversation, on retrouve ici.', 'Everything you and your agents made: pages, components, images, diagrams and task results. Make it in a chat, find it here.')}
      width="max-w-5xl"
      testId="artifacts"
    >
      {(artifacts.length > 0 || runs.length > 0 || files.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-48">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Titre ou code…', 'Title or code…')} aria-label={tx('Rechercher un artéfact', 'Search artifacts')} className={`${field} !pl-8`} />
          </div>
          <select value={type} onChange={(e) => setType(e.target.value as keyof typeof TYPES)} aria-label={tx('Type', 'Type')} className={`${field} !w-auto`}>
            {Object.keys(TYPES).map((id) => (
              <option key={id} value={id}>
                {typeLabel(id)}
              </option>
            ))}
          </select>
          {usedAgents.length > 0 && (
            <select value={agentId} onChange={(e) => setAgentId(e.target.value)} aria-label="Agent" className={`${field} !w-auto`}>
              <option value="">{tx('Tous les agents', 'All agents')}</option>
              {usedAgents.map((id) => (
                <option key={id} value={id}>
                  {agentName(id) || id}
                </option>
              ))}
            </select>
          )}
          {usedProjects.length > 0 && (
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label={tx('Projet', 'Project')} className={`${field} !w-auto`}>
              <option value="">{tx('Tous les projets', 'All projects')}</option>
              {usedProjects.map((id) => (
                <option key={id} value={id}>
                  {projectName(id) || id}
                </option>
              ))}
            </select>
          )}
          <div role="group" aria-label={tx('Présentation', 'Layout')} className="flex">
            <button onClick={() => choose('grid')} aria-pressed={layout === 'grid'} aria-label={tx('Grille', 'Grid')} title={tx('Grille', 'Grid')} className={`${btn.icon} ${layout === 'grid' ? 'bg-[var(--bg-surface-hover)] !text-[var(--text-primary)]' : ''}`}>
              <LayoutGrid className="w-4 h-4" aria-hidden="true" />
            </button>
            <button onClick={() => choose('list')} aria-pressed={layout === 'list'} aria-label={tx('Liste', 'List')} title={tx('Liste', 'List')} className={`${btn.icon} ${layout === 'list' ? 'bg-[var(--bg-surface-hover)] !text-[var(--text-primary)]' : ''}`}>
              <List className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {keptShown.length > 0 && (
        <section className="space-y-1" data-testid="library-files">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Fichiers', 'Files')}</h2>
          <ul>
            {keptShown.slice(0, type === 'files' ? 500 : 8).map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-x-3 py-1.5 border-b border-[var(--border-subtle)] last:border-0">
                <FileText className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                <span className="flex-1 basis-56 min-w-0">
                  <button
                    onClick={() => setShowing(f)}
                    className="block max-w-full min-h-6 text-sm font-medium text-left text-[var(--text-primary)] truncate hover:underline underline-offset-2"
                    aria-label={tx(`Ouvrir ${f.name}`, `Open ${f.name}`)}
                  >
                    {f.name}
                  </button>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    {[
                      sizeOf(f.size),
                      new Date(f.created_at).toLocaleDateString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', year: 'numeric' }),
                      f.model.split(':').slice(1).join(':'),
                      projectName(f.project_id) && tx(`projet ${projectName(f.project_id)}`, `project ${projectName(f.project_id)}`),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {f.origin === 'chat' && conv(f.origin_id) && (
                  <button
                    onClick={() => onOpenConversation(f.origin_id)}
                    className="max-w-64 min-h-6 truncate text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                  >
                    {tx('De', 'From')} « {conv(f.origin_id)!.title} »
                  </button>
                )}
                <button
                  onClick={() =>
                    api
                      .keptFile(f.id)
                      .then((b) => saveBlob(b, f.name))
                      .catch((e) => setFailed(e.message))
                  }
                  className={btn.ghost}
                  aria-label={tx(`Enregistrer ${f.name}`, `Save ${f.name}`)}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Enregistrer', 'Save')}
                </button>
                <Sure
                  label={tx('Supprimer', 'Delete')}
                  ariaLabel={`${tx('Supprimer', 'Delete')} ${f.name}`}
                  iconOnly
                  icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  consequence={tx(`« ${f.name} » sera effacé, sans retour possible.`, `“${f.name}” will be erased, for good.`)}
                  onConfirm={() => api.deleteKeptFile(f.id).then((r) => setFiles(r.files))}
                />
              </li>
            ))}
          </ul>
          {showing && (
            <Viewer names={[showing.name]} index={0} onMove={() => {}} onClose={() => setShowing(null)}>
              <FilePreview file={showing} />
            </Viewer>
          )}
          {failed && (
            <p role="alert" className="text-xs text-[var(--danger)]">
              {failed}
            </p>
          )}
        </section>
      )}
      {results.length > 0 && (
        <section className="space-y-1" data-testid="library-task-results">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Résultats de tâches', 'Task results')}</h2>
          <ul>
            {results.slice(0, type === 'tasks' ? 100 : 6).map((r) => {
              const o = originOf(r.conversation_id, r.agent_id);
              return (
                <li key={r.id} className="py-2 border-b border-[var(--border-subtle)] last:border-0">
                  <button onClick={() => r.conversation_id && onOpenConversation(r.conversation_id)} disabled={!r.conversation_id} className="w-full text-left rounded-[var(--radius-control)] px-2 py-1 hover:bg-[var(--bg-surface)]">
                    <span className="block text-sm font-medium text-[var(--text-primary)] truncate">{r.title}</span>
                    <span className="block text-xs text-[var(--text-secondary)] line-clamp-2">{r.output_text.slice(0, 300)}</span>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {[r.finished_at && new Date(r.finished_at).toLocaleString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), agentName(o.agent), projectName(o.project)].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {type === 'tasks' || type === 'files' || (found.length === 0 && keptShown.length > 0) ? null : found.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-7 h-7" />}
          title={artifacts.length === 0 ? tx('Aucun artéfact pour le moment', 'No artifacts yet') : tx('Aucun artéfact ne correspond', 'No matching artifact')}
          action={
            artifacts.length > 0 && (
              <button
                onClick={() => {
                  setQuery('');
                  setType('all');
                  setAgentId('');
                  setProjectId('');
                }}
                className={btn.secondary}
              >
                {tx('Effacer les filtres', 'Clear the filters')}
              </button>
            )
          }
        >
          {artifacts.length === 0 && tx('Demandez dans une conversation une page HTML, un composant React ou un diagramme.', 'Ask for an HTML page, a React component or a diagram in a chat.')}
        </EmptyState>
      ) : layout === 'grid' ? (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-6">
          {shown.map((a) => (
            <li key={a.id} className="min-w-0">
              <button onClick={() => onOpenArtifact(a)} className="block w-full text-left rounded-[var(--radius-panel)] group">
                <ArtifactThumb artifact={a} className="h-36 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] group-hover:border-[var(--border-strong)]" />
                <span className="block mt-2 text-sm font-medium text-[var(--text-primary)] truncate">{a.title}</span>
                <span className="block text-xs text-[var(--text-secondary)]">{about(a)}</span>
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-0">{source(a)}</div>
                {remove(a)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul>
          {shown.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-4 py-2 border-b border-[var(--border-subtle)] last:border-0">
              <button onClick={() => onOpenArtifact(a)} className="flex-1 basis-56 min-w-0 text-left rounded-[var(--radius-control)] px-2 py-1 hover:bg-[var(--bg-surface)]">
                <span className="block text-sm font-medium text-[var(--text-primary)] truncate">{a.title}</span>
                <span className="block text-xs text-[var(--text-secondary)]">{about(a)}</span>
              </button>
              <span className="min-w-0 max-w-64 px-2">{source(a)}</span>
              {remove(a)}
            </li>
          ))}
        </ul>
      )}
      {found.length > shown.length && (
        <p className="text-center">
          <button onClick={() => setCount(count + PAGE)} className={btn.secondary}>
            {tx(`Afficher la suite (${found.length - shown.length})`, `Show more (${found.length - shown.length})`)}
          </button>
        </p>
      )}
    </Screen>
  );
};
