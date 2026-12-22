// A file of OpenLab in its window: seen, changed, compared with its older versions, saved elsewhere. Every change
// makes a new version (server/storage/library.mjs); the one before stays.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Download,
  ExternalLink,
  Eye,
  History,
  Info,
  Maximize2,
  MessageSquareText,
  Pencil,
  Play,
  Redo2,
  Trash2,
  Undo2,
  FolderInput,
} from 'lucide-react';
import type { Attachment, FileAbout, FileModel, FileOp, FilePreviewData } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { extOf, familyOf, saveBlob, sizeOf, typeName } from '../../lib/sandbox';
import { Given, JoinedView, Viewer } from '../AttachmentViewer';
import { Sure } from '../dialog';
import { FilePreview, page } from '../FilePreview';
import { KeepFile } from '../KeepFile';
import { SandboxCard } from '../SandboxCard';
import { btn, field } from '../ui';
import { DeckEdit } from './DeckEdit';
import { DocEdit } from './DocEdit';
import { TextView } from './TextView';

export interface Opened {
  id: string;
  name: string;
  /** Joined by the user: when its original was not kept, what the model was given is shown. */
  attachment?: Attachment;
}
/** Leaves the window for the place a file comes from: App.tsx answers. */
export const goTo = (kind: string, id: string) => window.dispatchEvent(new CustomEvent('openlab:go', { detail: { kind, id } }));

const FORMATS: Record<string, string> = {
  xlsx: 'Excel',
  docx: 'Word',
  pptx: 'PowerPoint',
  pdf: 'PDF',
  csv: 'CSV',
  md: 'Markdown',
  txt: tx('Texte', 'Text'),
  html: 'HTML',
};
const day = (at: string) => new Date(at).toLocaleString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const modelName = (m: string) => m.split(':').slice(1).join(':') || m;
const DID: Record<string, () => string> = {
  opened: () => tx('ouvert', 'opened'),
  downloaded: () => tx('téléchargé', 'downloaded'),
  exported: () => tx('exporté', 'exported'),
  changed: () => tx('modifié', 'changed'),
  kept: () => tx('gardé', 'kept'),
  unpacked: () => tx('extrait dans le bac à sable', 'unpacked in the sandbox'),
  read: () => tx('lu par un modèle', 'read by a model'),
  outside: () => tx('ouvert dans une autre application', 'opened in another application'),
};
/** Programs can be inside: seen here without running them, saved, but not started from here. */
const RISKY = /^(exe|dll|msi|com|scr|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|lnk|reg|jar|app|dmg|pkg|sh|xlsm|xlsb|xls|docm|doc|pptm|ppt|iso|img)$/;
const origin = (f: FileAbout) =>
  !f.origin
    ? ''
    : {
        joined: tx('Joint à', 'Joined to'),
        chat: tx('Discussion', 'Chat'),
        study: tx('Étude', 'Study'),
        run: tx('Tâche', 'Task'),
        project: tx('Projet', 'Project'),
      }[f.origin.kind] || '';

const small = `${btn.ghost} text-xs`;
interface Editing {
  /** Each step holds what one gesture changed; those after `at` were undone. */
  steps: FileOp[][];
  at: number;
  preview: FilePreviewData;
  model: FileModel | null;
  text?: string;
}

/** What to ask of a model about this file, in one click. */
const ideas = (name: string) =>
  ({
    sheet: [
      tx('Nettoie les données : doublons, espaces, formats.', 'Clean the data: duplicates, spaces, formats.'),
      tx('Ajoute une ligne de total avec des formules.', 'Add a total row with formulas.'),
      tx('Résume ce tableau en cinq points.', 'Sum up this table in five points.'),
    ],
    word: [
      tx('Réécris-le plus clairement, sans rien inventer.', 'Rewrite it more clearly, without making anything up.'),
      tx('Corrige les fautes.', 'Correct the mistakes.'),
      tx('Résume-le en une page.', 'Sum it up on one page.'),
    ],
    slides: [tx('Raccourcis chaque diapositive.', 'Shorten each slide.'), tx('Ajoute des notes d’orateur.', 'Add speaker notes.')],
    code: [
      tx('Explique ce que fait ce code.', 'Explain what this code does.'),
      tx('Cherche les erreurs et corrige-les.', 'Look for mistakes and correct them.'),
    ],
    pdf: [tx('Résume ce document.', 'Sum up this document.'), tx('Fais-en un tableau Excel.', 'Make an Excel table of it.')],
  })[familyOf(name) as string] || [tx('Résume ce fichier.', 'Sum up this file.')];

