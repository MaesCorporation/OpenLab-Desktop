// The few shapes the sections of the Advanced page are made of. `data-setting` is where the search leads.
import React, { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { field } from '../../../ui';

export const note = 'text-xs text-[var(--text-secondary)]';

export const Setting: React.FC<{ id: string; className?: string; children: React.ReactNode }> = ({ id, className = '', children }) => (
  <div data-setting={id} className={className}>
    {children}
  </div>
);

/** What was folded or unfolded, kept while the application is open. */
const folds = new Map<string, boolean>();
/** The section they are in: two sections may each have a « Rythme ». Out of one (the Medium tab), nothing is folded. */
export const Section = createContext('');

/**
 * One subject of a section, folded under its title. The first of a section is open; what it holds stays there when it is
 * folded, so nothing being typed is lost. An alert inside opens it once: it is never missed.
 */
export const Group: React.FC<{
  title: string;
  help?: React.ReactNode;
  id?: string;
  testId?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, help, id, testId, action, children }) => {
  const section = useContext(Section);
  const key = `${section} ${title}`;
  const [open, setOpen] = useState(!section || (folds.get(key) ?? false));
  const box = useRef<HTMLElement>(null);
  const warned = useRef(false);
  const content = useId();
  useLayoutEffect(() => {
    if (!folds.has(key) && box.current?.closest('[data-groups]')?.querySelector('[data-group]') === box.current) setOpen(true);
  }, []);
  useEffect(() => {
    const alert = Boolean(box.current?.querySelector('[role=alert], [data-testid=file-conflict]'));
    if (alert && !warned.current) setOpen(true);
    warned.current = alert;
  });
  return (
    <section
      ref={box}
      data-group={section || undefined}
      data-setting={id}
      data-testid={testId}
      className={`${section ? 'py-3.5' : 'py-5'} first:pt-0 last:pb-0 border-b border-[var(--border-subtle)] last:border-0`}
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="flex-1 min-w-48">
          {section ? (
            <h3>
              <button
                type="button"
                data-fold
                aria-expanded={open}
                aria-controls={content}
                onClick={() => (folds.set(key, !open), setOpen(!open))}
                className="w-full flex items-center gap-2 py-1 rounded-[var(--radius-control)] text-left text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              >
                <ChevronRight className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
                {title}
              </button>
            </h3>
          ) : (
            <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</h3>
          )}
          {help && <p className={`${section ? 'pl-6' : ''} ${note}`}>{help}</p>}
        </div>
        {action && <div hidden={!open}>{action}</div>}
      </header>
      <div id={content} hidden={!open} className={`mt-3 space-y-4 ${section ? 'pl-6 pb-1.5' : ''}`}>
        {children}
      </div>
    </section>
  );
};

/** How much of a whole is used. */
export const Bar: React.FC<{ value: number; max: number; label: string; bad?: boolean }> = ({ value, max, label, bad }) => (
  <div
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={max}
    aria-valuenow={value}
    className="h-1.5 rounded-full bg-[var(--bg-surface-hover)] overflow-hidden"
  >
    <div className={`h-full ${bad ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'}`} style={{ width: `${max ? Math.min(100, (100 * value) / max) : 0}%` }} />
  </div>
);

/** A subject that stays closed until it is wanted: its line says what is set. */
export const Fold: React.FC<{
  title: string;
  value?: React.ReactNode;
  id?: string;
  testId?: string;
  open?: boolean;
  onOpen?: (open: boolean) => void;
  children: React.ReactNode;
}> = ({ title, value, id, testId, open, onOpen, children }) => (
  <details
    data-setting={id}
    data-testid={testId}
    open={open}
    onToggle={(e) => e.target === e.currentTarget && onOpen?.(e.currentTarget.open)}
    className={`group/fold border-b border-[var(--border-subtle)] last:border-0`}
  >
    <summary className="flex items-center gap-3 py-3.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
      <ChevronRight className="w-4 h-4 shrink-0 text-[var(--text-secondary)] group-open/fold:rotate-90" aria-hidden="true" />
      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</h3>
      <span className={`ml-auto min-w-0 truncate ${note}`}>{value}</span>
    </summary>
    <div className="pb-5 pl-7 space-y-4">{children}</div>
  </details>
);

/** A name and its help on the left, one control on the right. */
export const Row: React.FC<{ id: string; label: string; help?: React.ReactNode; warn?: React.ReactNode; children: React.ReactNode }> = ({
  id,
  label,
  help,
  warn,
  children,
}) => (
  <Setting id={id}>
    <label className="flex flex-wrap items-center gap-x-6 gap-y-2 cursor-pointer">
      <span className="flex-1 min-w-52">
        <span className="block text-[13px] text-[var(--text-primary)]">{label}</span>
        {help && <span className={`block ${note}`}>{help}</span>}
      </span>
      {children}
    </label>
    {warn && (
      <p role="status" data-testid={`warn-${id}`} className="mt-1.5 text-xs text-[var(--warning)]">
        {warn}
      </p>
    )}
  </Setting>
);

/** A number, or nothing: empty keeps the usual way. */
export const Num: React.FC<{
  value: number | null;
  onChange: (v: number | null) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  testId?: string;
  label?: string;
  disabled?: boolean;
}> = ({ value, onChange, min, max, step = 1, unit, placeholder, testId, label, disabled }) => (
  <span className="inline-flex items-center gap-1.5">
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={value ?? ''}
      disabled={disabled}
      placeholder={placeholder}
      data-testid={testId}
      aria-label={label}
      onChange={(e) => onChange(e.target.value === '' ? null : Math.min(max, Number(e.target.value) || 0))}
      onBlur={() => value !== null && value < min && onChange(min)}
      className={`${field} !w-24 text-right`}
    />
    {unit && <span className="text-[13px] text-[var(--text-secondary)]">{unit}</span>}
  </span>
);

/** One entry for each line, kept as it is typed until the field is left. */
export const Lines: React.FC<{ value: string[]; onChange: (v: string[]) => void; label: string; rows?: number; placeholder?: string; testId?: string }> = ({
  value,
  onChange,
  label,
  rows = 3,
  placeholder,
  testId,
}) => {
  const joined = value.join('\n');
  const [text, setText] = useState(joined);
  const read = (t: string) =>
    t
      .split('\n')
      .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
      .filter(Boolean);
  useEffect(() => {
    if (read(text).join('\n') !== joined) setText(joined);
  }, [joined]);
  return (
    <textarea
      rows={rows}
      value={text}
      aria-label={label}
      placeholder={placeholder}
      data-testid={testId}
      onChange={(e) => (setText(e.target.value), onChange(read(e.target.value)))}
      onBlur={() => setText(joined)}
      className={field}
    />
  );
};

export function saveText(name: string, content: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
