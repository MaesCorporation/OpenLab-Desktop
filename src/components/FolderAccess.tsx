// The folder a conversation works in: chosen, asked for in one card, shown under the composer, taken back in one click.
import React, { useEffect, useState } from 'react';
import { Folder, FolderOpen, GitBranch, Loader2, Lock, X } from 'lucide-react';
import type { FolderAccess } from '../types';
import { api, getCredentials } from '../services/api';
import { appStore, useAppStore } from '../store/appStore';
import { tx } from '../i18n';
import { btn, field } from './ui';

const RECENT = 'openlab.folders';
export const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p;
export const recentFolders = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) || '[]').filter((x: unknown) => typeof x === 'string');
  } catch {
    return [];
  }
};
export function openFolder(folder: FolderAccess | null) {
  if (folder) localStorage.setItem(RECENT, JSON.stringify([folder.path, ...recentFolders().filter((p) => p !== folder.path)].slice(0, 5)));
  appStore.set({ folder, folderAsk: null });
}

/** One question: read, read and write, or no. */
export const FolderCard: React.FC = () => {
  const ask = useAppStore((s) => s.folderAsk);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [ask]);
  if (!ask) return null;
  const answer = async (access: 'read' | 'write' | null) => {
    if (ask.id) {
      // A conversation waits for this answer: the server opens the folder, and says so.
      await api.answerFolder(ask.id, ask.path, access).catch((e) => setError(e.message));
      appStore.set({ folderAsk: null });
      return;
    }
    openFolder(access ? { path: ask.path, access } : null);
  };
  return (
    <div role="alertdialog" aria-labelledby="folder-ask" data-testid="folder-card" className="max-w-3xl w-full mx-auto mb-2 px-4 py-3 rounded-[var(--radius-panel)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-sm space-y-2">
      <p id="folder-ask" className="text-[13px] font-medium text-[var(--text-primary)]">
        {tx(`Ouvrir le dossier « ${baseName(ask.path)} » pour cette discussion ?`, `Open the folder “${baseName(ask.path)}” for this conversation?`)}
      </p>
      <p className="text-xs text-[var(--text-secondary)] break-all">{ask.path}</p>
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => answer(null)} className={btn.ghost}>
          {tx('Refuser', 'Refuse')}
        </button>
        <button type="button" onClick={() => answer('read')} className={btn.secondary}>
          {tx('Lecture seule', 'Read only')}
        </button>
        <button type="button" onClick={() => answer('write')} className={btn.primary}>
          {tx('Lecture et écriture', 'Read and write')}
        </button>
      </div>
    </div>
  );
};

/** « Dossier : nom », with its access. */
export const FolderPill: React.FC = () => {
  const folder = useAppStore((s) => s.folder);
  if (!folder) return null;
  return (
    <span title={folder.path} data-testid="folder-pill" className="inline-flex items-center gap-1 pl-2 pr-0.5 py-0.5 rounded-lg bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] min-w-0 max-w-52">
      {folder.access === 'read' ? <Lock className="w-3 h-3 shrink-0" aria-label={tx('Lecture seule', 'Read only')} /> : <FolderOpen className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {/* Short of room, the word goes before the name. */}
      <span className="min-w-0 truncate shrink-[1000] whitespace-pre">{tx('Dossier : ', 'Folder: ')}</span>
      <span className="min-w-6 truncate">{baseName(folder.path)}</span>
      <button type="button" onClick={() => openFolder(null)} aria-label={tx('Fermer ce dossier', 'Close this folder')} className="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]">
        <X className="w-3 h-3" aria-hidden="true" />
      </button>
    </span>
  );
};

/** In the menu of the composer: a folder of this computer. The card then asks for reading or for writing. */
export const FolderChoice: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [typed, setTyped] = useState('');
  const [repo, setRepo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bridge = (window as any).electronAPI;
  if (getCredentials().kind !== 'app') return null;
  const ask = async (path: string) => {
    const { ok, why } = await api.checkFolder(path).catch((e) => ({ ok: false, why: e.message as string }));
    if (!ok) return setError(why);
    appStore.set({ folderAsk: { path } });
    onDone();
  };
  const row = 'w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] text-xs text-[var(--text-primary)]';
  return (
    <div className="border-t border-[var(--border-subtle)] mt-1 pt-1" data-testid="folder-choice">
      <p className="px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">{tx('Dossier de cet ordinateur', 'Folder of this computer')}</p>
      {recentFolders().map((p) => (
        <button key={p} type="button" title={p} onClick={() => ask(p)} className={row}>
          <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" /> <span className="truncate">{baseName(p)}</span>
        </button>
      ))}
      {bridge?.selectFolder ? (
        <button
          type="button"
          onClick={async () => {
            const p = await bridge.selectFolder();
            if (p) void ask(p);
          }}
          className={row}
        >
          <FolderOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {tx('Choisir un dossier…', 'Choose a folder…')}
        </button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(typed.trim());
          }}
          className="px-1.5 pb-1"
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={tx('Chemin d’un dossier…', 'Path of a folder…')} aria-label={tx('Chemin d’un dossier', 'Path of a folder')} className={`${field} !py-1 text-xs`} />
        </form>
      )}
      {repo === null ? (
        <button type="button" onClick={() => setRepo('')} className={row} data-testid="folder-clone">
          <GitBranch className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {tx('Cloner depuis GitHub…', 'Clone from GitHub…')}
        </button>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              // Theirs from the start: nothing more to ask.
              openFolder({ path: (await api.githubClone(repo.trim())).path, access: 'write' });
              onDone();
            } catch (err: any) {
              setError(err.message);
            } finally {
              setBusy(false);
            }
          }}
          className="px-1.5 pb-1 flex items-center gap-1.5"
        >
          <input autoFocus value={repo} onChange={(e) => setRepo(e.target.value)} disabled={busy} placeholder={tx('propriétaire/dépôt', 'owner/repository')} aria-label={tx('Dépôt GitHub à cloner', 'GitHub repository to clone')} className={`${field} !py-1 text-xs`} />
          {busy && <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />}
        </form>
      )}
      {error && <p role="alert" className="px-2.5 pb-1 text-[11px] text-[var(--danger)]">{error}</p>}
    </div>
  );
};
