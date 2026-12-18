// Every web search, as it was sent: kept on this computer, and erased when the user wants.
import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Agent, SearchEntry, SearchesData } from '../../types';
import { api, getCredentials } from '../../services/api';
import { formatMoney } from '../../lib/format';
import { useAppStore } from '../../store/appStore';
import { tx, txMap } from '../../i18n';
import { Sure } from '../dialog';
import { fmtDate } from './RunCard';

const NAMES: Record<string, string> = { tavily: 'Tavily', brave: 'Brave', searxng: 'SearXNG', duckduckgo: 'DuckDuckGo' };
const STATUS = txMap({
  ok: ['', ''],
  empty: ['aucun résultat', 'no result'],
  error: ['en échec', 'failed'],
  blocked: ['bloquée, pas envoyée', 'blocked, not sent'],
  duplicate: ['déjà faite, pas renvoyée', 'already sent, not sent again'],
  stopped: ['arrêtée, pas envoyée', 'stopped, not sent'],
  limit: ['limite atteinte, pas envoyée', 'limit reached, not sent'],
});

interface Props {
  agents: Agent[];
  version: number;
  keep: (s: SearchEntry) => boolean;
}

export const SearchHistory: React.FC<Props> = ({ agents, version, keep }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const [data, setData] = useState<SearchesData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .searches()
      .then(setData)
      .catch((e) => setError(e.message));
  }, [version]);
  if (!data) return error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null;
  const who = (id: string) => agents.find((a) => a.id === id)?.name || tx('Sans agent', 'No agent');
  const shown = data.searches.filter(keep);
  return (
    <div className="space-y-4" data-testid="search-history">
      <section className="text-[13px] text-[var(--text-secondary)] space-y-0.5">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Aujourd’hui', 'Today')}</h3>
        {data.today.length === 0 && <p>{tx('Aucune recherche envoyée.', 'No search sent.')}</p>}
        {data.today.map((t) => (
          <p key={`${t.agent_id}:${t.engine}`} data-testid="searches-today">
            {who(t.agent_id)} · {NAMES[t.engine] || t.engine} : {tx(`${t.searches} recherche(s)`, `${t.searches} search(es)`)}, {tx(`${t.found} avec résultat`, `${t.found} with a result`)}
            {t.cost_usd ? ` · ${formatMoney(t.cost_usd, display)}` : ''}
          </p>
        ))}
        {data.quota && (
          <p>
            {tx(`Quota ${NAMES[data.quota.engine] || data.quota.engine} du mois : ${data.quota.used} sur ${data.quota.limit} (${fmtDate(data.quota.at)}).`, `${NAMES[data.quota.engine] || data.quota.engine} quota this month: ${data.quota.used} of ${data.quota.limit} (${fmtDate(data.quota.at)}).`)}
          </p>
        )}
        {data.stats.engines.length > 0 && (
          <p>
            {tx('Avec au moins un résultat :', 'With at least one result:')} {data.stats.engines.map((e) => `${NAMES[e.engine] || e.engine} ${Math.round((100 * e.found) / e.searches)} % (${e.searches})`).join(', ')}.{' '}
            {data.stats.stopped > 0 && tx(`${data.stats.stopped} recherche(s) inutile(s) évitée(s).`, `${data.stats.stopped} useless search(es) avoided.`)}
          </p>
        )}
      </section>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">{tx('Aucune recherche à montrer.', 'No search to show.')}</p>
      ) : (
        <ul>
          {shown.map((s) => (
            <li key={s.id} data-testid="search-entry" data-status={s.status} className="py-2 border-b border-[var(--border-subtle)] last:border-0 text-[13px]">
              <div className="text-[var(--text-primary)] break-words">{s.query || <span className="text-[var(--text-secondary)]">{tx('(conversation temporaire : requête non gardée)', '(temporary chat: query not kept)')}</span>}</div>
              <p className="text-xs text-[var(--text-secondary)]">
                {[fmtDate(s.at), who(s.agent_id), NAMES[s.engine] || s.engine, s.status === 'ok' ? tx(`${s.results} résultat(s)`, `${s.results} result(s)`) : STATUS[s.status], s.latency_ms > 0 && `${s.latency_ms} ms`, s.cost_usd && formatMoney(s.cost_usd, display)].filter(Boolean).join(' · ')}
              </p>
              {s.detail && <p className="text-xs text-[var(--text-secondary)]">{s.detail}</p>}
            </li>
          ))}
        </ul>
      )}
      {data.searches.length > 0 && getCredentials().kind === 'app' && (
        <Sure
          label={tx('Effacer l’historique des recherches', 'Erase the search history')}
          icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
          confirm={tx('Effacer les recherches', 'Erase the searches')}
          consequence={tx('Les requêtes sont effacées de cet ordinateur, sans retour possible. Le nombre de recherches du jour est gardé, sans les requêtes.', 'The queries are erased from this computer, for good. The number of searches of the day is kept, without the queries.')}
          onConfirm={async () => setData(await api.purgeSearches())}
        />
      )}
    </div>
  );
};
