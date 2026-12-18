import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { agentWarnings, type AgentWarning } from '../../lib/agentWarnings';
import { useAppStore } from '../../store/appStore';
import { tx } from '../../i18n';
import { getCredentials } from '../../services/api';

type About = Parameters<typeof agentWarnings>[0];

/** What would keep this agent from working, as it is set now. */
export function useAgentWarnings(a: About): AgentWarning[] {
  const connectors = useAppStore((s) => s.connectors);
  const skills = useAppStore((s) => s.skills);
  const models = useAppStore((s) => s.models);
  const providers = useAppStore((s) => s.providerStatus);
  const defaults = useAppStore((s) => s.modelDefaults);
  return agentWarnings(a, { connectors, models, providers, defaults, skills });
}

export const AgentWarnings: React.FC<{ agent: About }> = ({ agent }) => {
  const list = useAgentWarnings(agent);
  const open = useAppStore((s) => s.openPlugins);
  if (!list.length) return null;
  return (
    <ul data-testid="agent-warnings" aria-label={tx('À vérifier', 'To check')} className="rounded-[var(--radius-control)] border border-[var(--warning)] px-3 py-2 space-y-1.5">
      {list.map((w) => (
        <li key={w.id} data-warning={w.id} className="flex items-start gap-2 text-[13px] text-[var(--text-primary)]">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          <span className="min-w-0">
            {w.text}{' '}
            {w.place && getCredentials().kind === 'app' && (
              <button type="button" onClick={() => open(w.place!)} className="underline">
                {w.place === 'skills' ? tx('Ouvrir les skills', 'Open the skills') : tx('Ouvrir le connecteur', 'Open the connector')}
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
};
