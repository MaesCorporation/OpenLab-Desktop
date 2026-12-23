// Documents and notes of a project, and which of them the models may read.
import React, { useEffect, useRef, useState } from 'react';
import { FileText, Mic, NotebookPen, Square, Trash2, Upload } from 'lucide-react';
import type { LibraryFile, Project, ProjectDocument } from '../../types';
import { toBase64 } from '../../lib/attachments';
import { startRecording, type Recording } from '../../lib/recorder';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { Sure } from '../dialog';
import { ProjectKnowledgeSearch } from '../ProjectKnowledgeSearch';
import { btn, EmptyState, field, panel } from '../ui';
import { Failure, row, rowButton } from './shared';
import { FileLogo } from '../FileLogo';
import { FileList } from '../files/FileList';
import { FileWindow } from '../files/FileWindow';

const MAX_BYTES = 20 * 1024 * 1024;
const NOTE = 'text/x-openlab-note';

interface Note {
  id?: string;
  title: string;
  content: string;
  /** A recording just made, not saved yet. */
  wav?: string;
  audio_id?: string;
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** The sound of a voice note. Read from this computer only. */
const Sound: React.FC<{ note: Note }> = ({ note }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let made = '';
    let here = true;
    const show = (b: Blob) => {
      if (!here) return;
      made = URL.createObjectURL(b);
      setUrl(made);
    };
    if (note.wav) show(new Blob([bytesOf(note.wav)], { type: 'audio/wav' }));
    else if (note.audio_id)
      api
        .original(note.audio_id)
        .then((b) => b && show(new Blob([b], { type: 'audio/wav' })))
        .catch(() => {});
    return () => {
      here = false;
      URL.revokeObjectURL(made);
    };
  }, [note.wav, note.audio_id]);
  return url ? <audio controls src={url} aria-label={tx('Écouter la note vocale', 'Listen to the voice note')} className="w-full h-10" data-testid="note-sound" /> : null;
};

const NoteForm: React.FC<{ projectId: string; note: Note; onClose: () => void; onStartChat: (text: string) => void }> = ({ projectId, note, onClose, onStartChat }) => {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [error, setError] = useState('');
  const save = async () => {
    let audio_id: string | undefined;
    if (note.wav) {
      audio_id = crypto.randomUUID();
      await api.saveOriginal(audio_id, new Blob([bytesOf(note.wav)]));
    }
    await api.saveNote(projectId, { id: note.id, title, content, audio_id });
  };
  const then = (next: () => void) => async () => {
    setError('');
    try {
      await save();
      onClose();
      next();
    } catch (err: any) {
      setError(err.message || String(err));
    }
  };
  return (
    <form
      className={`${panel} p-3 space-y-2`}
      data-testid="note-form"
      onSubmit={(e) => {
        e.preventDefault();
        void then(() => {})();
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx('Titre', 'Title')} aria-label={tx('Titre de la note', 'Title of the note')} className={field} />
      {(note.wav || note.audio_id) && <Sound note={note} />}
      <textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} aria-label={tx('Texte de la note', 'Text of the note')} className={field} />
      <Failure message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        {(note.wav || note.audio_id) && (
          <>
            <button type="button" disabled={!content.trim()} onClick={then(() => window.dispatchEvent(new CustomEvent('openlab:new-task', { detail: { name: title, prompt: content, project_id: projectId } })))} className={btn.ghost}>
              {tx('En faire une tâche', 'Make it a task')}
            </button>
            <button type="button" disabled={!content.trim()} onClick={then(() => onStartChat(tx(`Fais une page HTML claire à partir de cette note :\n\n${content}`, `Make a clear HTML page from this note:\n\n${content}`)))} className={btn.ghost}>
              {tx('En faire un artéfact', 'Make it an artifact')}
            </button>
          </>
        )}
        <button type="button" onClick={onClose} className={btn.secondary}>
          {tx('Annuler', 'Cancel')}
        </button>
        <button type="submit" disabled={!title.trim() || !content.trim()} className={btn.primary}>
          {tx('Enregistrer', 'Save')}
        </button>
      </div>
    </form>
  );
};

