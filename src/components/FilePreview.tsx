// What a file looks like, inside OpenLab: tables, Word, PDF, slides, text, pictures, sound. Nothing in it is ever run.
import React, { useEffect, useRef, useState } from 'react';
import type { FileOp, FilePreviewData } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { extOf, sizeOf } from '../lib/sandbox';
import { FileLogo } from './FileLogo';
import { ImageView, MediaView } from './files/MediaView';
import { PdfView } from './files/PdfView';
import { SheetView } from './files/SheetView';
import { Find } from './files/Find';
import { Paper, TextView, Written } from './files/TextView';
import { SlidesPreview } from './SlidesPreview';

const TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mov: 'video/mp4',
  m4v: 'video/mp4',
};
/** Where a file is shown: as large as the window lets it. */
export const page = 'h-full w-full max-w-5xl overflow-auto rounded-xl p-4 bg-[var(--bg-elevated)] text-[var(--text-primary)]';
const wide = page.replace('max-w-5xl', '');

/** The words of an OpenDocument, RTF or old Word file, with their titles and their tables. */
const Words: React.FC<{ text: string; className: string }> = ({ text, className }) => {
  const words = useRef<HTMLDivElement>(null);
  return (
    <div className={`${className} flex flex-col gap-2 !overflow-hidden`} data-testid="preview-text">
      <Find root={() => words.current} turn={text} />
      <div className="min-h-0 flex-1 overflow-auto" tabIndex={0}>
        <Written ref={words} text={text} />
      </div>
    </div>
  );
};

