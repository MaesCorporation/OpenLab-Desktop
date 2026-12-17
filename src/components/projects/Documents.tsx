// Documents and notes of a project, and which of them the models may read.
import React, { useRef, useState } from 'react';
import { FileText, NotebookPen, Trash2, Upload } from 'lucide-react';
import type { Project, ProjectDocument } from '../../types';
import { toBase64 } from '../../lib/attachments';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { Sure } from '../dialog';
import { ProjectKnowledgeSearch } from '../ProjectKnowledgeSearch';
import { btn, EmptyState, field, panel } from '../ui';
import { Failure, row, rowButton } from './shared';

const ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.xml,.html,.htm,.js,.ts,.tsx,.jsx,.py,.java,.go,.rs,.c,.cpp,.cs,.php,.rb,.sh,.sql,.log';
const NOTE = 'text/x-openlab-note';

const NoteForm: React.FC<{ projectId: string; note: { id?: string; title: string; content: string }; onClose: () => void }> = ({ projectId, note, onClose }) => {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [error, setError] = useState('');
  return (
    <form
      className={`${panel} p-3 space-y-2`}
      data-testid="note-form"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api.saveNote(projectId, { id: note.id, title, content });
          onClose();
        } catch (err: any) {
          setError(err.message || String(err));
        }
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx('Titre', 'Title')} aria-label={tx('Titre de la note', 'Title of the note')} className={field} />
      <textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} aria-label={tx('Texte de la note', 'Text of the note')} className={field} />
      <Failure message={error} />
      <div className="flex justify-end gap-2">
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

export const Documents: React.FC<{ project: Project; onRefresh: (projects: Project[]) => void }> = ({ project: p, onRefresh }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy: boolean; message: string; error: boolean }>({ busy: false, message: '', error: false });
  const [note, setNote] = useState<{ id?: string; title: string; content: string } | null>(null);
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
      if (d.mime_type === NOTE) setNote({ id: d.id, title: document.filename, content: document.content });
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
        <p className="text-xs text-[var(--text-secondary)]">{tx('PDF, Word, texte, tableaux CSV ou code.', 'PDF, Word, text, CSV tables or code.')}</p>
      </div>
      {note && <NoteForm key={note.id || 'new'} projectId={p.id} note={note} onClose={() => setNote(null)} />}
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
                  <span className="shrink-0 text-xs text-[var(--text-secondary)]">{d.mime_type === NOTE ? 'Note' : `${d.chunks_count} passage${d.chunks_count > 1 ? 's' : ''}`}</span>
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
