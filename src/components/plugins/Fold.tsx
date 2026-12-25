// A part of a screen that stays closed until it is wanted, and asks nothing outside before that.
import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { panel } from '../ui';

export const Fold: React.FC<{ title: string; help?: string; open?: boolean; testId?: string; children: React.ReactNode }> = ({
  title,
  help,
  open: first = false,
  testId,
  children,
}) => {
  const [open, setOpen] = useState(first);
  const [seen, setSeen] = useState(first);
  return (
    <section className={panel} data-testid={testId} data-open={open}>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => (setOpen(!open), setSeen(true))}
          className="w-full min-h-12 flex items-center gap-3 px-4 py-2.5 text-left"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] font-semibold text-[var(--text-primary)]">{title}</span>
            {help && <span className="block text-xs font-normal text-[var(--text-secondary)]">{help}</span>}
          </span>
          <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </h2>
      {seen && (
        <div hidden={!open} className="px-4 pb-4 pt-3 border-t border-[var(--border-subtle)]">
          {children}
        </div>
      )}
    </section>
  );
};
