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
export const Viewer: React.FC<{ names: string[]; index: number; onMove: (index: number) => void; onClose: () => void; actions?: React.ReactNode; children: React.ReactNode }> = ({
  names,
  index,
  onMove,
  onClose,
  actions,
  children,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  // The native modal dialog keeps the focus inside, closes with Escape and gives the focus back.
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>('[data-close]')?.focus();
  }, []);
  // close() gives the focus back; its event waits for the next frame, which a covered window does not draw.
  const close = () => {
    ref.current?.close();
    onClose();
  };
  const go = (step: number) => names[index + step] !== undefined && onMove(index + step);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onKeyDown={(e) => {
        // In a video the arrows move along it; in a list or a table too.
        if (e.target instanceof HTMLMediaElement || e.target instanceof HTMLSelectElement || (e.target as HTMLElement).tabIndex === 0 && (e.target as HTMLElement).scrollWidth > (e.target as HTMLElement).clientWidth) return;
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
          {actions && <span className="flex flex-wrap items-center rounded-lg bg-[var(--bg-elevated)]">{actions}</span>}
          <button data-close onClick={close} aria-label={tx('Fermer', 'Close')} className={`ml-auto ${round}`}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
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

export const AttachmentViewer: React.FC<{ items: Attachment[]; index: number; onMove: (index: number) => void; onClose: () => void }> = ({ items, index, onMove, onClose }) => {
  const a = items[index];
  if (!a) return null;
  return (
    <Viewer names={items.map((x) => x.name)} index={index} onMove={onMove} onClose={onClose}>
      {a.dataUrl ? (
        <img src={a.dataUrl} alt={a.name} className="max-h-full max-w-full rounded-lg" data-testid="viewer-image" />
      ) : a.frames ? (
        <VideoPlayer key={a.id} video={a} />
      ) : (
        <div className="h-full w-full max-w-3xl overflow-y-auto rounded-xl p-5 bg-[var(--bg-elevated)] text-[var(--text-primary)]" tabIndex={0}>
          <p className="mb-3 text-xs text-[var(--text-secondary)]">
            {a.truncated
              ? tx('Texte lu dans le fichier et donné au modèle. La fin a été coupée.', 'Text read from the file and given to the model. The end was cut.')
              : tx('Texte lu dans le fichier et donné au modèle.', 'Text read from the file and given to the model.')}
          </p>
          <pre className="text-sm whitespace-pre-wrap break-words" data-testid="viewer-text">
            {a.textContent || tx('Aucun texte lisible.', 'No readable text.')}
          </pre>
        </div>
      )}
    </Viewer>
  );
};
