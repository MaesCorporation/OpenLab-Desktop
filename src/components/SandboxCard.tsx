// A program that ran, or is running, in the closed box: what it does, what it printed, the files it made.
import React, { useCallback, useEffect, useState } from 'react';
import { Box, Download, RotateCw, Square } from 'lucide-react';
import type { SandboxRun } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { spell } from '../lib/actions';
import { languageName, saveBlob, sizeOf, statusName, wallsName } from '../lib/sandbox';
import { KeepFile } from './KeepFile';
import { btn, panel } from './ui';
import { FileLogo } from './FileLogo';

const small = `${btn.ghost} text-xs`;

/** Follows the events of the server about the boxes. */
export function useSandboxEvents(on: (msg: { type: string; runId?: string; output?: string }) => void) {
  useEffect(() => {
    const f = (e: Event) => on((e as CustomEvent).detail);
    window.addEventListener('openlab:sandbox', f);
    return () => window.removeEventListener('openlab:sandbox', f);
  }, [on]);
}

/** The runs already seen: when an answer is finished, its card is drawn again at once, without a hole while it loads. */
const known = new Map<string, SandboxRun>();

/** `joined`: this file is with the answer, in the conversation. The card only names it: it proves that the program ran.
 * `redone`: another program came after it: its errors are folded. `shown`: the user has just run it, to see. */
