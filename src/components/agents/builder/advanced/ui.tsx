// The few shapes the sections of the Advanced page are made of. `data-setting` is where the search leads.
import React, { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { field } from '../../../ui';
import { Block, useBlocks } from '../blocks';
import { note } from './note';

export { note };

export const Setting: React.FC<{ id: string; className?: string; children: React.ReactNode }> = ({ id, className = '', children }) => (
  <div data-setting={id} className={className}>
    {children}
  </div>
);

/** One subject of a section: a block that opens, or always there when it is `fixed` or not in a list of blocks. */
export const Group: React.FC<{
  title: string;
  id: string;
  help?: React.ReactNode;
  /** What is set in it, seen while it is closed. */
  value?: React.ReactNode;
  icon?: LucideIcon;
  testId?: string;
  action?: React.ReactNode;
  fixed?: boolean;
  warn?: boolean;
  lazy?: boolean;
  children: React.ReactNode;
}> = ({ fixed, ...p }) => {
  const blocks = useBlocks();
  if (blocks && !fixed) return <Block {...p} />;
  const { title, help, id, testId, action, children } = p;
  return (
    <section data-setting={id} data-testid={testId} className={blocks ? 'px-1 pt-1 pb-3' : 'py-5 first:pt-0 last:pb-0 border-b border-[var(--border-subtle)] last:border-0'}>
      <header className="mb-3 flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="flex-1 min-w-48">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</h3>
          {help && <p className={note}>{help}</p>}
        </div>
        {action}
      </header>
      <div className="space-y-4">{children}</div>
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
