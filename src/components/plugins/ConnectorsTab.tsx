// The connectors, one short line each: what it is for, whether it is on, what it may do. One is open at a time.
import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, Database, FolderOpen, Globe, Loader2, Plug, Search, Terminal, type LucideIcon } from 'lucide-react';
import type { Connector } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { ConnectorConfig } from '../ConnectorConfig';
import { Switch } from '../agents/builder/shared';
import { btn, panel } from '../ui';

const ICON: Record<string, LucideIcon> = { web_search: Search, filesystem: FolderOpen, http_rest: Globe, shell: Terminal, sqlite: Database };

/** What it may do now, in a few words. */
export function mayDo(c: Connector): string {
  const cfg = c.config as Record<string, any>;
  if (c.id === 'web_search') {
    const e = c.engines?.find((x) => x.id === (cfg.engine || 'browser'));
    const by = e?.needsBrowser && c.browserEngines?.find((b) => b.id === (cfg.browserEngine || 'duckduckgo'))?.label;
    return e ? tx(`Cherche avec ${by || e.label}`, `Searches with ${by || e.label}`) : '';
  }
  if (c.id === 'filesystem') {
    const n = (cfg.allowedPaths || []).length;
    return n
      ? tx(`${n} dossier(s) ouvert(s) · écrire demande votre accord`, `${n} open folder(s) · writing asks for your consent`)
      : tx('Aucun dossier ouvert : il ne lit rien', 'No open folder: it reads nothing');
  }
  if (c.id === 'http_rest')
    return [
      c.permissions.read !== false && tx('lit des adresses', 'reads addresses'),
      c.permissions.write !== false && tx('envoie avec votre accord', 'sends with your consent'),
      cfg.allowPrivateNetwork && tx('réseau local ouvert', 'local network open'),
    ]
      .filter(Boolean)
      .join(' · ');
  if (c.id === 'shell') return tx('Chaque commande vous est montrée, puis demandée', 'Each command is shown, then asked of you');
  return tx('Lecture seule', 'Read only');
}

export const ConnectorsTab: React.FC<{ connectors: Connector[]; query: string; show: 'all' | 'on' | 'off'; onUpdate: (c: Connector[]) => void }> = ({
  connectors,
  query,
  show,
  onUpdate,
}) => {
  const [open, setOpen] = useState('web_search');
  const [testing, setTesting] = useState('');
  const [said, setSaid] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = [...connectors]
    .filter(
      (c) =>
        (show === 'all' || c.enabled === (show === 'on')) && words.every((w) => `${c.name} ${c.category} ${c.description} ${c.id}`.toLowerCase().includes(w))
    )
    .sort((a, b) => Number(b.id === 'web_search') - Number(a.id === 'web_search') || Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
  const test = async (c: Connector) => {
    setTesting(c.id);
    setSaid(null);
    try {
      const r: any = await api.testConnector(c.id);
      onUpdate(r.connectors);
      setSaid({
        id: c.id,
        ok: r.ok !== false,
        text: r.message || (r.ok === false ? tx('Il ne répond pas.', 'It does not answer.') : tx('Il répond.', 'It answers.')),
      });
    } catch (e: any) {
      setSaid({ id: c.id, ok: false, text: e.message || String(e) });
    } finally {
      setTesting('');
    }
  };
  return (
    <ul className="space-y-2.5" aria-label={tx('Connecteurs', 'Connectors')}>
      {list.map((c) => {
        const Icon = ICON[c.id] || Plug;
        const shown = open === c.id;
        return (
          <li key={c.id} data-connector={c.id} data-open={shown} className={`${panel} min-w-0 ${shown ? '!border-[var(--border-strong)]' : ''}`}>
            <div className="flex items-center gap-2 pr-4">
              <button
                type="button"
                onClick={() => setOpen(shown ? '' : c.id)}
                aria-expanded={shown}
                data-testid="connector-open"
                className="flex-1 min-w-0 min-h-14 flex items-center gap-3 px-4 py-2.5 text-left"
              >
                <span
                  className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center ${shown ? 'bg-[color-mix(in_oklab,var(--accent)_12%,transparent)] text-[var(--accent)]' : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] font-medium text-[var(--text-primary)]">{c.name}</span>
                  <span className="block text-xs text-[var(--text-secondary)]">{c.enabled || shown ? mayDo(c) : c.description}</span>
                </span>
                <span className={`hidden sm:inline text-xs ${c.enabled ? 'text-[var(--success)]' : 'text-[var(--text-secondary)]'}`}>
                  {c.enabled ? tx('Actif', 'On') : tx('Désactivé', 'Off')}
                </span>
                <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${shown ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              <Switch
                on={c.enabled}
                label={tx(`Activer ${c.name}`, `Turn on ${c.name}`)}
                onChange={async (enabled) => onUpdate((await api.updateConnector(c.id, { enabled })).connectors)}
              />
            </div>
            {shown && (
              <div className="px-4 pb-4 pt-3 border-t border-[var(--border-subtle)] space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">{c.description}</p>
                <ConnectorConfig connector={c} onUpdate={onUpdate} />
                {c.id !== 'web_search' && (
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => void test(c)} disabled={testing === c.id} className={btn.secondary}>
                      {testing === c.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}{' '}
                      {tx('Tester', 'Test')}
                    </button>
                    {said?.id === c.id && (
                      <p role="status" className={`text-xs ${said.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
                        {said.text}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
      {!list.length && <li className="text-xs text-[var(--text-secondary)]">{tx('Aucun connecteur ne porte ces mots.', 'No connector holds these words.')}</li>}
    </ul>
  );
};
