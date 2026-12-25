// The Library: everything made or received, in one place. Folders by project, agent and study stay in this page; the few
// kinds, the search and the favourites narrow what is shown.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  Folder as FolderIcon,
  FolderKanban,
  LayoutGrid,
  Layers,
  List,
  Search,
  Share2,
  SlidersHorizontal,
  Star,
  Telescope,
  Trash2,
} from 'lucide-react';
import type { Agent, AgentRun, Artifact, Conversation, LibraryFile, Project } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { plainText } from '../lib/format';
import { categories, holds, inCategory, inFolder, itemsOf, type Category, type Folder, type Item } from '../lib/library';
import { saveBlob, sizeOf } from '../lib/sandbox';
import { ArtifactFrame } from './ArtifactFrame';
import { Sure } from './dialog';
import { FileLogo } from './FileLogo';
import { FileWindow, goTo } from './files/FileWindow';
import { btn, EmptyState, field, panel, Screen } from './ui';

interface ArtifactsViewProps {
  artifacts: Artifact[];
  conversations: Conversation[];
  onOpenArtifact: (art: Artifact) => void;
  onOpenConversation: (id: string) => void;
  onDelete: (art: Artifact) => Promise<void>;
  agents?: Agent[];
  projects?: Project[];
  favorites?: string[];
  onFavorites?: (keys: string[]) => void;
}

const FAMILIES = ['table', 'pdf', 'document', 'slides', 'image', 'media', 'archive', 'code', 'other'] as const;
const familyLabel = (id: (typeof FAMILIES)[number]) =>
  ({
    table: tx('Tableaux', 'Tables'),
    pdf: 'PDF',
    document: tx('Textes', 'Texts'),
    slides: tx('Présentations', 'Presentations'),
    image: tx('Images', 'Pictures'),
    media: tx('Sons et vidéos', 'Sounds and videos'),
    archive: 'Archives',
    code: 'Code',
    other: tx('Autres fichiers', 'Other files'),
  })[id];
const ORIGINS = () => [
  ['chat', tx('Faits dans une discussion', 'Made in a chat')],
  ['joined', tx('Joints par vous', 'Joined by you')],
  ['study', tx('Faits par une étude', 'Made by a study')],
  ['run', tx('Faits par une tâche', 'Made by a task')],
  ['project', tx('Ajoutés à un projet', 'Added to a project')],
];
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600_000).toISOString();
const LAYOUT_KEY = 'openlab_artifacts_layout';
/** Previews run code: a page of them at a time keeps the screen fluid. */
const PAGE = 24;
const note = 'text-xs text-[var(--text-secondary)]';
const EXT = { html: 'html', react: 'tsx', svg: 'svg', mermaid: 'mmd' };

/** A live, sandboxed picture of the last version, at half size. */
export const ArtifactThumb: React.FC<{ artifact: Artifact; className?: string }> = ({ artifact: a, className = 'h-36' }) => (
  <div className={`relative overflow-hidden bg-white ${className}`} aria-hidden="true">
    <div className="absolute top-0 left-0 origin-top-left" style={{ width: '200%', height: '200%', transform: 'scale(0.5)' }}>
      <ArtifactFrame kind={a.type} code={a.versions?.at(-1)?.content || ''} title={a.title} inert className="w-full h-full" />
    </div>
  </div>
);

/** A picture is seen; another file shows what it is. Read only once it is in sight. */
const FileThumb: React.FC<{ file: LibraryFile }> = ({ file: f }) => {
  const [src, setSrc] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const picture = f.family === 'image' && f.size < 12e6;
  useEffect(() => {
    if (!picture || !box.current) return;
    let url = '';
    let gone = false;
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      api
        .file(f.id)
        .then((b) => !gone && setSrc((url = URL.createObjectURL(b))))
        .catch(() => {});
    });
    seen.observe(box.current);
    return () => {
      gone = true;
      seen.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [f.id, picture]);
  return (
    <div ref={box} className="h-full flex items-center justify-center overflow-hidden bg-[var(--bg-surface)]" aria-hidden="true">
      {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <FileLogo name={f.name} />}
    </div>
  );
};

