// What every window and every final action share: the keyboard stays inside, and nothing is erased by one click.
import React, { useEffect, useRef, useState } from 'react';
import { tx } from '../i18n';
import { btn } from './ui';

const FOCUSABLE = 'a[href], summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Focus goes in, Tab stays in, Escape closes, and the focus goes back where it was. */
export function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const before = document.activeElement as HTMLElement | null;
    const inside = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!el.contains(before)) (el.querySelector<HTMLElement>('[data-autofocus]') || inside()[0] || el).focus();
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Something open inside (a list, a question) closes first, by itself.
      if (e.key === 'Escape' && (e.target as HTMLElement).closest('[data-owns-escape]')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
      }
      if (e.key !== 'Tab') return;
      const all = inside();
      const at = document.activeElement;
      const edge = e.shiftKey ? all[0] : all.at(-1);
      if (at !== edge && el.contains(at)) return;
      e.preventDefault();
      (e.shiftKey ? all.at(-1) : all[0])?.focus();
    };
    // Whatever the list above forgets (an area that scrolls, for one): the focus comes back.
    const out = (e: FocusEvent) => {
      const to = e.target as HTMLElement;
      if (!el.contains(to) && !to.closest?.('[role=dialog]')) (inside()[0] || el).focus();
    };
    el.addEventListener('keydown', key);
    document.addEventListener('focusin', out);
    return () => {
      el.removeEventListener('keydown', key);
      document.removeEventListener('focusin', out);
      if (before?.isConnected) before.focus();
    };
  }, [open]);
  return ref;
}

/** A final action: the first click says what is lost, the second does it. */
export const Sure: React.FC<{
  label: string;
  /** Says what it is about when the button is only an icon. */
  ariaLabel?: string;
  icon?: React.ReactNode;
  iconOnly?: boolean;
  /** What disappears, and what stays. */
  consequence: string;
  confirm?: string;
  disabled?: boolean;
  onConfirm: () => unknown;
}> = ({ label, ariaLabel, icon, iconOnly = false, consequence, confirm, disabled, onConfirm }) => {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = () => {
    setAsking(false);
    setTimeout(() => trigger.current?.focus(), 0);
  };
  if (!asking)
    return (
      <button ref={trigger} type="button" disabled={disabled} onClick={() => setAsking(true)} aria-label={ariaLabel || (iconOnly ? label : undefined)} title={iconOnly ? label : undefined} className={iconOnly ? btn.icon : btn.danger}>
        {icon}
        {!iconOnly && label}
      </button>
    );
  return (
    <div
      role="alertdialog"
      data-owns-escape
      aria-label={ariaLabel || label}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }}
      className="basis-full w-full min-w-0 max-w-full flex flex-wrap items-center justify-end gap-2 p-3 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-elevated)]"
    >
      {/* A name made of digits has no place to break: it breaks anywhere, and the two answers stay whole. */}
      <p className="grow basis-full min-w-0 text-left text-[13px] text-[var(--text-primary)] [overflow-wrap:anywhere]">{consequence}</p>
      {/* The safe answer has the focus. */}
      <button type="button" autoFocus onClick={cancel} className={`${btn.secondary} shrink-0`}>
        {tx('Annuler', 'Cancel')}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
            setAsking(false);
          } finally {
            setBusy(false);
          }
        }}
        className={`${btn.danger} shrink-0`}
      >
        {confirm || label}
      </button>
    </div>
  );
};

/** A setting that is on or off, on its own line. */
export const SwitchRow: React.FC<{ label: string; help?: string; checked: boolean; onChange: (on: boolean) => void; testId?: string }> = ({ label, help, checked, onChange, testId }) => (
  <label className="flex items-start justify-between gap-4 py-3 border-b border-[var(--border-subtle)] last:border-0 cursor-pointer">
    <span className="min-w-0">
      <span className="block text-sm text-[var(--text-primary)]">{label}</span>
      {help && <span className="block text-[13px] text-[var(--text-secondary)] mt-0.5">{help}</span>}
    </span>
    <input type="checkbox" role="switch" data-testid={testId} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0 accent-[var(--accent)]" />
  </label>
);
