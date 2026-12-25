// When it works by itself, chosen without writing anything: how often, and at what time.
import React, { useState } from 'react';
import { tx } from '../../../i18n';
import { dayName, everyLabel, fromSentence, toSentence, type Every, type When } from '../../../lib/when';
import { field } from '../../ui';
import type { TabProps } from './shared';

export const WhenChoice: React.FC<TabProps> = ({ spec, set }) => {
  const { task } = spec;
  const [free, setFree] = useState(() => fromSentence(task.schedule).every === 'other');
  const w = fromSentence(task.schedule);
  const now: Every = free ? 'other' : w.every;
  const plan = (patch: Partial<When>) => set({ task: { ...task, schedule: toSentence({ ...w, ...patch }) } });
  return (
    <div className="space-y-3" data-testid="when-choice">
      <div className="segments" role="group" aria-label={tx('Quand travaille-t-il ?', 'When does it work?')}>
        <button type="button" data-on={!task.on} aria-pressed={!task.on} onClick={() => set({ task: { ...task, on: false } })}>
          {tx('Quand je lui écris', 'When I write to it')}
        </button>
        <button type="button" data-on={task.on} aria-pressed={task.on} data-testid="when-on" onClick={() => set({ task: { ...task, on: true, prompt: task.prompt || spec.mission } })}>
          {tx('Aussi tout seul, à heure fixe', 'Also by itself, at a set time')}
        </button>
      </div>
      {task.on && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <select
              value={now}
              aria-label={tx('Fréquence', 'Frequency')}
              data-testid="when-every"
              onChange={(e) => {
                const every = e.target.value as Every;
                setFree(every === 'other');
                if (every !== 'other') plan({ every });
              }}
              className={`${field} !w-auto`}
            >
              {(['day', 'workdays', 'week', 'month', 'hour', 'other'] as const).map((e) => (
                <option key={e} value={e}>
                  {everyLabel(e)}
                </option>
              ))}
            </select>
            {now === 'week' && (
              <select value={w.day} aria-label={tx('Jour', 'Day')} data-testid="when-day" onChange={(e) => plan({ day: Number(e.target.value) })} className={`${field} !w-auto`}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <option key={d} value={d}>
                    {dayName(d)}
                  </option>
                ))}
              </select>
            )}
            {now !== 'hour' && now !== 'other' && (
              <>
                {tx('à', 'at')}
                <input type="time" value={w.at} aria-label={tx('Heure', 'Time')} data-testid="when-at" onChange={(e) => e.target.value && plan({ at: e.target.value })} className={`${field} !w-auto`} />
              </>
            )}
          </div>
          {now === 'other' && (
            <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
              {tx('Une phrase suffit : « chaque lundi à 9h ».', 'A sentence is enough: “every monday at 9am”.')}
              <input value={task.schedule} data-testid="when-words" onChange={(e) => set({ task: { ...task, schedule: e.target.value } })} className={field} />
            </label>
          )}
          <label className="block space-y-1 text-[13px] text-[var(--text-primary)]">
            {tx('Ce qu’il fait à chaque fois', 'What it does each time')}
            <textarea rows={2} value={task.prompt} onChange={(e) => set({ task: { ...task, prompt: e.target.value } })} className={field} />
          </label>
        </>
      )}
    </div>
  );
};
