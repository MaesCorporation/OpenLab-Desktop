// The MCP servers already added: what each one is doing, and one button to start or stop it. The rest is folded.
import React, { useState } from 'react';
import { ChevronDown, Loader2, Play, Square, Trash2 } from 'lucide-react';
import type { MCPServer } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { Sure } from './dialog';
import { ServerBox } from './ServerBox';
import { btn, panel } from './ui';

const note = 'text-xs text-[var(--text-secondary)]';
const RANK = { error: 0, starting: 1, stopped: 2, running: 3 };

/** Why it does not run, in plain words. The exact message stays in its journal. */
export function stoppedWhy(s: MCPServer): string {
  if (s.status === 'stopped') return tx('Arrêté. Ses outils reviennent quand vous le démarrez.', 'Stopped. Its tools come back when you start it.');
  if (s.status !== 'error') return '';
  const said = s.logs.filter((l) => l.level === 'error').at(-1)?.msg || s.logs.at(-1)?.msg || '';
  if (/ENOENT|not found|introuvable|not recognized/i.test(said) && /npx|node|uvx|python/i.test(`${said} ${s.command}`))
    return tx('Le programme qui le lance n’est pas installé sur cet ordinateur.', 'The program that starts it is not installed on this computer.');
  if (/401|403|unauthori[sz]ed|forbidden|api[ _-]?key|token/i.test(said)) return tx('Sa clé manque ou est refusée.', 'Its key is missing or refused.');
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed|network|timeout|timed out/i.test(said))
    return tx('Il n’a pas pu joindre son site, ou il a mis trop de temps à répondre.', 'It could not reach its site, or took too long to answer.');
  return tx('Il s’est arrêté tout seul.', 'It stopped by itself.');
}

export const ServerCards: React.FC<{
  servers: MCPServer[];
  onChange: (s: MCPServer[]) => void;
  /** What is said beside a server that runs: the permission of an agent, for instance. */
  more?: (s: MCPServer) => React.ReactNode;
  /** Words looked for: only those that hold them. */
  query?: string;
}> = ({ servers, onChange, more, query = '' }) => {
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = [...servers]
    .filter((s) => words.every((w) => `${s.name} ${s.url || ''} ${(s.args || []).join(' ')} ${s.tools.map((t) => t.name).join(' ')}`.toLowerCase().includes(w)))
    .sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name));
  const act = async (id: string, work: () => Promise<{ servers: MCPServer[] }>) => {
    setBusy(id);
    setFailed(null);
    try {
      onChange((await work()).servers);
    } catch (e: any) {
      setFailed({ id, text: e.message || String(e) });
    } finally {
      setBusy('');
    }
  };
  return (
    <ul className="space-y-2" aria-label={tx('Serveurs MCP ajoutés', 'MCP servers added')} data-testid="server-cards">
      {list.map((s) => {
        const on = s.status === 'running';
        const shown = open === s.id;
        const remote = s.transport !== 'stdio';
        const why = stoppedWhy(s);
        return (
          <li key={s.id} className={`${panel} px-3.5 py-3`} data-testid="server-card" data-server={s.name} data-status={s.status}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span
                className={`w-2 h-2 shrink-0 rounded-full ${on ? 'bg-[var(--success)]' : s.status === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--text-muted)]'}`}
                aria-hidden="true"
              />
              <span className="flex-1 min-w-44">
                <span className="block text-[13px] font-medium text-[var(--text-primary)] break-words">{s.name}</span>
                <span className={`block ${note}`}>
                  {remote ? tx('à distance', 'remote') : tx('sur cet ordinateur', 'on this computer')}
                  {' · '}
                  {on ? (
                    <span className="text-[var(--success)]">{tx(`en marche, ${s.tools.length} outil(s)`, `running, ${s.tools.length} tool(s)`)}</span>
                  ) : s.status === 'starting' ? (
                    tx('démarre…', 'starting…')
                  ) : (
                    <span className={s.status === 'error' ? 'text-[var(--danger)]' : ''}>{why}</span>
                  )}
                </span>
              </span>
              {on || s.status === 'starting' ? (
                <button
                  type="button"
                  onClick={() => void act(s.id, () => api.stopMCP(s.id))}
                  disabled={busy === s.id}
                  className={btn.secondary}
                  data-testid="server-stop"
                >
                  <Square className="w-3 h-3" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void act(s.id, () => api.startMCP(s.id))}
                  disabled={busy === s.id}
                  className={btn.primary}
                  data-testid="server-start"
                >
                  {busy === s.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Play className="w-3 h-3" aria-hidden="true" />}{' '}
                  {tx('Démarrer', 'Start')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(shown ? '' : s.id)}
                aria-expanded={shown}
                aria-label={tx(`Détails de ${s.name}`, `Details of ${s.name}`)}
                className={btn.icon}
                data-testid="server-more"
              >
                <ChevronDown className={`w-4 h-4 ${shown ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
            </div>
            {failed?.id === s.id && (
              <p role="alert" className="mt-2 text-xs text-[var(--danger)]">
                {failed.text}
              </p>
            )}
            {more?.(s)}
            {shown && (
              <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] space-y-3">
                {remote ? (
                  <p className={note}>{tx(`Ce que votre modèle lui demande part vers ${s.url}.`, `What your model asks of it goes to ${s.url}.`)}</p>
                ) : (
                  <ServerBox server={s} onChange={onChange} />
                )}
                {s.tools.length > 0 && (
                  <div>
                    <h4 className="mb-1 text-xs font-medium text-[var(--text-primary)]">{tx('Ses outils', 'Its tools')}</h4>
                    <ul className="flex flex-wrap gap-1">
                      {s.tools.map((t) => (
                        <li
                          key={t.name}
                          title={t.description}
                          className="text-[11px] font-mono-code px-2 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                        >
                          {t.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <details>
                  <summary className={`min-h-6 cursor-pointer ${note}`}>{tx('Détail technique et journal', 'Technical detail and journal')}</summary>
                  <code className="block py-1 text-[11px] font-mono-code break-all text-[var(--text-secondary)]">
                    {remote ? s.url : [s.command, ...(s.args || [])].join(' ')}
                  </code>
                  <pre
                    tabIndex={0}
                    className="p-2.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-[11px] font-mono-code text-[var(--text-secondary)] max-h-40 overflow-auto whitespace-pre-wrap break-words"
                  >
                    {s.logs.length ? s.logs.map((l) => `[${l.level}] ${l.msg}`).join('\n') : tx('Aucun journal.', 'No logs.')}
                  </pre>
                </details>
                <Sure
                  label={tx('Supprimer', 'Delete')}
                  ariaLabel={`${tx('Supprimer', 'Delete')} ${s.name}`}
                  icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                  confirm={tx('Supprimer le serveur', 'Delete the server')}
                  consequence={tx(
                    'Sa configuration et ses clés sont effacées d’OpenLab. Vos modèles et vos agents perdent ses outils.',
                    'Its configuration and keys are erased from OpenLab. Your models and agents lose its tools.'
                  )}
                  onConfirm={async () => onChange((await api.deleteMCP(s.id)).servers)}
                />
              </div>
            )}
          </li>
        );
      })}
      {!list.length && servers.length > 0 && <li className={note}>{tx('Aucun serveur ajouté ne porte ces mots.', 'No server added holds these words.')}</li>}
    </ul>
  );
};