const Ask: React.FC<{ file: FileAbout; onSent: () => void }> = ({ file, onSent }) => {
  const [text, setText] = useState('');
  const send = () => {
    window.dispatchEvent(
      new CustomEvent('openlab:ask-file', { detail: { file, text: tx(`Fichier « ${file.name} » : ${text.trim()}`, `File “${file.name}”: ${text.trim()}`) } })
    );
    onSent();
  };
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) send();
      }}
    >
      <h3 className="text-sm font-medium">{tx('Demander au modèle', 'Ask the model')}</h3>
      <div className="flex flex-wrap gap-1.5">
        {ideas(file.name).map((i) => (
          <button key={i} type="button" onClick={() => setText(i)} className={`${btn.secondary} !min-h-7 !py-1 text-left text-xs`}>
            {i}
          </button>
        ))}
      </div>
      <textarea
        autoFocus
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label={tx('Votre demande', 'Your request')}
        className={field}
        data-testid="ask-text"
      />
      <button type="submit" disabled={!text.trim()} className={btn.primary} data-testid="ask-send">
        {tx('Écrire dans la discussion', 'Write in the chat')}
      </button>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Votre demande arrive dans la discussion, avec le fichier : relisez-la, puis envoyez.',
          'Your request lands in the chat, with the file: read it again, then send it.'
        )}
      </p>
    </form>
  );
};