export const FilePreview: React.FC<{
  file: { id: string; name: string };
  /** A file inside an archive. */
  entry?: string;
  onEntry?: (name: string) => void;
  /** What it looks like with changes that are not saved yet. */
  given?: FilePreviewData;
  onOp?: (op: FileOp) => void;
  onSheet?: (n: number) => void;
  onScanned?: () => React.ReactNode;
  onData?: (data: FilePreviewData) => void;
}> = ({ file, entry = '', onEntry, given, onOp, onSheet, onScanned, onData }) => {
  const [read, setRead] = useState<FilePreviewData | null>(null);
  const [media, setMedia] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState('');
  const name = entry || file.name;
  useEffect(() => {
    let url = '';
    let gone = false;
    setError('');
    (async () => {
      const { preview } = await api.filePreview(file.id, entry);
      if (['image', 'pdf', 'sound', 'film'].includes(preview.kind)) {
        const raw = entry ? await api.fileEntry(file.id, entry) : await api.file(file.id);
        const ext = extOf(name);
        const blob = new Blob([raw], {
          type: TYPES[ext] || `${{ image: 'image', sound: 'audio', film: 'video' }[preview.kind as string] || 'application'}/${ext}`,
        });
        if (gone) return;
        url = URL.createObjectURL(blob);
        setMedia({ blob, url });
      }
      if (gone) return;
      setRead(preview);
      onData?.(preview);
    })().catch((e) => !gone && setError(e.message));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- told once for each file
  }, [file.id, name, entry]);

  if (error)
    return (
      <p role="alert" className="max-w-md p-5 text-center text-sm rounded-xl bg-[var(--bg-elevated)] text-[var(--text-primary)]" data-testid="preview-error">
        {error}
      </p>
    );
  const data = given || read;
  if (!data)
    return (
      <p role="status" className="p-3 text-sm rounded-xl bg-[var(--bg-elevated)] text-[var(--text-primary)]">
        {tx('Ouverture…', 'Opening…')}
      </p>
    );
  if (data.kind === 'table') return data.sheets.length ? <SheetView data={data} className={`${wide} !overflow-hidden`} onOp={onOp} onSheet={onSheet} /> : <p className={page}>{tx('Ce fichier est vide.', 'This file is empty.')}</p>;
  if (data.kind === 'html') return <Paper html={data.html} />;
  if (data.kind === 'pdf') return <PdfView blob={media!.blob} name={name} className={wide} onScanned={onScanned} />;
  if (data.kind === 'image') return <ImageView url={media!.url} blob={media!.blob} name={name} />;
  if (data.kind === 'sound' || data.kind === 'film') return <MediaView url={media!.url} blob={media!.blob} name={name} film={data.kind === 'film'} />;
  if (data.kind === 'slides' && data.deck?.slides.length) return <SlidesPreview deck={data.deck} className={page} />;
  if (data.kind === 'slides')
    return (
      <ol className={`${page} space-y-3`} tabIndex={0} data-testid="preview-slides">
        {data.slides.map((s, i) => (
          <li key={i} className="p-4 rounded-lg border border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-secondary)]">
              {i + 1} / {data.slides.length}
            </p>
            {s.map((t, j) => (
              <p key={j} className={j === 0 ? 'text-base font-semibold' : 'text-sm'}>
                {t}
              </p>
            ))}
          </li>
        ))}
      </ol>
    );
  if (data.kind === 'list')
    return (
      <ul className={page} tabIndex={0} data-testid="preview-list">
        {data.files.map((f) => {
          const inside = (
            <>
              <span className="flex min-w-0 items-center gap-2 break-all text-left">
                <FileLogo name={f.name} small /> {f.name}
              </span>
              <span className="shrink-0 text-xs text-[var(--text-secondary)]">{sizeOf(f.size)}</span>
            </>
          );
          return (
            <li key={f.name} className="border-b border-[var(--border-subtle)] last:border-0">
              {data.open && onEntry && !f.name.endsWith('/') ? (
                <button onClick={() => onEntry(f.name)} className="flex w-full items-center justify-between gap-4 px-1 py-1.5 text-sm rounded hover:bg-[var(--bg-surface)]" data-testid="archive-entry">
                  {inside}
                </button>
              ) : (
                <span className="flex justify-between gap-4 px-1 py-1.5 text-sm">{inside}</span>
              )}
            </li>
          );
        })}
        {!data.files.length && <li className="text-sm">{tx('Cette archive est vide.', 'This archive is empty.')}</li>}
        {data.cut && <li className="pt-2 text-xs text-[var(--text-secondary)]">{tx('La suite est dans l’archive.', 'The rest is in the archive.')}</li>}
      </ul>
    );
  if (data.kind === 'text') return <TextView key={file.id + entry} text={data.text} name={name} cut={data.cut} className={wide} />;
  if (data.kind === 'words') return <Words key={file.id + entry} text={data.text} className={page} />;
  if (data.kind === 'unknown' && (data.seems || data.passages))
    return (
      <div className={page} data-testid="preview-none">
        <p className="m-0 text-sm">
          {data.why ||
            (data.seems
              ? tx(`D’après son contenu : ${data.seems}. Rien n’en est lancé ici.`, `Going by its content: ${data.seems}. Nothing of it is started here.`)
              : tx('Format inconnu. Rien n’en est lancé ici.', 'Unknown format. Nothing of it is started here.'))}
        </p>
        {data.passages && (
          <>
            <p className="mb-1 mt-4 text-xs text-[var(--text-secondary)]">{tx('Les mots lisibles qu’il contient :', 'The readable words it holds:')}</p>
            <pre className="m-0 whitespace-pre-wrap break-words text-[13px] font-mono-code" data-testid="passages">
              {data.passages}
            </pre>
          </>
        )}
      </div>
    );
  return (
    <p className="max-w-md p-5 text-center text-sm rounded-xl bg-[var(--bg-elevated)] text-[var(--text-primary)]" data-testid="preview-none">
      {(data.kind === 'unknown' && data.why) ||
        tx(
          'Pas d’aperçu pour ce type de fichier. Téléchargez-le pour l’ouvrir dans son application.',
          'No preview for this type of file. Download it to open it in its application.'
        )}
    </p>
  );
};
