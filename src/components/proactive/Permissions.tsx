// What is allowed without asking, and what was accepted or refused before.
import React, { useEffect, useState } from 'react';
import type { ToolApproval, ToolGrant } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { btn } from '../ui';
import { toolLabel } from './ApprovalCard';
import { fmtDate } from './RunCard';

const DECISION = txMap({
  executed: ['acceptée', 'allowed'],
  approved: ['acceptée', 'allowed'],
  executing: ['en cours', 'running'],
  failed: ['acceptée, en échec', 'allowed, failed'],
  denied: ['refusée', 'denied'],
  expired: ['sans réponse', 'not answered'],
});
const BY = txMap({
  desktop: ['sur l’ordinateur', 'on the computer'],
  paired_device: ['sur un appareil', 'on a device'],
  telegram: ['sur Telegram', 'on Telegram'],
  discord: ['sur Discord', 'on Discord'],
  slack: ['sur Slack', 'on Slack'],
  whatsapp: ['sur WhatsApp', 'on WhatsApp'],
});
const SCOPE = txMap({ project: ['projet', 'project'], task: ['tâche', 'task'], goal: ['objectif', 'goal'], agent: ['agent', 'agent'] });

export const Permissions: React.FC<{ version: number; agentId?: string }> = ({ version, agentId }) => {
  const [data, setData] = useState<{ grants: ToolGrant[]; history: ToolApproval[] }>({ grants: [], history: [] });
  useEffect(() => {
    api
      .grants()
      .then(setData)
      .catch(() => {});
  }, [version]);
  const change = async (action: 'revoke' | 'convert' | 'revoke-all', id?: string) => setData(await api.changeGrant(action, id));
  const scopeName = (g: ToolGrant) => (g.scope === 'global' ? tx('partout', 'everywhere') : `${SCOPE[g.scope]} « ${g.scopeName} »`);
  const grants = agentId ? data.grants.filter((g) => g.scope === 'agent' && g.scopeId === agentId) : data.grants;

  return (
    <div className="space-y-6" data-testid="permissions">
      <section className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">{agentId ? tx('Ce qu’il peut faire sans demander', 'What it may do without asking') : tx('Ce qui est autorisé sans demander', 'Allowed without asking')}</h2>
          {!agentId && grants.length > 0 && (
            <button onClick={() => change('revoke-all')} className={btn.danger}>
              {tx('Tout retirer', 'Revoke all')}
            </button>
          )}
        </div>
        {grants.length === 0 && (
          <p className="text-[13px] text-[var(--text-secondary)]">
            {tx('Aucune autorisation durable : chaque action qui change quelque chose vous est demandée.', 'No lasting permission: every action that changes something is asked.')}
          </p>
        )}
        <ul>
          {grants.map((g) => (
            <li key={g.id} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border-subtle)] last:border-0 text-[13px]">
              <div className="min-w-0 flex-1 basis-60">
                <span className="text-[var(--text-primary)]">{toolLabel(g.tool)}</span>
                <span className="text-[var(--text-secondary)]"> · {g.summary}{!agentId && ` · ${scopeName(g)}`}</span>
                <div className={`text-xs ${g.legacy ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}>
                  {g.legacy
                    ? tx('Ancienne autorisation : sans limite ni fin.', 'Old permission: no limit and no end.')
                    : tx(
                        `Jusqu’au ${fmtDate(g.expiresAt)} · utilisée ${g.usesCount} fois${g.maxUses ? ` sur ${g.maxUses}` : ''}`,
                        `Until ${fmtDate(g.expiresAt)} · used ${g.usesCount}${g.maxUses ? ` of ${g.maxUses}` : ''} times`
                      )}
                </div>
              </div>
              {g.legacy && (
                <button onClick={() => change('convert', g.id)} className={btn.secondary}>
                  {tx('Limiter à 30 jours', 'Limit to 30 days')}
                </button>
              )}
              <button onClick={() => change('revoke', g.id)} className={btn.danger}>
                {tx('Retirer', 'Revoke')}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {!agentId && (
        <section className="space-y-1">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Décisions passées', 'Past decisions')}</h2>
          {data.history.length === 0 && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Aucune pour l’instant.', 'None yet.')}</p>}
          <ul>
            {data.history.map((a) => (
              <li key={a.id} className="py-2 border-b border-[var(--border-subtle)] last:border-0 text-[13px] text-[var(--text-secondary)]">
                <span className="text-[var(--text-primary)]">{toolLabel(a.tool)}</span> · {DECISION[a.status || ''] || a.status} {a.decidedBy && BY[a.decidedBy]} · {fmtDate(a.decidedAt || a.createdAt)}
                <code className="block truncate text-xs">{JSON.stringify(a.args)}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
