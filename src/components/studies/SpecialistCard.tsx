// The card of a specialist: read, and changed. The same fields wherever it comes from.
import React, { useId } from 'react';
import type { ResearchRole } from '../../types';
import { tx } from '../../i18n';
import { field } from '../ui';

/** The method, the checks and the limits, under the mission. Nothing when the card is a simple one. */
export const CardMore: React.FC<{ card: ResearchRole }> = ({ card }) => (
  <>
    {card.gives && (
      <p>
        <span className="block font-medium text-[var(--text-primary)]">{tx('Résultat attendu', 'Expected result')}</span>
        {card.gives}
      </p>
    )}
    {card.method && (
      <div>
        <span className="block font-medium text-[var(--text-primary)]">{tx('Méthode', 'Method')}</span>
        <ol className="list-decimal pl-4">
          {card.method.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ol>
      </div>
    )}
    {card.checks && (
      <p>
        <span className="block font-medium text-[var(--text-primary)]">{tx('Contrôles', 'Checks')}</span>
        {card.checks.join(' · ')}
      </p>
    )}
    {card.limits && (
      <p>
        <span className="block font-medium text-[var(--text-primary)]">{tx('Limites', 'Limits')}</span>
        {card.limits}
      </p>
    )}
  </>
);

const label = 'block text-[13px] font-medium text-[var(--text-primary)]';
const help = 'block text-xs font-normal text-[var(--text-secondary)]';

/** Every field of a card. The lists are written one line for each. */
export const CardFields = <T extends ResearchRole>({ card, onChange }: { card: T; onChange: (c: T) => void }) => {
  const id = useId();
  const list = (key: 'method' | 'checks', title: string, hint: string, rows: number) => (
    <label className={`${label} space-y-1`} htmlFor={`${id}${key}`}>
      <span className="block">{title}</span>
      <span className={help}>{hint}</span>
      <textarea
        id={`${id}${key}`}
        rows={rows}
        value={(card[key] || []).join('\n')}
        data-testid={`card-${key}`}
        onChange={(e) => onChange({ ...card, [key]: e.target.value ? e.target.value.split('\n') : undefined })}
        className={`${field} font-normal`}
      />
    </label>
  );
  return (
    <div className="grid gap-3 md:grid-cols-2" data-testid="card-fields">
      <label className={`${label} space-y-1`}>
        <span className="block">{tx('Nom', 'Name')}</span>
        <input
          value={card.name}
          maxLength={60}
          data-testid="card-name"
          onChange={(e) => onChange({ ...card, name: e.target.value })}
          className={`${field} font-normal`}
        />
      </label>
      <label className={`${label} space-y-1`}>
        <span className="block">{tx('Ce qu’il fait, en une ligne', 'What it does, in one line')}</span>
        <input
          value={card.does}
          maxLength={160}
          data-testid="card-does"
          onChange={(e) => onChange({ ...card, does: e.target.value })}
          className={`${field} font-normal`}
        />
      </label>
      <label className={`${label} space-y-1 md:col-span-2`}>
        <span className="block">{tx('Mission', 'Mission')}</span>
        <textarea
          rows={3}
          value={card.mission}
          maxLength={1500}
          data-testid="card-mission"
          onChange={(e) => onChange({ ...card, mission: e.target.value })}
          className={`${field} font-normal`}
        />
      </label>
      <label className={`${label} space-y-1 md:col-span-2`}>
        <span className="block">{tx('Résultat attendu, en une phrase (facultatif)', 'Expected result, in one sentence (optional)')}</span>
        <input
          value={card.gives || ''}
          maxLength={120}
          data-testid="card-gives"
          onChange={(e) => onChange({ ...card, gives: e.target.value || undefined })}
          className={`${field} font-normal`}
        />
      </label>
      {list(
        'method',
        tx('Méthode (facultatif)', 'Method (optional)'),
        tx(
          'De 3 à 7 étapes, une par ligne. OpenLab signale celles qui ne sont pas traitées.',
          '3 to 7 steps, one per line. OpenLab says which ones were not covered.'
        ),
        4
      )}
      {list(
        'checks',
        tx('Contrôles (facultatif)', 'Checks (optional)'),
        tx('Ce qu’il doit vérifier avant de conclure, un par ligne.', 'What it must check before it concludes, one per line.'),
        4
      )}
      <label className={`${label} space-y-1 md:col-span-2`}>
        <span className="block">{tx('Limites (facultatif)', 'Limits (optional)')}</span>
        <input
          value={card.limits || ''}
          maxLength={280}
          data-testid="card-limits"
          onChange={(e) => onChange({ ...card, limits: e.target.value || undefined })}
          className={`${field} font-normal`}
        />
      </label>
    </div>
  );
};
