// In the conversation of a Code session: the files the agent wants to change, and the commands that ran, as cards.
import React, { useState } from 'react';
import { Bot, Check, ChevronDown, ChevronRight, Copy, FileCode, FileDiff, RotateCcw, SquareTerminal, Undo2, Wrench, X } from 'lucide-react';
import type { CodeChange, CodeRun } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { testCounts, type Placed } from '../../lib/code';
import { spell } from '../../lib/actions';
import { DiffLines } from '../DiffLines';
import { btn, panel } from '../ui';
import type { Code } from './useCode';

const chip = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium';
const TONE = {
  good: 'text-[var(--success)] bg-[color-mix(in_oklab,var(--success)_12%,transparent)]',
  bad: 'text-[var(--danger)] bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]',
  wait: 'text-[var(--accent)] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]',
  calm: 'text-[var(--text-secondary)] bg-[var(--bg-surface)]',
};
const STATE = (s: CodeChange['status']): [string, string] =>
  ({
    pending: [tx('À valider', 'To review'), TONE.wait],
    approved: [tx('Appliquée', 'Applied'), TONE.good],
    rejected: [tx('Refusée', 'Refused'), TONE.calm],
    undone: [tx('Annulée', 'Undone'), TONE.calm],
    replaced: [tx('Remplacée', 'Replaced'), TONE.calm],
  })[s] as [string, string];

const Count: React.FC<{ added: number; removed: number }> = ({ added, removed }) => (
  <span
    className="inline-flex shrink-0 gap-1.5 text-xs font-mono-code"
    aria-label={tx(`${added} lignes ajoutées, ${removed} retirées`, `${added} lines added, ${removed} removed`)}
  >
    <span className="text-[var(--success)]">+{added}</span>
    <span className="text-[var(--danger)]">−{removed}</span>
  </span>
);

