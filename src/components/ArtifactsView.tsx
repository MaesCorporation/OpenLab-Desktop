import React, { useEffect, useMemo, useState } from 'react';
import { AppWindow, FileCode2, LayoutGrid, Layers, List, Search, Trash2 } from 'lucide-react';
import type { Agent, AgentRun, Artifact, Conversation, LibraryFile, MadeInFolder, Project } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { plainText } from '../lib/format';
import { ArtifactFrame } from './ArtifactFrame';
import { Sure } from './dialog';
import { MadeApp } from './MadeApp';
import { btn, EmptyState, field, Screen } from './ui';
import { FileList } from './files/FileList';
import { sizeOf } from '../lib/sandbox';

interface ArtifactsViewProps {
  artifacts: Artifact[];
  conversations: Conversation[];
  onOpenArtifact: (art: Artifact) => void;
  onOpenConversation: (id: string) => void;
  onDelete: (art: Artifact) => Promise<void>;
  agents?: Agent[];
  projects?: Project[];
}

const TYPES = { html: 'HTML', react: 'React', svg: 'SVG', mermaid: 'Mermaid' } as const;
const FAMILIES = ['document', 'table', 'pdf', 'image', 'code', 'slides', 'media', 'archive', 'other'] as const;
type Kind = 'all' | 'files' | 'artifacts' | 'tasks' | 'made' | keyof typeof TYPES | (typeof FAMILIES)[number];
const typeLabel = (id: Kind) =>
  TYPES[id as keyof typeof TYPES] ||
  {
    all: tx('Tout', 'Everything'),
    files: tx('Tous les fichiers', 'All files'),
    artifacts: tx('Tous les artéfacts', 'All artifacts'),
    tasks: tx('Résultats de tâches', 'Task results'),
    made: tx('Créés dans un dossier', 'Made in a folder'),
    document: tx('Documents', 'Documents'),
    table: tx('Tableaux', 'Tables'),
    pdf: 'PDF',
    image: tx('Images', 'Pictures'),
    code: 'Code',
    slides: tx('Présentations', 'Presentations'),
    media: tx('Sons et vidéos', 'Sounds and videos'),
    archive: 'Archives',
    other: tx('Autres fichiers', 'Other files'),
  }[id as Exclude<Kind, keyof typeof TYPES>];
const isFamily = (id: Kind) => (FAMILIES as readonly string[]).includes(id);
const ORIGINS = () => [
  ['chat', tx('Faits dans une discussion', 'Made in a chat')],
  ['joined', tx('Joints par vous', 'Joined by you')],
  ['run', tx('Faits par une tâche', 'Made by a task')],
  ['project', tx('Ajoutés à un projet', 'Added to a project')],
];
/** Files shown before the user asks for all of them. */
const FIRST_FILES = 8;
const LAYOUT_KEY = 'openlab_artifacts_layout';
/** Previews run code: a page of them at a time keeps the screen fluid. */
const PAGE = 24;

