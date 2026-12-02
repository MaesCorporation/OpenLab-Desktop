import React, { useEffect, useState } from 'react';
import { Search, X, MessageSquare } from 'lucide-react';
import { api } from '../services/api';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({ open, onClose, onSelectConversation }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);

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
      } catch {
        setResults([]);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [query, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-24 px-4">
      <div className="w-full max-w-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--bg-surface-hover)]">
          <Search className="w-4 h-4 text-[var(--accent)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher dans tout l'historique (SQLite FTS5)..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
          />
          <button onClick={onClose} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              {query.trim() ? 'Aucun résultat trouvé.' : 'Tapez un mot-clé pour rechercher instantanément.'}
            </div>
          ) : (
            results.map((r) => (
              <button
                key={r.message_id}
                onClick={() => {
                  onSelectConversation(r.conversation_id);
                  onClose();
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[var(--bg-surface-hover)] transition-colors flex items-start gap-2.5"
              >
                <MessageSquare className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">{r.conversation_title}</div>
                  <div className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{r.content}</div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
