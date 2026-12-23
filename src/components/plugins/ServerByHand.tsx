// Adding an MCP server by hand, or from the mcp_config.json of another application. For who knows them.
import React, { useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import type { MCPServer } from '../../types';
import { api } from '../../services/api';
import { useSecureSurface } from '../../extensions/registry';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';

// Same list as server/mcp/manager.mjs: these are dropped at import.
const DANGEROUS_ENV =
  /^(PATH|PATHEXT|COMSPEC|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PERL5OPT|PERL5LIB|RUBYOPT|BASH_ENV|ENV|LD_.*|DYLD_.*)$/i;
export const ServerByHand: React.FC<{ onUpdate: (s: MCPServer[]) => void }> = ({ onUpdate: onUpdateMCP }) => {
  const [newMCP, setNewMCP] = useState<Partial<MCPServer> | null>(null);
  const [importJsonText, setImportJsonText] = useState('');
  const [showImportJson, setShowImportJson] = useState(false);
  const [importPreview, setImportPreview] = useState<{ name: string; line: string; env: [string, string][] }[] | null>(null);
  const [importError, setImportError] = useState('');
  useSecureSurface(importPreview !== null);

  const handleSaveMCP = async () => {
    if (!newMCP?.name) return;
    const args = typeof (newMCP as any).argsText === 'string' ? (newMCP as any).argsText.split(/\s+/).filter(Boolean) : newMCP.args || [];
    const res = await api.saveMCP({ ...newMCP, args });
    onUpdateMCP(res.servers);
    setNewMCP(null);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (setNewMCP({ name: '', transport: 'stdio', command: 'npx', args: [], enabled: true, auto_start: true }), setShowImportJson(false))}
          className={btn.secondary}
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Ajouter serveur MCP', 'Add MCP server')}
        </button>
        <button type="button" onClick={() => (setShowImportJson(!showImportJson), setNewMCP(null))} className={btn.secondary}>
          <Upload className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Importer mcp_config.json', 'Import mcp_config.json')}
        </button>
      </div>
      {showImportJson && (
        <div className={`${panel} p-4 space-y-3`}>
          <textarea
            rows={5}
            value={importJsonText}
            onChange={(e) => {
              setImportJsonText(e.target.value);
              setImportPreview(null);
            }}
            placeholder='{"mcpServers": {"filesystem": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]}}}'
            aria-label="mcp_config.json"
            className={`${field} font-mono-code`}
          />
          {importError && (
            <div role="alert" className="text-xs text-[var(--danger)]">
              {importError}
            </div>
          )}
          {importPreview && (
            <div className="rounded-[var(--radius-control)] border border-[var(--warning)] p-3 space-y-2">
              <p className="text-xs text-[var(--warning)]">
                {tx(
                  'Ces commandes s’exécuteront sur votre ordinateur quand vous démarrerez chaque serveur. Rien ne démarre à l’import : vérifiez-les, puis démarrez seulement ceux que vous connaissez.',
                  'These commands will run on your computer when you start each server. Nothing starts on import: check them, then start only the ones you know.'
                )}
              </p>
              <ul className="space-y-1">
                {importPreview.map((x) => (
                  <li key={x.name} className="text-xs">
                    <span className="font-medium text-[var(--text-primary)]">{x.name}</span>
                    <code className="block font-mono-code text-[11px] text-[var(--text-secondary)] break-all">{x.line || tx('(vide)', '(empty)')}</code>
                    {x.env.map(([k, v]) => (
                      <code key={k} className="block font-mono-code text-[11px] break-all text-[var(--text-secondary)]">
                        {DANGEROUS_ENV.test(k) ? (
                          <span className="text-[var(--danger)]">
                            {k} {tx('(ignorée : change le programme lancé)', '(ignored: changes the launched program)')}
                          </span>
                        ) : (
                          `${k}=${v}`
                        )}
                      </code>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowImportJson(false)} className={btn.secondary}>
              {tx('Fermer', 'Close')}
            </button>
            {!importPreview ? (
              <button
                onClick={() => {
                  setImportError('');
                  try {
                    const json = JSON.parse(importJsonText);
                    const map = json?.mcpServers || json || {};
                    setImportPreview(
                      Object.entries(map as Record<string, any>).map(([name, cfg]) => ({
                        name,
                        line: cfg?.url
                          ? `${cfg.transport || 'sse'} ${cfg.url}`
                          : [cfg?.command, ...(Array.isArray(cfg?.args) ? cfg.args : [])].filter(Boolean).join(' '),
                        env: cfg?.env && typeof cfg.env === 'object' ? Object.entries(cfg.env).map(([k, v]) => [k, String(v)] as [string, string]) : [],
                      }))
                    );
                  } catch {
                    setImportError(tx('JSON invalide.', 'Invalid JSON.'));
                  }
                }}
                className={btn.primary}
              >
                {tx('Vérifier', 'Review')}
              </button>
            ) : (
              <button
                onClick={async () => {
                  try {
                    const res = await api.importMCP(JSON.parse(importJsonText));
                    onUpdateMCP(res.servers);
                    setShowImportJson(false);
                    setImportJsonText('');
                    setImportPreview(null);
                  } catch (e: any) {
                    setImportError(e?.message || String(e));
                  }
                }}
                className={btn.primary}
              >
                {tx(
                  `Importer ${importPreview.length} serveur${importPreview.length > 1 ? 's' : ''}`,
                  `Import ${importPreview.length} server${importPreview.length > 1 ? 's' : ''}`
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {newMCP && (
        <div className={`${panel} p-4 space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={newMCP.name || ''}
              onChange={(e) => setNewMCP({ ...newMCP, name: e.target.value })}
              placeholder={tx('Nom (ex. : filesystem)', 'Name (e.g. filesystem)')}
              aria-label={tx('Nom (ex. : filesystem)', 'Name (e.g. filesystem)')}
              className={field}
            />
            <select
              aria-label="Transport"
              value={newMCP.transport || 'stdio'}
              onChange={(e) => setNewMCP({ ...newMCP, transport: e.target.value as any })}
              className={field}
            >
              <option value="stdio">stdio (npx / uvx / python / node)</option>
              <option value="sse">SSE (HTTP)</option>
              <option value="http">Streamable HTTP</option>
            </select>
            {newMCP.transport === 'stdio' ? (
              <input
                value={newMCP.command || ''}
                onChange={(e) => setNewMCP({ ...newMCP, command: e.target.value })}
                placeholder={tx('Commande (npx, uvx, python…)', 'Command (npx, uvx, python…)')}
                aria-label={tx('Commande (npx, uvx, python…)', 'Command (npx, uvx, python…)')}
                className={field}
              />
            ) : (
              <input
                value={newMCP.url || ''}
                onChange={(e) => setNewMCP({ ...newMCP, url: e.target.value })}
                placeholder={tx('URL du serveur MCP', 'MCP server URL')}
                aria-label={tx('URL du serveur MCP', 'MCP server URL')}
                className={field}
              />
            )}
          </div>
          {newMCP.transport === 'stdio' && (
            <input
              value={(newMCP as any).argsText ?? (newMCP.args || []).join(' ')}
              onChange={(e) => setNewMCP({ ...newMCP, argsText: e.target.value } as any)}
              placeholder={tx(
                'Arguments séparés par espace (ex. : -y @modelcontextprotocol/server-memory)',
                'Space-separated arguments (e.g. -y @modelcontextprotocol/server-memory)'
              )}
              aria-label={tx(
                'Arguments séparés par espace (ex. : -y @modelcontextprotocol/server-memory)',
                'Space-separated arguments (e.g. -y @modelcontextprotocol/server-memory)'
              )}
              className={`${field} font-mono-code`}
            />
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setNewMCP(null)} className={btn.secondary}>
              {tx('Annuler', 'Cancel')}
            </button>
            <button onClick={handleSaveMCP} className={btn.primary}>
              {tx('Enregistrer', 'Save')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
