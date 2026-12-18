// Documents and notes of a project, and which of them the models may read.
import React, { useEffect, useRef, useState } from 'react';
import { FileText, Mic, NotebookPen, Square, Trash2, Upload } from 'lucide-react';
import type { Project, ProjectDocument } from '../../types';
import { toBase64 } from '../../lib/attachments';
import { startRecording, type Recording } from '../../lib/recorder';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { Sure } from '../dialog';
import { ProjectKnowledgeSearch } from '../ProjectKnowledgeSearch';
import { btn, EmptyState, field, panel } from '../ui';
import { Failure, row, rowButton } from './shared';

const ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.xml,.html,.htm,.js,.ts,.tsx,.jsx,.py,.java,.go,.rs,.c,.cpp,.cs,.php,.rb,.sh,.sql,.log';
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

  /** PDF/DOCX travel as base64 (text extracted by the backend); text files as text. */
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setState({ busy: true, message: '', error: false });
    const notes: string[] = [];
    let failed = false;
    for (const file of files) {
      try {
        const payload = /\.(pdf|docx)$/i.test(file.name)
          ? { filename: file.name, mimeType: file.type, dataBase64: await toBase64(file) }
          : { filename: file.name, mimeType: file.type || 'text/plain', content: await file.text() };
        const res: any = await api.uploadProjectDoc(p.id, payload);
        onRefresh(res.projects);
        const d = res.document;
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

  const show = (d: ProjectDocument) =>
    attempt(async () => {
      if (open?.id === d.id) return setOpen(null);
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
        accept={ACCEPT}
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
        <p className="text-xs text-[var(--text-secondary)]">{tx('PDF, Word, texte, tableaux CSV ou code.', 'PDF, Word, text, CSV tables or code.')}</p>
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
                  {d.mime_type === NOTE ? <NotebookPen className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" /> : <FileText className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />}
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
    </div>
  );
};
