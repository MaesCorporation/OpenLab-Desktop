// The Markdown files of an agent: the pieces they are read, edited and compared with. The fields and the file say the
// same thing: changing one changes the other, and nothing is written before the user saves. When a file was changed
// elsewhere on the same subject, both versions are shown and the user chooses. They are all edited in one page.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowRight, FileText, FolderOpen, History, Loader2 } from 'lucide-react';
import type { AgentFileConflict, AgentFiles, DiffLine } from '../../../../types';
import { api } from '../../../../services/api';
import { tx, txMap } from '../../../../i18n';
import { DiffLines } from '../../../DiffLines';
import { MessageMarkdown } from '../../../MessageMarkdown';
import { btn, panel } from '../../../ui';
import type { Spec } from '../shared';
import { note } from './ui';

/** What is sent to ask the files of these fields. */
export const asked = (s: Spec, id: string) => ({
  id: id || undefined,
  name: s.name,
  mission: s.mission,
  personality: s.personality,
  system: s.system,
  tool_notes: s.tool_notes,
  options: s.options,
  helpers: s.helpers,
});
/** Words still being typed, or being read: what turns them into fields. Null once done. */
export type Hold = (key: string, read: (() => Promise<void>) | null) => void;
interface Files {
  state: AgentFiles | null;
  error: string;
  /** A text typed by the user becomes fields. @returns what was not understood */
  write: (key: string, text: string) => Promise<string[]>;
  settle: (c: AgentFileConflict, keep: 'mine' | 'theirs') => Promise<void>;
  /** The last words typed are read before anything is saved. */
  hold: Hold;
  agentId: string;
  /** Leads to a file, in the page that holds them all. */
  goTo: (key: string) => void;
}
const Context = createContext<Files | null>(null);
export const FilesProvider = Context.Provider;
export const useFileSet = () => useContext(Context)!;

/**
 * @param follow like `set`, without saying that the user changed something
 * @param now the fields at this very moment, for what comes back later
 */
