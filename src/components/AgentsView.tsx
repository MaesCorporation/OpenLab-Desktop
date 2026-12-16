import React from 'react';
import { Bot } from 'lucide-react';
import type { NavView } from '../types';
import { tx } from '../i18n';
import { btn, EmptyState, Screen } from './ui';

export const AgentsView: React.FC<{ onOpen: (view: NavView) => void }> = ({ onOpen }) => (
  <Screen title="Agents" testId="agents">
    <EmptyState
      icon={<Bot className="w-7 h-7" />}
      title={tx('Aucun agent pour le moment', 'No agent yet')}
      action={
        <>
          <button onClick={() => onOpen('tasks')} className={btn.primary}>
            {tx('Planifier une tâche', 'Schedule a task')}
          </button>
          <button onClick={() => onOpen('goals')} className={btn.secondary}>
            {tx('Voir la mémoire', 'See the memory')}
          </button>
        </>
      }
    >
      {tx('Vos tâches et vos objectifs travaillent déjà pour vous. Ils se regrouperont ici par agent.', 'Your tasks and goals already work for you. They will be grouped here by agent.')}
    </EmptyState>
  </Screen>
);
