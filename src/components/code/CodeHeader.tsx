// Above a Code session: where we are, the branch and the last commit, what waits, the tests.
import React from 'react';
import { ChevronRight, Folder, GitBranch, GitCommitHorizontal, PanelLeft, Play, Plus } from 'lucide-react';
import { tx } from '../../i18n';
import { baseName } from '../../lib/code';
import { btn } from '../ui';
import type { Code } from './useCode';

export const CodeHeader: React.FC<{ code: Code; title: string; streaming: boolean; side: boolean; onSide: () => void; onNew: () => void }> = ({
  code,
  title,
  streaming,
  side,
  onSide,
  onNew,
}) => {
  const { info, session } = code;
  const folder = session?.folder || code.folder;
  const gone = Boolean(folder) && (session ? !session.exists : !info.exists);
  const waiting = session?.changes.filter((c) => c.status === 'pending').length || 0;
  return (
    <header
      className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 border-b border-[var(--border-subtle)] text-[13px]"
      data-testid="code-header"
    >
      <button
        type="button"
        onClick={onSide}
        aria-pressed={side}
        aria-label={tx('Afficher les sessions', 'Show the sessions')}
        title={side ? tx('Masquer les sessions', 'Hide the sessions') : tx('Afficher les sessions', 'Show the sessions')}
        className={btn.icon}
      >
        <PanelLeft className="w-4 h-4" aria-hidden="true" />
      </button>
      <span className="flex-1 basis-56 min-w-0 flex items-center gap-1.5">
        <Folder className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="shrink-0 max-w-[45%] truncate text-[var(--text-secondary)]" title={folder}>
          {folder ? baseName(folder) : tx('Aucun dossier', 'No folder')}
        </span>
        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="truncate font-medium text-[var(--text-primary)]" title={title}>
          {title || tx('Nouvelle session', 'New session')}
        </span>
        {(streaming || waiting > 0) && (
          <span
            role="status"
            data-testid="code-state"
            className="shrink-0 px-1.5 py-0.5 rounded-md text-[11px] font-medium text-[var(--accent)] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]"
          >
            {streaming ? tx('en cours', 'working') : tx(`${waiting} à valider`, `${waiting} to review`)}
          </span>
        )}
      </span>
      {gone ? (
        <span role="alert" className="text-xs text-[var(--danger)]">
          {tx('Ce dossier n’existe plus. La discussion reste lisible.', 'This folder no longer exists. The conversation stays readable.')}
        </span>
      ) : (
        info.branch && (
          <span className="flex items-center gap-3 text-xs text-[var(--text-secondary)]" data-testid="code-git">
            <span className="inline-flex items-center gap-1" title={tx('Branche Git du dossier', 'Git branch of the folder')}>
              <GitBranch className="w-3.5 h-3.5" aria-hidden="true" /> <span className="font-mono-code text-[var(--text-primary)]">{info.branch}</span>
            </span>
            {info.commit && (
              <span
                className="hidden xl:inline-flex items-center gap-1 max-w-56"
                title={tx(`Dernier commit : ${info.commit.subject}`, `Last commit: ${info.commit.subject}`)}
              >
                <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> <span className="font-mono-code">{info.commit.hash}</span>{' '}
                <span className="hidden min-[1700px]:inline truncate">{info.commit.subject}</span>
              </span>
            )}
            <span title={tx('Fichiers modifiés depuis le dernier commit', 'Files changed since the last commit')}>
              {info.changed ? tx(`${info.changed} non commité${info.changed > 1 ? 's' : ''}`, `${info.changed} not committed`) : tx('à jour', 'clean')}
            </span>
          </span>
        )
      )}
      {folder && !gone && (
        <button
          type="button"
          disabled={!info.testCommand}
          title={info.testCommand || tx('Aucune commande de tests trouvée dans ce dossier', 'No test command found in this folder')}
          onClick={() => window.dispatchEvent(new CustomEvent('openlab:run-command', { detail: info.testCommand }))}
          className={btn.secondary}
          data-testid="code-run-tests"
        >
          <Play className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Lancer les tests', 'Run the tests')}
        </button>
      )}
      <button type="button" onClick={onNew} className={btn.primary} data-testid="code-new">
        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Nouvelle session', 'New session')}
      </button>
    </header>
  );
};
