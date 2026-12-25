import React, { useEffect, useRef, useState } from 'react';
import { SquareTerminal, ChevronDown, ChevronUp, Square, Trash2 } from 'lucide-react';
import { api } from '../services/api';

import { tx } from '../i18n';
interface Line {
  kind: 'cmd' | 'out' | 'err' | 'info';
  text: string;
}

const MAX_LINES = 4000;

/**
 * Code mode terminal. Commands typed here are run by you, in the workspace folder,
 * never by the model. Each command is its own process; `cd` changes the folder.
 * What it said is kept with the session, as a card of the conversation.
 */
export const TerminalPanel: React.FC<{ folder: string; sessionId?: string; testCommand?: string }> = ({ folder, sessionId = '', testCommand = '' }) => {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState('');
  const [cwd, setCwd] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [hIdx, setHIdx] = useState(-1);
  const outRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open || !folder) return;
    api
      .getTerminal(sessionId)
      .then((r) => setCwd(r.cwd))
      .catch(() => {});
  }, [open, folder, sessionId]);

  useEffect(() => {
    outRef.current?.scrollTo({ top: outRef.current.scrollHeight });
  }, [lines]);

  useEffect(() => () => abortRef.current?.abort(), []);
  // "Run the tests", clicked in the code view: the command shows here, with its output, as if typed.
  const runRef = useRef<(given?: string) => void>(() => {});
  useEffect(() => {
    const on = (e: Event) => {
      setOpen(true);
      runRef.current(String((e as CustomEvent).detail || ''));
    };
    window.addEventListener('openlab:run-command', on);
    return () => window.removeEventListener('openlab:run-command', on);
  }, []);

  const push = (kind: Line['kind'], text: string) =>
    setLines((prev) => {
      const next = [...prev];
      // Append to the previous block of the same kind so output reads naturally.
      const last = next[next.length - 1];
      if (last && last.kind === kind && kind !== 'cmd') next[next.length - 1] = { kind, text: last.text + text };
      else next.push({ kind, text });
      return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next;
    });

  const run = async (given?: string) => {
    const command = (given ?? input).trim();
    if (!command || busy) return;
    if (command === 'clear' || command === 'cls') {
      setLines([]);
      setInput('');
      return;
    }
    setHistory((h) => [...h.filter((x) => x !== command), command].slice(-100));
    setHIdx(-1);
    setInput('');
    push('cmd', `${cwd || folder}> ${command}`);
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await api.streamTerminal(
        { command, sessionId, tests: command === testCommand },
        (ev) => {
          if (ev.type === 'start') setRunningId(ev.id);
          else if (ev.type === 'out') push('out', ev.data);
          else if (ev.type === 'err') push('err', ev.data);
          else if (ev.type === 'cwd') setCwd(ev.cwd);
          else if (ev.type === 'exit' && ev.code !== 0) push('info', tx(`[code de sortie ${ev.code}]\n`, `[exit code ${ev.code}]\n`));
        },
        ctrl.signal
      );
    } catch (e: any) {
      if (e?.name !== 'AbortError') push('err', `${e?.message || e}\n`);
    } finally {
      setBusy(false);
      setRunningId(null);
    }
  };
  runRef.current = run;

  const stop = async () => {
    if (runningId) await api.killTerminal(runningId).catch(() => {});
  };

  return (
    <section className="border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col" aria-label="Terminal" data-testid="terminal-panel">
      <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)]">
        <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 hover:text-[var(--text-primary)]" aria-expanded={open}>
          <SquareTerminal size={14} /> Terminal
          {open ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </button>
        {open && (
          <>
            <span className="truncate font-mono-code text-[11px] text-[var(--text-muted)]" title={cwd}>
              {cwd}
            </span>
            <span className="flex-1" />
            {busy && (
              <button
                onClick={stop}
                className="flex items-center gap-1 text-[var(--danger)] hover:underline"
                aria-label={tx('Arrêter la commande', 'Stop the command')}
              >
                <Square size={11} /> {tx('Arrêter', 'Stop')}
              </button>
            )}
            <button onClick={() => setLines([])} aria-label={tx('Effacer le terminal', 'Clear the terminal')} className="p-1 hover:text-[var(--text-primary)]">
              <Trash2 size={12} />
            </button>
          </>
        )}
      </div>
      {open && (
        <div className="h-64 flex flex-col">
          {!folder ? (
            <p className="px-3 py-4 text-xs text-[var(--text-muted)]">
              {tx('Ouvrez d’abord un dossier, à gauche.', 'First open a folder, on the left.')}
            </p>
          ) : (
            <>
              <div
                ref={outRef}
                className="flex-1 overflow-auto px-3 py-2 font-mono-code text-[11px] leading-relaxed whitespace-pre-wrap break-all"
                role="log"
                aria-live="polite"
              >
                {lines.length === 0 && (
                  <p className="text-[var(--text-muted)]">
                    {tx(
                      'Les commandes s’exécutent dans le dossier de travail, sur votre ordinateur. Le modèle n’a pas accès à ce terminal.',
                      'Commands run in the working folder, on your computer. The model has no access to this terminal.'
                    )}
                  </p>
                )}
                {lines.map((l, i) => (
                  <div
                    key={i}
                    className={
                      l.kind === 'cmd'
                        ? 'text-[var(--accent)] mt-1'
                        : l.kind === 'err'
                          ? 'text-[var(--danger)]'
                          : l.kind === 'info'
                            ? 'text-[var(--text-muted)]'
                            : 'text-[var(--text-primary)]'
                    }
                  >
                    {l.text}
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 border-t border-[var(--border-subtle)]">
                <span className="font-mono-code text-[11px] text-[var(--accent)]">&gt;</span>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') run();
                    else if (e.key === 'ArrowUp' && history.length) {
                      e.preventDefault();
                      const i = hIdx < 0 ? history.length - 1 : Math.max(0, hIdx - 1);
                      setHIdx(i);
                      setInput(history[i]);
                    } else if (e.key === 'ArrowDown' && hIdx >= 0) {
                      e.preventDefault();
                      const i = hIdx + 1;
                      if (i >= history.length) {
                        setHIdx(-1);
                        setInput('');
                      } else {
                        setHIdx(i);
                        setInput(history[i]);
                      }
                    } else if (e.key === 'c' && e.ctrlKey && busy) {
                      e.preventDefault();
                      stop();
                    }
                  }}
                  readOnly={busy}
                  placeholder={
                    busy
                      ? tx('Commande en cours… (Ctrl+C pour arrêter)', 'Command running… (Ctrl+C to stop)')
                      : tx('Tapez une commande puis Entrée', 'Type a command, then Enter')
                  }
                  aria-label={tx('Commande du terminal', 'Terminal command')}
                  spellCheck={false}
                  className="flex-1 min-h-6 bg-transparent font-mono-code text-[11px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