/** A live, sandboxed picture of the last version, at half size. */
export const ArtifactThumb: React.FC<{ artifact: Artifact; className?: string }> = ({ artifact: a, className = 'h-36' }) => {
  const code = a.versions?.at(-1)?.content || '';
  const [state, setState] = useState<'wait' | 'shown' | 'empty' | 'error' | 'late'>(code.trim() ? 'wait' : 'empty');
  useEffect(() => {
    if (state !== 'wait') return;
    const t = setTimeout(() => setState((s) => (s === 'wait' ? 'late' : s)), 8000);
    return () => clearTimeout(t);
  }, [state]);
  // Never a blank card: until the picture is there, and when there is none, what it is and why.
  const why = { wait: '', shown: '', empty: tx('Rien à afficher', 'Nothing to show'), error: tx('L’aperçu affiche une erreur', 'The preview shows an error'), late: tx('Aperçu indisponible', 'No preview') }[state];
  return (
    <div className={`relative overflow-hidden ${state === 'shown' ? 'bg-white' : 'bg-[var(--bg-surface)]'} ${className}`} data-testid="artifact-thumb" data-state={state}>
      {code.trim() && (
        <div className={`absolute top-0 left-0 origin-top-left ${state === 'shown' ? '' : 'invisible'}`} style={{ width: '200%', height: '200%', transform: 'scale(0.5)' }} aria-hidden="true">
          <ArtifactFrame kind={a.type} code={code} title={a.title} inert className="w-full h-full" onRendered={(seen) => setState((s) => (s === 'error' ? s : seen ? 'shown' : 'empty'))} onError={() => setState((s) => (s === 'shown' ? s : 'error'))} />
        </div>
      )}
      {state !== 'shown' && (
        <span className="absolute inset-0 p-3 flex flex-col items-center justify-center gap-1 text-center">
          <FileCode2 className="w-6 h-6 text-[var(--text-muted)]" aria-hidden="true" />
          <span className="max-w-full truncate text-xs text-[var(--text-primary)]">{a.title}</span>
          <span className="text-[11px] text-[var(--text-secondary)]">{[TYPES[a.type], sizeOf(new Blob([code]).size), why].filter(Boolean).join(' · ')}</span>
        </span>
      )}
    </div>
  );
};

