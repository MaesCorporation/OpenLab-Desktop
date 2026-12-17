// Search and command palette: one place to go anywhere, start anything and find a message.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, MessageSquare, Search, X } from 'lucide-react';
import { api } from '../services/api';
import { tx } from '../i18n';
import { formatCombo } from '../shortcuts';
import { btn } from './ui';

export interface Command {
  id: string;
  label: string;
  group: string;
  icon?: React.ReactNode;
  /** Other words that find it. */
  words?: string;
  combo?: string;
  run: () => void;
}

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
  onOpenFile?: (path: string) => void;
  commands: Command[];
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

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Commands whose words all start with what was typed, best first. */
export function matchCommands<T extends { label: string; words?: string }>(commands: T[], query: string): T[] {
  const wanted = fold(query).split(/\s+/).filter(Boolean);
  if (!wanted.length) return commands;
  return commands
    .map((c) => {
      const label = fold(c.label);
      const all = `${label} ${fold(c.words || '')}`.split(/[^a-z0-9]+/);
      const ok = wanted.every((w) => all.some((x) => x.startsWith(w)));
      return { c, score: ok ? (label.startsWith(wanted[0]) ? 2 : 1) : 0 };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.c);
}

interface Item {
  key: string;
  group: string;
  icon: React.ReactNode;
  title: string;
  detail?: React.ReactNode;
  combo?: string;
  run: () => void;
}
type Found = { messages: any[]; files: { path: string; snippet: string }[] };
const NOTHING: Found = { messages: [], files: [] };

export const SearchModal: React.FC<SearchModalProps> = ({ open, onClose, onSelectConversation, onOpenFile, commands }) => {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found>(NOTHING);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setFound(NOTHING);
      return;
    }
    let stale = false;
    const t = setTimeout(async () => {
      const res: any = await api.searchMessages(query).catch(() => ({}));
      if (!stale) setFound({ messages: res.results || [], files: res.files || [] });
    }, 180);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, open]);

  const items = useMemo<Item[]>(
    () => [
      ...matchCommands(commands, query).map((c) => ({ key: `c:${c.id}`, group: query.trim() ? tx('Commandes', 'Commands') : c.group, icon: c.icon, title: c.label, combo: c.combo, run: c.run })),
      ...found.files.map((f) => ({
        key: `f:${f.path}`,
        group: tx('Fichiers de mémoire', 'Memory files'),
        icon: <FileText className="w-4 h-4" />,
        title: f.path,
        detail: <HighlightedSnippet text={f.snippet} />,
        run: () => onOpenFile?.(f.path),
      })),
      ...found.messages.map((r) => ({
        key: `m:${r.message_id}`,
        group: tx('Conversations', 'Chats'),
        icon: <MessageSquare className="w-4 h-4" />,
        title: r.conversation_title,
        detail: <HighlightedSnippet text={r.snippet || r.content} />,
        run: () => onSelectConversation(r.conversation_id),
      })),
    ],
    [commands, query, found, onOpenFile, onSelectConversation]
  );
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;
  const at = Math.min(active, items.length - 1);
  const pick = (i?: Item) => {
    if (!i) return;
    onClose();
    i.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-[12vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tx('Rechercher ou lancer une commande', 'Search or run a command')}
        className="w-full max-w-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-[var(--radius-dialog)] shadow-lg overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive(Math.min(items.length - 1, at + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive(Math.max(0, at - 1));
              } else if (e.key === 'Enter') pick(items[at]);
              else if (e.key === 'Tab') e.preventDefault(); // the arrows move, the focus stays here
            }}
            placeholder={tx('Aller à, créer, ou chercher dans vos conversations…', 'Go to, create, or search your chats…')}
            aria-label={tx('Rechercher ou lancer une commande', 'Search or run a command')}
            aria-controls="search-results"
            aria-activedescendant={items[at] ? `sr-${at}` : undefined}
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] !outline-none"
          />
          <button onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div ref={list} id="search-results" role="listbox" className="max-h-[52vh] overflow-y-auto p-1.5" data-testid="search-results">
          {items.length === 0 && <p className="py-8 text-center text-[13px] text-[var(--text-secondary)]">{tx('Aucun résultat. Essayez un autre mot.', 'No results. Try another word.')}</p>}
          {items.map((r, i) => (
            <React.Fragment key={r.key}>
              {items[i - 1]?.group !== r.group && <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">{r.group}</div>}
              <button
                id={`sr-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === at}
                onMouseMove={() => i !== at && setActive(i)}
                onClick={() => pick(r)}
                className={`w-full text-left px-2.5 py-1.5 rounded-[var(--radius-control)] flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] ${
                  i === at ? 'bg-[var(--bg-surface-hover)]' : ''
                }`}
              >
                <span className="mt-0.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true">
                  {r.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{r.title}</span>
                  {r.detail && <span className="block text-xs text-[var(--text-secondary)] line-clamp-2">{r.detail}</span>}
                </span>
                {r.combo && <kbd className="text-[11px] text-[var(--text-muted)]">{formatCombo(r.combo)}</kbd>}
              </button>
            </React.Fragment>
          ))}
        </div>
        <div className="px-4 py-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
          {tx('↑ ↓ pour choisir · Entrée pour ouvrir · Échap pour fermer', '↑ ↓ to choose · Enter to open · Esc to close')}
        </div>
      </div>
    </div>
  );
};
