// The temperature of a model, in words. The figure stays there for who wants it.
import React from 'react';
import { tx } from '../i18n';
import { field } from './ui';

const STEPS = [
  { id: 'exact', value: 0.2 },
  { id: 'balanced', value: 0.7 },
  { id: 'creative', value: 1.2 },
] as const;
const words = () => ({ exact: tx('Précis', 'Precise'), balanced: tx('Équilibré', 'Balanced'), creative: tx('Créatif', 'Creative') });
const stepOf = (v: number) => (v <= 0.4 ? 'exact' : v <= 0.9 ? 'balanced' : 'creative');
export const temperatureText = (v: number) => words()[stepOf(v)];

export const TemperatureChoice: React.FC<{
  value: number | null;
  onChange: (v: number | null) => void;
  label?: string;
  testId?: string;
  /** What no choice means. */
  usual?: string;
}> = ({ value, onChange, label = tx('Style des réponses (température)', 'Style of the answers (temperature)'), testId, usual = tx('D’origine', 'Usual') }) => {
  const name = React.useId();
  const on = value === null ? 'usual' : stepOf(value);
  const all = [{ id: 'usual', value: null, text: usual }, ...STEPS.map((s) => ({ ...s, text: words()[s.id] }))];
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{label}</legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="segments" data-testid={testId && `${testId}-words`}>
          {all.map((s) => (
            <label key={s.id} data-on={on === s.id}>
              <input type="radio" name={name} checked={on === s.id} onChange={() => onChange(s.value)} className="sr-only" />
              {s.text}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          {tx('Valeur exacte', 'Exact value')}
          <input
            type="number"
            min={0}
            max={2}
            step={0.1}
            value={value ?? ''}
            placeholder="—"
            data-testid={testId}
            onChange={(e) => onChange(e.target.value === '' ? null : Math.max(0, Math.min(2, Number(e.target.value) || 0)))}
            className={`${field} !w-20 !py-1 text-right`}
          />
        </label>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx('Précis : presque toujours la même réponse. Créatif : plus varié, moins sûr.', 'Precise: almost always the same answer. Creative: more varied, less sure.')}
      </p>
    </fieldset>
  );
};
