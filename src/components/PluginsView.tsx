import React, { useState } from 'react';
import { useSecureSurface } from '../extensions/registry';

// Same list as server/mcp/manager.mjs: these are dropped at import.
const DANGEROUS_ENV =
  /^(PATH|PATHEXT|COMSPEC|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PERL5OPT|PERL5LIB|RUBYOPT|BASH_ENV|ENV|LD_.*|DYLD_.*)$/i;
import { Server, Sparkles, Plus, Play, Square, Trash2, Terminal, CheckCircle2, Upload } from 'lucide-react';
import type { Connector, MCPServer, Skill } from '../types';
import { api } from '../services/api';
import { ConnectorConfig } from './ConnectorConfig';
import { CodePluginsPanel } from './CodePluginsPanel';

import { tx } from '../i18n';
import { Sure } from './dialog';
import { btn, EmptyState, field, panel, Screen, Tabs } from './ui';
type Tab = 'mcp' | 'connectors' | 'skills' | 'plugins';
interface PluginsViewProps {
  initialTab?: Tab;
  mcpServers: MCPServer[];
  connectors: Connector[];
  skills: Skill[];
  onUpdateMCP: (s: MCPServer[]) => void;
  onUpdateConnectors: (c: Connector[]) => void;
  onUpdateSkills: (s: Skill[]) => void;
}

