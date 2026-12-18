import React, { useMemo, useState } from 'react';
import { LayoutGrid, Layers, List, Search, Trash2 } from 'lucide-react';
import type { Artifact, Conversation } from '../types';
import { tx } from '../i18n';
import { ArtifactFrame } from './ArtifactFrame';
import { Sure } from './dialog';
import { btn, EmptyState, field, Screen } from './ui';

interface ArtifactsViewProps {
  artifacts: Artifact[];
  conversations: Conversation[];
  onOpenArtifact: (art: Artifact) => void;
  onOpenConversation: (id: string) => void;
  onDelete: (art: Artifact) => Promise<void>;
}

const TYPES = { all: '', html: 'HTML', react: 'React', svg: 'SVG', mermaid: 'Mermaid' } as const;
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

export const ArtifactsView: React.FC<ArtifactsViewProps> = ({ artifacts, conversations, onOpenArtifact, onOpenConversation, onDelete }) => {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<keyof typeof TYPES>('all');
  const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'));
  const [count, setCount] = useState(PAGE);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return artifacts.filter((a) => (type === 'all' || a.type === type) && (!q || a.title.toLowerCase().includes(q) || (a.versions?.at(-1)?.content || '').toLowerCase().includes(q)));
  }, [artifacts, query, type]);
  const shown = found.slice(0, count);

  const choose = (l: 'grid' | 'list') => {
    setLayout(l);
    localStorage.setItem(LAYOUT_KEY, l);
  };
  const date = (a: Artifact) => new Date(a.updated_at).toLocaleDateString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', year: 'numeric' });
  const about = (a: Artifact) => `${TYPES[a.type]} · v${a.current_version} · ${date(a)}`;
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
      title={tx('Artéfacts', 'Artifacts')}
      context={tx('Pages, composants, images et diagrammes créés dans vos conversations.', 'Pages, components, images and diagrams made in your chats.')}
      width="max-w-5xl"
      testId="artifacts"
    >
      {artifacts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-48">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Titre ou code…', 'Title or code…')} aria-label={tx('Rechercher un artéfact', 'Search artifacts')} className={`${field} !pl-8`} />
          </div>
          <select value={type} onChange={(e) => setType(e.target.value as keyof typeof TYPES)} aria-label={tx('Type', 'Type')} className={`${field} !w-auto`}>
            {Object.entries(TYPES).map(([id, label]) => (
              <option key={id} value={id}>
                {label || tx('Tous les types', 'All types')}
              </option>
            ))}
          </select>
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

      {found.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-7 h-7" />}
          title={artifacts.length === 0 ? tx('Aucun artéfact pour le moment', 'No artifacts yet') : tx('Aucun artéfact ne correspond', 'No matching artifact')}
          action={
            artifacts.length > 0 && (
              <button
                onClick={() => {
                  setQuery('');
                  setType('all');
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