const Versions: React.FC<{ about: FileAbout; onOpen: (id: string) => void; onRestored: (id: string) => void }> = ({ about, onOpen, onRestored }) => {
  const [diff, setDiff] = useState<({ id: string } & Awaited<ReturnType<typeof api.fileDiff>>) | null>(null);
  const [error, setError] = useState('');
  const last = about.versions.at(-1);
  return (
    <div className="space-y-2" data-testid="file-versions">
      <h3 className="text-sm font-medium">{tx('Versions', 'Versions')}</h3>
      <ol className="space-y-1 list-none m-0 p-0">
        {[...about.versions].reverse().map((v, i, all) => {
          const before = all[i + 1];
          return (
            <li key={v.id} className={`p-2 rounded-lg ${v.id === about.id ? 'bg-[var(--bg-surface)]' : ''}`}>
              <button onClick={() => onOpen(v.id)} aria-current={v.id === about.id} className="block w-full text-left text-[13px] hover:underline">
                Version {v.version}
                {v.id === last?.id && ` · ${tx('la dernière', 'the last')}`}
              </button>
              <p className="text-xs text-[var(--text-secondary)]">
                {[v.by_user ? tx('par vous', 'by you') : v.author || (v.model && modelName(v.model)), day(v.created_at), sizeOf(v.size)]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <span className="flex flex-wrap">
                {before && (
                  <button
                    onClick={() =>
                      diff?.id === v.id
                        ? setDiff(null)
                        : api
                            .fileDiff(v.id, before.id)
                            .then((r) => setDiff({ id: v.id, ...r }))
                            .catch((e) => setError(e.message))
                    }
                    aria-expanded={diff?.id === v.id}
                    className={`${small} !px-0 !mr-3`}
                    data-testid="version-diff"
                  >
                    {tx('Ce qui a changé', 'What changed')}
                  </button>
                )}
                {v.id !== last?.id && (
                  <button
                    onClick={() =>
                      api
                        .restoreFile(v.id)
                        .then((r) => onRestored(r.file.id))
                        .catch((e) => setError(e.message))
                    }
                    className={`${small} !px-0`}
                    data-testid="version-restore"
                  >
                    {tx('Reprendre cette version', 'Go back to this version')}
                  </button>
                )}
              </span>
              {diff?.id === v.id && (
                <div tabIndex={0} className="max-h-72 overflow-auto rounded-md p-2 text-xs font-mono-code bg-[var(--bg-main)]" data-testid="diff-lines">
                  {!diff.lines && !diff.cells && <p>{tx('Trop de texte pour comparer.', 'Too much text to compare.')}</p>}
                  {(diff.cells ? !diff.cells.length : diff.lines && !diff.lines.some((l) => l.t === '+' || l.t === '-')) && (
                    <p>{tx('Les mots sont les mêmes.', 'The words are the same.')}</p>
                  )}
                  {diff.cells?.map((c) => (
                    <p key={c.where} className="break-words">
                      <span className="text-[var(--text-secondary)]">{c.where} </span>
                      <del className="text-[var(--danger)]">{c.before || tx('vide', 'empty')}</del>
                      {' → '}
                      <ins className="text-[var(--success)] no-underline">{c.after || tx('vide', 'empty')}</ins>
                    </p>
                  ))}
                  {diff.lines?.map((l, k) => (
                    <div
                      key={k}
                      className={`whitespace-pre-wrap break-words ${l.t === '+' ? 'text-[var(--success)]' : l.t === '-' ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}
                    >
                      {l.t} {l.text}
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
};

const About: React.FC<{ about: FileAbout }> = ({ about }) => (
  <div className="space-y-2">
    <h3 className="text-sm font-medium">{tx('Informations', 'Information')}</h3>
    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]" data-testid="file-about">
      {(
        [
          [tx('Nom', 'Name'), about.name],
          ['Type', typeName(about.name)],
          [tx('Taille', 'Size'), sizeOf(about.size)],
          ['Version', String(about.version)],
          [tx('Vient de', 'Comes from'), about.origin && [origin(about), about.origin.title || about.origin.project].filter(Boolean).join(tx(' : ', ': '))],
          ['Agent', about.origin?.agent],
          [tx('Fait par', 'Made by'), about.by_user ? tx('vous', 'you') : about.author !== about.origin?.agent && about.author],
          [tx('Modèle', 'Model'), about.model && modelName(about.model)],
          [tx('Projet', 'Project'), about.origin?.project],
          ['Date', new Date(about.created_at).toLocaleString(tx('fr-FR', 'en-US'))],
        ] as [string, string | undefined | null][]
      )
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-[var(--text-secondary)]">{k}</dt>
            <dd className="m-0 break-words">{v}</dd>
          </React.Fragment>
        ))}
    </dl>
    {about.journal.length > 0 && (
      <>
        <h3 className="pt-2 text-sm font-medium">{tx('Ce qui lui est arrivé', 'What happened to it')}</h3>
        <ul className="m-0 p-0 list-none text-xs text-[var(--text-secondary)] space-y-0.5">
          {about.journal.map((j, i) => (
            <li key={i}>
              {day(j.at)} · {DID[j.action]?.() || j.action} {j.who && `(${FORMATS[j.who] || j.who})`}
            </li>
          ))}
        </ul>
      </>
    )}
  </div>
);

/** One file: its actions above, itself in the middle, its versions or its story beside. */
const Inside: React.FC<{
  file: Opened;
  /** Draws the window around: the actions belong to its bar. */
  frame: (p: { actions?: React.ReactNode; line?: React.ReactNode; guard?: () => boolean; children: React.ReactNode }) => React.ReactElement;
  onLeave: () => void;
  onDeleted: () => void;
}> = ({ file, frame, onLeave, onDeleted }) => {
  const [id, setId] = useState(file.id);
  const [about, setAbout] = useState<FileAbout | null>(null);
  /** Not in the Library: a temporary chat, or an older one that kept no original. */
  const [only, setOnly] = useState(Boolean(file.attachment && !file.attachment.stored));
  const [data, setData] = useState<FilePreviewData | null>(null);
  const [edit, setEdit] = useState<Editing | null>(null);
  const [side, setSide] = useState<'' | 'versions' | 'about' | 'ask' | 'run' | 'given'>('');
  const [entry, setEntry] = useState('');
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [run, setRun] = useState('');
  const sheet = useRef(0);
  const turn = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const bad = (e: any) => setSaid({ text: e?.message || String(e), bad: true });

  const load = useCallback(() => {
    if (only) return;
    api
      .fileAbout(id)
      .then((r) => setAbout(r.file))
      .catch((e) => (file.attachment ? setOnly(true) : bad(e)));
  }, [id, only, file.attachment]);
  useEffect(load, [load]);
  // The list around says its new version: the window is already on it.
  const known = useRef<string[]>([]);
  known.current = [id, ...(about?.versions || []).map((v) => v.id)];
  useEffect(() => {
    if (!known.current.includes(file.id)) setId(file.id);
  }, [file.id]);
  useEffect(() => {
    setData(null);
    setEntry('');
  }, [id]);

  const latest = useRef({ steps: [] as FileOp[][], at: 0 });
  if (only && file.attachment) return frame({ children: <JoinedView a={file.attachment} /> });
  const name = about?.name || file.name;
  const ext = extOf(name);
  const last = about?.versions.at(-1);
  const old = Boolean(about && last && last.id !== about.id);
  const dirty = Boolean(edit && (edit.text !== undefined ? edit.text !== (edit.preview as { text?: string }).text : edit.at > 0));

  const start = async () => {
    if (!data) return;
    setBusy(true);
    setSaid(null);
    try {
      if (data.kind === 'text') setEdit({ steps: [], at: 0, preview: data, model: null, text: data.text });
      else if (data.kind === 'table') setEdit({ steps: [], at: 0, preview: data, model: null });
      else {
        // Shown as it will be saved: an older format becomes today's.
        const r = await api.tryFile(id, []);
        setEdit({ steps: [], at: 0, preview: r.preview, model: r.model });
      }
      setSide('');
      if (data.edit && data.edit !== ext && !(ext === 'markdown' && data.edit === 'md'))
        setSaid({
          text: tx(
            `Il sera enregistré en .${data.edit}, le format d’aujourd’hui. L’original reste dans les versions.`,
            `It will be saved as .${data.edit}, today’s format. The original stays in the versions.`
          ),
        });
    } catch (e) {
      bad(e);
    }
    setBusy(false);
  };
  /** The server does the change and says what the file becomes: the window never guesses. */
  const go = async (steps: FileOp[][], at: number) => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const r = await api.tryFile(id, steps.slice(0, at).flat());
      if (mine === turn.current) {
        setEdit((e) => e && { ...e, steps, at, preview: r.preview, model: r.model });
        setSaid(null);
      }
    } catch (e) {
      if (mine === turn.current) bad(e);
    }
    if (mine === turn.current) setBusy(false);
  };
  if (!busy) latest.current = { steps: edit?.steps || [], at: edit?.at || 0 };
  const onOps = (ops: FileOp[]) => {
    const steps = [...latest.current.steps.slice(0, latest.current.at), ops];
    // Two quick changes: the second one is made on top of the first, not in its place.
    latest.current = { steps, at: steps.length };
    void go(steps, steps.length);
  };
  const save = async () => {
    if (!edit) return true;
    setBusy(true);
    try {
      const { file: saved } = await api.editFile(id, edit.text !== undefined ? [{ op: 'text', text: edit.text }] : edit.steps.slice(0, edit.at).flat());
      setEdit(null);
      setId(saved.id);
      setSaid({ text: tx(`Enregistré : version ${saved.version}. L’ancienne est gardée.`, `Saved: version ${saved.version}. The one before is kept.`) });
      window.dispatchEvent(new Event('openlab:files'));
      return true;
    } catch (e) {
      bad(e);
      return false;
    } finally {
      setBusy(false);
      setLeaving(false);
    }
  };
  const download = async () => {
    try {
      saveBlob(entry ? await api.fileEntry(id, entry) : await api.file(id, 'save'), entry || name);
    } catch (e) {
      bad(e);
    }
  };
  const exportTo = async (to: string) => {
    setBusy(true);
    try {
      saveBlob(await api.exportFile(id, to, sheet.current), `${name.replace(/\.[^.]*$/, '')}.${to}`);
    } catch (e) {
      bad(e);
    }
    setBusy(false);
  };
  const outside = async () => {
    const r = await (window as any).electronAPI.openOutside(id, name).catch((e: Error) => e.message);
    setSaid(
      r
        ? { text: r, bad: true }
        : {
            text: tx(
              'Une copie est ouverte dans votre application. Ce que vous y changez ne revient pas ici.',
              'A copy is open in your application. What you change there does not come back here.'
            ),
          }
    );
  };
  const from = about?.origin;
  const place =
    from &&
    (from.kind === 'run'
      ? { kind: 'chat', id: from.conversation_id || '' }
      : from.kind === 'joined'
        ? { kind: 'chat', id: from.id }
        : from.kind === 'project'
          ? { kind: 'project', id: from.project_id }
          : { kind: from.kind, id: from.id });
  const program = /^(py|js|mjs|cjs)$/.test(ext);
  const icon = (label: string, Icon: typeof Info, onClick: () => void, more: { on?: boolean; testId?: string } = {}) => (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={more.on}
      data-testid={more.testId}
      className={`${btn.icon} !w-8 !h-8 ${more.on ? 'bg-[var(--bg-surface-hover)] !text-[var(--text-primary)]' : ''}`}
    >
      <Icon className="w-4 h-4" aria-hidden="true" />
    </button>
  );
  const open = (s: typeof side) => setSide(side === s ? '' : s);

  const actions = edit ? (
    <>
      {edit.text === undefined && (
        <>
          <button onClick={() => go(edit.steps, edit.at - 1)} disabled={!edit.at || busy} className={small} data-testid="file-undo">
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Annuler', 'Undo')}
          </button>
          <button
            onClick={() => go(edit.steps, edit.at + 1)}
            disabled={edit.at >= edit.steps.length || busy}
            className={small}
            aria-label={tx('Rétablir', 'Redo')}
            title={tx('Rétablir', 'Redo')}
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </>
      )}
      <button onClick={save} disabled={!dirty || busy} className={`${btn.primary} !min-h-7 !py-1 text-xs m-0.5`} data-testid="file-save">
        {tx('Enregistrer une nouvelle version', 'Save a new version')}
      </button>
      <button onClick={() => (dirty ? setLeaving(true) : setEdit(null))} className={small} data-testid="file-quit">
        {tx('Quitter la modification', 'Stop editing')}
      </button>
    </>
  ) : (
    <>
      {entry && (
        <button onClick={() => setEntry('')} className={small} data-testid="entry-back">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> {tx('L’archive', 'The archive')}
        </button>
      )}
      {!entry && data?.edit && !old && (
        <button onClick={start} disabled={busy} className={small} data-testid="file-edit">
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Modifier', 'Edit')}
        </button>
      )}
      <button onClick={download} className={small} aria-label={tx(`Télécharger ${entry || name}`, `Download ${entry || name}`)} data-testid="made-download">
        <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Télécharger', 'Download')}
      </button>
      {!entry && about && (
        <>
          {about.targets.length > 0 && (
            <select
              value=""
              disabled={busy}
              onChange={(e) => exportTo(e.target.value)}
              aria-label={tx('Télécharger dans un autre format', 'Download in another format')}
              className="min-h-8 px-1 rounded-[var(--radius-control)] bg-transparent text-xs text-[var(--text-secondary)]"
              data-testid="file-export"
            >
              <option value="">{tx('Exporter', 'Export')}</option>
              {about.targets.map((t) => (
                <option key={t} value={t}>
                  {FORMATS[t] || t.toUpperCase()}
                </option>
              ))}
            </select>
          )}
          <KeepFile name={name} onKeep={(projectId) => api.keepFile(id, projectId)} onKept={(text) => setSaid({ text })} />
          <button onClick={() => open('ask')} aria-pressed={side === 'ask'} className={small} data-testid="file-ask">
            <Bot className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Demander', 'Ask')}
          </button>
          {program && !old && (
            <button
              onClick={async () => {
                setBusy(true);
                setSaid(null);
                try {
                  const r = await api.runFile(id);
                  if (r.runId) {
                    setRun(r.runId);
                    setSide('run');
                  } else setSaid({ text: r.message, bad: true });
                } catch (e) {
                  bad(e);
                }
                setBusy(false);
              }}
              disabled={busy}
              className={small}
              title={tx('Dans le bac à sable : une boîte fermée', 'In the sandbox: a closed box')}
              data-testid="file-run"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Exécuter', 'Run')}
            </button>
          )}
          {ext === 'zip' && data?.kind === 'list' && ['chat', 'joined', 'study', 'run'].includes(from?.kind || '') && (
            <Sure
              label={tx('Extraire dans le bac à sable', 'Unpack in the sandbox')}
              icon={<FolderInput className="w-3.5 h-3.5" aria-hidden="true" />}
              confirm={tx('Extraire', 'Unpack')}
              consequence={tx(
                'Les fichiers vont dans la boîte fermée de cette discussion, pas sur votre ordinateur. Rien n’est lancé.',
                'The files go in the closed box of this chat, not on your computer. Nothing is run.'
              )}
              onConfirm={() =>
                api
                  .unpackFile(id)
                  .then((r) =>
                    setSaid({
                      text: `${tx(`${r.files} fichiers extraits dans ${r.folder}.`, `${r.files} files unpacked in ${r.folder}.`)}${r.left.length ? ` ${tx('Laissés de côté :', 'Left out:')} ${r.left.slice(0, 5).join(', ')}` : ''}`,
                    })
                  )
                  .catch(bad)
              }
            />
          )}
          {icon(tx(`Versions (${about.versions.length})`, `Versions (${about.versions.length})`), History, () => open('versions'), {
            on: side === 'versions',
            testId: 'file-history',
          })}
          {icon(tx('Informations', 'Information'), Info, () => open('about'), { on: side === 'about', testId: 'file-info' })}
          {file.attachment &&
            icon(tx('Ce que le modèle en a reçu', 'What the model was given of it'), Eye, () => open('given'), { on: side === 'given', testId: 'file-given' })}
          {place?.id &&
            icon(tx('Ouvrir l’origine', 'Open where it comes from'), MessageSquareText, () => (goTo(place.kind, place.id), onLeave()), {
              testId: 'file-origin',
            })}
          {(window as any).electronAPI?.openOutside &&
            !RISKY.test(ext) &&
            icon(tx('Ouvrir dans mon application', 'Open in my application'), ExternalLink, outside, { testId: 'file-outside' })}
        </>
      )}
      {icon(
        tx('Plein écran', 'Full screen'),
        Maximize2,
        () => void (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen().catch(() => {})),
        { testId: 'file-full' }
      )}
      {about && !entry && (
        <Sure
          label={tx('Supprimer', 'Delete')}
          ariaLabel={`${tx('Supprimer', 'Delete')} ${name}`}
          iconOnly
          icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
          consequence={
            about.versions.length > 1
              ? tx(
                  `« ${name} » et ses ${about.versions.length} versions seront effacés, sans retour possible.`,
                  `“${name}” and its ${about.versions.length} versions will be erased, for good.`
                )
              : tx(`« ${name} » sera effacé, sans retour possible.`, `“${name}” will be erased, for good.`)
          }
          onConfirm={() =>
            api
              .deleteFile(id)
              .then(() => {
                window.dispatchEvent(new Event('openlab:files'));
                onDeleted();
              })
              .catch(bad)
          }
        />
      )}
    </>
  );

  const line = about && (
    <>
      <span data-testid="file-line">
        {[
          entry && tx(`dans ${name}`, `in ${name}`),
          typeName(entry || name),
          !entry && sizeOf(about.size),
          !entry && (about.version > 1 || old) && `version ${about.version}${old ? tx(' (ancienne)', ' (old)') : ''}`,
          from && [origin(about), from.title || from.project].filter(Boolean).join(tx(' : ', ': ')),
          from?.agent,
          about.by_user ? about.version > 1 && tx('modifié par vous', 'changed by you') : about.author || (about.model && modelName(about.model)),
          day(about.created_at),
        ]
          .filter((x, i, all) => x && all.indexOf(x) === i)
          .join(' · ')}
      </span>
      {!entry && RISKY.test(ext) && (
        <span className="text-[var(--warning)]" data-testid="file-risky">
          {/^(xls|doc|ppt|xl|do)/.test(ext)
            ? tx('Ce format peut contenir des macros : elles ne sont jamais lancées ici.', 'This format can hold macros: they are never run here.')
            : tx(
                'Ce type de fichier peut lancer un programme : ouvrez-le seulement si vous savez d’où il vient.',
                'This type of file can start a program: open it only if you know where it comes from.'
              )}
        </span>
      )}
      {said && (
        <span role={said.bad ? 'alert' : 'status'} className={said.bad ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]'} data-testid="file-said">
          {said.text}
        </span>
      )}
      {leaving && (
        <span
          role="alertdialog"
          aria-label={tx('Modifications non enregistrées', 'Changes not saved')}
          className="flex flex-wrap items-center gap-2 text-[var(--text-primary)]"
          data-testid="file-leaving"
        >
          {tx('Vos modifications ne sont pas enregistrées.', 'Your changes are not saved.')}
          <button onClick={save} className={`${btn.primary} !min-h-7 !py-1 text-xs`}>
            {tx('Enregistrer', 'Save')}
          </button>
          <button
            onClick={() => {
              setEdit(null);
              setLeaving(false);
              setSaid(null);
            }}
            className={`${btn.danger} !min-h-7 !py-1 text-xs`}
            data-testid="file-drop"
          >
            {tx('Les abandonner', 'Drop them')}
          </button>
          <button onClick={() => setLeaving(false)} className={`${btn.ghost} !min-h-7 !py-1 text-xs`}>
            {tx('Continuer', 'Keep editing')}
          </button>
        </span>
      )}
    </>
  );

  const shown =
    edit?.text !== undefined ? (
      <TextView text={edit.text} name={name} className={page} onText={(text) => setEdit({ ...edit, text })} />
    ) : edit?.model?.kind === 'document' ? (
      <DocEdit model={edit.model} onOps={onOps} className={`${page} !max-w-4xl !overflow-hidden`} />
    ) : edit?.model?.kind === 'deck' && edit.preview.kind === 'slides' ? (
      <DeckEdit model={edit.model} data={edit.preview} onOps={onOps} className={page.replace('max-w-5xl', 'max-w-6xl')} />
    ) : (
      <FilePreview
        key={id + entry}
        file={{ id, name }}
        entry={entry}
        onEntry={setEntry}
        given={edit?.preview}
        onOp={edit ? (o) => onOps([o]) : undefined}
        onSheet={(n) => (sheet.current = n)}
        onData={setData}
        onScanned={() => (
          <button onClick={() => open('ask')} className={btn.secondary}>
            {tx('Le faire lire par un modèle qui voit', 'Have it read by a model that sees')}
          </button>
        )}
      />
    );

  return frame({
    actions,
    line,
    guard: () => {
      if (!dirty) return true;
      setLeaving(true);
      return false;
    },
    children: (
      <div ref={box} className="flex h-full w-full min-w-0 flex-col gap-3 md:flex-row" aria-busy={busy}>
        <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center">{shown}</div>
        {side && about && (
          <aside
            className="w-full md:w-80 shrink-0 max-h-[50%] md:max-h-full overflow-y-auto rounded-xl p-4 bg-[var(--bg-elevated)] text-[var(--text-primary)]"
            data-testid="file-side"
          >
            {side === 'versions' && <Versions about={about} onOpen={setId} onRestored={(n) => (setId(n), window.dispatchEvent(new Event('openlab:files')))} />}
            {side === 'about' && <About about={about} />}
            {side === 'given' && file.attachment && <Given a={file.attachment} />}
            {side === 'ask' && <Ask file={about} onSent={onLeave} />}
            {side === 'run' && run && <SandboxCard key={run} runId={run} shown />}
          </aside>
        )}
      </div>
    ),
  });
};

export const FileWindow: React.FC<{ files: Opened[]; index: number; onMove: (index: number) => void; onClose: () => void }> = ({
  files,
  index,
  onMove,
  onClose,
}) => {
  const f = files[index];
  if (!f) return null;
  return (
    <Inside
      key={index}
      file={f}
      onLeave={onClose}
      onDeleted={onClose}
      frame={({ children, ...rest }) => (
        <Viewer names={files.map((x) => x.name.split('/').pop()!)} index={index} onMove={onMove} onClose={onClose} {...rest}>
          {children}
        </Viewer>
      )}
    />
  );
};