export const PluginsView: React.FC<PluginsViewProps> = ({ mcpServers, connectors, skills, onUpdateMCP, onUpdateConnectors, onUpdateSkills, initialTab = 'mcp' }) => {
  const [subTab, setSubTab] = useState<Tab>(initialTab);
  const [newMCP, setNewMCP] = useState<Partial<MCPServer> | null>(null);
  const [newSkill, setNewSkill] = useState<Partial<Skill> | null>(null);
  const [importJsonText, setImportJsonText] = useState('');
  const [showImportJson, setShowImportJson] = useState(false);
  const [importPreview, setImportPreview] = useState<{ name: string; line: string; env: [string, string][] }[] | null>(null);
  const [importError, setImportError] = useState('');
  const [logsServerId, setLogsServerId] = useState<string | null>(null);
  useSecureSurface(importPreview !== null);

  const handleSaveMCP = async () => {
    if (!newMCP?.name) return;
    const args = typeof (newMCP as any).argsText === 'string' ? (newMCP as any).argsText.split(/\s+/).filter(Boolean) : newMCP.args || [];
    const res = await api.saveMCP({ ...newMCP, args });
    onUpdateMCP(res.servers);
    setNewMCP(null);
  };

  const handleSaveSkill = async () => {
    if (!newSkill?.name || !newSkill?.instructions) return;
    const triggers =
      typeof (newSkill as any).triggersText === 'string'
        ? (newSkill as any).triggersText
            .split(',')
            .map((t: string) => t.trim())
            .filter(Boolean)
        : newSkill.triggers || [];
    const res = await api.saveSkill({ ...newSkill, triggers });
    onUpdateSkills(res.skills);
    setNewSkill(null);
  };

  return (
    <Screen
      title="Plug-ins"
      context={tx('Les outils que vos modèles et vos agents peuvent utiliser. Ce qui agit demande toujours votre accord.', 'The tools your models and agents can use. What acts always asks for your consent.')}
      width="max-w-5xl"
      testId="plugins"
    >
      <Tabs
        label="Plug-ins"
        value={subTab}
        onChange={setSubTab}
        tabs={[
          { id: 'mcp', label: tx('Serveurs MCP', 'MCP servers') },
          { id: 'connectors', label: tx('Connecteurs', 'Connectors') },
          { id: 'skills', label: 'Skills' },
          { id: 'plugins', label: 'Plugins' },
        ]}
      />

        {subTab === 'plugins' && <CodePluginsPanel />}

        {/* MCP SERVERS TAB */}
        {subTab === 'mcp' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setNewMCP({ name: '', transport: 'stdio', command: 'npx', args: [], enabled: true, auto_start: true })}
                className={btn.primary}
              >
                <Plus className="w-3.5 h-3.5" /> {tx('Ajouter serveur MCP', 'Add MCP server')}
              </button>
              <button
                onClick={() => setShowImportJson(!showImportJson)}
                className={btn.secondary}
              >
                <Upload className="w-3.5 h-3.5" /> {tx('Importer mcp_config.json', 'Import mcp_config.json')}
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

            <div className="space-y-3">
              {mcpServers.length === 0 ? (
                <EmptyState icon={<Server className="w-7 h-7" />} title={tx('Aucun serveur MCP', 'No MCP server')}>
                  {tx('Un serveur MCP donne de nouveaux outils à vos modèles : fichiers, base de données, agenda… Ajoutez-en un, ou importez votre', 'An MCP server gives your models new tools: files, database, calendar… Add one, or import your')} <code>mcp_config.json</code>.
                </EmptyState>
              ) : (
                mcpServers.map((s) => (
                  <div key={s.id} className={`${panel} p-4 space-y-2`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2.5">
                        <span className="text-sm font-medium text-[var(--text-primary)]">{s.name}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-main)] text-[var(--text-secondary)]">{s.transport}</span>
                        <span className={`text-xs ${s.status === 'running' ? 'text-[var(--success)]' : s.status === 'error' ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
                          {{ running: tx('en marche', 'running'), error: tx('en échec, voir les journaux', 'failed, see the logs'), starting: tx('démarre…', 'starting…'), stopped: tx('arrêté', 'stopped') }[s.status]}
                          {s.status === 'running' && ` · ${s.tools.length} ${tx('outils', 'tools')}`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {s.status === 'running' ? (
                          <button
                            onClick={async () => onUpdateMCP((await api.stopMCP(s.id)).servers)}
                            className={btn.secondary}
                          >
                            <Square className="w-3 h-3 text-[var(--danger)]" /> {tx('Arrêter', 'Stop')}
                          </button>
                        ) : (
                          <button
                            onClick={async () => onUpdateMCP((await api.startMCP(s.id)).servers)}
                            className={btn.secondary}
                          >
                            <Play className="w-3 h-3 text-[var(--success)]" /> {tx('Démarrer', 'Start')}
                          </button>
                        )}
                        <button
                          onClick={() => setLogsServerId(logsServerId === s.id ? null : s.id)}
                          className={btn.icon}
                          title={tx('Journaux', 'Logs')}
                          aria-label={`${tx('Journaux', 'Logs')} ${s.name}`}
                          aria-expanded={logsServerId === s.id}
                        >
                          <Terminal className="w-3.5 h-3.5" />
                        </button>
                        <Sure
                          label={tx('Supprimer', 'Delete')}
                          ariaLabel={`${tx('Supprimer', 'Delete')} ${s.name}`}
                          iconOnly
                          icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                          confirm={tx('Supprimer le serveur', 'Delete the server')}
                          consequence={tx('Sa configuration et ses clés sont effacées d’OpenLab. Vos modèles et vos agents perdent ses outils.', 'Its configuration and keys are erased from OpenLab. Your models and agents lose its tools.')}
                          onConfirm={async () => onUpdateMCP((await api.deleteMCP(s.id)).servers)}
                        />
                      </div>
                    </div>

                    {s.tools.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {s.tools.map((t) => (
                          <span key={t.name} className="text-[11px] font-mono-code px-2 py-0.5 rounded bg-[var(--bg-main)] text-[var(--text-secondary)]">
                            {t.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {logsServerId === s.id && (
                      <pre className="mt-2 p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-sidebar)] border border-[var(--bg-surface-hover)] text-[11px] font-mono-code text-[var(--text-secondary)] max-h-40 overflow-y-auto">
                        {s.logs.length ? s.logs.map((l) => `[${l.level}] ${l.msg}`).join('\n') : tx('Aucun journal.', 'No logs.')}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* CONNECTORS TAB */}
        {subTab === 'connectors' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[...connectors].sort((a, b) => Number(b.id === 'web_search') - Number(a.id === 'web_search')).map((c) => (
              <div key={c.id} data-connector={c.id} className={`${panel} min-w-0 p-4 flex flex-col justify-between gap-3 ${c.id === 'web_search' ? 'md:col-span-2' : ''}`}>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--text-primary)]">{c.name}</span>
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-full ${
                        c.enabled ? 'bg-emerald-500/15 text-[var(--success)]' : 'bg-[var(--bg-main)] text-[var(--text-muted)]'
                      }`}
                    >
                      {c.enabled ? tx('Actif', 'On') : tx('Désactivé', 'Off')}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--accent)] mt-0.5">{c.category}</div>
                  <p className="text-xs text-[var(--text-secondary)] mt-2">{c.description}</p>
                </div>

                <ConnectorConfig connector={c} onUpdate={onUpdateConnectors} />

                <div className="flex items-center justify-between pt-2 border-t border-[var(--bg-surface-hover)]">
                  {c.id === 'web_search' ? (
                    <span />
                  ) : (
                    <button
                      onClick={async () => {
                        const res = await api.testConnector(c.id);
                        onUpdateConnectors(res.connectors);
                      }}
                      className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" /> {tx('Tester', 'Test')}
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      const res = await api.updateConnector(c.id, { enabled: !c.enabled });
                      onUpdateConnectors(res.connectors);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-medium ${
                      c.enabled ? 'bg-[var(--bg-main)] text-[var(--text-primary)]' : 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    }`}
                  >
                    {c.enabled ? tx('Désactiver', 'Turn off') : tx('Activer', 'Turn on')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* SKILLS TAB */}
        {subTab === 'skills' && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <button
                onClick={() => setNewSkill({ name: '', description: '', instructions: '', triggers: [], enabled: true })}
                className={btn.primary}
              >
                <Plus className="w-3.5 h-3.5" /> {tx('Créer un Skill', 'Create a skill')}
              </button>
            </div>

            {newSkill && (
              <div className={`${panel} p-4 space-y-3`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={newSkill.name || ''}
                    onChange={(e) => setNewSkill({ ...newSkill, name: e.target.value })}
                    placeholder={tx('Nom du Skill', 'Skill name')}
                    aria-label={tx('Nom du Skill', 'Skill name')}
                    className={field}
                  />
                  <input
                    value={(newSkill as any).triggersText ?? (newSkill.triggers || []).join(', ')}
                    onChange={(e) => setNewSkill({ ...newSkill, triggersText: e.target.value } as any)}
                    placeholder={tx('Déclencheurs (ex. : /audit, sécurité)', 'Triggers (e.g. /audit, security)')}
                    aria-label={tx('Déclencheurs (ex. : /audit, sécurité)', 'Triggers (e.g. /audit, security)')}
                    className={field}
                  />
                </div>
                <input
                  value={newSkill.description || ''}
                  onChange={(e) => setNewSkill({ ...newSkill, description: e.target.value })}
                  placeholder={tx('Description courte', 'Short description')}
                  aria-label={tx('Description courte', 'Short description')}
                  className={field}
                />
                <textarea
                  rows={4}
                  value={newSkill.instructions || ''}
                  onChange={(e) => setNewSkill({ ...newSkill, instructions: e.target.value })}
                  placeholder={tx('Instructions spécialisées (SKILL.md)…', 'Specialized instructions (SKILL.md)…')}
                  aria-label={tx('Instructions spécialisées (SKILL.md)…', 'Specialized instructions (SKILL.md)…')}
                  className={field}
                />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setNewSkill(null)} className={btn.secondary}>
                    {tx('Annuler', 'Cancel')}
                  </button>
                  <button onClick={handleSaveSkill} className={btn.primary}>
                    {tx('Enregistrer', 'Save')}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {skills.map((s) => (
                <div key={s.id} className={`${panel} min-w-0 p-4 flex flex-col justify-between gap-3`}>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]">
                        <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                        {s.name}
                      </span>
                      <button
                        role="switch"
                        aria-checked={s.enabled}
                        aria-label={s.name}
                        onClick={async () => {
                          const res = await api.saveSkill({ ...s, enabled: !s.enabled });
                          onUpdateSkills(res.skills);
                        }}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] ${
                          s.enabled ? 'bg-emerald-500/15 text-[var(--success)]' : 'bg-[var(--bg-main)] text-[var(--text-muted)]'
                        }`}
                      >
                        {s.enabled ? tx('Activé', 'On') : tx('Désactivé', 'Off')}
                      </button>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1.5">{s.description}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {s.triggers.map((tr) => (
                        <span key={tr} className="text-[11px] font-mono-code px-1.5 py-0.5 rounded bg-[var(--bg-main)] text-[var(--accent)]">
                          {tr}
                        </span>
                      ))}
                    </div>
                  </div>
                  {!s.is_builtin && (
                    <div className="flex justify-end">
                      <Sure
                        label={tx('Supprimer', 'Delete')}
                        ariaLabel={`${tx('Supprimer', 'Delete')} ${s.name}`}
                        icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                        confirm={tx('Supprimer le skill', 'Delete the skill')}
                        consequence={tx('Ses instructions sont effacées, sans retour possible. Pour l’arrêter un moment, désactivez-le.', 'Its instructions are erased, for good. To stop it for a while, turn it off.')}
                        onConfirm={async () => onUpdateSkills((await api.deleteSkill(s.id)).skills)}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
    </Screen>
  );
};
