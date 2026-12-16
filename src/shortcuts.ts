// Editable keyboard shortcuts. A combination is stored as text: "Mod+K", "Mod+Shift+P",
// "Alt+N" — "Mod" is Ctrl on Windows/Linux and ⌘ on macOS. Overrides live in the
// `shortcuts` setting; a missing entry means the default.
import { useSyncExternalStore } from 'react';
import type { MessageKey } from './i18n';

export type ShortcutAction = 'search' | 'newChat' | 'sidebar' | 'settings' | 'lock' | 'agents' | 'activity' | 'memory' | 'pause';

export const SHORTCUT_ACTIONS: { id: ShortcutAction; labelKey: MessageKey; def: string }[] = [
  { id: 'search', labelKey: 'shortcuts.search', def: 'Mod+K' },
  { id: 'newChat', labelKey: 'shortcuts.new', def: 'Mod+N' },
  { id: 'sidebar', labelKey: 'shortcuts.sidebar', def: 'Mod+B' },
  { id: 'settings', labelKey: 'shortcuts.settings', def: 'Mod+,' },
  { id: 'agents', labelKey: 'shortcuts.agents', def: 'Mod+Shift+A' },
  { id: 'activity', labelKey: 'shortcuts.activity', def: 'Mod+Shift+I' },
  { id: 'memory', labelKey: 'shortcuts.memory', def: 'Mod+Shift+M' },
  { id: 'pause', labelKey: 'shortcuts.pause', def: 'Mod+Shift+P' },
  { id: 'lock', labelKey: 'shortcuts.lock', def: 'Mod+L' },
];

const isMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

/** "Mod+Shift+K" for a key event, or '' when it cannot be a shortcut (no Mod/Alt, or a lone modifier). */
export function comboFromEvent(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string {
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'CapsLock'].includes(e.key)) return '';
  const mod = e.ctrlKey || e.metaKey;
  if (!mod && !e.altKey) return '';
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [mod && 'Mod', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
}

/** Human form: "Ctrl+Maj+K" / "⌘⇧K". */
export function formatCombo(combo: string, mac = isMac()): string {
  const parts = combo.split('+');
  // The key itself may be "+" ("Mod++").
  if (combo.endsWith('++')) parts.splice(parts.length - 2, 2, '+');
  return parts
    .map((p) => (p === 'Mod' ? (mac ? '⌘' : 'Ctrl') : p === 'Shift' ? (mac ? '⇧' : 'Maj') : p === 'Alt' ? (mac ? '⌥' : 'Alt') : p))
    .join(mac ? '' : '+');
}

/** Valid overrides only (known action, well-formed combination). */
export function sanitizeOverrides(raw: unknown): Partial<Record<ShortcutAction, string>> {
  const out: Partial<Record<ShortcutAction, string>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const a of SHORTCUT_ACTIONS) {
    const v = (raw as Record<string, unknown>)[a.id];
    if (typeof v === 'string' && /^(Mod\+|Alt\+)(Alt\+)?(Shift\+)?.{1,12}$/.test(v)) out[a.id] = v;
  }
  return out;
}

export function resolveShortcuts(overrides: Partial<Record<ShortcutAction, string>> = {}): Record<ShortcutAction, string> {
  const out = {} as Record<ShortcutAction, string>;
  for (const a of SHORTCUT_ACTIONS) out[a.id] = overrides[a.id] || a.def;
  return out;
}

/** The other action already using `combo`, if any. */
export function conflictFor(map: Record<ShortcutAction, string>, id: ShortcutAction, combo: string): ShortcutAction | null {
  return (Object.keys(map) as ShortcutAction[]).find((k) => k !== id && map[k] === combo) || null;
}

// Small store so the shortcuts dialog and the global key handler share the same map.
let overrides: Partial<Record<ShortcutAction, string>> = {};
let saver: ((o: Partial<Record<ShortcutAction, string>>) => void) | null = null;
const listeners = new Set<() => void>();
export function setShortcutOverrides(o: unknown) {
  overrides = sanitizeOverrides(o);
  listeners.forEach((l) => l());
}
/** Registered by the app: persists the overrides in the `shortcuts` setting. */
export function setShortcutSaver(fn: typeof saver) {
  saver = fn;
}
export function saveShortcutOverrides(o: Partial<Record<ShortcutAction, string>>) {
  setShortcutOverrides(o);
  saver?.(overrides);
}
export function getShortcuts() {
  return resolveShortcuts(overrides);
}
export function useShortcutOverrides() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => overrides
  );
}
