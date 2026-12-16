// Appearance → <html data-theme data-accent data-density style="--ui-scale">.
// Every colour of the UI comes from the CSS tokens in index.css; this module only
// picks which token set is active. The last appearance is cached in localStorage
// so the first frame already has the right theme (no flash before /api/bootstrap).
import type { AppSettings } from '../types';

export type ThemeMode = 'dark' | 'light' | 'system';
export const ACCENTS = ['neutral', 'blue', 'violet', 'emerald', 'amber', 'rose'] as const;
export type AccentName = (typeof ACCENTS)[number];

export interface ResolvedAppearance {
  theme: ThemeMode;
  accent: AccentName;
  fontSize: 'small' | 'medium' | 'large' | 'xlarge';
  compact: boolean;
  /** Stronger borders and secondary text. */
  contrast: boolean;
  /** No animation, whatever the system says. */
  still: boolean;
}

const CACHE_KEY = 'openlab_appearance';
const SCALE = { small: '0.9375', medium: '1', large: '1.0625', xlarge: '1.25' } as const;

/** Normalizes stored settings, including legacy values ('darker', hex accents). */
export function resolveAppearance(a?: Partial<AppSettings['appearance']> | null): ResolvedAppearance {
  const theme: ThemeMode = a?.theme === 'light' || a?.theme === 'system' ? a.theme : 'dark';
  const accent = (ACCENTS as readonly string[]).includes(String(a?.accentColor)) ? (a!.accentColor as AccentName) : 'neutral';
  const fontSize = a?.fontSize === 'small' || a?.fontSize === 'large' || a?.fontSize === 'xlarge' ? a.fontSize : 'medium';
  return { theme, accent, fontSize, compact: !!a?.compactMode, contrast: !!a?.highContrast, still: !!a?.reduceMotion };
}

let media: MediaQueryList | null = null;
let current: ResolvedAppearance = resolveAppearance(null);

function paint() {
  const root = document.documentElement;
  const dark = current.theme === 'dark' || (current.theme === 'system' && !!media?.matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = current.accent;
  root.dataset.density = current.compact ? 'compact' : 'comfortable';
  root.dataset.contrast = current.contrast ? 'high' : 'normal';
  root.dataset.motion = current.still ? 'none' : 'auto';
  root.style.setProperty('--ui-scale', SCALE[current.fontSize]);
}

export function applyAppearance(a?: Partial<AppSettings['appearance']> | null) {
  current = resolveAppearance(a);
  if (!media && typeof window.matchMedia === 'function') {
    media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', () => current.theme === 'system' && paint());
  }
  paint();
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(current));
  } catch {
    // storage unavailable: the theme still applies for this session
  }
}

/** Called before the first render. */
export function applyCachedAppearance() {
  let cached: any = null;
  try {
    cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    cached = null;
  }
  applyAppearance(
    cached
      ? {
          theme: cached.theme,
          accentColor: cached.accent,
          fontSize: cached.fontSize,
          compactMode: cached.compact,
          highContrast: cached.contrast,
          reduceMotion: cached.still,
        }
      : null
  );
}
