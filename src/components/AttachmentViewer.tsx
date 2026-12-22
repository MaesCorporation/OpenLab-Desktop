// Opens a joined file over the chat: picture, video, or the text read from a document.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Attachment } from '../types';
import { openOriginal } from '../lib/attachments';
import { tx } from '../i18n';

const round = 'p-2 rounded-full bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]';

/** The video itself, or the pictures taken from it when it was not kept. */
const VideoPlayer: React.FC<{ video: Attachment }> = ({ video }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let made = '';
    let gone = false;
    openOriginal(video)
      .catch(() => null)
      .then((blob) => {
        if (gone) return;
        if (!blob) return setMissing(true);
        made = URL.createObjectURL(blob);
        setUrl(made);
      });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [video]);

  if (missing)
    return (
      <div className="max-h-full overflow-y-auto space-y-3">
        <p role="status" className="text-sm text-[var(--text-primary)]">
          {tx('La vidéo d’origine n’est pas disponible. Voici les images que le modèle a vues.', 'The original video is not available. These are the pictures the model saw.')}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {video.frames?.map((f) => (
            <img key={f.time} src={f.dataUrl} alt={`${Math.round(f.time)} s`} className="max-h-60 rounded-lg" />
          ))}
        </div>
      </div>
    );
  if (!url) return <p role="status" className="text-sm text-[var(--text-primary)]">{tx('Ouverture de la vidéo…', 'Opening the video…')}</p>;
  return <video src={url} controls autoPlay onError={() => setMissing(true)} className="max-h-full max-w-full rounded-lg" data-testid="viewer-video" />;
};

/** The window over the chat: the name, the arrows, the actions, and what is shown. */
export const Viewer: React.FC<{
  names: string[];
  index: number;
  onMove: (index: number) => void;
  onClose: () => void;
  actions?: React.ReactNode;
  /** What is known of the file, under its name. */
  line?: React.ReactNode;
  /** Changes are waiting: false keeps the window open. */
  guard?: () => boolean;
  children: React.ReactNode;
}> = ({ names, index, onMove, onClose, actions, line, guard = () => true, children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  // The native modal dialog keeps the focus inside, closes with Escape and gives the focus back.
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>('[data-close]')?.focus();
  }, []);
  // close() gives the focus back; its event waits for the next frame, which a covered window does not draw.
  const close = () => {
    if (!guard()) return;
    ref.current?.close();
    onClose();
  };
  const go = (step: number) => names[index + step] !== undefined && guard() && onMove(index + step);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onKeyDownCapture={(e) => {
        // The browser would close it by itself, with what is not saved.
        if (e.key !== 'Escape' || document.fullscreenElement || (e.target as HTMLElement).closest('[data-owns-escape]')) return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onKeyDown={(e) => {
        const at = e.target as HTMLElement;
        // In a video the arrows move along it; in a text, a list or a table too.
        if (at instanceof HTMLMediaElement || at.closest('input, select, textarea') || (at.tabIndex === 0 && at.scrollWidth > at.clientWidth)) return;
        if (e.key === 'ArrowLeft') go(-1);
        if (e.key === 'ArrowRight') go(1);
      }}
      aria-label={names[index]}
      data-testid="attachment-viewer"
      className="no-drag m-0 h-screen w-screen max-h-none max-w-none bg-transparent p-0 backdrop:bg-black/80"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 p-3">
          <span className="min-w-0 truncate px-2.5 py-1 rounded-lg text-sm bg-[var(--bg-elevated)] text-[var(--text-primary)]">
            {names[index]}
            {names.length > 1 && ` (${index + 1}/${names.length})`}
          </span>
          {actions && <span className="flex flex-wrap items-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)]">{actions}</span>}
          <button data-close onClick={close} aria-label={tx('Fermer', 'Close')} className={`ml-auto ${round}`}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        {line && <p className="mx-3 mb-3 -mt-1 flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-elevated)] text-[var(--text-secondary)]">{line}</p>}
        <div className="flex min-h-0 flex-1 items-center gap-3 px-3 pb-3">
          <button onClick={() => go(-1)} disabled={index === 0} aria-label={tx('Fichier précédent', 'Previous file')} className={`${round} disabled:invisible`}>
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div onClick={(e) => e.target === e.currentTarget && close()} className="flex h-full min-w-0 flex-1 items-center justify-center">
            {children}
          </div>
          <button onClick={() => go(1)} disabled={index >= names.length - 1} aria-label={tx('Fichier suivant', 'Next file')} className={`${round} disabled:invisible`}>
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </dialog>
  );
};

