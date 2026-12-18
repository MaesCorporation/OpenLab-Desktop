// What happened to the installed skills: installed, given to a model, scripts that ran.
import React, { useEffect, useState } from 'react';
import type { Agent, SkillLogEntry } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { fmtDate } from './RunCard';

const EVENT = txMap({
  installed: ['installé', 'installed'],
  updated: ['mis à jour', 'updated'],
  removed: ['désinstallé', 'uninstalled'],
  enabled: ['activé', 'turned on'],
  disabled: ['désactivé', 'turned off'],
  given: ['donné à un agent', 'given to an agent'],
  taken: ['retiré à un agent', 'taken from an agent'],
  loaded: ['utilisé pour une réponse', 'used for an answer'],
  script: ['script lancé, avec votre accord', 'script run, with your consent'],
});

export const SkillHistory: React.FC<{ agents: Agent[]; version: number; keep: (e: SkillLogEntry) => boolean }> = ({ agents, version, keep }) => {
  const [entries, setEntries] = useState<SkillLogEntry[] | null>(null);
  useEffect(() => {
    api
      .skillLog()
      .then((r) => setEntries(r.entries))
      .catch(() => setEntries([]));
  }, [version]);
  if (!entries) return null;
  const shown = entries.filter(keep);
  if (!shown.length) return <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">{tx('Rien à montrer.', 'Nothing to show.')}</p>;
  return (
    <ul data-testid="skill-history">
      {shown.map((e) => (
        <li key={e.id} data-event={e.event} className="py-2 border-b border-[var(--border-subtle)] last:border-0 text-[13px]">
          <div className="text-[var(--text-primary)]">
            {e.name} · {EVENT[e.event] || e.event}
          </div>
          <p className="text-xs text-[var(--text-secondary)] break-words">{[fmtDate(e.at), agents.find((a) => a.id === e.agent_id)?.name, e.detail].filter(Boolean).join(' · ')}</p>
        </li>
      ))}
    </ul>
  );
};
