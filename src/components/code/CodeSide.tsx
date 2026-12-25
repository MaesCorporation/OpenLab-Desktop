// Left of a Code session: the sessions, by folder, or the files of the open folder.
import React, { useEffect, useMemo, useState } from 'react';
import { Archive, ArchiveRestore, ChevronDown, ChevronRight, FileCode, Folder, FolderOpen, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react';
import type { Conversation } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { baseName, groupSessions, sameFolder } from '../../lib/code';
import { ago } from '../agents/shared';
import { Sure } from '../dialog';
import { btn, field } from '../ui';

interface Props {
  conversations: Conversation[];
  activeId: string | null;
  folder: string;
  busy: Set<string>;
  onOpen: (id: string) => void;
  onNew: (folder?: string) => void;
  onFolder: (folder: string) => void;
  onChange: (id: string, patch: { pinned?: boolean; archived?: boolean }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onFile: (path: string) => void;
}
interface Node {
  name: string;
  path: string;
  type: 'dir' | 'file';
  children?: Node[];
}

const line = 'w-full flex items-center gap-2 px-2 py-1.5 rounded-[var(--radius-control)] text-[13px] text-left';

const Tree: React.FC<{ node: Node; onFile: (p: string) => void }> = ({ node, onFile }) => {
  const [open, setOpen] = useState(false);
  if (node.type === 'file')
    return (
      <button
        type="button"
        onClick={() => onFile(node.path)}
        className={`${line} !py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]`}
        data-testid="code-file"
      >
        <FileCode className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{node.name}</span>
      </button>
    );
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`${line} !py-1 text-[var(--text-primary)] hover:bg-[var(--bg-surface)]`}
      >
        {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
        <span className="truncate">{node.name}</span>
      </button>
      {open && (
        <div className="ml-3.5 pl-1.5 border-l border-[var(--border-subtle)]">
          {node.children?.map((c) => (
            <Tree key={c.path} node={c} onFile={onFile} />
          ))}
        </div>
      )}
    </div>
  );
};

export const CodeSide: React.FC<Props> = ({ conversations, activeId, folder, busy, onOpen, onNew, onFolder, onChange, onDelete, onFile }) => {
  const [tab, setTab] = useState<'sessions' | 'files'>('sessions');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Set<string>>(new Set());
  const [archived, setArchived] = useState(false);
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const [tree, setTree] = useState<Node[]>([]);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const pickFolder = (window as any).electronAPI?.selectFolder;

  // The words of the messages too, not only the titles.
  useEffect(() => {
    if (query.trim().length < 3) return setFound(new Set());
    let live = true;
    const t = setTimeout(
      () =>
        api
          .searchMessages(query.trim())
          .then((r) => live && setFound(new Set(r.results.map((x) => x.conversation_id))))
          .catch(() => {}),
      250
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);
  useEffect(() => {
    if (tab !== 'files' || !folder) return;
    api
      .getCodeTree()
      .then((r) => setTree(r.tree || []))
      .catch((e) => (setTree([]), setError(e.message)));
  }, [tab, folder]);

  const groups = useMemo(() => groupSessions(conversations, { query, found, archived, open: folder }), [conversations, query, found, archived, folder]);
  const put = useMemo(() => conversations.filter((c) => c.mode === 'code' && !c.agent_id && c.archived).length, [conversations]);
  const choose = async () => {
    const f = await pickFolder();
    if (f) onFolder(f);
  };

  return (
    <aside
      className="w-[270px] shrink-0 h-full border-r border-[var(--border-subtle)] bg-[var(--bg-main)] flex flex-col"
      aria-label={tx('Sessions de code', 'Code sessions')}
      data-testid="code-side"
    >
      <div className="p-3 space-y-2">
        <div className="segments w-full !grid grid-cols-2" role="group" aria-label={tx('Afficher', 'Show')}>
          {(
            [
              ['sessions', 'Sessions'],
              ['files', tx('Fichiers', 'Files')],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" data-on={tab === id} aria-pressed={tab === id} onClick={() => setTab(id)} data-testid={`code-tab-${id}`}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'sessions' && (
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tx('Rechercher une session', 'Search a session')}
              aria-label={tx('Rechercher une session', 'Search a session')}
              className={`${field} !pl-8 !py-1.5 !text-[13px]`}
              data-testid="code-search"
            />
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
        {tab === 'files' ? (
          !folder ? (
            <p className="p-3 text-[13px] text-[var(--text-secondary)]">{tx('Ouvrez un dossier pour voir ses fichiers.', 'Open a folder to see its files.')}</p>
          ) : (
            <>
              {error && (
                <p role="alert" className="px-2 text-xs text-[var(--danger)]">
                  {error}
                </p>
              )}
              {tree.map((n) => (
                <Tree key={n.path} node={n} onFile={onFile} />
              ))}
            </>
          )
        ) : (
          <>
            {!groups.length && (
              <p className="p-3 text-[13px] text-[var(--text-secondary)]">
                {query
                  ? tx('Aucune session ne correspond.', 'No session matches.')
                  : archived
                    ? tx('Aucune session archivée.', 'No archived session.')
                    : tx('Ouvrez un dossier : vos sessions s’y rangeront.', 'Open a folder: your sessions will be kept there.')}
              </p>
            )}
            {groups.map((g) => {
              const key = g.folder || '-';
              const current = Boolean(folder) && sameFolder(g.folder, folder);
              const open = Boolean(query.trim()) || !(shut[key] ?? !current);
              return (
                <section key={key} className="mb-1" data-testid="code-folder" data-folder={g.name}>
                  <div className="group flex items-center">
                    <button
                      type="button"
                      onClick={() => setShut({ ...shut, [key]: open })}
                      aria-expanded={open}
                      title={g.folder}
                      className={`${line} flex-1 min-w-0 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)]`}
                    >
                      {open ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                      )}
                      {current ? (
                        <FolderOpen className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                      ) : (
                        <Folder className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                      )}
                      <span className="flex-1 truncate">{g.name || tx('Sans dossier', 'No folder')}</span>
                      <span className="text-xs font-normal text-[var(--text-secondary)]">{g.sessions.length}</span>
                    </button>
                    {g.folder && !archived && (
                      <button
                        type="button"
                        onClick={() => onNew(g.folder)}
                        aria-label={tx(`Nouvelle session dans ${g.name}`, `New session in ${g.name}`)}
                        title={tx('Nouvelle session ici', 'New session here')}
                        className={btn.icon}
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {open && (
                    <ul className="ml-4 pl-1.5 border-l border-[var(--border-subtle)]">
                      {!g.sessions.length && (
                        <li className="px-2 py-1.5 text-xs text-[var(--text-secondary)]">{tx('Pas encore de session.', 'No session yet.')}</li>
                      )}
                      {g.sessions.map((c) => (
                        <li
                          key={c.id}
                          data-testid="code-session"
                          className={`group relative rounded-[var(--radius-control)] ${c.id === activeId ? 'bg-[color-mix(in_oklab,var(--accent)_9%,transparent)]' : 'hover:bg-[var(--bg-surface)]'}`}
                        >
                          <button
                            type="button"
                            onClick={() => onOpen(c.id)}
                            aria-current={c.id === activeId ? 'true' : undefined}
                            className="w-full px-2 py-1.5 text-left"
                          >
                            <span className="flex items-center gap-1.5 text-[13px] text-[var(--text-primary)]">
                              {c.pinned && <Pin className="w-3 h-3 shrink-0 text-[var(--accent)]" aria-label={tx('Épinglée', 'Pinned')} />}
                              <span className="truncate">{c.title}</span>
                            </span>
                            <span className="block text-xs text-[var(--text-secondary)]">
                              {busy.has(c.id) ? tx('en cours…', 'working…') : ago(c.updated_at)}
                            </span>
                          </button>
                          <span className="absolute right-1 bottom-0.5 hidden group-hover:flex group-focus-within:flex items-center rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                            <button
                              type="button"
                              onClick={() => void onChange(c.id, { pinned: !c.pinned })}
                              aria-label={c.pinned ? tx(`Détacher ${c.title}`, `Unpin ${c.title}`) : tx(`Épingler ${c.title}`, `Pin ${c.title}`)}
                              title={c.pinned ? tx('Détacher', 'Unpin') : tx('Épingler', 'Pin')}
                              className={btn.icon}
                              data-testid="code-pin"
                            >
                              {c.pinned ? <PinOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Pin className="w-3.5 h-3.5" aria-hidden="true" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onChange(c.id, { archived: !c.archived })}
                              aria-label={c.archived ? tx(`Reprendre ${c.title}`, `Bring back ${c.title}`) : tx(`Archiver ${c.title}`, `Archive ${c.title}`)}
                              title={c.archived ? tx('Sortir des archives', 'Bring back') : tx('Archiver', 'Archive')}
                              className={btn.icon}
                              data-testid="code-archive"
                            >
                              {c.archived ? (
                                <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <Sure
                              label={tx('Supprimer', 'Delete')}
                              ariaLabel={tx(`Supprimer ${c.title}`, `Delete ${c.title}`)}
                              iconOnly
                              icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                              consequence={tx(
                                'La discussion et son historique seront effacés. Vos fichiers restent comme ils sont.',
                                'The conversation and its history will be erased. Your files stay as they are.'
                              )}
                              onConfirm={() => onDelete(c.id)}
                            />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            {(put > 0 || archived) && (
              <button
                type="button"
                onClick={() => setArchived(!archived)}
                aria-pressed={archived}
                className={`${line} mt-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]`}
                data-testid="code-archived"
              >
                <Archive className="w-3.5 h-3.5" aria-hidden="true" />{' '}
                {archived ? tx('Revenir aux sessions', 'Back to the sessions') : tx(`Archivées (${put})`, `Archived (${put})`)}
              </button>
            )}
          </>
        )}
      </div>

      <div className="p-3 border-t border-[var(--border-subtle)]">
        {pickFolder ? (
          <button type="button" onClick={() => void choose()} className={`${btn.secondary} w-full`} data-testid="code-open-folder">
            <FolderOpen className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />{' '}
            {folder ? tx('Ouvrir un autre dossier', 'Open another folder') : tx('Ouvrir un dossier', 'Open a folder')}
          </button>
        ) : (
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && typed.trim() && onFolder(typed.trim())}
            placeholder={folder ? baseName(folder) : tx('Chemin du dossier, puis Entrée', 'Path of the folder, then Enter')}
            aria-label={tx('Chemin du dossier', 'Path of the folder')}
            className={`${field} !py-1.5 !text-[13px]`}
          />
        )}
      </div>
    </aside>
  );
};
