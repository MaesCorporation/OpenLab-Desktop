// Files of a sent message: pictures and videos as thumbnails, the others by name.
import React from 'react';
import { FileText, Film } from 'lucide-react';
import type { Attachment } from '../types';
import { previewOf } from '../lib/attachments';

export const MessageAttachments: React.FC<{ attachments: Attachment[] }> = ({ attachments }) => (
  <div className="mb-1.5 flex flex-wrap justify-end gap-1.5" data-testid="message-attachments">
    {attachments.map((a) => {
      const preview = previewOf(a);
      return preview ? (
        <span key={a.id} className="relative rounded-xl overflow-hidden border border-[var(--border-subtle)]" title={a.name}>
          <img src={preview} alt={a.name} className={attachments.length > 1 ? 'h-28 w-28 object-cover' : 'max-h-64 max-w-full'} />
          {a.frames && (
            <span className="absolute bottom-1 left-1 flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] bg-[var(--bg-elevated)] text-[var(--text-primary)]">
              <Film className="w-3 h-3" aria-hidden="true" /> {a.duration} s
            </span>
          )}
        </span>
      ) : (
        <span
          key={a.id}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
        >
          <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          <span className="max-w-[220px] truncate">{a.name}</span>
        </span>
      );
    })}
  </div>
);
