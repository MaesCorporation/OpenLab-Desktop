import React, { useEffect, useState } from 'react';
import { useT, tx } from '../i18n';
import {
  SHORTCUT_ACTIONS,
  comboFromEvent,
  conflictFor,
  formatCombo,
  resolveShortcuts,
  saveShortcutOverrides,
  useShortcutOverrides,
  type ShortcutAction,
} from '../shortcuts';

const kbd = 'text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-code';

/** Shortcut list where each global shortcut can be recorded again or reset. */
export const ShortcutsEditor: React.FC = () => {
  const t = useT();
  const overrides = useShortcutOverrides();
  const map = resolveShortcuts(overrides);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!recording) return;
    // Capture phase on window: the app's own shortcut handler never sees these keys.
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecording(null);
        setMessage('');
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) {
        setMessage(t('shortcuts.needMod'));
        return;
      }
      const other = conflictFor(map, recording, combo);
      if (other) {
        const label = t(SHORTCUT_ACTIONS.find((a) => a.id === other)!.labelKey);
        setMessage(t('shortcuts.conflict', { action: label }));
        return;
      }
      const def = SHORTCUT_ACTIONS.find((a) => a.id === recording)!.def;
      const next = { ...overrides };
      if (combo === def) delete next[recording];
      else next[recording] = combo;
      saveShortcutOverrides(next);
      setRecording(null);
      setMessage('');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, map, overrides, t]);

  const fixed: [string, string][] = [
    [tx('Entrée', 'Enter'), t('shortcuts.send')],
    [tx('Maj+Entrée', 'Shift+Enter'), t('shortcuts.newline')],
    [tx('Échap', 'Esc'), t('shortcuts.close')],
  ];

  return (
    <div className="space-y-2" data-testid="shortcuts-editor">
      <table className="w-full text-sm">
        <tbody>
          {SHORTCUT_ACTIONS.map((a) => (
            <tr key={a.id} className="border-t border-[var(--border-subtle)] first:border-0">
              <td className="py-1.5 text-[var(--text-secondary)]">{t(a.labelKey)}</td>
              <td className="py-1.5 text-right whitespace-nowrap">
                {recording === a.id ? (
                  <span className={`${kbd} animate-pulse`} aria-live="polite">
                    {t('shortcuts.press')}
                  </span>
                ) : (
                  <kbd className={kbd}>{formatCombo(map[a.id])}</kbd>
                )}
                <button
                  onClick={() => {
                    setMessage('');
                    setRecording(recording === a.id ? null : a.id);
                  }}
                  className="ml-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline-offset-2 hover:underline"
                  aria-label={`${t('shortcuts.edit')} : ${t(a.labelKey)}`}
                >
                  {t('shortcuts.edit')}
                </button>
                {overrides[a.id] && (
                  <button
                    onClick={() => {
                      const next = { ...overrides };
                      delete next[a.id];
                      saveShortcutOverrides(next);
                    }}
                    className="ml-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {t('shortcuts.reset')}
                  </button>
                )}
              </td>
            </tr>
          ))}
          {fixed.map(([k, label]) => (
            <tr key={k} className="border-t border-[var(--border-subtle)]">
              <td className="py-1.5 text-[var(--text-secondary)]">{label}</td>
              <td className="py-1.5 text-right">
                <kbd className={kbd}>{k}</kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {message && (
        <p role="alert" className="text-xs text-[var(--warning)]">
          {message}
        </p>
      )}
    </div>
  );
};
