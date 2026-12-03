import React, { useMemo, useState } from 'react';
import { Layers, Code2, Eye, Search } from 'lucide-react';
import type { Artifact } from '../types';
import { ArtifactFrame } from './ArtifactFrame';

import { tx } from '../i18n';
interface ArtifactsViewProps {
  artifacts: Artifact[];
  onOpenArtifact: (art: Artifact) => void;
}

const TYPES = [
  { id: 'all', get label() { return tx('Tous', 'All'); } },
  { id: 'html', label: 'HTML' },
  { id: 'react', label: 'React' },
  { id: 'svg', label: 'SVG' },
  { id: 'mermaid', label: 'Mermaid' },
] as const;

export const ArtifactsView: React.FC<ArtifactsViewProps> = ({ artifacts, onOpenArtifact }) => {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<(typeof TYPES)[number]['id']>('all');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return artifacts.filter(
      (a) =>
        (type === 'all' || a.type === type) &&
        (!q || a.title.toLowerCase().includes(q) || (a.versions?.[a.versions.length - 1]?.content || '').toLowerCase().includes(q))
    );
  }, [artifacts, query, type]);
  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-editorial text-3xl text-[var(--text-primary)]">{tx('Artéfacts générés', 'Generated artifacts')}</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {tx('Tous vos composants React, pages HTML, SVG et diagrammes Mermaid indexés localement.', 'All your React components, HTML pages, SVGs and Mermaid diagrams, indexed locally.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tx('Rechercher dans les titres et le code…', 'Search titles and code…')}
              aria-label={tx('Rechercher un artéfact', 'Search artifacts')}
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
            />
          </div>
          <div className="flex gap-1" role="group" aria-label={tx('Filtrer par type', 'Filter by type')}>
            {TYPES.map((t) => (
              <button
                key={t.id}
                onClick={() => setType(t.id)}
                aria-pressed={type === t.id}
                className={`px-2.5 py-1.5 rounded-lg text-xs ${type === t.id ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center">
            <Layers className="w-10 h-10 text-[var(--accent)] mx-auto mb-3 opacity-80" />
            <p className="text-sm text-[var(--text-primary)]">{artifacts.length === 0 ? tx('Aucun artéfact généré pour le moment.', 'No artifacts yet.') : tx('Aucun artéfact ne correspond.', 'No matching artifact.')}</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {tx('Demandez à l’assistant de créer un composant React, un diagramme Mermaid ou une page HTML.', 'Ask the assistant for a React component, a Mermaid diagram or an HTML page.')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {shown.map((art) => (
              <div
                key={art.id}
                onClick={() => onOpenArtifact(art)}
                className="p-4 rounded-2xl bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] cursor-pointer transition-all flex flex-col justify-between gap-3"
              >
                {/* Live, sandboxed thumbnail (rendered at 2x then scaled down). */}
                <div className="relative -mx-4 -mt-4 mb-1 h-40 overflow-hidden rounded-t-2xl bg-white border-b border-[var(--border-subtle)]" aria-hidden="true">
                  <div className="absolute top-0 left-0 origin-top-left" style={{ width: '200%', height: '200%', transform: 'scale(0.5)' }}>
                    <ArtifactFrame kind={art.type} code={art.versions?.[art.versions.length - 1]?.content || ''} title={art.title} inert className="w-full h-full" />
                  </div>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div className="w-9 h-9 rounded-xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center shrink-0">
                    <Code2 className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--bg-main)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                    {art.type.toUpperCase()} · v{art.current_version}
                  </span>
                </div>
                <div>
                  <h3 className="text-sm font-medium text-[var(--text-primary)] truncate">{art.title}</h3>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    {tx('Mis à jour le', 'Updated')} {new Date(art.updated_at).toLocaleDateString(tx('fr-FR', 'en-US'))}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-xs text-[var(--accent)]">
                  <Eye className="w-3.5 h-3.5" /> {tx('Ouvrir l’aperçu', 'Open preview')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
