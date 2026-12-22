// The files an answer made, joined to it: opened here, saved, kept in the Library or attached to a project.
import React, { useState } from 'react';
import { Download, FileImage, FileSpreadsheet, FileText } from 'lucide-react';
import type { MadeFile } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { extOf, saveBlob, sizeOf, typeName } from '../lib/sandbox';
import { FilePreview } from './FilePreview';
import { KeepFile } from './KeepFile';
import { Viewer } from './AttachmentViewer';
import { btn, panel } from './ui';

const iconOf = (name: string) =>
  /^(csv|tsv|xls[xm]?|ods)$/.test(extOf(name)) ? FileSpreadsheet : /^(png|jpe?g|webp|gif|svg|bmp|avif)$/.test(extOf(name)) ? FileImage : FileText;

export const MadeFiles: React.FC<{ files?: MadeFile[]; label?: string }> = ({ files, label }) => {
  const [open, setOpen] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  if (!files?.length) return null;
  const save = (f: MadeFile) =>
    api
      .keptFile(f.id)
      .then((b) => saveBlob(b, f.name))
      .catch((e) => setSaid(e.message));
  const tools = (f: MadeFile) => (
    <>
      <button
        onClick={() => save(f)}
        className={`${btn.ghost} text-xs`}
        aria-label={tx(`Télécharger ${f.name}`, `Download ${f.name}`)}
        data-testid="made-download"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Télécharger', 'Download')}
      </button>
      <KeepFile name={f.name} onKeep={(projectId) => api.keepMadeFile(f.id, projectId)} onKept={setSaid} />
    </>
  );
  const drafts = files.filter((f) => f.draft).length;
  const line = (f: MadeFile, i: number) => {
    const Icon = iconOf(f.name);
    return (
      <li key={f.id} className="flex flex-wrap items-center gap-x-2 px-2 py-1 border-b border-[var(--border-subtle)] last:border-0" data-testid="made-file">
        <button
          onClick={() => setOpen(i)}
          aria-label={tx(`Ouvrir ${f.name}`, `Open ${f.name}`)}
          className="flex flex-1 basis-56 min-w-0 min-h-10 items-center gap-2.5 px-1 text-left rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]"
        >
          <Icon className="w-5 h-5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block truncate font-medium text-[var(--text-primary)]">{f.name.split('/').pop()}</span>
            <span className="block text-xs text-[var(--text-secondary)]">
              {[typeName(f.name), sizeOf(f.size), f.version > 1 && tx(`version ${f.version}`, `version ${f.version}`)].filter(Boolean).join(' · ')}
            </span>
            {f.thin && (
              <span className="block text-xs text-[var(--warning)]" data-testid="made-thin">
                {tx(
                  'Presque vide : ce modèle n’y a pas mis de contenu. Essayez un modèle plus fort.',
                  'Almost empty: this model put no content in it. Try a stronger model.'
                )}
              </span>
            )}
          </span>
        </button>
        <span className="flex flex-wrap items-center">{tools(f)}</span>
      </li>
    );
  };
  return (
    <section
      className={`${panel} mt-3 text-[13px]`}
      data-testid="made-files"
      aria-label={label || tx('Fichiers joints à la réponse', 'Files joined to the answer')}
    >
      <ul>{files.map((f, i) => !f.draft && line(f, i))}</ul>
      {drafts > 0 && (
        <details className="border-t border-[var(--border-subtle)]" data-testid="made-drafts">
          <summary className="px-3 py-2 min-h-6 cursor-pointer text-xs text-[var(--text-secondary)]">
            {tx(`${drafts} autre${drafts > 1 ? 's' : ''} fichier${drafts > 1 ? 's' : ''} de travail`, `${drafts} other working file${drafts > 1 ? 's' : ''}`)}
          </summary>
          <ul>{files.map((f, i) => f.draft && line(f, i))}</ul>
        </details>
      )}
      {said && (
        <p role="status" className="px-3 pb-2 text-xs text-[var(--text-secondary)]">
          {said}
        </p>
      )}
      {open !== null && files[open] && (
        <Viewer names={files.map((f) => f.name)} index={open} onMove={setOpen} onClose={() => setOpen(null)} actions={tools(files[open])}>
          <FilePreview key={files[open].id} file={files[open]} />
        </Viewer>
      )}
    </section>
  );
};
