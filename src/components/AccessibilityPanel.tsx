import React from 'react';
import type { AppSettings } from '../types';
import { tx, useT } from '../i18n';
import { resolveAppearance } from '../theme/theme';
import { SwitchRow } from './dialog';
import { field } from './ui';

interface Props {
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
}

/** Settings › Accessibility: what makes the screen easier to read and to use. */
export const AccessibilityPanel: React.FC<Props> = ({ settings, onUpdateSetting }) => {
  const t = useT();
  const cur = resolveAppearance(settings.appearance);
  const set = (patch: Partial<AppSettings['appearance']>) => onUpdateSetting('appearance', { ...settings.appearance, ...patch });
  return (
    <div data-testid="accessibility">
      <label className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-[var(--border-subtle)] text-sm text-[var(--text-primary)]">
        {t('appearance.textSize')}
        <select value={cur.fontSize} onChange={(e) => set({ fontSize: e.target.value as AppSettings['appearance']['fontSize'] })} className={`${field} !w-auto`}>
          <option value="small">{t('appearance.small')}</option>
          <option value="medium">{t('appearance.medium')}</option>
          <option value="large">{t('appearance.large')}</option>
          <option value="xlarge">{t('appearance.xlarge')}</option>
        </select>
      </label>
      <SwitchRow
        label={tx('Contraste renforcé', 'Higher contrast')}
        help={tx('Textes secondaires et bordures plus marqués, en clair comme en sombre.', 'Stronger secondary text and borders, in light and dark.')}
        checked={cur.contrast}
        onChange={(highContrast) => set({ highContrast })}
        testId="high-contrast"
      />
      <SwitchRow
        label={tx('Couper les animations', 'Turn animations off')}
        help={tx('OpenLab suit déjà le réglage de votre système. Ceci les coupe toujours.', 'OpenLab already follows the setting of your system. This always turns them off.')}
        checked={cur.still}
        onChange={(reduceMotion) => set({ reduceMotion })}
        testId="reduce-motion"
      />
      <p className="pt-3 text-[13px] text-[var(--text-secondary)]">
        {tx('Tout se fait au clavier : Ctrl+K ouvre la recherche et les actions, Tab passe d’un élément à l’autre, Échap ferme.', 'Everything works with the keyboard: Ctrl+K opens the search and the actions, Tab goes from one item to the next, Escape closes.')}
      </p>
    </div>
  );
};
