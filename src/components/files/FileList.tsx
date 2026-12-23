// Files of OpenLab in a list: the Library, and the files of a project.
import React, { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import type { LibraryFile } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { saveBlob, sizeOf, typeName } from '../../lib/sandbox';
import { Sure } from '../dialog';
import { FileLogo } from '../FileLogo';
import { btn } from '../ui';
import { FileWindow, goTo } from './FileWindow';

const FROM: Record<string, () => string> = {
  chat: () => tx('Discussion', 'Chat'),
  joined: () => tx('Joint à', 'Joined to'),
  study: () => tx('Étude', 'Study'),
  run: () => tx('Tâche', 'Task'),
};

export const FileList: React.FC<{ files: LibraryFile[]; inProject?: boolean }> = ({ files, inProject }) => {
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState('');
  return (
    <>
      <ul>
        {files.map((f, i) => {
          const o = f.origin;
          const place = o && (o.kind === 'run' ? o.conversation_id : ['chat', 'joined', 'study'].includes(o.kind) ? o.id : '');
          return (
            <li
              key={f.id}
              className="flex flex-wrap items-center gap-x-3 py-1.5 border-b border-[var(--border-subtle)] last:border-0"
              data-testid="library-file"
              data-family={f.family}
            >
              <FileLogo name={f.name} small />
              <span className="flex-1 basis-56 min-w-0">
                <button
                  onClick={() => setOpen(i)}
                  className="block max-w-full min-h-6 text-sm font-medium text-left text-[var(--text-primary)] truncate hover:underline underline-offset-2"
                  aria-label={tx(`Ouvrir ${f.name}`, `Open ${f.name}`)}
                >
                  {f.name}
                </button>
                <span className="block text-xs text-[var(--text-secondary)]">
                  {[
                    typeName(f.name),
                    sizeOf(f.size),
                    f.version > 1 && `version ${f.version}`,
                    new Date(f.created_at).toLocaleDateString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', year: 'numeric' }),
                    f.by_user && f.from !== 'joined' ? tx('modifié par vous', 'changed by you') : f.author || o?.agent,
                    f.model.split(':').slice(1).join(':'),
                    !inProject && o?.project && tx(`projet ${o.project}`, `project ${o.project}`),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {f.snippet && (
                  <span className="block text-xs italic text-[var(--text-secondary)] line-clamp-2" data-testid="file-snippet">
                    {f.snippet}
                  </span>
                )}
              </span>
              {o && place && (o.title || FROM[o.kind]) && (
                <button
                  onClick={() => goTo(o.kind === 'study' ? 'study' : 'chat', place)}
                  title={tx('Ouvrir l’origine', 'Open where it comes from')}
                  className="max-w-64 min-h-6 truncate text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                >
                  {FROM[o.kind]?.()} {o.title && tx(`« ${o.title} »`, `“${o.title}”`)}
                </button>
              )}
              <button
                onClick={() =>
                  api
                    .file(f.id, 'save')
                    .then((b) => saveBlob(b, f.name))
                    .catch((e) => setError(e.message))
                }
                className={btn.icon}
                title={tx('Télécharger', 'Download')}
                aria-label={tx(`Télécharger ${f.name}`, `Download ${f.name}`)}
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <Sure
                label={tx('Supprimer', 'Delete')}
                ariaLabel={`${tx('Supprimer', 'Delete')} ${f.name}`}
                iconOnly
                icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                consequence={
                  f.version > 1
                    ? tx(`« ${f.name} » et ses versions seront effacés, sans retour possible.`, `“${f.name}” and its versions will be erased, for good.`)
                    : tx(`« ${f.name} » sera effacé, sans retour possible.`, `“${f.name}” will be erased, for good.`)
                }
                onConfirm={() =>
                  api
                    .deleteFile(f.id)
                    .then(() => window.dispatchEvent(new Event('openlab:files')))
                    .catch((e) => setError(e.message))
                }
              />
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      {open !== null && files[open] && <FileWindow files={files} index={open} onMove={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
};
