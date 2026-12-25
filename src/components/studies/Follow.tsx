// Following a subject: how often, and the limit of each wake. The same choices from a finished study and in Tasks.
import React, { useState } from 'react';
import { BellRing } from 'lucide-react';
import type { ScheduledTask } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { MoneyField } from '../MoneyField';
import { btn, field, panel } from '../ui';

/** The time proposed for one wake, in minutes. */
export const FOLLOW_MINUTES = 10;
const label = 'space-y-1 text-xs text-[var(--text-secondary)] block';

export const FollowLimits: React.FC<{ minutes: number; usd: number; onChange: (patch: { study_minutes?: number; max_cost_usd?: number }) => void }> = ({ minutes, usd, onChange }) => (
  <>
    <label className={label}>
      {tx('Durée maximale de chaque vérification', 'Time limit of each check')}
      <select value={minutes} onChange={(e) => onChange({ study_minutes: Number(e.target.value) })} className={field} data-testid="follow-minutes">
        {[...new Set([minutes, 5, 10, 30, 60])].filter(Boolean).sort((a, b) => a - b).map((m) => (
          <option key={m} value={m}>
            {m} min
          </option>
        ))}
        <option value={0}>{tx('Aucune (une limite de dépense alors)', 'None (a money limit then)')}</option>
      </select>
    </label>
    <label className={label}>
      {tx('Dépense maximale de chaque vérification (vide : aucune)', 'Money limit of each check (empty: none)')}
      <span className="block">
        <MoneyField usd={usd} onChange={(max_cost_usd) => onChange({ max_cost_usd })} testId="follow-money" />
      </span>
    </label>
  </>
);

const EVERY = () => [
  { key: 'day', cron: '0 9 * * *', label: tx('Tous les jours à 9 h', 'Every day at 9am') },
  { key: 'week', cron: '0 9 * * 1', label: tx('Chaque lundi à 9 h', 'Every Monday at 9am') },
  { key: 'month', cron: '0 9 1 * *', label: tx('Le 1er de chaque mois à 9 h', 'The 1st of each month at 9am') },
];

/** « Follow this subject », under a finished study. */
export const Follow: React.FC<{ study: { id: string; title: string } }> = ({ study }) => {
  const [open, setOpen] = useState(false);
  const [every, setEvery] = useState('week');
  const [limits, setLimits] = useState({ study_minutes: FOLLOW_MINUTES, max_cost_usd: 0 });
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    const name = `${tx('Suivre', 'Follow')} : ${study.title}`.slice(0, 120);
    const task: Partial<ScheduledTask> = { name, prompt: name, cron_expr: EVERY().find((x) => x.key === every)!.cron, study_id: study.id, ...limits, catch_up: true, notify_policy: 'changes' };
    try {
      await api.saveTask(task);
      setOpen(false);
      setSaid(tx('Ce sujet est suivi. Vous le retrouvez dans Tâches.', 'This subject is followed. You find it in Tasks.'));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      <button type="button" onClick={() => (setSaid(''), setOpen(!open))} aria-expanded={open} className={btn.secondary} data-testid="study-follow">
        <BellRing className="w-4 h-4" aria-hidden="true" /> {tx('Suivre ce sujet', 'Follow this subject')}
      </button>
      <span role="status" className="text-xs text-[var(--text-secondary)]">
        {said}
      </span>
      {open && (
        <div className={`${panel} p-3 space-y-2 w-full`} data-testid="follow-form">
          <p className="text-xs text-[var(--text-secondary)]">
            {tx(
              'OpenLab refait les recherches et relit les pages, sans modèle. Rien de nouveau : rien n’est dépensé. Du nouveau : seules les parties touchées sont refaites, et vous êtes prévenu.',
              'OpenLab searches and reads the pages again, without a model. Nothing new: nothing is spent. Something new: only the parts it touches are done again, and you are told.'
            )}
          </p>
          <label className={label}>
            {tx('Quand ?', 'When?')}
            <select value={every} onChange={(e) => setEvery(e.target.value)} className={field} data-testid="follow-every">
              {EVERY().map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          <FollowLimits minutes={limits.study_minutes} usd={limits.max_cost_usd} onChange={(p) => setLimits({ ...limits, ...p })} />
          {error && (
            <p role="alert" className="text-xs text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
              {tx('Annuler', 'Cancel')}
            </button>
            <button type="button" onClick={save} className={btn.primary} data-testid="follow-save">
              {tx('Suivre', 'Follow')}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