const ChangesCard: React.FC<{ changes: CodeChange[]; code: Code }> = ({ changes, code }) => {
  const waiting = changes.filter((c) => c.status === 'pending');
  const [shown, setShown] = useState<string | null>(waiting[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const settle = async (list: CodeChange[], act: 'approve' | 'reject' | 'undo') => {
    setBusy(true);
    setError('');
    try {
      for (const c of list) await api.settleChange(c.id, act);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
      code.reload();
    }
  };
  const n = changes.length;
  const mine = changes.every((c) => c.author === 'you');
  return (
    <section className={`${panel} bg-[var(--bg-elevated)] overflow-hidden`} data-testid="code-changes" aria-label={tx('Fichiers modifiés', 'Changed files')}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <FileDiff className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
        <span className="flex-1 min-w-32 text-[13px] font-medium text-[var(--text-primary)]">
          {mine
            ? tx('Votre modification', 'Your change')
            : waiting.length
              ? tx(n > 1 ? `${n} fichiers à modifier` : '1 fichier à modifier', n > 1 ? `${n} files to change` : '1 file to change')
              : tx(n > 1 ? `${n} fichiers` : '1 fichier', n > 1 ? `${n} files` : '1 file')}
        </span>
        <Count added={changes.reduce((s, c) => s + c.added, 0)} removed={changes.reduce((s, c) => s + c.removed, 0)} />
        {waiting.length > 1 && (
          <span className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void settle(waiting, 'approve')} className={btn.primary} data-testid="code-apply-all">
              <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Tout appliquer', 'Apply all')}
            </button>
            <button type="button" disabled={busy} onClick={() => void settle(waiting, 'reject')} className={btn.secondary}>
              {tx('Tout refuser', 'Refuse all')}
            </button>
          </span>
        )}
      </header>
      {error && (
        <p role="alert" className="px-3 pb-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      <ul>
        {changes.map((c) => {
          const [label, tone] = STATE(c.status);
          const on = shown === c.id;
          return (
            <li key={c.id} className="border-t border-[var(--border-subtle)]" data-testid="code-change" data-status={c.status} data-path={c.path}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => setShown(on ? null : c.id)}
                  aria-expanded={on}
                  className="flex-1 min-w-48 flex items-center gap-2 py-1 text-left"
                >
                  {on ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                  )}
                  <span className="min-w-0 break-all font-mono-code text-xs text-[var(--text-primary)]">{c.path}</span>
                  {c.created && <span className={`${chip} ${TONE.calm}`}>{tx('nouveau', 'new')}</span>}
                </button>
                <Count added={c.added} removed={c.removed} />
                {c.status === 'pending' ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void settle([c], 'approve')}
                      aria-label={tx(`Appliquer ${c.path}`, `Apply ${c.path}`)}
                      className={waiting.length > 1 ? btn.secondary : btn.primary}
                      data-testid="code-apply"
                    >
                      {tx('Appliquer', 'Apply')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void settle([c], 'reject')}
                      aria-label={tx(`Refuser ${c.path}`, `Refuse ${c.path}`)}
                      className={btn.ghost}
                      data-testid="code-refuse"
                    >
                      {tx('Refuser', 'Refuse')}
                    </button>
                  </>
                ) : (
                  <>
                    <span className={`${chip} ${tone}`}>{label}</span>
                    {c.status === 'approved' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void settle([c], 'undo')}
                        aria-label={tx(`Annuler la modification de ${c.path}`, `Undo the change to ${c.path}`)}
                        title={tx('Remet le fichier comme avant', 'Puts the file back as it was')}
                        className={btn.ghost}
                        data-testid="code-undo"
                      >
                        <Undo2 className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Revenir en arrière', 'Undo')}
                      </button>
                    )}
                  </>
                )}
              </div>
              {on && (
                <div className="px-3 pb-3 space-y-2">
                  {c.summary && <p className="text-xs text-[var(--text-secondary)]">{c.summary}</p>}
                  <DiffLines lines={c.lines} testId="code-diff" />
                  <button type="button" onClick={() => code.setOpen({ path: c.path, change: c })} className={btn.ghost} data-testid="code-open">
                    <FileCode className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Ouvrir à côté', 'Open beside')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/** What a command said, in words first. The whole output is one press away. */
const RunCard: React.FC<{ run: CodeRun }> = ({ run: r }) => {
  const [open, setOpen] = useState(false);
  const tests = r.kind === 'tests' ? testCounts(r.output) : null;
  const ok = r.code === 0;
  const verdict = tests
    ? tx(
        `${tests.passed} réussi${tests.passed > 1 ? 's' : ''} · ${tests.failed} échec${tests.failed > 1 ? 's' : ''}`,
        `${tests.passed} passed · ${tests.failed} failed`
      )
    : ok
      ? tx('Réussi', 'Succeeded')
      : tx(`Échec, code ${r.code}`, `Failed, code ${r.code}`);
  const fix = () =>
    window.dispatchEvent(
      new CustomEvent('openlab:insert-text', {
        detail: `${tx(`La commande « ${r.command} » échoue. Voici la fin de ce qu’elle affiche :`, `The command “${r.command}” fails. Here is the end of what it shows:`)}\n\n\`\`\`\n${r.output.slice(-4000).trim()}\n\`\`\`\n\n${tx('Trouve la cause et propose une correction.', 'Find the cause and propose a fix.')}`,
      })
    );
  return (
    <section className={`${panel} bg-[var(--bg-elevated)]`} data-testid="code-run" data-kind={r.kind} data-ok={ok}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
        {r.author === 'agent' ? (
          <Bot className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
        ) : (
          <SquareTerminal className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
        )}
        <span className="text-[13px] font-medium text-[var(--text-primary)]">
          {r.kind === 'tests' ? 'Tests' : r.author === 'agent' ? tx('Commande de l’agent', 'Command of the agent') : tx('Commande', 'Command')}
        </span>
        <span className={`${chip} ${ok ? TONE.good : TONE.bad}`}>
          {ok ? <Check className="w-3 h-3" aria-hidden="true" /> : <X className="w-3 h-3" aria-hidden="true" />} {verdict}
        </span>
        <span className="flex-1 min-w-24 truncate font-mono-code text-xs text-[var(--text-secondary)]" title={r.command}>
          {r.command}
        </span>
        {r.ms >= 1000 && <span className="text-xs text-[var(--text-secondary)]">{spell(r.ms)}</span>}
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={btn.ghost}>
          {open ? tx('Masquer le détail', 'Hide the details') : tx('Voir le détail', 'Show the details')}
        </button>
      </div>
      {open && (
        <div className="px-3 pb-3 space-y-2">
          <pre
            tabIndex={0}
            className="max-h-72 overflow-auto p-2.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-main)] text-xs font-mono-code whitespace-pre-wrap break-words text-[var(--text-primary)]"
          >
            {r.output.trim() || tx('Cette commande n’a rien affiché.', 'This command showed nothing.')}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void navigator.clipboard.writeText(r.output)} className={btn.ghost}>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Copier', 'Copy')}
            </button>
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('openlab:run-command', { detail: r.command }))} className={btn.ghost}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Relancer', 'Run again')}
            </button>
          </div>
        </div>
      )}
      {!ok && (
        <div className="px-3 pb-2.5">
          <button type="button" onClick={fix} className={btn.secondary} data-testid="code-fix">
            <Wrench className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Demander une correction', 'Ask for a fix')}
          </button>
        </div>
      )}
    </section>
  );
};

/** Under one message. Older runs of the same command fold into the last one. */
export const CodeCards: React.FC<{ placed?: Placed; code: Code }> = ({ placed, code }) => {
  if (!placed) return null;
  const last = new Map(placed.runs.map((r) => [`${r.author} ${r.command}`, r]));
  return (
    <div className="mt-3 space-y-2">
      {placed.changes.length > 0 && <ChangesCard changes={placed.changes} code={code} />}
      {[...last.values()].map((r) => (
        <RunCard key={r.id} run={r} />
      ))}
    </div>
  );
};