export const ArtifactsView: React.FC<ArtifactsViewProps> = ({
  artifacts,
  conversations,
  onOpenArtifact,
  onOpenConversation,
  onDelete,
  agents = [],
  projects = [],
  favorites = [],
  onFavorites = () => {},
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('all');
  const [folder, setFolder] = useState<Folder>({ kind: 'all', id: '' });
  const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'));
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [count, setCount] = useState(PAGE);
  const [more, setMore] = useState(false);
  const [origin, setOrigin] = useState('');
  const [since, setSinceDays] = useState('');
  const [after, setAfter] = useState('');
  const setSince = (days: string) => {
    setSinceDays(days);
    setAfter(days && daysAgo(Number(days)));
  };
  const [family, setFamily] = useState('');
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [files, setFiles] = useState<LibraryFile[]>([]);
  /** Files whose words match: the search reads inside them, on this computer. Null: nothing is looked for. */
  const [hits, setHits] = useState<Map<string, string> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api
      .listRuns(200)
      .then((r) => setRuns(r.runs.filter((x) => x.status === 'succeeded' && x.output_text?.trim() && x.kind !== 'heartbeat')))
      .catch(() => setRuns([]));
  }, []);
  useEffect(() => {
    let live = true;
    const load = () => {
      setBusy(true);
      const q = query.trim();
      Promise.all([api.files({}), q ? api.files({ q }) : null])
        .then(([all, found]) => {
          if (!live) return;
          setFiles(all.files);
          setHits(found && new Map(found.files.map((f) => [f.id, f.snippet || ''])));
        })
        .catch((e) => live && setError(e.message || String(e)))
        .finally(() => live && setBusy(false));
    };
    const wait = setTimeout(load, query.trim() ? 300 : 0);
    window.addEventListener('openlab:files', load);
    return () => {
      live = false;
      clearTimeout(wait);
      window.removeEventListener('openlab:files', load);
    };
  }, [query]);
  useEffect(() => setCount(PAGE), [query, category, folder, origin, since, family]);

  const starred = useMemo(() => new Set(favorites), [favorites]);
  const items = useMemo(() => itemsOf({ artifacts, files, runs, conversations }), [artifacts, files, runs, conversations]);
  const agentName = (id: string) => agents.find((a) => a.id === id)?.name || '';
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name || '';
  const studies = useMemo(() => new Map(items.filter((i) => i.studyId).map((i) => [i.studyId, i.from])), [items]);
  const tally = (pick: (i: Item) => string) => {
    const n = new Map<string, number>();
    for (const i of items) if (pick(i)) n.set(pick(i), (n.get(pick(i)) || 0) + 1);
    return n;
  };
  const folders: { kind: Folder['kind']; title: string; icon: typeof Bot; list: [string, string, number][] }[] = [
    {
      kind: 'project',
      title: tx('Projets', 'Projects'),
      icon: FolderKanban,
      list: [...tally((i) => i.projectId)].map(([id, n]) => [id, projectName(id) || tx('Projet supprimé', 'Deleted project'), n]),
    },
    {
      kind: 'agent',
      title: 'Agents',
      icon: Bot,
      list: [...tally((i) => i.agentId)].map(([id, n]) => [id, agentName(id) || tx('Agent supprimé', 'Deleted agent'), n]),
    },
    {
      kind: 'study',
      title: tx('Études', 'Studies'),
      icon: Telescope,
      list: [...tally((i) => i.studyId)].map(([id, n]) => [id, studies.get(id) || tx('Étude', 'Study'), n]),
    },
  ];
  const inside = items.filter((i) => inFolder(i, folder));
  const found = inside
    .filter(
      (i) =>
        inCategory(i, category, starred) &&
        (!origin || i.file?.origin?.kind === origin) &&
        (!family || i.file?.family === family) &&
        (!after || i.at >= after) &&
        (!query.trim() || holds(i, query) || (i.file && hits?.has(i.file.id)))
    )
    .sort((a, b) => (sort === 'name' ? a.title.localeCompare(b.title) : b.at.localeCompare(a.at)));
  const shown = found.slice(0, count);
  const filesShown = found.flatMap((i) => (i.file ? [i.file] : []));
  const filtered = Boolean(query.trim() || category !== 'all' || folder.kind !== 'all' || origin || since || family);
  const clear = () => (setQuery(''), setCategory('all'), setFolder({ kind: 'all', id: '' }), setOrigin(''), setSince(''), setFamily(''));

  const choose = (l: 'grid' | 'list') => {
    setLayout(l);
    localStorage.setItem(LAYOUT_KEY, l);
  };
  const date = (at: string) => (at ? new Date(at).toLocaleDateString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const look = (i: Item) =>
    i.artifact ? onOpenArtifact(i.artifact) : i.file ? setOpen(i.file.id) : i.run?.conversation_id && onOpenConversation(i.run.conversation_id);
  /** A copy to send or to keep elsewhere: nothing is published. */
  const share = async (i: Item) => {
    setError('');
    try {
      if (i.file) return saveBlob(await api.file(i.file.id, 'save'), i.file.name);
      const name = (i.title || 'openlab').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 100);
      if (i.artifact)
        return saveBlob(
          new Blob([i.artifact.versions?.at(-1)?.content || ''], { type: 'text/plain;charset=utf-8' }),
          `${name}.${EXT[i.artifact.type] || 'txt'}`
        );
      if (i.run) saveBlob(new Blob([`# ${i.title}\n\n${i.run.output_text}\n`], { type: 'text/markdown;charset=utf-8' }), `${name}.md`);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const about = (i: Item) =>
    [i.type, i.artifact && `v${i.artifact.current_version}`, i.file && sizeOf(i.file.size), i.file && i.file.version > 1 && `v${i.file.version}`, date(i.at)]
      .filter(Boolean)
      .join(' · ');
  /** Where it comes from, in one press. */
  const source = (i: Item) => {
    const o = i.file?.origin;
    const place =
      i.artifact?.conversation_id ||
      i.run?.conversation_id ||
      (o ? (o.kind === 'run' ? o.conversation_id : ['chat', 'joined', 'study'].includes(o.kind) ? o.id : '') : '');
    const words = [agentName(i.agentId) || o?.agent, projectName(i.projectId), i.from].filter(Boolean);
    if (i.artifact && i.studyId)
      return (
        <button
          type="button"
          onClick={() => goTo('study', i.studyId)}
          title={tx(`Ouvrir l’étude : ${i.from}`, `Open the study: ${i.from}`)}
          className={`block max-w-full min-h-6 truncate text-left hover:text-[var(--text-primary)] hover:underline ${note}`}
        >
          {[projectName(i.projectId), i.from].filter(Boolean).join(' · ')}
        </button>
      );
    if (i.artifact?.message_id?.startsWith('study:'))
      return (
        <span data-testid="artifact-orphan" className={`block truncate ${note}`} title={i.from}>
          {tx(`Étude supprimée : « ${i.from} »`, `Deleted study: “${i.from}”`)}
        </span>
      );
    if (i.artifact && !i.artifact.conversation_id)
      return (
        <span data-testid="artifact-orphan" className={`block truncate ${note}`} title={i.from}>
          {i.from ? tx(`Discussion supprimée : « ${i.from} »`, `Deleted chat: “${i.from}”`) : tx('Créé hors discussion', 'Made outside a chat')}
        </span>
      );
    if (!words.length) return null;
    const text = words.slice(0, 2).join(' · ');
    return place ? (
      <button
        type="button"
        onClick={() => (o?.kind === 'study' ? goTo('study', place) : i.file ? goTo('chat', place) : onOpenConversation(place))}
        title={tx(`Ouvrir l’origine : ${text}`, `Open where it comes from: ${text}`)}
        className={`block max-w-full min-h-6 truncate text-left hover:text-[var(--text-primary)] hover:underline ${note}`}
      >
        {text}
      </button>
    ) : (
      <span className={`block truncate ${note}`}>{text}</span>
    );
  };
  const actions = (i: Item) => {
    const on = starred.has(i.key);
    return (
      <span className="flex items-center">
        <button
          type="button"
          aria-pressed={on}
          aria-label={
            on
              ? tx(`Retirer ${i.title} des favoris`, `Remove ${i.title} from the favourites`)
              : tx(`Ajouter ${i.title} aux favoris`, `Add ${i.title} to the favourites`)
          }
          title={on ? tx('Retirer des favoris', 'Remove from the favourites') : tx('Ajouter aux favoris', 'Add to the favourites')}
          onClick={() => onFavorites(on ? favorites.filter((k) => k !== i.key) : [...favorites, i.key])}
          className={btn.icon}
          data-testid="library-star"
        >
          <Star className={`w-3.5 h-3.5 ${on ? 'fill-[var(--accent)] text-[var(--accent)]' : ''}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => void share(i)}
          aria-label={tx(`Partager ${i.title}`, `Share ${i.title}`)}
          title={tx('Partager : enregistre une copie à envoyer', 'Share: saves a copy to send')}
          className={btn.icon}
        >
          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {(i.artifact || i.file) && (
          <Sure
            label={tx('Supprimer', 'Delete')}
            ariaLabel={`${tx('Supprimer', 'Delete')} ${i.title}`}
            iconOnly
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            consequence={
              i.artifact || (i.file?.version || 0) > 1
                ? tx(
                    `« ${i.title} » et toutes ses versions seront effacés, sans retour possible.`,
                    `“${i.title}” and all its versions will be erased, for good.`
                  )
                : tx(`« ${i.title} » sera effacé, sans retour possible.`, `“${i.title}” will be erased, for good.`)
            }
            onConfirm={async () => {
              if (i.artifact) return onDelete(i.artifact);
              try {
                await api.deleteFile(i.file!.id);
                window.dispatchEvent(new Event('openlab:files'));
              } catch (e: any) {
                setError(e.message || String(e));
              }
            }}
          />
        )}
      </span>
    );
  };
  const snippet = (i: Item) =>
    i.file && query.trim() && hits?.get(i.file.id) ? (
      <span className="block text-xs italic text-[var(--text-secondary)] line-clamp-2" data-testid="file-snippet">
        {hits.get(i.file.id)}
      </span>
    ) : null;
  const testId = (i: Item) => ({ artifact: 'library-artifact', file: 'library-file', task: 'library-task' })[i.kind];
  const pick = (name: string, value: string, options: [string, string][], onPick: (v: string) => void) => (
    <select value={value} onChange={(e) => onPick(e.target.value)} aria-label={name} className={`${field} !w-auto !py-1.5 !text-[13px]`}>
      {options.map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  );
  const folderRow = (f: Folder, name: string, n: number, Icon: typeof Bot) => {
    const on = folder.kind === f.kind && folder.id === f.id;
    return (
      <button
        type="button"
        onClick={() => setFolder(f)}
        aria-current={on ? 'true' : undefined}
        data-folder={f.id || 'all'}
        className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-[13px] rounded-[var(--radius-control)] ${on ? 'bg-[color-mix(in_oklab,var(--accent)_8%,transparent)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'}`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${on ? 'text-[var(--accent)]' : ''}`} aria-hidden="true" />
        <span className="flex-1 min-w-0 truncate" title={name}>
          {name}
        </span>
        <span className="text-xs text-[var(--text-secondary)]">{n}</span>
      </button>
    );
  };
  const at = open ? filesShown.findIndex((f) => f.id === open) : -1;

  return (
    <Screen
      title={tx('Bibliothèque', 'Library')}
      context={tx(
        'Tout ce que vous et vos agents avez créé ou reçu. On crée dans une conversation, on retrouve ici.',
        'Everything you and your agents made or received. Make it in a chat, find it here.'
      )}
      width="max-w-6xl"
      testId="artifacts"
    >
      {!items.length ? (
        !busy && (
          <EmptyState icon={<Layers className="w-7 h-7" />} title={tx('Rien pour le moment', 'Nothing yet')}>
            {tx(
              'Demandez dans une conversation un fichier Excel, un PDF, une page HTML ou un diagramme.',
              'Ask for an Excel file, a PDF, an HTML page or a diagram in a chat.'
            )}
          </EmptyState>
        )
      ) : (
        // The room it really has: an artifact may be open beside.
        <div className="@container">
          <div className="grid grid-cols-1 @3xl:grid-cols-[14rem_minmax(0,1fr)] gap-x-6 gap-y-4 items-start">
            <nav
              aria-label={tx('Dossiers de la Bibliothèque', 'Folders of the Library')}
              className={`${panel} p-1.5 max-h-56 overflow-y-auto @3xl:max-h-[80vh] @3xl:sticky @3xl:top-0`}
              data-testid="library-folders"
            >
              {folderRow({ kind: 'all', id: '' }, tx('Tout', 'Everything'), items.length, FolderIcon)}
              {folders
                .filter((f) => f.list.length)
                .map((f) => (
                  <details key={f.kind} open>
                    <summary className="flex items-center gap-1 px-2.5 pt-3 pb-1 cursor-pointer list-none text-xs font-medium text-[var(--text-secondary)] [&::-webkit-details-marker]:hidden">
                      <span className="flex-1">{f.title}</span>
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </summary>
                    <ul>
                      {f.list
                        .sort((a, b) => a[1].localeCompare(b[1]))
                        .map(([id, name, n]) => (
                          <li key={id}>{folderRow({ kind: f.kind, id }, name, n, f.icon)}</li>
                        ))}
                    </ul>
                  </details>
                ))}
            </nav>

            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-56">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={tx('Un titre, ou des mots du fichier', 'A title, or words of the file')}
                    aria-label={tx('Rechercher dans la Bibliothèque', 'Search the Library')}
                    className={`${field} !pl-9`}
                  />
                </div>
                {pick(
                  tx('Trier', 'Sort'),
                  sort,
                  [
                    ['recent', tx('Récents', 'Recent')],
                    ['name', tx('Nom', 'Name')],
                  ],
                  (v) => setSort(v as typeof sort)
                )}
                <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className={btn.ghost} data-testid="library-more">
                  <SlidersHorizontal className="w-4 h-4" aria-hidden="true" /> {tx('Plus de filtres', 'More filters')}
                </button>
                <div role="group" aria-label={tx('Présentation', 'Layout')} className="segments">
                  {(
                    [
                      ['grid', tx('Grille', 'Grid'), LayoutGrid],
                      ['list', tx('Liste', 'List'), List],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      data-on={layout === id}
                      aria-pressed={layout === id}
                      aria-label={label}
                      title={label}
                      onClick={() => choose(id)}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="segments" role="group" aria-label={tx('Catégorie', 'Category')} data-testid="library-kinds">
                  {categories().map(([id, label]) => (
                    <button key={id} type="button" data-on={category === id} data-kind={id} aria-pressed={category === id} onClick={() => setCategory(id)}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className={note} role="status" data-testid="library-count">
                  {found.length > 1 ? tx(`${found.length} éléments`, `${found.length} items`) : tx(`${found.length} élément`, `${found.length} item`)}
                </span>
              </div>
              {more && (
                <div className={`${panel} p-3 flex flex-wrap items-center gap-2`}>
                  {pick(
                    tx('Origine des fichiers', 'Origin of the files'),
                    origin,
                    [['', tx('Toutes les origines', 'All origins')], ...(ORIGINS() as [string, string][])],
                    setOrigin
                  )}
                  {pick(
                    tx('Format', 'Format'),
                    family,
                    [['', tx('Tous les formats', 'All formats')], ...FAMILIES.map((f): [string, string] => [f, familyLabel(f)])],
                    setFamily
                  )}
                  {pick(
                    'Date',
                    since,
                    [
                      ['', tx('Toutes les dates', 'All dates')],
                      ['1', tx('Depuis hier', 'Since yesterday')],
                      ['7', tx('Sept derniers jours', 'Last seven days')],
                      ['30', tx('Trente derniers jours', 'Last thirty days')],
                      ['365', tx('Un an', 'One year')],
                    ],
                    setSince
                  )}
                  {filtered && (
                    <button type="button" onClick={clear} className={btn.ghost}>
                      {tx('Effacer les filtres', 'Clear the filters')}
                    </button>
                  )}
                </div>
              )}
              {error && (
                <p role="alert" className="text-xs text-[var(--danger)]">
                  {error}
                </p>
              )}
              {!found.length ? (
                !busy && (
                  <EmptyState
                    icon={<Layers className="w-7 h-7" />}
                    title={category === 'favorites' && !favorites.length ? tx('Aucun favori', 'No favourite') : tx('Rien ne correspond', 'Nothing matches')}
                    action={
                      <button type="button" onClick={clear} className={btn.secondary}>
                        {tx('Effacer les filtres', 'Clear the filters')}
                      </button>
                    }
                  >
                    {category === 'favorites' &&
                      !favorites.length &&
                      tx('Touchez l’étoile d’un élément pour le retrouver ici.', 'Press the star of an item to find it here.')}
                  </EmptyState>
                )
              ) : layout === 'grid' ? (
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-3" aria-busy={busy} data-testid="library-grid">
                  {shown.map((i) => (
                    <li
                      key={i.key}
                      data-testid={testId(i)}
                      data-family={i.file?.family}
                      className={`${panel} min-w-0 flex flex-col overflow-hidden bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]`}
                    >
                      <button
                        type="button"
                        onClick={() => look(i)}
                        disabled={i.kind === 'task' && !i.run?.conversation_id}
                        className="flex-1 flex flex-col text-left focus-visible:-outline-offset-2"
                        aria-label={tx(`Ouvrir ${i.title}`, `Open ${i.title}`)}
                      >
                        <span className="block h-32 w-full border-b border-[var(--border-subtle)] overflow-hidden">
                          {i.artifact ? (
                            <ArtifactThumb artifact={i.artifact} className="h-32" />
                          ) : i.file ? (
                            <FileThumb file={i.file} />
                          ) : (
                            <span className="block h-full p-3 text-xs text-[var(--text-secondary)] bg-[var(--bg-surface)] line-clamp-6">
                              {plainText((i.run?.output_text || '').slice(0, 500))}
                            </span>
                          )}
                        </span>
                        <span className="block px-3 pt-2.5 pb-1">
                          <span className="block text-[13px] font-medium text-[var(--text-primary)] line-clamp-2 break-words">{i.title}</span>
                          <span className={`block ${note}`}>{about(i)}</span>
                          {snippet(i)}
                        </span>
                      </button>
                      <div className="flex items-center gap-2 px-3 pb-2">
                        <div className="flex-1 min-w-0">{source(i)}</div>
                        {actions(i)}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className={`${panel} px-2`} aria-busy={busy}>
                  {shown.map((i) => (
                    <li
                      key={i.key}
                      data-testid={testId(i)}
                      data-family={i.file?.family}
                      className="flex flex-wrap items-center gap-x-3 py-1.5 border-b border-[var(--border-subtle)] last:border-0"
                    >
                      {i.file ? <FileLogo name={i.file.name} small /> : <Layers className="w-4 h-4 mx-0.5 text-[var(--text-secondary)]" aria-hidden="true" />}
                      <button
                        type="button"
                        onClick={() => look(i)}
                        disabled={i.kind === 'task' && !i.run?.conversation_id}
                        className="flex-1 basis-56 min-w-0 text-left rounded-[var(--radius-control)] px-1.5 py-1 hover:bg-[var(--bg-surface)]"
                        aria-label={tx(`Ouvrir ${i.title}`, `Open ${i.title}`)}
                      >
                        <span className="block text-[13px] font-medium text-[var(--text-primary)] break-words">{i.title}</span>
                        <span className={`block ${note}`}>{about(i)}</span>
                        {snippet(i)}
                      </button>
                      <span className="min-w-0 max-w-56">{source(i)}</span>
                      {actions(i)}
                    </li>
                  ))}
                </ul>
              )}
              {found.length > shown.length && (
                <p className="text-center">
                  <button type="button" onClick={() => setCount(count + PAGE)} className={btn.secondary}>
                    {tx(`Afficher la suite (${found.length - shown.length})`, `Show more (${found.length - shown.length})`)}
                  </button>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      {at >= 0 && <FileWindow files={filesShown} index={at} onMove={(n) => setOpen(filesShown[n]?.id || null)} onClose={() => setOpen(null)} />}
    </Screen>
  );
};
