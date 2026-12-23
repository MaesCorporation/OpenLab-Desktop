// What a local MCP server can reach: nothing but its own folder, until its user opens a folder, a site, or the box itself.
import React, { useState } from 'react';
import { Box, FolderOpen, Globe, ShieldAlert, X } from 'lucide-react';
import type { MCPServer } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { Sure } from './dialog';
import { btn, field } from './ui';

const line = 'flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-primary)]';

export const ServerBox: React.FC<{ server: MCPServer; onChange: (s: MCPServer[]) => void }> = ({ server: s, onChange }) => {
  const [host, setHost] = useState('');
  const [error, setError] = useState('');
  const box = s.box;
  if (!box) return null;
  const bridge = (window as any).electronAPI;
  const save = async (patch: { hosts?: string[]; folders?: { path: string; write: boolean }[]; outside?: boolean }) => {
    setError('');
    const running = s.status === 'running' || s.status === 'error';
    try {
      onChange((await api.setMcpBox(s.id, patch)).servers);
      // It opens its box again with what it was given.
      if (running) onChange((await api.startMCP(s.id)).servers);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const refused = [...new Set(box.reached.filter((r) => !r.ok && r.why === 'host').map((r) => r.host))].filter((h) => !box.hosts.includes(h));
  const seen = [...new Set(box.reached.filter((r) => r.ok).map((r) => r.host))];
  const folder = (path: string, write = false) => save({ folders: [...box.folders.filter((f) => f.path !== path), { path, write }] });
  return (
    <details data-testid="server-box" className="text-xs">
      <summary className="min-h-6 cursor-pointer text-[var(--text-secondary)]">
        {box.closed ? (
          <span>{tx('Dans une boîte fermée', 'In a closed box')}</span>
        ) : (
          <span className="text-[var(--warning)]">{tx('Hors de la boîte, avec vos droits', 'Outside the box, with your rights')}</span>
        )}{' '}
        · {tx('ce qu’il peut atteindre', 'what it can reach')}
        {(box.wanted.length > 0 || refused.length > 0) && box.closed && (
          <span className="text-[var(--warning)]"> · {tx('il demande autre chose', 'it asks for something else')}</span>
        )}
      </summary>
      <div className="mt-2 space-y-3">
        {box.closed ? (
          <>
            <p className="flex items-start gap-1.5 text-[var(--text-secondary)]">
              <Box className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />
              {tx(
                'Il ne voit ni vos fichiers, ni vos mots de passe, ni votre réseau. Il reçoit seulement les clés écrites dans sa configuration.',
                'It sees neither your files, nor your passwords, nor your network. It only receives the keys written in its configuration.'
              )}
            </p>
            <section className="space-y-1.5">
              <h4 className="font-medium text-[var(--text-primary)]">{tx('Dossiers ouverts', 'Open folders')}</h4>
              {!box.folders.length && <p className="text-[var(--text-secondary)]">{tx('Aucun.', 'None.')}</p>}
              {box.folders.map((f) => (
                <div key={f.path} className={line}>
                  <code className="font-mono-code break-all">{f.path}</code>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={f.write} onChange={(e) => void folder(f.path, e.target.checked)} className="accent-[var(--accent)]" />
                    {tx('peut y écrire', 'may write in it')}
                  </label>
                  <button
                    type="button"
                    className={btn.icon}
                    aria-label={tx(`Fermer le dossier ${f.path}`, `Close the folder ${f.path}`)}
                    onClick={() => void save({ folders: box.folders.filter((x) => x.path !== f.path) })}
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {box.wanted.map((p) => (
                <div key={p} className={line} data-testid="server-wanted">
                  <span className="text-[var(--warning)]">{tx('Sa commande cite ce dossier :', 'Its command names this folder:')}</span>
                  <code className="font-mono-code break-all">{p}</code>
                  <button type="button" className={btn.secondary} onClick={() => void folder(p)}>
                    {tx('L’ouvrir en lecture', 'Open it for reading')}
                  </button>
                </div>
              ))}
              {bridge?.selectFolder && (
                <button
                  type="button"
                  className={btn.secondary}
                  onClick={async () => {
                    const p = await bridge.selectFolder();
                    if (p) void folder(p);
                  }}
                >
                  <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Ouvrir un dossier', 'Open a folder')}
                </button>
              )}
            </section>
            <section className="space-y-1.5">
              <h4 className="font-medium text-[var(--text-primary)]">{tx('Sites autorisés', 'Allowed sites')}</h4>
              {!box.hosts.length && <p className="text-[var(--text-secondary)]">{tx('Aucun.', 'None.')}</p>}
              {box.hosts.map((h) => (
                <div key={h} className={line}>
                  <Globe className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" /> {h}
                  <button
                    type="button"
                    className={btn.icon}
                    aria-label={tx(`Retirer ${h}`, `Remove ${h}`)}
                    onClick={() => void save({ hosts: box.hosts.filter((x) => x !== h) })}
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {refused.map((h) => (
                <div key={h} className={line} data-testid="server-refused">
                  <span className="text-[var(--warning)]">{tx(`Il a voulu joindre ${h} : refusé.`, `It tried to reach ${h}: refused.`)}</span>
                  <button type="button" className={btn.secondary} onClick={() => void save({ hosts: [...box.hosts, h] })}>
                    {tx('Autoriser ce site', 'Allow this site')}
                  </button>
                </div>
              ))}
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (host.trim()) void save({ hosts: [...box.hosts, host.trim()] }).then(() => setHost(''));
                }}
              >
                <input
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder={tx('api.exemple.fr', 'api.example.com')}
                  aria-label={tx(`Site à autoriser pour ${s.name}`, `Site to allow for ${s.name}`)}
                  className={`${field} max-w-xs`}
                />
                <button type="submit" disabled={!host.trim()} className={btn.secondary}>
                  {tx('Autoriser', 'Allow')}
                </button>
              </form>
              {seen.length > 0 && <p className="text-[var(--text-secondary)]">{tx(`Il a joint : ${seen.join(', ')}.`, `It reached: ${seen.join(', ')}.`)}</p>}
            </section>
            <Sure
              label={tx('Le laisser sortir de la boîte', 'Let it out of the box')}
              ariaLabel={tx(`Laisser ${s.name} sortir de la boîte`, `Let ${s.name} out of the box`)}
              icon={<ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />}
              confirm={tx('Lui donner mes droits', 'Give it my rights')}
              consequence={tx(
                `« ${[s.command, ...s.args].join(' ').slice(0, 200)} » pourra lire et modifier tous vos fichiers et aller partout sur Internet. Cet accord vaut pour cette commande seulement, jusqu’à ce que vous le repreniez.`,
                `“${[s.command, ...s.args].join(' ').slice(0, 200)}” will be able to read and change all your files and go anywhere on the Internet. This consent is for this command only, until you take it back.`
              )}
              onConfirm={() => save({ outside: true })}
            />
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-[var(--text-secondary)]">
              {tx(
                'Vous avez laissé cette commande tourner avec vos droits : elle peut lire vos fichiers et aller sur Internet. OpenLab ne voit pas où elle va.',
                'You let this command run with your rights: it can read your files and reach the Internet. OpenLab does not see where it goes.'
              )}
            </p>
            <button type="button" className={btn.secondary} onClick={() => void save({ outside: false })}>
              <Box className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Le remettre dans la boîte', 'Put it back in the box')}
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-[var(--danger)]">
            {error}
          </p>
        )}
      </div>
    </details>
  );
};
