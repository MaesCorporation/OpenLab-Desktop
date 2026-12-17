import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { AgentHealth } from '../../types';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { formatMoney } from '../../lib/format';
import { tx } from '../../i18n';
import { fmtDate } from './RunCard';

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-4 py-1.5 text-xs border-b border-[var(--border-subtle)] last:border-0">
    <dt className="text-[var(--text-secondary)]">{label}</dt>
    <dd className="text-[var(--text-primary)] text-right">{children}</dd>
  </div>
);

/** What works, what does not, what comes next and what it costs. */
export const HealthPanel: React.FC<{ version: number }> = ({ version }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const [h, setH] = useState<AgentHealth | null>(null);
  useEffect(() => {
    const load = () => {
      api
        .agentHealth()
        .then(setH)
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [version]);
  if (!h) return null;

  const money = (n: number) => formatMoney(n, display);
  const problems = [
    h.paused && tx('L’agent est en pause : rien ne démarre.', 'The agent is paused: nothing starts.'),
    !h.paused && h.tasksPaused && tx('Les tâches planifiées sont en pause.', 'Scheduled tasks are paused.'),
    ...h.providers.map((p) => `${p.provider} : ${p.why}`),
    ...h.mcp.map((name) => tx(`Serveur MCP arrêté : ${name}`, `MCP server stopped: ${name}`)),
    ...h.sources.map((s) => `${s.name} : ${s.last_error}`),
    h.telegram,
    h.expiringApprovals > 0 && tx(`${h.expiringApprovals} demande(s) expirent dans moins de deux heures.`, `${h.expiringApprovals} request(s) expire in less than two hours.`),
    h.notifications.failed > 0 && tx(`${h.notifications.failed} notification(s) non envoyée(s) cette semaine.`, `${h.notifications.failed} notification(s) not sent this week.`),
    ...h.failed.map((r) => `${r.title} : ${r.error_message}`),
  ].filter(Boolean) as string[];
  const quietRate = h.heartbeat.checks ? Math.round((h.heartbeat.quiet / h.heartbeat.checks) * 100) : null;
  const section = 'p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)]';

  return (
    <div className="space-y-4" data-testid="health">
      <div className={section}>
        {problems.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
            <CheckCircle2 className="w-4 h-4 text-[var(--success)]" aria-hidden="true" /> {tx('Tout fonctionne.', 'Everything works.')}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {problems.map((p, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-[var(--text-primary)]">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--warning)]" aria-hidden="true" /> {p}
              </li>
            ))}
          </ul>
        )}
      </div>

      <dl className={section}>
        <Row label={tx('Exécutions', 'Runs')}>
          {tx(
            `${h.runs.running} en cours · ${h.runs.queued} en attente · ${h.runs.waiting_approval} ${h.runs.waiting_approval > 1 ? 'attendent' : 'attend'} votre accord`,
            `${h.runs.running} running · ${h.runs.queued} queued · ${h.runs.waiting_approval} waiting for your consent`
          )}
        </Row>
        <Row label={tx('Dépensé aujourd’hui par l’agent', 'Spent today by the agent')}>
          {money(h.cost.today)}
          {h.cost.dailyCap > 0 && ` / ${money(h.cost.dailyCap)}`}
          {h.cost.reserved > 0 && tx(` · ${money(h.cost.reserved)} réservés`, ` · ${money(h.cost.reserved)} set aside`)}
        </Row>
        <Row label={tx('Dépensé ce mois-ci, chat compris', 'Spent this month, chat included')}>
          {money(h.cost.month)}
          {h.cost.monthlyCap > 0 && ` / ${money(h.cost.monthlyCap)}`}
        </Row>
        <Row label={tx('Vérification périodique', 'Periodic check')}>
          {h.heartbeat.enabled
            ? `${h.heartbeat.nextAt ? tx(`prochaine le ${fmtDate(h.heartbeat.nextAt)}`, `next on ${fmtDate(h.heartbeat.nextAt)}`) : tx('bientôt', 'soon')}${quietRate === null ? '' : tx(` · ${quietRate} % sans rien de nouveau`, ` · ${quietRate}% with nothing new`)}`
            : tx('désactivée', 'off')}
        </Row>
        {h.heartbeat.refused > 0 && <Row label={tx('Réponses du modèle refusées', 'Model answers refused')}>{h.heartbeat.refused}</Row>}
        <Row label={tx('Notifications, sept derniers jours', 'Notifications, last seven days')}>
          {tx(
            `${h.notifications.sent} envoyées · ${h.notifications.read} lues · ${h.notifications.useless} jugées inutiles`,
            `${h.notifications.sent} sent · ${h.notifications.read} read · ${h.notifications.useless} marked not useful`
          )}
        </Row>
        <Row label={tx('En attente d’envoi', 'Waiting to be sent')}>{h.notifications.waiting}</Row>
        <Row label={tx('Moteur démarré le', 'Engine started on')}>{fmtDate(h.startedAt)}</Row>
        <Row label={tx('Ce que prend le moteur', 'What the engine takes')}>
          {tx(`${h.resources.cpuPercent.toLocaleString('fr-FR')} % de processeur depuis le dernier coup d’œil · ${h.resources.memoryMb} Mo de mémoire · ${h.resources.modelCallsToday} appel(s) de modèle aujourd’hui, dont ${h.resources.onlineCallsToday} en ligne`, `${h.resources.cpuPercent}% of the processor since the last look · ${h.resources.memoryMb} MB of memory · ${h.resources.modelCallsToday} model call(s) today, ${h.resources.onlineCallsToday} of them online`)}
        </Row>
      </dl>

      {h.next.length > 0 && (
        <dl className={section}>
          <dt className="text-sm font-medium text-[var(--text-primary)] mb-1">{tx('À venir', 'Coming next')}</dt>
          {h.next.map((n, i) => (
            <Row key={i} label={n.title}>
              {fmtDate(n.at)}
            </Row>
          ))}
        </dl>
      )}
    </div>
  );
};
