// Files of a sent message: pictures and videos as thumbnails, the others by name. A click opens them.
import React, { useState } from 'react';
import { Play } from 'lucide-react';
import type { Attachment } from '../types';
import { previewOf } from '../lib/attachments';
import { tx } from '../i18n';
import { FileLogo } from './FileLogo';
import { FileWindow } from './files/FileWindow';

export const MessageAttachments: React.FC<{ attachments: Attachment[] }> = ({ attachments }) => {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="mb-1.5 flex flex-wrap justify-end gap-1.5" data-testid="message-attachments">
      {attachments.map((a, i) => {
        const preview = previewOf(a);
        const common = { type: 'button' as const, onClick: () => setOpen(i), title: a.name, 'aria-label': tx(`Ouvrir ${a.name}`, `Open ${a.name}`) };
        return preview ? (
          <button {...common} key={a.id} className="relative rounded-xl overflow-hidden border border-[var(--border-subtle)] hover:border-[var(--border-strong)] cursor-zoom-in">
            <img src={preview} alt="" className={attachments.length > 1 ? 'h-28 w-28 object-cover' : 'max-h-64 max-w-full'} />
            {a.frames && (
              <span className="absolute bottom-1 left-1 flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                <Play className="w-3 h-3" aria-hidden="true" /> {a.duration} s
              </span>
            )}
          </button>
        ) : (
          <button
            {...common}
            key={a.id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
          >
            <FileLogo name={a.name} small />
            <span className="max-w-[220px] truncate">{a.name}</span>
          </button>
        );
      })}
      {open !== null && <FileWindow files={attachments.map((a) => ({ id: a.id, name: a.name, attachment: a }))} index={open} onMove={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
};
