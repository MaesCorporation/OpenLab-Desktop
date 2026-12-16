import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../services/api';

import { tx, txMap } from '../i18n';
type Permission = 'default' | 'always' | 'ask' | 'deny';
interface ToolInfo {
  name: string;
  description: string;
  source: string;
  active: boolean;
  kind: 'read' | 'write' | 'gated';
  permission: Permission;
}

const SOURCES = txMap({
  connector: ['Connecteurs', 'Connectors'],
  mcp: ['Serveurs MCP', 'MCP servers'],
  skill: ['Skills', 'Skills'],
  code: ['Mode Code', 'Code mode'],
  other: ['Autres', 'Other'],
});
const SOURCE_ORDER = ['connector', 'mcp', 'skill', 'code', 'other'];
const KIND = txMap({
  read: ['Lecture seule', 'Read-only'],
  write: ['Effet de bord', 'Side effect'],
  gated: ['Validé par diff', 'Diff review'],
});
const CHOICE_LABEL = txMap({
  default: ['Par défaut', 'Default'],
  always: ['Toujours autoriser', 'Always allow'],
  ask: ['Toujours demander', 'Always ask'],
  deny: ['Interdire', 'Block'],
});
const CHOICES: Permission[] = ['default', 'always', 'ask', 'deny'];

interface Props {
  permissions: Record<string, 'always' | 'ask' | 'deny'> | undefined;
  onChange: (next: Record<string, 'always' | 'ask' | 'deny'>) => void;
}

/**
 * Per-tool permission, applied by the server on every call (security/policy.mjs).
 * "Par défaut" follows the conversation mode: read-only tools run, tools with side
 * effects ask first (Auto), everything asks (Demander), side effects refused (Plan).
 */
export const ToolPermissionsPanel: React.FC<Props> = ({ permissions, onChange }) => {
  const [tools, setTools] = useState<ToolInfo[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setTools((await api.listTools()).tools);
    } catch (e: any) {
      setError(e?.message || String(e));
      setTools([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const set = (name: string, p: Permission) => {
    const next = { ...(permissions || {}) };
    if (p === 'default') delete next[name];
    else next[name] = p;
    onChange(next);
    setTools((list) => (list || []).map((t) => (t.name === name ? { ...t, permission: p } : t)));
  };

  const shown = (tools || []).filter((t) => !filter || (t.name + ' ' + t.description).toLowerCase().includes(filter.toLowerCase()));
  const groups = SOURCE_ORDER.map((src) => [src, shown.filter((t) => t.source === src)] as const).filter(([, list]) => list.length);

  return (
    <div className="space-y-4" data-testid="tool-permissions">
      <div>
        <h3 className="text-base font-semibold text-[var(--text-primary)]">{tx('Permissions des outils', 'Tool permissions')}</h3>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          {tx(
            '« Par défaut » suit le mode de la conversation : les outils en lecture seule s’exécutent, ceux qui ont un effet (écrire, lancer une commande, envoyer une requête) demandent votre accord en mode Auto, tout est demandé en mode Demander, et rien d’autre que la lecture n’est permis en mode Plan. « Interdire » s’applique dans tous les modes.',
            '“Default” follows the conversation mode: read-only tools run, tools with an effect (writing, running a command, sending a request) ask for your OK in Auto mode, everything is asked in Ask mode, and nothing but reading is allowed in Plan mode. “Block” applies in every mode.'
          )}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={tx('Filtrer les outils…', 'Filter tools…')}
          aria-label={tx('Filtrer les outils', 'Filter tools')}
          className="flex-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
        />
        <button
          onClick={load}
          aria-label={tx('Actualiser', 'Refresh')}
          className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      {tools === null ? (
        <p className="text-sm text-[var(--text-secondary)]" aria-busy="true">
          Chargement…
        </p>
      ) : groups.length === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]">
          {tx(
            'Aucun outil disponible. Activez un connecteur, un serveur MCP ou une skill.',
            'No tools available. Turn on a connector, an MCP server or a skill.'
          )}
        </p>
      ) : (
        groups.map(([src, list]) => (
          <section key={src} className="space-y-1.5">
            <h4 className="text-xs uppercase tracking-wide text-[var(--text-muted)]">{SOURCES[src]}</h4>
            <ul className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {list.map((t) => (
                <li key={t.name} className="p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <code className="text-xs font-mono-code text-[var(--text-primary)] break-all">{t.name}</code>
                      <span
                        className={`text-[11px] px-1.5 py-0.5 rounded-full border ${
                          t.kind === 'write' ? 'border-[var(--warning)] text-[var(--warning)]' : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {KIND[t.kind]}
                      </span>
                      {!t.active && <span className="text-[11px] text-[var(--text-muted)]">{tx('indisponible actuellement', 'currently unavailable')}</span>}
                    </div>
                    {t.description && <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2">{t.description}</p>}
                  </div>
                  <select
                    value={t.permission}
                    onChange={(e) => set(t.name, e.target.value as Permission)}
                    aria-label={tx(`Permission pour ${t.name}`, `Permission for ${t.name}`)}
                    className={`rounded-lg bg-[var(--bg-surface)] border px-2 py-1 text-xs ${
                      t.permission === 'deny'
                        ? 'border-[var(--danger)] text-[var(--danger)]'
                        : t.permission === 'always'
                          ? 'border-[var(--warning)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    {CHOICES.map((v) => (
                      <option key={v} value={v}>
                        {CHOICE_LABEL[v]}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
};
