import React, { useEffect, useState } from 'react';
import { Search, X, MessageSquare } from 'lucide-react';
import { api } from '../services/api';

import { tx } from '../i18n';
interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
}

const START = String.fromCharCode(1);
const END = String.fromCharCode(2);

/**
 * Renders a server snippet where matches are wrapped in \u0001…\u0002. Everything is
 * rendered as text: message content can never inject markup here.
 */
export function HighlightedSnippet({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let rest = String(text || '');
  let k = 0;
  while (rest.length) {
    const a = rest.indexOf(START);
    if (a < 0) {
      parts.push(rest);
      break;
    }
    const b = rest.indexOf(END, a + 1);
    if (a > 0) parts.push(rest.slice(0, a));
    const hit = rest.slice(a + 1, b < 0 ? undefined : b);
    parts.push(
      <mark key={k++} className="bg-[var(--accent)]/25 text-[var(--text-primary)] rounded-sm px-0.5">
        {hit}
      </mark>
    );
    rest = b < 0 ? '' : rest.slice(b + 1);
  }
  return <>{parts}</>;
}

export const SearchModal: React.FC<SearchModalProps> = ({ open, onClose, onSelectConversation }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      try {
        const res = await api.searchMessages(query);
        setResults(res.results || []);
        setActive(0);
      } catch {
        setResults([]);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [query, open]);

  if (!open) return null;

  const pick = (r: any) => {
    onSelectConversation(r.conversation_id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-24 px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tx('Rechercher dans l’historique', 'Search the history')}
        className="w-full max-w-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--bg-surface-hover)]">
          <Search className="w-4 h-4 text-[var(--accent)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && results[active]) pick(results[active]);
            }}
            placeholder={tx('Rechercher dans tout l’historique…', 'Search all history…')}
            aria-controls="search-results"
            aria-activedescendant={results[active] ? `sr-${results[active].message_id}` : undefined}
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
          />
          <button onClick={onClose} aria-label={tx('Fermer', 'Close')} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div id="search-results" role="listbox" className="max-h-80 overflow-y-auto p-2 space-y-1" data-testid="search-results">
          {results.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              {query.trim()
                ? tx('Aucun résultat trouvé.', 'No results found.')
                : tx('Tapez un mot-clé pour rechercher instantanément.', 'Type a keyword to search instantly.')}
            </div>
          ) : (
            results.map((r, i) => (
              <button
                key={r.message_id}
                id={`sr-${r.message_id}`}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(r)}
                className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors flex items-start gap-2.5 ${
                  i === active ? 'bg-[var(--bg-surface-hover)]' : ''
                }`}
              >
                <MessageSquare className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">{r.conversation_title}</div>
                  <div className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">
                    <HighlightedSnippet text={r.snippet || r.content} />
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
