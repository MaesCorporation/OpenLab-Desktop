// Beside a session of code: the page it makes, what it changed, and its tests. Everything here is read in the folder by
// OpenLab, never in what the model says.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, ExternalLink, FileMinus2, FilePen, FilePlus2, GitBranch, Loader2, Play, RotateCcw, RotateCw, SquareTerminal, Undo2, X } from 'lucide-react';
import type { CodeSession, DiffView, ToolCallRecord } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { GitHubBox } from './GitHubBox';
import { DiffLines, testsLabel } from './TraceBlock';
import { btn, field } from './ui';

type Tab = 'preview' | 'changes' | 'tests';
const icons = { created: FilePlus2, changed: FilePen, deleted: FileMinus2 };

const FileRow: React.FC<{ id: string; file: CodeSession['files'][number]; writes: boolean; onChange: (s: Partial<CodeSession>) => void }> = ({ id, file, writes, onChange }) => {
  const [diff, setDiff] = useState<DiffView | 'binary' | null>(null);
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (open) api.codeDiff(id, file.path).then((r) => setDiff(r.diff.binary ? 'binary' : (r.diff as DiffView)), () => setDiff('binary'));
  }, [open, id, file.path, file.added, file.removed]);
  const Icon = icons[file.status];
  return (
    <li className="border-b border-[var(--border-subtle)] last:border-0" data-testid="code-change">
      <div className="flex items-center gap-1 py-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title={file.path} className="flex-1 min-w-0 flex items-center gap-2 text-left text-[13px] text-[var(--text-primary)]">
          <ChevronRight className={`w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
          <Icon className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" aria-label={{ created: tx('Créé', 'Created'), changed: tx('Modifié', 'Changed'), deleted: tx('Supprimé', 'Deleted') }[file.status]} />
          <span className="truncate">{file.path}</span>
          <span className="ml-auto shrink-0 text-[11px]">
            <span className="text-[var(--success)]">+{file.added}</span> <span className="text-[var(--danger)]">−{file.removed}</span>
          </span>
        </button>
        {writes &&
          (sure ? (
            <button type="button" onClick={() => api.codeRestore(id, file.path).then(onChange).finally(() => setSure(false))} className="px-1.5 rounded text-[11px] text-[var(--danger)] border border-[var(--border-subtle)]">
              {file.status === 'created' ? tx('Supprimer ?', 'Delete?') : tx('Rétablir ?', 'Restore?')}
            </button>
          ) : (
            <button type="button" onClick={() => setSure(true)} title={tx('Revenir à l’état du début', 'Back to how it was at the start')} aria-label={tx(`Annuler les changements de ${file.path}`, `Undo the changes of ${file.path}`)} className={btn.icon}>
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ))}
      </div>
      {open && (diff === 'binary' ? <p className="pb-2 pl-6 text-xs text-[var(--text-secondary)]">{tx('Pas un texte : rien à comparer.', 'Not a text: nothing to compare.')}</p> : diff && <div className="pb-2"><DiffLines view={diff} short={false} /></div>)}
    </li>
  );
};

/** All the files of the folder, read on request. */
const AllFiles: React.FC<{ id: string }> = ({ id }) => {
  const [files, setFiles] = useState<string[] | null>(null);
  const [shown, setShown] = useState<{ path: string; text: string } | null>(null);
  return (
    <details className="pt-2 text-xs" onToggle={(e) => (e.target as HTMLDetailsElement).open && api.codeFiles(id).then((r) => setFiles(r.files), () => setFiles([]))}>
      <summary className="cursor-pointer w-fit text-[var(--text-secondary)] hover:text-[var(--text-primary)]">{tx('Tous les fichiers du dossier', 'All the files of the folder')}</summary>
      <ul className="pt-1 max-h-72 overflow-y-auto">
        {files?.map((f) => (
          <li key={f}>
            <button type="button" onClick={() => api.codeFile(id, f).then((r) => setShown({ path: f, text: r.text }), (e) => setShown({ path: f, text: e.message }))} className="w-full text-left truncate font-mono-code text-[11px] text-[var(--text-primary)] hover:underline">
              {f}
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <div className="mt-2 rounded-lg border border-[var(--border-subtle)]">
          <p className="flex items-center justify-between px-2 py-1 text-[var(--text-secondary)]">
            <span className="truncate">{shown.path}</span>
            <button type="button" onClick={() => setShown(null)} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </p>
          <pre tabIndex={0} className="max-h-80 overflow-auto px-2 pb-2 font-mono-code text-[11px] text-[var(--text-primary)] whitespace-pre-wrap break-words">{shown.text}</pre>
        </div>
      )}
    </details>
  );
};

const GitBox: React.FC<{ id: string; s: CodeSession; onChange: (s: Partial<CodeSession>) => void }> = ({ id, s, onChange }) => {
  const [text, setText] = useState('');
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (body: object) => {
    setBusy(true);
    setError('');
    try {
      onChange(await api.codeGit(id, body));
      setText('');
      setNaming(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!s.git.repo)
    return (
      <p className="text-xs text-[var(--text-secondary)]">
        {tx('Ce dossier n’est pas suivi par Git.', 'This folder is not tracked by Git.')}{' '}
        <button type="button" disabled={busy} onClick={() => act({ action: 'init' })} className="underline underline-offset-2 text-[var(--text-primary)]">
          {tx('Le suivre', 'Track it')}
        </button>
        {error && <span role="alert" className="block text-[var(--danger)]">{error}</span>}
      </p>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void act(naming ? { action: 'branch', name: text.trim() } : { action: 'commit', message: text });
      }}
      className="space-y-1.5"
      data-testid="code-git"
    >
      <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
        <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="font-mono-code text-[var(--text-primary)] truncate">{s.git.branch || 'HEAD'}</span>
        <button type="button" onClick={() => setNaming(!naming)} className="underline underline-offset-2">
          {naming ? tx('Annuler', 'Cancel') : tx('Nouvelle branche', 'New branch')}
        </button>
        <span className="ml-auto">{s.git.changed ? tx(`${s.git.changed} à enregistrer`, `${s.git.changed} to commit`) : tx('Tout est enregistré', 'All committed')}</span>
      </p>
      {(naming || s.git.changed > 0) && (
        <div className="flex gap-1.5">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={naming ? tx('nom-de-la-branche', 'branch-name') : tx('Ce qui a changé', 'What changed')} aria-label={naming ? tx('Nom de la branche', 'Name of the branch') : tx('Message du commit', 'Commit message')} className={`${field} !py-1 text-xs`} />
          <button type="submit" disabled={busy || !text.trim()} className={`${btn.secondary} shrink-0`}>
            {naming ? tx('Créer', 'Create') : 'Commit'}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-[var(--danger)] whitespace-pre-wrap">{error}</p>}
    </form>
  );
};

/** The last tests that ran in this conversation, by the model or by the user. */
const lastTests = (tools: ToolCallRecord[]) => tools.flatMap((t) => (t.view?.kind === 'shell' && t.view.tests ? [t.view] : [])).at(-1) || null;

export const CodePanel: React.FC<{ conversationId: string; tools: ToolCallRecord[]; busy: boolean; onClose: () => void; onTerminal: () => void }> = ({ conversationId: id, tools, busy, onClose, onTerminal }) => {
  const [s, setS] = useState<CodeSession | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [stamp, setStamp] = useState(0);
  const [own, setOwn] = useState<{ command: string; code: number | null; output: string; tests?: { passed: number; failed: number } | null } | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const merge = (patch: Partial<CodeSession>) => setS((old) => old && { ...old, ...patch });
  const load = useCallback(() => api.codeSession(id).then((r) => (setS(r), setError('')), (e) => setError(e.message)), [id]);
  const done = tools.filter((t) => t.output).length;
  // Read again when something was done, a little after: many files can be written at once.
  useEffect(() => {
    const t = setTimeout(() => void load().then(() => setStamp((n) => n + 1)), done ? 500 : 0);
    return () => clearTimeout(t);
  }, [load, done, busy]);
  useEffect(() => (setOwn(null), setTab(null)), [id]);
  const frame = useRef<HTMLIFrameElement>(null);
  if (!s && !error) return null;
  const shown = tab || (s?.url ? 'preview' : 'changes');
  const tests = own || lastTests(tools);
  const tabs: [Tab, string][] = [
    ['preview', tx('Aperçu', 'Preview')],
    ['changes', `${tx('Changements', 'Changes')}${s?.files.length ? ` ${s.files.length}` : ''}`],
    ['tests', 'Tests'],
  ];
  const runTests = async () => {
    setTesting(true);
    setError('');
    try {
      setOwn(await api.codeTests(id));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setTesting(false);
    }
  };
  return (
    <aside aria-label={tx('Session de code', 'Session of code')} data-testid="code-panel" className="w-[46%] min-w-[340px] max-w-[900px] shrink-0 h-full flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-main)]">
      <div className="shrink-0 h-11 px-3 flex items-center gap-1 border-b border-[var(--border-subtle)]">
        <div role="tablist" aria-label={tx('Session de code', 'Session of code')} className="flex gap-1">
          {tabs.map(([t, label]) => (
            <button key={t} type="button" role="tab" aria-selected={shown === t} data-tab={t} onClick={() => setTab(t)} className={`px-2.5 py-1 rounded-md text-[13px] ${shown === t ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto flex items-center">
          <button type="button" onClick={() => void load().then(() => setStamp((n) => n + 1))} title={tx('Actualiser', 'Refresh')} aria-label={tx('Actualiser', 'Refresh')} className={btn.icon}>
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          {s?.url && (
            <a href={s.url} target="_blank" rel="noreferrer noopener" title={tx('Ouvrir dans le navigateur', 'Open in the browser')} aria-label={tx('Ouvrir dans le navigateur', 'Open in the browser')} className={btn.icon}>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
          <button type="button" onClick={onTerminal} title="Terminal" aria-label="Terminal" className={btn.icon} data-testid="open-terminal">
            <SquareTerminal className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button type="button" onClick={onClose} aria-label={tx('Fermer le panneau', 'Close the panel')} className={btn.icon}>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </span>
      </div>
      {error && <p role="alert" className="px-3 py-2 text-xs text-[var(--danger)]">{error}</p>}
      {s && shown === 'preview' && (
        <div className="flex-1 min-h-0" role="tabpanel">
          {s.url ? (
            // Another port, so another origin; closed to the window, to other sites as its parent, and to downloads.
            <iframe key={`${s.url}#${stamp}`} ref={frame} src={s.url} title={tx('Aperçu', 'Preview')} sandbox="allow-scripts allow-forms allow-modals allow-same-origin" referrerPolicy="no-referrer" data-testid="code-preview" className="w-full h-full bg-white" />
          ) : (
            <p className="p-6 text-center text-[13px] text-[var(--text-secondary)]">{busy ? tx('L’aperçu s’affichera dès qu’une page existe.', 'The preview shows as soon as there is a page.') : tx('Aucune page à afficher dans ce dossier.', 'No page to show in this folder.')}</p>
          )}
        </div>
      )}
      {s && shown === 'changes' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3" role="tabpanel">
          {s.folder.access === 'write' && s.folder.there && <GitBox id={id} s={s} onChange={merge} />}
          {s.folder.there && s.git.repo && <GitHubBox key={`gh-${id}`} id={id} s={s} onChange={merge} />}
          {s.files.length ? (
            <ul>
              {s.files.map((f) => (
                <FileRow key={f.path} id={id} file={f} writes={s.folder.access === 'write'} onChange={merge} />
              ))}
            </ul>
          ) : (
            <p className="py-4 text-center text-[13px] text-[var(--text-secondary)]">
              {s.known || s.folder.access === 'read' ? tx('Rien n’a changé depuis le début de cette discussion.', 'Nothing changed since the start of this conversation.') : tx('Git n’est pas installé, ou ce dossier est trop gros : les changements ne sont pas suivis.', 'Git is not installed, or this folder is too big: the changes are not followed.')}
            </p>
          )}
          <AllFiles key={id} id={id} />
        </div>
      )}
      {s && shown === 'tests' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3" role="tabpanel">
          <div className="flex items-center gap-2">
            <button type="button" disabled={testing || !s.testCommand || s.folder.access !== 'write'} onClick={runTests} className={btn.secondary} data-testid="code-run-tests">
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : tests ? <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> : <Play className="w-3.5 h-3.5" aria-hidden="true" />} {tx('Lancer les tests', 'Run the tests')}
            </button>
            {s.testCommand && <code className="text-xs text-[var(--text-secondary)]">{s.testCommand}</code>}
          </div>
          {tests ? (
            <>
              <p className={`text-[13px] font-medium ${tests.code === 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`} data-testid="code-tests-result">
                {tests.tests ? testsLabel(tests.tests) : tests.code === 0 ? tx('La commande a réussi.', 'The command succeeded.') : tx(`La commande a échoué (code ${tests.code}).`, `The command failed (code ${tests.code}).`)}
              </p>
              <pre tabIndex={0} className="p-2 rounded-lg bg-[var(--bg-sidebar)] font-mono-code text-[11px] text-[var(--text-primary)] whitespace-pre-wrap break-words max-h-[60vh] overflow-auto">{tests.output}</pre>
            </>
          ) : (
            <p className="py-4 text-center text-[13px] text-[var(--text-secondary)]">{s.testCommand ? tx('Aucun test lancé dans cette discussion.', 'No test was run in this conversation.') : tx('Ce dossier n’a pas de commande de tests.', 'This folder has no test command.')}</p>
          )}
        </div>
      )}
    </aside>
  );
};
