import React, { useState } from 'react';
import {
  Plug,
  Server,
  Sparkles,
  Plus,
  Play,
  Square,
  Trash2,
  Terminal,
  CheckCircle2,
  Upload,
} from 'lucide-react';
import type { Connector, MCPServer, Skill } from '../types';
import { api } from '../services/api';
import { ConnectorConfig } from './ConnectorConfig';

interface PluginsViewProps {
  mcpServers: MCPServer[];
  connectors: Connector[];
  skills: Skill[];
  onUpdateMCP: (s: MCPServer[]) => void;
  onUpdateConnectors: (c: Connector[]) => void;
  onUpdateSkills: (s: Skill[]) => void;
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  mcpServers,
  connectors,
  skills,
  onUpdateMCP,
  onUpdateConnectors,
  onUpdateSkills,
}) => {
  const [subTab, setSubTab] = useState<'mcp' | 'connectors' | 'skills'>('mcp');
  const [newMCP, setNewMCP] = useState<Partial<MCPServer> | null>(null);
  const [newSkill, setNewSkill] = useState<Partial<Skill> | null>(null);
  const [importJsonText, setImportJsonText] = useState('');
  const [showImportJson, setShowImportJson] = useState(false);
  const [logsServerId, setLogsServerId] = useState<string | null>(null);

  const handleSaveMCP = async () => {
    if (!newMCP?.name) return;
    const args = typeof (newMCP as any).argsText === 'string'
      ? (newMCP as any).argsText.split(/\s+/).filter(Boolean)
      : newMCP.args || [];
    const res = await api.saveMCP({ ...newMCP, args });
    onUpdateMCP(res.servers);
    setNewMCP(null);
  };

  const handleSaveSkill = async () => {
    if (!newSkill?.name || !newSkill?.instructions) return;
    const triggers = typeof (newSkill as any).triggersText === 'string'
      ? (newSkill as any).triggersText.split(',').map((t: string) => t.trim()).filter(Boolean)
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
            <h1 className="font-editorial text-3xl text-[#ececec]">Plug-ins, MCP, Connecteurs & Skills</h1>
            <p className="text-sm text-[#a1a1aa] mt-1">
              Orchestration unifiée d’outils compatible avec tous vos modèles locaux (Ollama) et Cloud.
            </p>
          </div>

          <div className="flex bg-[#141414] border border-[#2d2d2d] rounded-xl p-1">
            {[
              { id: 'mcp', label: 'Serveurs MCP', icon: <Server className="w-3.5 h-3.5" /> },
              { id: 'connectors', label: 'Connecteurs', icon: <Plug className="w-3.5 h-3.5" /> },
              { id: 'skills', label: 'Skills', icon: <Sparkles className="w-3.5 h-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id as any)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  subTab === t.id ? 'bg-[#262626] text-white' : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* MCP SERVERS TAB */}
        {subTab === 'mcp' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                onClick={() =>
                  setNewMCP({ name: '', transport: 'stdio', command: 'npx', args: [], enabled: true, auto_start: true })
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D97757] hover:bg-[#c56647] text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> Ajouter serveur MCP
              </button>
              <button
                onClick={() => setShowImportJson(!showImportJson)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#333333] text-xs text-[#ececec]"
              >
                <Upload className="w-3.5 h-3.5" /> Importer mcp_config.json
              </button>
            </div>

            {showImportJson && (
              <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                <textarea
                  rows={5}
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                  placeholder='{"mcpServers": {"filesystem": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]}}}'
                  className="w-full p-3 rounded-xl bg-[#141414] border border-[#333333] text-xs font-mono-code text-[#ececec]"
                />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setShowImportJson(false)} className="px-3 py-1.5 text-xs text-[#a1a1aa]">
                    Fermer
                  </button>
                  <button
                    onClick={async () => {
                      const json = JSON.parse(importJsonText);
                      const res = await api.importMCP(json);
                      onUpdateMCP(res.servers);
                      setShowImportJson(false);
                      setImportJsonText('');
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#D97757] text-xs text-white font-medium"
                  >
                    Importer
                  </button>
                </div>
              </div>
            )}

            {newMCP && (
              <div className="p-5 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    value={newMCP.name || ''}
                    onChange={(e) => setNewMCP({ ...newMCP, name: e.target.value })}
                    placeholder="Nom (ex: filesystem)"
                    className="px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                  />
                  <select
                    value={newMCP.transport || 'stdio'}
                    onChange={(e) => setNewMCP({ ...newMCP, transport: e.target.value as any })}
                    className="px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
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
                      className="px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                    />
                  ) : (
                    <input
                      value={newMCP.url || ''}
                      onChange={(e) => setNewMCP({ ...newMCP, url: e.target.value })}
                      placeholder="URL du serveur MCP"
                      className="px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                    />
                  )}
                </div>
                {newMCP.transport === 'stdio' && (
                  <input
                    value={(newMCP as any).argsText ?? (newMCP.args || []).join(' ')}
                    onChange={(e) => setNewMCP({ ...newMCP, argsText: e.target.value } as any)}
                    placeholder="Arguments séparés par espace (ex: -y @modelcontextprotocol/server-memory)"
                    className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs font-mono-code text-[#ececec]"
                  />
                )}
                <div className="flex justify-end gap-2">
                  <button onClick={() => setNewMCP(null)} className="px-3 py-1.5 text-xs text-[#a1a1aa]">
                    Annuler
                  </button>
                  <button onClick={handleSaveMCP} className="px-4 py-1.5 rounded-lg bg-[#D97757] text-xs text-white font-medium">
                    Enregistrer
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {mcpServers.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#262626] border border-[#333333] text-center text-xs text-[#71717a]">
                  Aucun serveur MCP configuré. Ajoutez un serveur stdio/SSE/HTTP ou importez votre <code>mcp_config.json</code>.
                </div>
              ) : (
                mcpServers.map((s) => (
                  <div key={s.id} className="p-4 rounded-2xl bg-[#262626] border border-[#333333] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            s.status === 'running'
                              ? 'bg-emerald-400'
                              : s.status === 'error'
                              ? 'bg-red-400'
                              : 'bg-[#71717a]'
                          }`}
                        />
                        <span className="text-sm font-medium text-[#ececec]">{s.name}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[#191919] text-[#a1a1aa]">
                          {s.transport}
                        </span>
                        <span className="text-[11px] text-[#71717a]">{s.tools.length} outils</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {s.status === 'running' ? (
                          <button
                            onClick={async () => onUpdateMCP((await api.stopMCP(s.id)).servers)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#191919] text-xs text-[#ececec] hover:bg-[#333333]"
                          >
                            <Square className="w-3 h-3 text-red-400" /> Arrêter
                          </button>
                        ) : (
                          <button
                            onClick={async () => onUpdateMCP((await api.startMCP(s.id)).servers)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#191919] text-xs text-[#ececec] hover:bg-[#333333]"
                          >
                            <Play className="w-3 h-3 text-emerald-400" /> Démarrer
                          </button>
                        )}
                        <button
                          onClick={() => setLogsServerId(logsServerId === s.id ? null : s.id)}
                          className="p-1.5 rounded-lg bg-[#191919] text-[#a1a1aa] hover:text-white"
                          title="Logs"
                        >
                          <Terminal className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={async () => onUpdateMCP((await api.deleteMCP(s.id)).servers)}
                          className="p-1.5 rounded-lg hover:bg-[#333333] text-[#71717a] hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {s.tools.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {s.tools.map((t) => (
                          <span key={t.name} className="text-[11px] font-mono-code px-2 py-0.5 rounded bg-[#191919] text-[#d4d4d8]">
                            {t.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {logsServerId === s.id && (
                      <pre className="mt-2 p-2.5 rounded-xl bg-[#141414] border border-[#2d2d2d] text-[11px] font-mono-code text-[#a1a1aa] max-h-40 overflow-y-auto">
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
              <div key={c.id} className="p-4 rounded-2xl bg-[#262626] border border-[#333333] flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[#ececec]">{c.name}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full ${
                        c.enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-[#191919] text-[#71717a]'
                      }`}
                    >
                      {c.enabled ? 'Actif' : 'Désactivé'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#D97757] mt-0.5">{c.category}</div>
                  <p className="text-xs text-[#a1a1aa] mt-2">{c.description}</p>
                </div>

                <ConnectorConfig connector={c} onUpdate={onUpdateConnectors} />

                <div className="flex items-center justify-between pt-2 border-t border-[#303030]">
                  <button
                    onClick={async () => {
                      const res = await api.testConnector(c.id);
                      onUpdateConnectors(res.connectors);
                    }}
                    className="flex items-center gap-1 text-xs text-[#a1a1aa] hover:text-white"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Tester
                  </button>
                  <button
                    onClick={async () => {
                      const res = await api.updateConnector(c.id, { enabled: !c.enabled });
                      onUpdateConnectors(res.connectors);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-medium ${
                      c.enabled ? 'bg-[#191919] text-[#ececec]' : 'bg-[#D97757] text-white'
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
                onClick={() =>
                  setNewSkill({ name: '', description: '', instructions: '', triggers: [], enabled: true })
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D97757] hover:bg-[#c56647] text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> Créer un Skill
              </button>
            </div>

            {newSkill && (
              <div className="p-5 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={newSkill.name || ''}
                    onChange={(e) => setNewSkill({ ...newSkill, name: e.target.value })}
                    placeholder="Nom du Skill"
                    className="px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                  />
                  <input
                    value={(newSkill as any).triggersText ?? (newSkill.triggers || []).join(', ')}
                    onChange={(e) => setNewSkill({ ...newSkill, triggersText: e.target.value } as any)}
                    placeholder="Déclencheurs (ex: /audit, sécurité)"
                    className="px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                  />
                </div>
                <input
                  value={newSkill.description || ''}
                  onChange={(e) => setNewSkill({ ...newSkill, description: e.target.value })}
                  placeholder="Description courte"
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                />
                <textarea
                  rows={4}
                  value={newSkill.instructions || ''}
                  onChange={(e) => setNewSkill({ ...newSkill, instructions: e.target.value })}
                  placeholder="Instructions spécialisées (SKILL.md)..."
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setNewSkill(null)} className="px-3 py-1.5 text-xs text-[#a1a1aa]">
                    Annuler
                  </button>
                  <button onClick={handleSaveSkill} className="px-4 py-1.5 rounded-lg bg-[#D97757] text-xs text-white font-medium">
                    Enregistrer
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {skills.map((s) => (
                <div key={s.id} className="p-4 rounded-2xl bg-[#262626] border border-[#333333] flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-[#ececec]">
                        <Sparkles className="w-4 h-4 text-[#D97757]" />
                        {s.name}
                      </span>
                      <button
                        onClick={async () => {
                          const res = await api.saveSkill({ ...s, enabled: !s.enabled });
                          onUpdateSkills(res.skills);
                        }}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] ${
                          s.enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-[#191919] text-[#71717a]'
                        }`}
                      >
                        {s.enabled ? 'Activé' : 'Désactivé'}
                      </button>
                    </div>
                    <p className="text-xs text-[#a1a1aa] mt-1.5">{s.description}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {s.triggers.map((tr) => (
                        <span key={tr} className="text-[10px] font-mono-code px-1.5 py-0.5 rounded bg-[#191919] text-[#D97757]">
                          {tr}
                        </span>
                      ))}
                    </div>
                  </div>
                  {!s.is_builtin && (
                    <div className="flex justify-end">
                      <button
                        onClick={async () => onUpdateSkills((await api.deleteSkill(s.id)).skills)}
                        className="text-xs text-[#71717a] hover:text-red-400 flex items-center gap-1"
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