const at = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** What a model gets of a joined file: its text, its pictures, what is said in it, and what it wrote down. */
export const Given: React.FC<{ a: Attachment }> = ({ a }) => {
  const pictures = a.frames?.length || a.pages?.length || 0;
  const part = 'm-0 mb-3 whitespace-pre-wrap break-words';
  const title = 'm-0 mb-1 text-xs font-semibold text-[var(--text-secondary)]';
  return (
    <div className="text-[13px] text-[var(--text-primary)]" data-testid="given">
      {a.note && <p className={part}>{a.note}</p>}
      {a.dataUrl && <p className={part}>{tx(`L’image, réduite à ${a.width} × ${a.height} pixels, sans ses informations cachées.`, `The picture, reduced to ${a.width} × ${a.height} pixels, without its hidden information.`)}</p>}
      {a.frames && <p className={part}>{tx(`${pictures} images fixes, à ${a.frames.map((f) => at(f.time)).join(', ')}.`, `${pictures} still pictures, at ${a.frames.map((f) => at(f.time)).join(', ')}.`)}</p>}
      {a.pages && <p className={part}>{tx(`${pictures} pages, en images.`, `${pictures} pages, as pictures.`)}</p>}
      {a.seen && (
        <>
          <h3 className={title}>{tx(`Notes prises par ${a.seen.model.split(':').slice(1).join(':')}`, `Notes taken by ${a.seen.model.split(':').slice(1).join(':')}`)}</h3>
          <p className={part} data-testid="given-seen">
            {a.seen.text}
          </p>
        </>
      )}
      {a.sound === 'silent' && <p className={part}>{tx('Aucune parole entendue.', 'No speech heard.')}</p>}
      {a.sound === 'none' && <p className={part}>{tx('Pas de son.', 'No sound.')}</p>}
      {a.speech && a.speech.length > 0 && (
        <>
          <h3 className={title}>{tx('Ce qui est dit', 'What is said')}</h3>
          <ol className="m-0 mb-3 p-0 list-none space-y-1" data-testid="given-speech">
            {a.speech.map((s, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">{at(s.time)}</span> {s.text}
              </li>
            ))}
          </ol>
        </>
      )}
      {a.textContent !== undefined && (
        <>
          <h3 className={title}>{a.truncated ? tx('Texte lu (la fin a été coupée)', 'Text read (the end was cut)') : tx('Texte lu', 'Text read')}</h3>
          <p className={part}>{a.textContent.slice(0, 20_000)}</p>
        </>
      )}
    </div>
  );
};

/** A joined file whose original was not kept, or not sent yet: what the model is given of it. */
export const JoinedView: React.FC<{ a: Attachment }> = ({ a }) =>
  a.dataUrl ? (
    <img src={a.dataUrl} alt={a.name} className="max-h-full max-w-full rounded-lg" data-testid="viewer-image" />
  ) : a.frames ? (
    <VideoPlayer key={a.id} video={a} />
  ) : a.textContent === undefined ? (
    <div className="h-full w-full max-w-3xl overflow-y-auto rounded-xl p-5 bg-[var(--bg-elevated)] text-[var(--text-primary)]" tabIndex={0}>
      {a.pages?.map((p) => <img key={p.n} src={p.dataUrl} alt={`Page ${p.n}`} className="mb-3 w-full rounded-lg border border-[var(--border-subtle)]" />)}
      <Given a={a} />
    </div>
  ) : (
    <div className="h-full w-full max-w-3xl overflow-y-auto rounded-xl p-5 bg-[var(--bg-elevated)] text-[var(--text-primary)]" tabIndex={0}>
      <p className="mb-3 text-xs text-[var(--text-secondary)]">
        {a.truncated
          ? tx('Texte lu dans le fichier et donné au modèle. La fin a été coupée.', 'Text read from the file and given to the model. The end was cut.')
          : tx('Texte lu dans le fichier et donné au modèle.', 'Text read from the file and given to the model.')}
        {a.note && ` ${a.note}`}
      </p>
      <pre className="text-sm whitespace-pre-wrap break-words" data-testid="viewer-text">
        {a.textContent || tx('Aucun texte lisible.', 'No readable text.')}
      </pre>
    </div>
  );
