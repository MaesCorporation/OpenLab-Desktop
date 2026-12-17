// Building blocks shared by every screen: same header, same tabs, same empty states.
import React, { useEffect, useRef } from 'react';

const base =
  'inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-control)] text-[13px] font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none';

/** Class names of the kinds of buttons. */
export const btn = {
  primary: `${base} min-h-8 px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]`,
  secondary: `${base} min-h-8 px-3 py-1.5 border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]`,
  ghost: `${base} min-h-8 px-2 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]`,
  danger: `${base} min-h-8 px-3 py-1.5 border border-[var(--border-subtle)] text-[var(--danger)] hover:bg-[var(--bg-surface)]`,
  icon: `${base} w-7 h-7 shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]`,
};
export const field =
  'w-full px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)]';
export const panel = 'rounded-[var(--radius-panel)] border border-[var(--border-subtle)]';

export const ScreenHeader: React.FC<{ title: string; context?: React.ReactNode; actions?: React.ReactNode }> = ({ title, context, actions }) => (
  <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
    <div className="min-w-0 flex-1 basis-64">
      <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">{title}</h1>
      {context && <p className="text-[13px] text-[var(--text-secondary)] mt-1 max-w-2xl">{context}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

/** A screen: title, one line of context, the main actions on the right, then the content. */
export const Screen: React.FC<{
  title: string;
  context?: React.ReactNode;
  actions?: React.ReactNode;
  width?: string;
  testId?: string;
  children: React.ReactNode;
}> = ({ title, context, actions, width = 'max-w-4xl', testId, children }) => (
  <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-6" data-testid={testId}>
    <div className={`${width} mx-auto space-y-5`}>
      <ScreenHeader title={title} context={context} actions={actions} />
      {children}
    </div>
  </div>
);

interface TabsProps<T extends string> {
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}

/** Tabs driven with the mouse or the arrow keys. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: TabsProps<T>) {
  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = (tabs.findIndex((t) => t.id === value) + step + tabs.length) % tabs.length;
    onChange(tabs[i].id);
    (e.currentTarget.children[i] as HTMLElement)?.focus();
  };
  const row = useRef<HTMLDivElement>(null);
  // When they do not all fit: say on which side there are more, and keep the chosen one in view with its neighbours.
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const mark = () => {
      el.toggleAttribute('data-before', el.scrollLeft > 1);
      el.toggleAttribute('data-after', el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    const tab = el.querySelector<HTMLElement>('[aria-selected=true]');
    if (tab) el.scrollLeft = tab.offsetLeft - el.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2;
    mark();
    el.addEventListener('scroll', mark, { passive: true });
    const size = new ResizeObserver(mark);
    size.observe(el);
    return () => {
      el.removeEventListener('scroll', mark);
      size.disconnect();
    };
  }, [value, tabs.map((t) => `${t.label}${t.count || ''}`).join()]);
  return (
    <div ref={row} role="tablist" aria-label={label} onKeyDown={move} className="tab-row flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)]">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={`shrink-0 px-2.5 py-2 text-[13px] border-b-2 focus-visible:-outline-offset-2 ${
            value === t.id
              ? 'border-[var(--accent)] text-[var(--text-primary)] font-medium'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t.label}
          {t.count ? <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Nothing to show: says why, and offers what to do next. */
export const EmptyState: React.FC<{ icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }> = ({ icon, title, children, action }) => (
  <div className="py-12 px-4 flex flex-col items-center text-center gap-2">
    {icon && (
      <span className="text-[var(--text-muted)] mb-1" aria-hidden="true">
        {icon}
      </span>
    )}
    <p className="text-sm font-medium text-[var(--text-primary)]">{title}</p>
    {children && <div className="text-[13px] text-[var(--text-secondary)] max-w-md">{children}</div>}
    {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
  </div>
);

export const CountBadge: React.FC<{ n: number; testId?: string; label?: string }> = ({ n, testId, label }) =>
  n > 0 ? (
    <span data-testid={testId} aria-label={label} className="inline-block min-w-5 px-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] leading-[18px] text-center font-medium">
      {n > 99 ? '99+' : n}
    </span>
  ) : null;
