import React, { useState } from 'react';
import { Search, Loader2 } from 'lucide-react';
import { api } from '../services/api';

import { tx } from '../i18n';
/** Search inside a project's indexed documents (the same retrieval the assistant uses). */
export const ProjectKnowledgeSearch: React.FC<{ projectId: string }> = ({ projectId }) => {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Array<{ filename: string; score: number; content: string }> | null>(null);

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    try {
      setResults((await api.searchProjectKnowledge(projectId, q)).results);
    } catch {
      setResults([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-1.5">
      <form onSubmit={run} className="relative">
        <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tx('Chercher dans les documents…', 'Search the documents…')}
          aria-label={tx('Chercher dans la base de connaissances du projet', 'Search the project knowledge base')}
          className="w-full pl-7 pr-7 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
        />
        {busy && <Loader2 className="w-3 h-3 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />}
      </form>
      {results && (
        <ul className="space-y-1 max-h-48 overflow-y-auto">
          {results.length === 0 && <li className="text-[11px] text-[var(--text-muted)]">Aucun passage pertinent.</li>}
          {results.map((r, i) => (
            <li key={i} className="p-2 rounded-lg bg-[var(--bg-main)] text-[11px]">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span className="truncate">{r.filename}</span>
                <span>{Math.round(r.score * 100)} %</span>
              </div>
              <p className="text-[var(--text-secondary)] line-clamp-3">{r.content}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