export const SandboxCard: React.FC<{ runId: string; joined?: (name: string) => boolean; redone?: boolean; shown?: boolean }> = ({ runId, joined, redone, shown }) => {
  const [id, setId] = useState(runId);
  const [run, setRun] = useState<SandboxRun | null>(known.get(runId) || null);
  const [said, setSaid] = useState('');
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api
        .sandboxRun(id)
        .then((r) => {
          known.set(id, r.run);
          if (known.size > 50) known.delete(known.keys().next().value!);
          setRun(r.run);
        })
        .catch(() => {
          known.delete(id);
          setRun(null);
        }),
    [id]
  );
  useEffect(() => {
    load();
  }, [load]);
  useSandboxEvents(
    useCallback(
      (m) => {
        if (m.runId && m.runId !== id) return;
        if (m.type === 'sandbox_output') setRun((r) => r && { ...r, output: m.output || '' });
        else load();
      },
      [id, load]
    )
  );
  if (!run) return null;
  const running = run.status === 'running';
  const refused = [...new Set(run.requests.filter((r) => !r.ok).map((r) => r.host))];
  const inAnswer = joined ? run.files.filter((f) => joined(f.name)) : [];
  const here = run.files.filter((f) => !inAnswer.includes(f));
  const reached = [...new Set(run.requests.filter((r) => r.ok).map((r) => r.host))];

  const again = async (agreed = false) => {
    setBusy(true);
    setSaid('');
    setAsk('');
    try {
      const r = await api.sandboxAgain(run.id, agreed);
      if (r.ask) setAsk(r.ask);
      else if (r.run) setId(r.run.id);
    } catch (e: any) {
      setSaid(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={`${panel} my-3 text-[13px]`}
      data-testid="sandbox-card"
      data-status={run.status}
      aria-label={tx('Programme exécuté dans le bac à sable', 'Program run in the sandbox')}
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
        <Box className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)] min-w-0 break-words">
          {run.why || tx(`Programme ${languageName(run.language)}`, `${languageName(run.language)} program`)}
        </span>
        <span className="ml-auto flex items-center gap-1">
          {running ? (
            <button onClick={() => api.sandboxStop(run.id).catch((e) => setSaid(e.message))} className={small} data-testid="sandbox-stop">
              <Square className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
            </button>
          ) : (
            ['python', 'javascript', 'shell'].includes(run.language) && (
              <button onClick={() => again()} disabled={busy} className={small} data-testid="sandbox-again">
                <RotateCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" /> {tx('Relancer', 'Run again')}
              </button>
            )
          )}
        </span>
        <p
          className={`basis-full text-xs ${run.status === 'failed' || run.status === 'stopped' ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}
          aria-live="polite"
          data-testid="sandbox-status"
        >
          {[statusName(run), !running && spell(run.ms), wallsName(run.isolation)].filter(Boolean).join(' · ')}
        </p>
      </header>

      {ask && (
        <div
          className="mx-3 mb-2 p-2 rounded-[var(--radius-control)] border border-[var(--warning)]"
          role="alertdialog"
          aria-label={tx('Votre accord', 'Your agreement')}
        >
          <p className="text-[var(--text-primary)]">{tx(`Relancer va ${ask}.`, `Running it again will ${ask}.`)}</p>
          <div className="flex gap-2 pt-2">
            <button onClick={() => again(true)} className={btn.primary}>
              {tx('Lancer cette fois', 'Run this once')}
            </button>
            <button onClick={() => setAsk('')} className={btn.secondary}>
              {tx('Refuser', 'Deny')}
            </button>
          </div>
        </div>
      )}

      {inAnswer.length > 0 && (
        <p className="px-3 pb-2 text-xs text-[var(--text-secondary)] break-words" data-testid="sandbox-joined">
          {tx('Joints à la réponse : ', 'Joined to the answer: ')}
          {inAnswer.map((f) => f.name).join(', ')}
        </p>
      )}
      {here.length > 0 && (
        <ul className="px-3 pb-1" aria-label={tx('Fichiers créés', 'Files made')}>
          {here.map((f) => (
            <li key={f.name} className="flex flex-wrap items-center gap-x-2 border-t border-[var(--border-subtle)] py-1" data-testid="sandbox-file">
              <FileLogo name={f.name} small />
              <span className="min-w-0 break-all text-[var(--text-primary)]">{f.name}</span>
              <span className="text-xs text-[var(--text-secondary)]">{sizeOf(f.size)}</span>
              {f.there ? (
                <span className="ml-auto flex flex-wrap items-center">
                  <button
                    onClick={() =>
                      api
                        .sandboxFile(run.id, f.name)
                        .then((b) => saveBlob(b, f.name))
                        .catch((e) => setSaid(e.message))
                    }
                    className={small}
                    aria-label={tx(`Enregistrer ${f.name}`, `Save ${f.name}`)}
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Enregistrer', 'Save')}
                  </button>
                  <KeepFile name={f.name} onKeep={(projectId) => api.keepSandboxFile(run.id, f.name, projectId)} onKept={setSaid} />
                </span>
              ) : (
                <span className="ml-auto text-xs text-[var(--text-secondary)]">{tx('boîte vidée', 'box emptied')}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {(refused.length > 0 || reached.length > 0) && (
        <p className="px-3 pb-2 text-xs text-[var(--text-secondary)]" data-testid="sandbox-hosts">
          {[
            reached.length > 0 && tx(`Sites joints : ${reached.join(', ')}.`, `Sites reached: ${reached.join(', ')}.`),
            refused.length > 0 && tx(`Sites refusés : ${refused.join(', ')}.`, `Sites refused: ${refused.join(', ')}.`),
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
      {said && (
        <p role="status" className="px-3 pb-2 text-xs text-[var(--text-secondary)]">
          {said}
        </p>
      )}
      {(running || run.output) && (
        <details className="px-3 pb-2" open={running || shown || (run.status !== 'succeeded' && !redone)}>
          <summary className="cursor-pointer min-h-6 text-xs text-[var(--text-secondary)]">{tx('Ce qu’il a affiché', 'What it printed')}</summary>
          <pre
            className="max-h-56 overflow-auto p-2 rounded-[var(--radius-control)] bg-[var(--bg-surface)] text-xs font-mono-code text-[var(--text-primary)] whitespace-pre-wrap break-words"
            tabIndex={0}
          >
            {run.output || '…'}
          </pre>
        </details>
      )}
      <details className="px-3 pb-2">
        <summary className="cursor-pointer min-h-6 text-xs text-[var(--text-secondary)]">
          {tx('Voir le programme', 'Show the program')} ({languageName(run.language)})
        </summary>
        <pre
          className="max-h-72 overflow-auto p-2 rounded-[var(--radius-control)] bg-[var(--bg-surface)] text-xs font-mono-code text-[var(--text-primary)] whitespace-pre-wrap break-words"
          tabIndex={0}
        >
          {run.code}
        </pre>
      </details>
    </section>
  );
};

/** The program in progress in a chat, before the answer is written. */
export const LiveSandbox: React.FC<{ owner: string }> = ({ owner }) => {
  const [id, setId] = useState('');
  const look = useCallback(
    () =>
      api
        .sandboxRuns(owner)
        .then((r) => setId(r.runs[0]?.status === 'running' ? r.runs[0].id : ''))
        .catch(() => {}),
    [owner]
  );
  useEffect(() => {
    look();
  }, [look]);
  useSandboxEvents(
    useCallback(
      (m) => {
        if (m.type === 'sandbox_updated') look();
      },
      [look]
    )
  );
  return id ? <SandboxCard key={id} runId={id} /> : null;
};
