// What changed between two texts, line by line.
import React from 'react';
import type { DiffLine } from '../types';
import { tx } from '../i18n';

const TONE = { '+': 'text-[var(--success)]', '-': 'text-[var(--danger)]', ' ': 'text-[var(--text-secondary)]', '…': 'text-[var(--text-secondary)]' };

export const DiffLines: React.FC<{ lines: DiffLine[] | null; testId?: string }> = ({ lines, testId }) =>
  lines ? (
    <pre
      tabIndex={0}
      data-testid={testId}
      className="max-h-72 overflow-auto p-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code"
    >
      {lines.map((l, i) => (
        <div key={i} className={`whitespace-pre-wrap break-words ${TONE[l.t]}`}>
          {l.t} {l.text}
        </div>
      ))}
    </pre>
  ) : (
    <p className="text-xs text-[var(--text-secondary)]">{tx('Trop long pour être comparé ligne par ligne.', 'Too long to be compared line by line.')}</p>
  );
