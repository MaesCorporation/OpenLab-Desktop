import React, { useEffect, useState } from 'react';
import { tx } from '../i18n';
import { useAppStore } from '../store/appStore';
import { field } from './ui';

/**
 * An amount typed in the currency the costs are shown in. It is kept in dollars, like every cost of the
 * providers: `usd` in, `onChange(usd)` out.
 */
export const MoneyField: React.FC<{ usd: number; onChange: (usd: number) => void; ariaLabel?: string; id?: string; testId?: string; onlyOnBlur?: boolean; digits?: number }> = ({ usd, onChange, ariaLabel, id, testId, onlyOnBlur, digits = 2 }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const eur = display.currency === 'EUR';
  const rate = eur ? display.eurPerUsd || 0.92 : 1;
  const shown = (u: number) => (u > 0 ? String(Number((u * rate).toFixed(digits))).replace('.', tx(',', '.')) : '');
  const [text, setText] = useState(() => shown(usd));
  const toUsd = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0) / rate;
  const save = (v: string) => onChange(toUsd(v));
  // The amount changed from outside (another starting point chosen): the field shows it, never an old one.
  useEffect(() => {
    if (Math.abs(toUsd(text) - usd) > 1e-6) setText(shown(usd));
  }, [usd]);
  return (
    <span className="inline-flex items-center gap-1.5">
      <input
        id={id}
        inputMode="decimal"
        value={text}
        data-testid={testId}
        aria-label={ariaLabel && `${ariaLabel} (${eur ? tx('euros', 'euros') : tx('dollars', 'dollars')})`}
        onChange={(e) => {
          const v = e.target.value.replace(/[^\d.,]/g, '');
          setText(v);
          if (!onlyOnBlur) save(v);
        }}
        onBlur={() => onlyOnBlur && save(text)}
        className={`${field} !w-24 text-right`}
      />
      <span aria-hidden="true" className="text-[13px] text-[var(--text-secondary)]">
        {eur ? '€' : '$'}
      </span>
    </span>
  );
};

/** Said next to a limit in euros: the rate is the user's, not a live one. */
export const RateNote: React.FC = () => {
  const display = useAppStore((s) => s.usageDisplay);
  if (display.currency !== 'EUR') return null;
  return <>{tx(`Au taux de ${display.eurPerUsd.toLocaleString('fr-FR')} € pour 1 $, à régler dans Paramètres › Utilisation.`, `At €${display.eurPerUsd} for $1, set in Settings › Usage.`)}</>;
};