export function useFiles(p: {
  spec: Spec;
  now: React.RefObject<Spec>;
  set: (patch: Partial<Spec>) => void;
  follow: (patch: Partial<Spec>) => void;
  hold: Hold;
  agentId: string;
  stamp: number;
  goTo: (key: string) => void;
}): Files {
  const { spec, now, set, follow, hold, agentId, stamp, goTo } = p;
  const [state, setState] = useState<AgentFiles | null>(null);
  const [error, setError] = useState('');
  const turn = useRef(0);
  const what = JSON.stringify([asked(spec, agentId), spec.files, spec.versions]);
  useEffect(() => {
    const mine = ++turn.current;
    const t = setTimeout(
      async () => {
        try {
          const r = await api.agentFiles(asked(spec, agentId), spec.files, agentId ? spec.versions : null);
          if (mine !== turn.current) return;
          setError('');
          setState(r);
          // Changed in the folder, and not here: the fields follow it at once.
          if (r.followed.length)
            follow({
              ...(r.spec as Partial<Spec>),
              versions: r.versions,
              files: Object.fromEntries(Object.entries(spec.files).filter(([k]) => !r.followed.includes(k))),
            });
        } catch (e: any) {
          if (mine === turn.current) setError(e.message || String(e));
        }
      },
      state ? 200 : 0
    );
    return () => clearTimeout(t);
  }, [what, stamp]);

  const write = async (key: string, text: string) => {
    const r = await api.readAgentFile(asked(now.current, agentId), key, text);
    set({ ...(r.spec as Partial<Spec>), files: { ...now.current.files, [key]: text } });
    return r.problems;
  };
  const settle = async (c: AgentFileConflict, keep: 'mine' | 'theirs') => {
    try {
      const versions = c.waiting
        ? (await api.settleAgentFile(agentId, c.key, keep)).agent.versions
        : { ...now.current.versions, [c.key]: state!.latest![c.key] };
      if (keep === 'theirs') {
        const r = await api.readAgentFile(asked(now.current, agentId), c.key, c.theirs);
        const { [c.key]: _, ...files } = now.current.files;
        (c.waiting ? follow : set)({ ...(r.spec as Partial<Spec>), files });
      }
      follow({ versions });
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  return { state, error, write, settle, hold, agentId, goTo };
}

/** Both versions, side by side. Nothing is written until one is chosen. */
export const TwoVersions: React.FC<{ name: string; mine: string; theirs: string; onKeep: (which: 'mine' | 'theirs') => void }> = ({
  name,
  mine,
  theirs,
  onKeep,
}) => (
  <div
    role="alertdialog"
    aria-label={tx(`Deux versions de ${name}`, `Two versions of ${name}`)}
    data-testid="file-conflict"
    className="p-3 rounded-[var(--radius-panel)] border border-[var(--warning)] space-y-3"
  >
    <p className="text-[13px] text-[var(--text-primary)]">
      <strong className="font-semibold">{tx(`${name} a changé des deux côtés.`, `${name} changed on both sides.`)}</strong>{' '}
      {tx('Choisissez la version à garder. Rien n’est écrasé en attendant.', 'Choose the version to keep. Nothing is overwritten meanwhile.')}
    </p>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {(
        [
          ['mine', tx('Dans OpenLab', 'In OpenLab'), mine, tx('Garder celle d’OpenLab', 'Keep the one of OpenLab')],
          ['theirs', tx('Dans le dossier', 'In the folder'), theirs, tx('Garder celle du dossier', 'Keep the one of the folder')],
        ] as const
      ).map(([which, title, text, keep]) => (
        <section key={which} className="min-w-0 space-y-2">
          <h4 className="text-xs font-medium text-[var(--text-primary)]">{title}</h4>
          <pre
            tabIndex={0}
            data-version={which}
            className="h-44 overflow-auto p-2 rounded-[var(--radius-control)] bg-[var(--bg-surface)] text-xs font-mono-code whitespace-pre-wrap break-words text-[var(--text-primary)]"
          >
            {text}
          </pre>
          <button type="button" onClick={() => onKeep(which)} className={btn.secondary} data-testid={`keep-${which}`}>
            {keep}
          </button>
        </section>
      ))}
    </div>
  </div>
);

/** A text without its hidden notes, read once from start to end: what is left holds no opening mark. */
const withoutComments = (t: string) =>
  t
    .split('<!--')
    .map((part, k) => (k ? part.split('-->').slice(1).join('-->') : part))
    .join('');
const withoutHead = (t: string) => t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

/** The text as it reads: no hidden note, and titles smaller than those of this page. */
export const Seen: React.FC<{ text: string }> = ({ text }) => {
  const seen = withoutHead(withoutComments(text))
    .replace(/^#{1,2} /gm, '#### ')
    .trim();
  // Only titles waiting for their text.
  const empty = !seen.replace(/^#+ .*$/gm, '').trim();
  return (
    <div className="prose-chat prose-small max-h-96 overflow-y-auto" tabIndex={0} data-testid="file-preview">
      {!empty ? <MessageMarkdown content={seen} /> : <p className={note}>{tx('Encore vide.', 'Still empty.')}</p>}
    </div>
  );
};

const WHO = txMap({
  app: ['écrit par OpenLab', 'written by OpenLab'],
  you: ['écrit par vous', 'written by you'],
  file: ['modifié dans le dossier', 'changed in the folder'],
});

/** Earlier versions of a file: what changed since, and going back to one. */
export const Earlier: React.FC<{
  load: () => Promise<{ n: number; at: string; author: string }[]>;
  open: (n: number) => Promise<{ content: string; lines: DiffLine[] | null }>;
  onBack: (content: string) => void;
  stamp?: unknown;
  empty: string;
}> = ({ load, open, onBack, stamp, empty }) => {
  const [list, setList] = useState<{ n: number; at: string; author: string }[] | null>(null);
  const [shown, setShown] = useState<{ n: number; content: string; lines: DiffLine[] | null } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    load()
      .then(setList)
      .catch((e) => setError(e.message));
  }, [stamp]);
  if (error) return <p className="text-xs text-[var(--danger)]">{error}</p>;
  if (!list) return null;
  if (list.length < 2) return <p className={note}>{empty}</p>;
  return (
    <ol
      className="max-h-96 overflow-y-auto divide-y divide-[var(--border-subtle)]"
      data-testid="file-history"
      tabIndex={0}
      aria-label={tx('Versions du fichier', 'Versions of the file')}
    >
      {list.map((v, i) => (
        <li key={v.n} className="py-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-primary)]">
            <span className="flex-1 min-w-40">
              {new Date(v.at).toLocaleString(tx('fr-FR', 'en-US'), { dateStyle: 'medium', timeStyle: 'short' })}
              <span className={note}>
                {' '}
                · {WHO[v.author] || v.author}
                {i === 0 && ` · ${tx('actuelle', 'current')}`}
              </span>
            </span>
            {i > 0 && (
              <button
                type="button"
                aria-expanded={shown?.n === v.n}
                onClick={async () => {
                  if (shown?.n === v.n) return setShown(null);
                  try {
                    setShown({ n: v.n, ...(await open(v.n)) });
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
                className={btn.ghost}
              >
                {tx('Différences', 'Differences')}
              </button>
            )}
          </div>
          {shown?.n === v.n && (
            <div className="space-y-2">
              <p className={note}>{tx('Ce qui a changé depuis cette version :', 'What changed since this version:')}</p>
              <DiffLines lines={shown.lines} testId="file-diff" />
              <button type="button" onClick={() => onBack(shown.content)} className={btn.secondary} data-testid="file-back">
                {tx('Revenir à cette version', 'Go back to this version')}
              </button>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
};

export type View = 'see' | 'edit' | 'past';
/** The name a file is known by: a specialist's says whose it is. */
export const fileName = (key: string, spec: Pick<Spec, 'helpers'>) => {
  const [of, name] = key.includes('/') ? key.split('/') : ['', key];
  return of ? `${spec.helpers.find((h) => h.id === of)?.name || of} · ${name}.md` : `${name}.md`;
};

/** In a section: the files that say the same thing as its fields. They are edited in one place only. */
export const FileLink: React.FC<{ files: string[] }> = ({ files }) => {
  const { goTo } = useFileSet();
  return (
    <p className={`flex flex-wrap items-center gap-x-1 gap-y-1 px-1 pt-1 ${note}`} data-testid="file-links">
      <FileText className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Aussi en Markdown :', 'Also in Markdown:')}
      {files.map((k) => (
        <button key={k} type="button" data-link={k} onClick={() => goTo(k)} className={`${btn.ghost} !min-h-7 !px-1.5 !py-0.5 text-xs`}>
          {k.split('/').at(-1)}.md <ArrowRight className="w-3 h-3" aria-hidden="true" />
        </button>
      ))}
    </p>
  );
};

/** A file opened: how it reads, its text, its versions. */
export const FilePanel: React.FC<{
  id: string;
  name: string;
  state?: React.ReactNode;
  view?: View;
  onView?: (v: View) => void;
  folder?: () => void;
  children: React.ReactNode;
}> = ({ id, name, state, view, onView, folder, children }) => (
  <section data-testid="markdown-file" data-file={id} className={`${panel} bg-[var(--bg-elevated)]`} aria-label={name}>
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 border-b border-[var(--border-subtle)]">
      <FileText className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{name}</h3>
      <span className={`min-w-0 truncate ${note}`} data-testid="file-state">
        {state}
      </span>
      <span className="ml-auto flex flex-wrap items-center gap-2">
        {onView && (
          <span className="segments" role="group" aria-label={tx(`Voir ${name}`, `See ${name}`)}>
            {(
              [
                ['see', tx('Aperçu', 'Preview')],
                ['edit', tx('Modifier', 'Edit')],
                ['past', tx('Historique', 'History')],
              ] as const
            ).map(([v, label]) => (
              <button key={v} type="button" data-view={v} data-on={view === v} aria-pressed={view === v} onClick={() => onView(v)}>
                {v === 'past' && <History className="w-3.5 h-3.5" aria-hidden="true" />}
                {label}
              </button>
            ))}
          </span>
        )}
        {folder && (
          <button type="button" onClick={folder} className={btn.ghost} data-testid="file-folder">
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Ouvrir le dossier', 'Open the folder')}
          </button>
        )}
      </span>
    </header>
    <div className="p-4 space-y-3">{children}</div>
  </section>
);

export const editor =
  'w-full p-3 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[13px] leading-relaxed font-mono-code text-[var(--text-primary)]';

/** The state of a file that waits for « Save », in a few words. */
export const draftState = (state: AgentFiles | null, key: string, agentId: string): [string, 'ok' | 'wait' | 'warn' | ''] => {
  const file = state?.files.find((f) => f.key === key);
  if (state?.conflicts.some((c) => c.key === key)) return [tx('deux versions : à vous de choisir', 'two versions: yours to choose'), 'warn'];
  if (file?.changes) return [tx('modifié, pas encore enregistré', 'changed, not saved yet'), 'wait'];
  if (file?.exists) return [tx('à jour', 'up to date'), 'ok'];
  return agentId ? ['', ''] : [tx('écrit à la création de l’agent', 'written when the agent is created'), ''];
};

/** AGENT.md, SOUL.md, TOOLS.md, TESTS.md, and those of each specialist: part of the draft until the user saves. */
export const MarkdownFile: React.FC<{ file: string; label: string; help?: string }> = ({ file: key, label, help }) => {
  const { state, error, write, settle, hold, agentId } = useFileSet();
  const [view, setView] = useState<View>('see');
  const [typed, setTyped] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [refused, setRefused] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const last = useRef('');
  const pending = useRef<(() => Promise<void>) | null>(null);
  const focused = useRef(false);
  const file = state?.files.find((f) => f.key === key);
  const conflict = state?.conflicts.find((c) => c.key === key);

  const wait = (read: (() => Promise<void>) | null) => {
    pending.current = read;
    hold(key, read);
  };
  const send = (text: string) => {
    clearTimeout(timer.current);
    // Saving during the reading waits for its end.
    let done: Promise<void>;
    const reading = () => done;
    done = (async () => {
      try {
        const said = await write(key, text);
        // A word typed meanwhile is read in its turn.
        if (last.current === text) setProblems(said);
        setRefused('');
      } catch (e: any) {
        setRefused(e.message || String(e));
      }
      if (pending.current === reading) wait(null);
    })();
    wait(reading);
    return done;
  };
  const type = (text: string) => {
    last.current = text;
    setTyped(text);
    clearTimeout(timer.current);
    wait(() => send(text));
    timer.current = setTimeout(() => void send(text), 350);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // The fields changed under it: the words of the file follow, unless the user is writing in it.
  useEffect(() => {
    if (!focused.current && !pending.current) setTyped(null);
  }, [file?.text]);

  const [said, tone] = draftState(state, key, agentId);
  return (
    <div className="space-y-2">
      {conflict && <TwoVersions name={label} mine={conflict.mine} theirs={conflict.theirs} onKeep={(which) => void settle(conflict, which)} />}
      <FilePanel
        id={key}
        name={label}
        state={<span className={tone === 'warn' ? 'text-[var(--warning)]' : ''}>{said}</span>}
        view={view}
        onView={setView}
        folder={file?.exists ? () => void api.openFileFolder(file.path).catch((e) => setRefused(e.message)) : undefined}
      >
        {help && <p className={note}>{help}</p>}
        {(error || refused) && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {refused || error}
          </p>
        )}
        {!file ? (
          !error && <Loader2 className="w-4 h-4 animate-spin text-[var(--text-secondary)]" aria-label={tx('Chargement', 'Loading')} />
        ) : view === 'see' ? (
          <Seen text={file.text} />
        ) : view === 'edit' ? (
          <>
            <textarea
              rows={18}
              spellCheck
              value={typed ?? file.text}
              aria-label={label}
              data-testid={`file-text-${key}`}
              onFocus={() => (focused.current = true)}
              onChange={(e) => type(e.target.value)}
              onBlur={() => {
                focused.current = false;
                void pending.current?.();
              }}
              className={editor}
            />
            {problems.length > 0 ? (
              <ul role="status" data-testid="file-problems" className="space-y-1 text-xs text-[var(--warning)]">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : (
              <p className={note}>
                {tx(
                  'Les réglages suivent ce que vous écrivez ici. Rien n’est enregistré avant « Enregistrer ».',
                  'The settings follow what you write here. Nothing is saved before “Save”.'
                )}
              </p>
            )}
          </>
        ) : (
          <div className="space-y-4">
            {file.changes && (
              <section className="space-y-1.5" data-testid="file-unsaved">
                <h4 className="text-xs font-medium text-[var(--text-primary)]">{tx('Ce qui sera enregistré', 'What will be saved')}</h4>
                <DiffLines lines={file.changes} />
              </section>
            )}
            {agentId && (
              <Earlier
                stamp={file.saved}
                load={async () => (await api.fileHistory(file.path)).versions}
                open={(n) => api.fileVersion(file.path, n)}
                onBack={(content) => (setView('edit'), void send(content))}
                empty={tx(
                  'Une seule version pour l’instant : chaque enregistrement garde la précédente.',
                  'Only one version so far: each save keeps the one before.'
                )}
              />
            )}
            {!agentId && <p className={note}>{tx('Les versions commencent à la création de l’agent.', 'Versions start when the agent is created.')}</p>}
          </div>
        )}
      </FilePanel>
    </div>
  );
};