export const ArtifactsView: React.FC<ArtifactsViewProps> = ({ artifacts, conversations, onOpenArtifact, onOpenConversation, onDelete, agents = [], projects = [] }) => {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<Kind>('all');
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
  // Applications and sites made in folders of this computer: they stay there, and are found again here.
  const [made, setMade] = useState<MadeInFolder[]>([]);
  const [app, setApp] = useState<MadeInFolder | null>(null);
  useEffect(() => {
    api
      .codeMade()
      .then((r) => setMade(r.made))
      .catch(() => setMade([]));
  }, []);
  // Files made, kept or joined, wherever they come from (server/storage/library.mjs): the search reads what is in them.
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [some, setSome] = useState(false);
  const [origin, setOrigin] = useState('');
  const [since, setSinceDays] = useState('');
  const [sinceMs, setSinceMs] = useState(0);
  const setSince = (days: string) => {
    setSinceDays(days);
    setSinceMs(days ? Date.now() - Number(days) * 24 * 3600_000 : 0);
  };
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => {
      setSearching(true);
      const after = since && new Date(Date.now() - Number(since) * 24 * 3600_000).toISOString();
      api
        .files({ q: query.trim(), family: isFamily(type) ? type : '', origin, project: projectId, agent: agentId, after })
        .then((r) => {
          if (!live) return;
          setFiles(r.files);
          if (r.files.length) setSome(true);
        })
        .catch(() => {})
        .finally(() => live && setSearching(false));
    };
    const wait = setTimeout(load, query.trim() ? 300 : 0);
    window.addEventListener('openlab:files', load);
    return () => {
      live = false;
      clearTimeout(wait);
      window.removeEventListener('openlab:files', load);
    };
  }, [query, type, origin, projectId, agentId, since]);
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
    if (origin || since || !['all', 'artifacts', ...Object.keys(TYPES)].includes(type)) return [];
    return artifacts.filter((a) => (type === 'all' || type === 'artifacts' || a.type === type) && fits(originOf(a.conversation_id)) && (!q || a.title.toLowerCase().includes(q) || (a.versions?.at(-1)?.content || '').toLowerCase().includes(q)));
  }, [artifacts, query, type, agentId, projectId, conversations, origin, since]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (origin || since || (type !== 'all' && type !== 'tasks')) return [];
    return runs.filter((r) => fits(originOf(r.conversation_id, r.agent_id)) && (!q || r.title.toLowerCase().includes(q) || r.output_text.toLowerCase().includes(q)));
  }, [runs, query, type, agentId, projectId, conversations, origin, since]);
  const folders = useMemo(() => {
    const q = query.trim().toLowerCase();
    if ((type !== 'all' && type !== 'made') || (origin && origin !== 'chat')) return [];
    return made.filter((m) => Date.parse(m.updated_at) >= sinceMs && fits(originOf(m.conversation_id)) && (!q || `${m.title} ${m.path}`.toLowerCase().includes(q)));
  }, [made, query, type, agentId, projectId, conversations, origin, sinceMs]);
  const filesShown = type === 'all' || type === 'files' || isFamily(type) ? files : [];
  const usedAgents = [...new Set([...artifacts.map((a) => originOf(a.conversation_id).agent), ...runs.map((r) => originOf(r.conversation_id, r.agent_id).agent), ...files.map((f) => f.origin?.agent_id || ''), agentId].filter(Boolean))];
  const usedProjects = [...new Set([...artifacts.map((a) => originOf(a.conversation_id).project), ...files.map((f) => f.origin?.project_id || ''), ...made.map((m) => originOf(m.conversation_id).project), projectId].filter(Boolean))];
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

  if (app) return <MadeApp app={app} onClose={() => setApp(null)} onOpenSession={() => onOpenConversation(app.conversation_id)} />;

  return (
    <Screen
      title={tx('Bibliothèque', 'Library')}
      context={tx('Tout ce que vous et vos agents avez créé ou reçu : fichiers, pages, composants, images, diagrammes et résultats de tâches. Ce qui est fait dans un dossier de votre ordinateur y reste. On crée depuis une conversation, on retrouve ici.', 'Everything you and your agents made or received: files, pages, components, images, diagrams and task results. What is made in a folder of your computer stays there. Make it in a chat, find it here.')}
      width="max-w-5xl"
      testId="artifacts"
    >
      {(artifacts.length > 0 || runs.length > 0 || made.length > 0 || some) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-48">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Titre, ou mots du fichier…', 'Title, or words of the file…')} aria-label={tx('Rechercher dans la Bibliothèque', 'Search the Library')} className={`${field} !pl-8`} />
          </div>
          <select value={type} onChange={(e) => setType(e.target.value as Kind)} aria-label={tx('Type', 'Type')} className={`${field} !w-auto`}>
            <option value="all">{typeLabel('all')}</option>
            {(
              [
                [tx('Fichiers', 'Files'), ['files', ...FAMILIES]],
                [tx('Artéfacts', 'Artifacts'), ['artifacts', ...Object.keys(TYPES)]],
              ] as [string, Kind[]][]
            ).map(([label, ids]) => (
              <optgroup key={label} label={label}>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {typeLabel(id)}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="made">{typeLabel('made')}</option>
            <option value="tasks">{typeLabel('tasks')}</option>
          </select>
          {some && (
            <>
              <select value={origin} onChange={(e) => setOrigin(e.target.value)} aria-label={tx('Origine', 'Origin')} className={`${field} !w-auto`}>
                <option value="">{tx('Toutes les origines', 'All origins')}</option>
                {ORIGINS().map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <select value={since} onChange={(e) => setSince(e.target.value)} aria-label="Date" className={`${field} !w-auto`}>
                <option value="">{tx('Toutes les dates', 'All dates')}</option>
                <option value="1">{tx('Depuis hier', 'Since yesterday')}</option>
                <option value="7">{tx('Sept derniers jours', 'Last seven days')}</option>
                <option value="30">{tx('Trente derniers jours', 'Last thirty days')}</option>
                <option value="365">{tx('Un an', 'One year')}</option>
              </select>
            </>
          )}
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

      {folders.length > 0 && (
        <section className="space-y-2" data-testid="library-made">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">
            {typeLabel('made')} <span className="font-normal text-[var(--text-secondary)]">{folders.length}</span>
          </h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {folders.map((m) => (
              <li key={m.path} className="min-w-0">
                <div className="h-full flex flex-col rounded-[var(--radius-panel)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]">
                  <button onClick={() => (m.page ? setApp(m) : onOpenConversation(m.conversation_id))} title={m.page ? tx(`Ouvrir ${m.title}`, `Open ${m.title}`) : tx('Ouvrir la session', 'Open the session')} className="flex-1 w-full flex items-center gap-3 p-3 text-left">
                    <AppWindow className="w-6 h-6 shrink-0 text-[var(--text-secondary)]" strokeWidth={1.5} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-[var(--text-primary)] truncate">{m.title}</span>
                      <span className="block text-xs text-[var(--text-secondary)] truncate">
                        {[m.page ? tx('Application', 'Application') : tx(`${m.files} fichier${m.files > 1 ? 's' : ''}`, `${m.files} file${m.files > 1 ? 's' : ''}`), new Date(m.updated_at).toLocaleDateString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', year: 'numeric' }), projectName(originOf(m.conversation_id).project)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                  <button onClick={() => onOpenConversation(m.conversation_id)} title={m.path} data-testid="made-session" className="px-3 py-2 text-left text-xs truncate border-t border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                    {tx(`Modifier dans Code · dossier ${m.name}`, `Change it in Code · folder ${m.name}`)}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {filesShown.length > 0 && (
        <section className="space-y-1" data-testid="library-files" aria-busy={searching}>
          <h2 className="text-sm font-medium text-[var(--text-primary)]">
            {type === 'all' ? tx('Fichiers', 'Files') : typeLabel(type)} <span className="font-normal text-[var(--text-secondary)]">{filesShown.length}</span>
          </h2>
          <FileList files={type === 'all' && !query.trim() ? filesShown.slice(0, FIRST_FILES) : filesShown} />
          {type === 'all' && !query.trim() && filesShown.length > FIRST_FILES && (
            <button onClick={() => setType('files')} className={btn.ghost}>
              {tx(`Voir les ${filesShown.length} fichiers`, `See all ${filesShown.length} files`)}
            </button>
          )}
        </section>
      )}
      {!filesShown.length && !folders.length && (type === 'files' || isFamily(type) || origin || since) && !searching && (
        <EmptyState icon={<Layers className="w-7 h-7" />} title={tx('Aucun fichier ne correspond', 'No matching file')}>
          {tx('Demandez un fichier dans une discussion, ou joignez-en un : il apparaît ici.', 'Ask for a file in a chat, or join one: it appears here.')}
        </EmptyState>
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
                    <span className="block text-xs text-[var(--text-secondary)] line-clamp-2">{plainText(r.output_text.slice(0, 400))}</span>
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
      {type === 'tasks' || type === 'files' || (type === 'made' && folders.length > 0) || isFamily(type) || origin || since || (found.length === 0 && (filesShown.length > 0 || results.length > 0 || folders.length > 0)) ? null : found.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-7 h-7" />}
          title={artifacts.length === 0 && !some && !made.length ? tx('Rien pour le moment', 'Nothing yet') : tx('Rien ne correspond', 'Nothing matches')}
          action={
            (artifacts.length > 0 || made.length > 0 || some) && (
              <button
                onClick={() => {
                  setQuery('');
                  setType('all');
                  setOrigin('');
                  setSince('');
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
          {artifacts.length === 0 && !some && !made.length && tx('Demandez dans une conversation un fichier Excel, un PDF, une page HTML ou un diagramme.', 'Ask for an Excel file, a PDF, an HTML page or a diagram in a chat.')}
        </EmptyState>
      ) : layout === 'grid' ? (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-6">
          {shown.map((a) => (
            <li key={a.id} className="min-w-0">
              <button onClick={() => onOpenArtifact(a)} className="block w-full text-left rounded-[var(--radius-panel)] group">
                <ArtifactThumb artifact={a} className="h-36 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] group-hover:border-[var(--border-strong)]" />
                <span title={a.title} className="block mt-2 text-sm font-medium text-[var(--text-primary)] truncate">{a.title}</span>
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
