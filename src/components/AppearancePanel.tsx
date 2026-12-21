import React from 'react';
import { Moon, Sun, Monitor, Check } from 'lucide-react';
import type { AppSettings } from '../types';
import { LANGS, setLang, useT, tx } from '../i18n';
import { ACCENTS, resolveAppearance, type AccentName, type ThemeMode } from '../theme/theme';

interface Props {
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
}

const THEMES: { id: ThemeMode; label: 'appearance.dark' | 'appearance.light' | 'appearance.system'; icon: React.ReactNode }[] = [
  { id: 'dark', label: 'appearance.dark', icon: <Moon className="w-4 h-4" aria-hidden="true" /> },
  { id: 'light', label: 'appearance.light', icon: <Sun className="w-4 h-4" aria-hidden="true" /> },
  { id: 'system', label: 'appearance.system', icon: <Monitor className="w-4 h-4" aria-hidden="true" /> },
];
// Swatch colours shown in the picker (the real values live in index.css per theme).
const SWATCH: Record<AccentName, string> = {
  neutral: 'oklch(0.6 0 0)',
  blue: 'oklch(0.62 0.16 258)',
  violet: 'oklch(0.62 0.17 295)',
  emerald: 'oklch(0.64 0.13 165)',
  amber: 'oklch(0.7 0.14 70)',
  rose: 'oklch(0.64 0.17 12)',
};

const chip = (active: boolean) =>
  `flex items-center gap-2 px-3 py-2 rounded-[var(--radius-control)] border text-sm transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
    active
      ? 'border-[var(--accent)] bg-[var(--bg-surface-hover)] text-[var(--text-primary)]'
      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
  }`;

export const AppearancePanel: React.FC<Props> = ({ settings, onUpdateSetting }) => {
  const t = useT();
  const cur = resolveAppearance(settings.appearance);
  const set = (patch: Partial<AppSettings['appearance']>) => onUpdateSetting('appearance', { ...settings.appearance, ...patch });

  return (
    <div className="space-y-6" data-ol-slot="settings.appearance">
      <section>
        <h3 className="text-sm font-medium text-[var(--text-primary)] mb-2">{t('appearance.theme')}</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('appearance.theme')}>
          {THEMES.map((th) => (
            <button key={th.id} role="radio" aria-checked={cur.theme === th.id} className={chip(cur.theme === th.id)} onClick={() => set({ theme: th.id })}>
              {th.icon}
              {t(th.label)}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--text-muted)]">{t('appearance.systemHint')}</p>
      </section>

      <section>
        <h3 className="text-sm font-medium text-[var(--text-primary)] mb-2">{t('appearance.accent')}</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('appearance.accent')}>
          {ACCENTS.map((a) => (
            <button key={a} role="radio" aria-checked={cur.accent === a} className={chip(cur.accent === a)} onClick={() => set({ accentColor: a })}>
              <span className="w-4 h-4 rounded-full flex items-center justify-center" style={{ background: SWATCH[a] }} aria-hidden="true">
                {cur.accent === a && <Check className="w-3 h-3 text-[var(--bg-main)]" />}
              </span>
              {t(`accent.${a}` as const)}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="text-sm font-medium text-[var(--text-primary)] mb-2">{t('appearance.textSize')}</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('appearance.textSize')}>
          {(
            [
              ['small', 'appearance.small'],
              ['medium', 'appearance.medium'],
              ['large', 'appearance.large'],
              ['xlarge', 'appearance.xlarge'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="radio" aria-checked={cur.fontSize === id} className={chip(cur.fontSize === id)} onClick={() => set({ fontSize: id })}>
              {t(label)}
            </button>
          ))}
        </div>
      </section>

      <label className="flex items-center justify-between p-3.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] cursor-pointer">
        <span className="text-sm text-[var(--text-primary)]">{t('appearance.compact')}</span>
        <input type="checkbox" checked={cur.compact} onChange={(e) => set({ compactMode: e.target.checked })} className="accent-[var(--accent)] w-4 h-4" />
      </label>

      <section data-testid="traces-setting">
        <h3 className="text-sm font-medium text-[var(--text-primary)] mb-2">{tx('Réflexion et actions, au-dessus des réponses', 'Thinking and actions, above the answers')}</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tx('Réflexion et actions', 'Thinking and actions')}>
          {(
            [
              ['hidden', tx('Masquées', 'Hidden')],
              ['summary', tx('Résumées', 'Summary')],
              ['detailed', tx('Détaillées', 'Detailed')],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={(settings.appearance.traces || 'summary') === id} className={chip((settings.appearance.traces || 'summary') === id)} onClick={() => set({ traces: id })}>
              {label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          {tx(
            'Résumées : la réflexion du modèle et les actions d’OpenLab en une ligne. Détaillées : aussi ce que chaque outil a reçu et rendu, revu pas à pas. Les secrets sont toujours masqués.',
            'Summary: the model’s thinking and OpenLab’s actions in one line each. Detailed: also what each tool received and gave, step by step. Secrets are always hidden.'
          )}
        </p>
      </section>

      <section>
        <h3 className="text-sm font-medium text-[var(--text-primary)] mb-2">{t('appearance.language')}</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('appearance.language')}>
          {LANGS.map((l) => (
            <button
              key={l.id}
              role="radio"
              aria-checked={(settings.appearance.language || 'fr') === l.id}
              className={chip((settings.appearance.language || 'fr') === l.id)}
              onClick={() => {
                setLang(l.id);
                set({ language: l.id });
              }}
            >
              {l.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--text-muted)]">{t('appearance.languageHint')}</p>
      </section>

      <p className="text-xs text-[var(--text-muted)]">
        {tx('Pour aller plus loin : un fichier ', 'Going further: a ')}
        <code className="font-mono-code">theme.json</code> {tx('ou', 'or')} <code className="font-mono-code">user.css</code>{' '}
        {tx(
          'dans le dossier de données d’OpenLab remplace n’importe quel jeton de couleur (voir docs/extensions.md).',
          'file in OpenLab’s data folder overrides any color token (see docs/extensions.md).'
        )}
      </p>
    </div>
  );
};
