import React, { useState } from 'react';
import { useSecureSurface } from '../extensions/registry';

// Same list as server/mcp/manager.mjs: these are dropped at import.
const DANGEROUS_ENV =
  /^(PATH|PATHEXT|COMSPEC|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PERL5OPT|PERL5LIB|RUBYOPT|BASH_ENV|ENV|LD_.*|DYLD_.*)$/i;
import { Plug, Server, Sparkles, Plus, Play, Square, Trash2, Terminal, CheckCircle2, Upload, Puzzle } from 'lucide-react';
import type { Connector, MCPServer, Skill } from '../types';
import { api } from '../services/api';
import { ConnectorConfig } from './ConnectorConfig';
import { CodePluginsPanel } from './CodePluginsPanel';

interface PluginsViewProps {
  mcpServers: MCPServer[];
  connectors: Connector[];
  skills: Skill[];
  onUpdateMCP: (s: MCPServer[]) => void;
  onUpdateConnectors: (c: Connector[]) => void;
  onUpdateSkills: (s: Skill[]) => void;
}

export const PluginsView: React.FC<PluginsViewProps> = ({ mcpServers, connectors, skills, onUpdateMCP, onUpdateConnectors, onUpdateSkills }) => {
  const [subTab, setSubTab] = useState<'mcp' | 'connectors' | 'skills' | 'plugins'>('mcp');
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
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-3xl text-[var(--text-primary)]">Plug-ins, MCP, Connecteurs & Skills</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Orchestration unifiée d’outils compatible avec tous vos modèles locaux (Ollama) et Cloud.
            </p>
          </div>

          <div className="flex bg-[var(--bg-sidebar)] border border-[var(--bg-surface-hover)] rounded-xl p-1">
            {[
              { id: 'mcp', label: 'Serveurs MCP', icon: <Server className="w-3.5 h-3.5" /> },
              { id: 'connectors', label: 'Connecteurs', icon: <Plug className="w-3.5 h-3.5" /> },
              { id: 'skills', label: 'Skills', icon: <Sparkles className="w-3.5 h-3.5" /> },
              { id: 'plugins', label: 'Plugins', icon: <Puzzle className="w-3.5 h-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id as any)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  subTab === t.id ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {subTab === 'plugins' && <CodePluginsPanel />}

        {/* MCP SERVERS TAB */}
        {subTab === 'mcp' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setNewMCP({ name: '', transport: 'stdio', command: 'npx', args: [], enabled: true, auto_start: true })}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> Ajouter serveur MCP
              </button>
              <button
                onClick={() => setShowImportJson(!showImportJson)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              >
                <Upload className="w-3.5 h-3.5" /> Importer mcp_config.json
              </button>
            </div>

            {showImportJson && (
              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <textarea
                  rows={5}
                  value={importJsonText}
                  onChange={(e) => {
                    setImportJsonText(e.target.value);
                    setImportPreview(null);
                  }}
                  placeholder='{"mcpServers": {"filesystem": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]}}}'
                  className="w-full p-3 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)]"
                />
                {importError && (
                  <div role="alert" className="text-xs text-[var(--danger)]">
                    {importError}
                  </div>
                )}
                {importPreview && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                    <p className="text-xs text-[var(--warning)]">
                      Ces commandes s’exécuteront sur votre ordinateur quand vous démarrerez chaque serveur. Rien ne démarre à l’import : vérifiez-les, puis
                      démarrez seulement ceux que vous connaissez.
                    </p>
                    <ul className="space-y-1">
                      {importPreview.map((x) => (
                        <li key={x.name} className="text-xs">
                          <span className="font-medium text-[var(--text-primary)]">{x.name}</span>
                          <code className="block font-mono-code text-[11px] text-[var(--text-secondary)] break-all">{x.line || '(vide)'}</code>
                          {x.env.map(([k, v]) => (
                            <code key={k} className="block font-mono-code text-[11px] break-all text-[var(--text-secondary)]">
                              {DANGEROUS_ENV.test(k) ? <span className="text-[var(--danger)]">{k} (ignorée : change le programme lancé)</span> : `${k}=${v}`}
                            </code>
                          ))}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button onClick={() => setShowImportJson(false)} className="px-3 py-1.5 text-xs text-[var(--text-secondary)]">
                    Fermer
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
                          setImportError('JSON invalide.');
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-xs text-[var(--accent-fg)] font-medium"
                    >
                      Vérifier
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
                      className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-xs text-[var(--accent-fg)] font-medium"
                    >
                      Importer {importPreview.length} serveur{importPreview.length > 1 ? 's' : ''}
                    </button>
                  )}
                </div>
              </div>
            )}

            {newMCP && (
              <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    value={newMCP.name || ''}
                    onChange={(e) => setNewMCP({ ...newMCP, name: e.target.value })}
                    placeholder="Nom (ex: filesystem)"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  />
                  <select
                    value={newMCP.transport || 'stdio'}
                    onChange={(e) => setNewMCP({ ...newMCP, transport: e.target.value as any })}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  >
                    <option value="stdio">stdio (npx / uvx / python / node)</option>
                    <option value="sse">SSE (HTTP)</option>
                    <option value="http">Streamable HTTP</option>
                  </select>
                  {newMCP.transport === 'stdio' ? (
                    <input
                      value={newMCP.command || ''}
                      onChange={(e) => setNewMCP({ ...newMCP, command: e.target.value })}
                      placeholder="Commande (npx, uvx, python...)"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                    />
                  ) : (
                    <input
                      value={newMCP.url || ''}
                      onChange={(e) => setNewMCP({ ...newMCP, url: e.target.value })}
                      placeholder="URL du serveur MCP"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                    />
                  )}
                </div>
                {newMCP.transport === 'stdio' && (
                  <input
                    value={(newMCP as any).argsText ?? (newMCP.args || []).join(' ')}
                    onChange={(e) => setNewMCP({ ...newMCP, argsText: e.target.value } as any)}
                    placeholder="Arguments séparés par espace (ex: -y @modelcontextprotocol/server-memory)"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)]"
                  />
                )}
                <div className="flex justify-end gap-2">
                  <button onClick={() => setNewMCP(null)} className="px-3 py-1.5 text-xs text-[var(--text-secondary)]">
                    Annuler
                  </button>
                  <button onClick={handleSaveMCP} className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-xs text-[var(--accent-fg)] font-medium">
                    Enregistrer
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {mcpServers.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
                  Aucun serveur MCP configuré. Ajoutez un serveur stdio/SSE/HTTP ou importez votre <code>mcp_config.json</code>.
                </div>
              ) : (
                mcpServers.map((s) => (
                  <div key={s.id} className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            s.status === 'running' ? 'bg-emerald-400' : s.status === 'error' ? 'bg-red-400' : 'bg-[var(--text-muted)]'
                          }`}
                        />
                        <span className="text-sm font-medium text-[var(--text-primary)]">{s.name}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-main)] text-[var(--text-secondary)]">{s.transport}</span>
                        <span className="text-[11px] text-[var(--text-muted)]">{s.tools.length} outils</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {s.status === 'running' ? (
                          <button
                            onClick={async () => onUpdateMCP((await api.stopMCP(s.id)).servers)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-main)] text-xs text-[var(--text-primary)] hover:bg-[var(--border-subtle)]"
                          >
                            <Square className="w-3 h-3 text-[var(--danger)]" /> Arrêter
                          </button>
                        ) : (
                          <button
                            onClick={async () => onUpdateMCP((await api.startMCP(s.id)).servers)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-main)] text-xs text-[var(--text-primary)] hover:bg-[var(--border-subtle)]"
                          >
                            <Play className="w-3 h-3 text-[var(--success)]" /> Démarrer
                          </button>
                        )}
                        <button
                          onClick={() => setLogsServerId(logsServerId === s.id ? null : s.id)}
                          className="p-1.5 rounded-lg bg-[var(--bg-main)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          title="Logs"
                        >
                          <Terminal className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={async () => onUpdateMCP((await api.deleteMCP(s.id)).servers)}
                          className="p-1.5 rounded-lg hover:bg-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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
                      <pre className="mt-2 p-2.5 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--bg-surface-hover)] text-[11px] font-mono-code text-[var(--text-secondary)] max-h-40 overflow-y-auto">
                        {s.logs.length ? s.logs.map((l) => `[${l.level}] ${l.msg}`).join('\n') : 'Aucun log.'}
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
            {connectors.map((c) => (
              <div key={c.id} className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--text-primary)]">{c.name}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full ${
                        c.enabled ? 'bg-emerald-500/15 text-[var(--success)]' : 'bg-[var(--bg-main)] text-[var(--text-muted)]'
                      }`}
                    >
                      {c.enabled ? 'Actif' : 'Désactivé'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--accent)] mt-0.5">{c.category}</div>
                  <p className="text-xs text-[var(--text-secondary)] mt-2">{c.description}</p>
                </div>

                <ConnectorConfig connector={c} onUpdate={onUpdateConnectors} />

                <div className="flex items-center justify-between pt-2 border-t border-[var(--bg-surface-hover)]">
                  <button
                    onClick={async () => {
                      const res = await api.testConnector(c.id);
                      onUpdateConnectors(res.connectors);
                    }}
                    className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" /> Tester
                  </button>
                  <button
                    onClick={async () => {
                      const res = await api.updateConnector(c.id, { enabled: !c.enabled });
                      onUpdateConnectors(res.connectors);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-medium ${
                      c.enabled ? 'bg-[var(--bg-main)] text-[var(--text-primary)]' : 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    }`}
                  >
                    {c.enabled ? 'Désactiver' : 'Activer'}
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
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> Créer un Skill
              </button>
            </div>

            {newSkill && (
              <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={newSkill.name || ''}
                    onChange={(e) => setNewSkill({ ...newSkill, name: e.target.value })}
                    placeholder="Nom du Skill"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  />
                  <input
                    value={(newSkill as any).triggersText ?? (newSkill.triggers || []).join(', ')}
                    onChange={(e) => setNewSkill({ ...newSkill, triggersText: e.target.value } as any)}
                    placeholder="Déclencheurs (ex: /audit, sécurité)"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  />
                </div>
                <input
                  value={newSkill.description || ''}
                  onChange={(e) => setNewSkill({ ...newSkill, description: e.target.value })}
                  placeholder="Description courte"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                />
                <textarea
                  rows={4}
                  value={newSkill.instructions || ''}
                  onChange={(e) => setNewSkill({ ...newSkill, instructions: e.target.value })}
                  placeholder="Instructions spécialisées (SKILL.md)..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setNewSkill(null)} className="px-3 py-1.5 text-xs text-[var(--text-secondary)]">
                    Annuler
                  </button>
                  <button onClick={handleSaveSkill} className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-xs text-[var(--accent-fg)] font-medium">
                    Enregistrer
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {skills.map((s) => (
                <div key={s.id} className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]">
                        <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                        {s.name}
                      </span>
                      <button
                        onClick={async () => {
                          const res = await api.saveSkill({ ...s, enabled: !s.enabled });
                          onUpdateSkills(res.skills);
                        }}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] ${
                          s.enabled ? 'bg-emerald-500/15 text-[var(--success)]' : 'bg-[var(--bg-main)] text-[var(--text-muted)]'
                        }`}
                      >
                        {s.enabled ? 'Activé' : 'Désactivé'}
                      </button>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1.5">{s.description}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {s.triggers.map((tr) => (
                        <span key={tr} className="text-[10px] font-mono-code px-1.5 py-0.5 rounded bg-[var(--bg-main)] text-[var(--accent)]">
                          {tr}
                        </span>
                      ))}
                    </div>
                  </div>
                  {!s.is_builtin && (
                    <div className="flex justify-end">
                      <button
                        onClick={async () => onUpdateSkills((await api.deleteSkill(s.id)).skills)}
                        className="text-xs text-[var(--text-muted)] hover:text-[var(--danger)] flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> Supprimer
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