/** Speaks, reads what was understood, corrects it, then keeps it. */
const VoiceNote: React.FC<{ onReady: (n: Note) => void; onError: (m: string) => void }> = ({ onReady, onError }) => {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const rec = useRef<Recording | null>(null);
  useEffect(() => () => rec.current?.cancel(), []);
  const toggle = async () => {
    onError('');
    try {
      if (phase === 'idle') {
        if (!(await api.transcribeReady()).ready) throw new Error(tx('Installez d’abord la dictée : Paramètres › Modèles locaux.', 'Install dictation first: Settings › Local models.'));
        rec.current = await startRecording();
        return setPhase('recording');
      }
      const wav = await rec.current!.stop();
      rec.current = null;
      if (!wav) throw new Error(tx('Je n’ai rien entendu. Vérifiez le micro.', 'I heard nothing. Check the microphone.'));
      setPhase('transcribing');
      const { text } = await api.transcribe(wav);
      onReady({ title: tx(`Note vocale du ${new Date().toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}`, `Voice note of ${new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`), content: text, wav });
      setPhase('idle');
    } catch (e: any) {
      setPhase('idle');
      onError(e?.name === 'NotAllowedError' ? tx('Accès au micro refusé. Autorisez-le dans les réglages du système.', 'Microphone access denied. Allow it in your system settings.') : e?.message || String(e));
    }
  };
  return (
    <button type="button" onClick={toggle} disabled={phase === 'transcribing'} data-testid="voice-note" aria-pressed={phase === 'recording'} className={phase === 'recording' ? btn.danger : btn.secondary}>
      {phase === 'recording' ? <Square className="w-4 h-4 fill-current" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
      {phase === 'recording' ? tx('Micro ouvert : terminer', 'Microphone open: finish') : phase === 'transcribing' ? tx('Transcription ici…', 'Transcribing here…') : tx('Note vocale', 'Voice note')}
    </button>
  );
};

export const Documents: React.FC<{ project: Project; onRefresh: (projects: Project[]) => void; onStartChat: (text: string) => void }> = ({ project: p, onRefresh, onStartChat }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy: boolean; message: string; error: boolean }>({ busy: false, message: '', error: false });
  const [note, setNote] = useState<Note | null>(null);
  const [open, setOpen] = useState<{ id: string; content: string } | null>(null);
  const [error, setError] = useState('');
  const attempt = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  // The files themselves: those added here, and those that the chats, agents and studies of the project made.
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [showing, setShowing] = useState<LibraryFile | null>(null);
  useEffect(() => {
    const load = () =>
      api
        .files({ project: p.id })
        .then((r) => setFiles(r.files))
        .catch(() => {});
    void load();
    window.addEventListener('openlab:files', load);
    return () => window.removeEventListener('openlab:files', load);
  }, [p.id, p.documents.length]);

  /** The text is taken from the file by the server; the file itself stays with the project. */
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setState({ busy: true, message: '', error: false });
    const notes: string[] = [];
    let failed = false;
    for (const file of files) {
      try {
        if (file.size > MAX_BYTES)
          throw new Error(tx('trop lourd (20 Mo au maximum). Ajoutez plutôt les pages ou les feuilles utiles, ou joignez-le à une discussion.', 'too large (20 MB at most). Add the useful pages or sheets instead, or join it to a chat.'));
        const res: any = await api.uploadProjectDoc(p.id, { filename: file.name, mimeType: file.type, dataBase64: await toBase64(file) });
        onRefresh(res.projects);
        window.dispatchEvent(new Event('openlab:files'));
        const d = res.document;
        if (!d) {
          notes.push(tx(`${file.name} : gardé dans le projet, mais pas lu par les modèles. ${res.why}`, `${file.name}: kept in the project, but not read by the models. ${res.why}`));
          continue;
        }
        notes.push(
          tx(
            `${file.name} : ${d.chunksCount} passage${d.chunksCount > 1 ? 's indexés' : ' indexé'}${d.pages ? `, ${d.pages} page(s)` : ''}${d.fallback ? ' (Ollama indisponible : recherche locale simplifiée)' : ''}`,
            `${file.name}: ${d.chunksCount} passage${d.chunksCount > 1 ? 's' : ''} indexed${d.pages ? `, ${d.pages} page(s)` : ''}${d.fallback ? ' (Ollama unavailable: simpler local search)' : ''}`
          )
        );
      } catch (err: any) {
        failed = true;
        notes.push(`${file.name}${tx(' :', ':')} ${err.message || err}`);
      }
    }
    setState({ busy: false, message: notes.join('\n'), error: failed });
  };

  const fileOf = (d: ProjectDocument) => (d.mime_type === NOTE ? undefined : files.find((f) => f.name === d.filename));
  // A document opens its file: listed once, not again below.
  const listed = new Set(p.documents.map((d) => fileOf(d)?.id));
  const others = files.filter((f) => !listed.has(f.id));
  const show = (d: ProjectDocument) =>
    attempt(async () => {
      if (open?.id === d.id) return setOpen(null);
      const file = fileOf(d);
      if (file) return setShowing(file);
      const { document } = await api.document(d.id);
      if (d.mime_type === NOTE) setNote({ id: d.id, title: document.filename, content: document.content, audio_id: document.audio_id });
      else setOpen({ id: d.id, content: document.content });
    });

  return (
    <div className="space-y-3">
      <input
        ref={fileRef}
        type="file"
        multiple
        className="hidden"
        data-testid="document-file"
        onChange={async (e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          await upload(files);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => fileRef.current?.click()} disabled={state.busy} className={btn.secondary}>
          <Upload className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter des documents', 'Add documents')}
        </button>
        <button onClick={() => setNote({ title: '', content: '' })} className={btn.secondary} data-testid="new-note">
          <NotebookPen className="w-4 h-4" aria-hidden="true" /> {tx('Écrire une note', 'Write a note')}
        </button>
        <VoiceNote onReady={setNote} onError={setError} />
        <p className="text-xs text-[var(--text-secondary)]">{tx('PDF, Word, Excel, présentations, texte, images, code… 20 Mo au maximum par fichier.', 'PDF, Word, Excel, presentations, text, pictures, code… 20 MB at most per file.')}</p>
      </div>
      {note && <NoteForm key={note.id || note.title || 'new'} projectId={p.id} note={note} onClose={() => setNote(null)} onStartChat={onStartChat} />}
      <Failure message={error} />
      {(state.busy || state.message) && (
        <p role="status" className={`${panel} p-3 text-[13px] whitespace-pre-line ${state.error ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}>
          {state.busy ? tx('Lecture et indexation en cours…', 'Reading and indexing…') : state.message}
        </p>
      )}
      {p.documents.length === 0 ? (
        <EmptyState icon={<FileText className="w-7 h-7" />} title={tx('Aucun document', 'No document')}>
          {tx('Ajoutez des fichiers : vos discussions y trouveront leurs réponses, avec la source.', 'Add files: your chats will find their answers there, with the source.')}
        </EmptyState>
      ) : (
        <>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {tx(
              'Un document coché est lu par les discussions, les agents et les études du projet. Avec un modèle en ligne, ses extraits partent chez le fournisseur. Décoché, il ne sort pas d’ici.',
              'A ticked document is read by the chats, agents and studies of the project. With an online model, its extracts go to the provider. Unticked, it does not leave this place.'
            )}
          </p>
          <ul data-testid="project-documents">
            {p.documents.map((d) => (
              <li key={d.id} className={row}>
                <button onClick={() => show(d)} aria-expanded={open?.id === d.id} className={rowButton}>
                  {d.mime_type === NOTE ? <NotebookPen className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" /> : <FileLogo name={d.filename} small />}
                  <span className="flex-1 min-w-0 text-sm text-[var(--text-primary)] truncate">{d.filename}</span>
                  <span className="shrink-0 text-xs text-[var(--text-secondary)]">{d.mime_type === NOTE ? (d.audio_id ? tx('Note vocale', 'Voice note') : 'Note') : `${d.chunks_count} passage${d.chunks_count > 1 ? 's' : ''}`}</span>
                </button>
                <label className="flex items-center gap-1.5 min-h-6 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input type="checkbox" checked={d.in_context} onChange={(e) => attempt(() => api.shareDocument(d.id, e.target.checked))} aria-label={tx(`Donner « ${d.filename} » aux modèles`, `Give “${d.filename}” to the models`)} className="accent-[var(--accent)]" />
                  {tx('Lu par les modèles', 'Read by the models')}
                </label>
                <Sure
                  label={tx('Retirer', 'Remove')}
                  ariaLabel={`${tx('Retirer', 'Remove')} ${d.filename}`}
                  iconOnly
                  icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                  confirm={tx('Retirer', 'Remove')}
                  consequence={
                    d.mime_type === NOTE
                      ? tx('Cette note n’existe qu’ici : elle sera effacée, sans retour possible.', 'This note only exists here: it will be erased, for good.')
                      : tx('Le projet ne connaîtra plus ce document. Votre fichier d’origine reste où il est.', 'The project will not know this document any more. Your original file stays where it is.')
                  }
                  onConfirm={async () => onRefresh((await api.deleteProjectDoc(d.id)).projects)}
                />
                {open?.id === d.id && (
                  <pre tabIndex={0} aria-label={d.filename} className={`${panel} basis-full max-h-80 overflow-auto p-3 text-xs whitespace-pre-wrap break-words font-mono-code text-[var(--text-primary)]`}>
                    {open.content}
                  </pre>
                )}
              </li>
            ))}
          </ul>
          <ProjectKnowledgeSearch projectId={p.id} />
        </>
      )}
      {others.length > 0 && (
        <section aria-label={tx('Autres fichiers du projet', 'Other files of the project')} data-testid="project-files" className="pt-2">
          <h3 className="mb-1 text-sm font-semibold text-[var(--text-primary)]">{tx(`Autres fichiers du projet (${others.length})`, `Other files of the project (${others.length})`)}</h3>
          <FileList files={others} inProject />
        </section>
      )}
      {showing && <FileWindow files={[{ id: showing.id, name: showing.name }]} index={0} onMove={() => {}} onClose={() => setShowing(null)} />}
    </div>
  );
};
