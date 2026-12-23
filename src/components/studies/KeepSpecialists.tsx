// At the end of a study: those created for it can be kept for the next ones. They go away with it otherwise.
import React, { useState } from 'react';
import { Save } from 'lucide-react';
import type { ResearchCatalog, ResearchStudy } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, panel } from '../ui';

export const KeepSpecialists: React.FC<{
  study: ResearchStudy;
  catalog: ResearchCatalog;
  onCatalog: (c: ResearchCatalog) => void;
  onStudy: (s: ResearchStudy) => void;
}> = ({ study, catalog, onCatalog, onStudy }) => {
  const HIDDEN = `openlab.study.keep.${study.id}`;
  const [hidden, setHidden] = useState(() => Boolean(localStorage.getItem(HIDDEN)));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const made = study.team.filter((m) => m.role === 'custom' && !m.spec_id);
  if (hidden || !made.length) return null;
  const keep = async (key: string) => {
    setBusy(key);
    setError('');
    try {
      onStudy((await api.changeResearch(study.id, 'keep', { member: key })).study);
      onCatalog({ ...catalog, mine: (await api.researchRoles()).mine });
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <section
      className={`${panel} bg-[var(--bg-main)] p-4 space-y-2`}
      aria-label={tx('Garder les spécialistes créés', 'Keep the specialists created')}
      data-testid="keep-specialists"
    >
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-primary)]">
        <span className="flex-1 basis-64">
          {tx('Créé pour cette étude. Le garder pour les prochaines ?', 'Created for this study. Keep it for the next ones?')}
        </span>
        {made.map((m) => (
          <button key={m.key} type="button" disabled={Boolean(busy)} onClick={() => void keep(m.key)} className={btn.secondary} data-testid="keep-specialist">
            <Save className="w-4 h-4" aria-hidden="true" /> {tx(`Garder ${m.name}`, `Keep ${m.name}`)}
          </button>
        ))}
        <button type="button" onClick={() => (localStorage.setItem(HIDDEN, '1'), setHidden(true))} className={btn.ghost}>
          {tx('Non merci', 'No thanks')}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
    </section>
  );
};
