import React, { useState } from 'react';
import {
  X,
  Search,
  User,
  CreditCard,
  BarChart3,
  Palette,
  Bot,
  Cpu,
  Bell,
  Shield,
  Heart,
  Plug,
  Code2,
  Monitor,
  Smartphone,
  Globe,
  Trash2,
  Copy,
  Check,
} from 'lucide-react';
import type { AppSettings, ProviderConfig, SessionInfo } from '../types';
import { api } from '../services/api';

interface SettingsModalProps {
  open: boolean;
  initialTab?: string;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
  providers: ProviderConfig[];
  onUpdateProviders: (p: ProviderConfig[]) => void;
  sessions: SessionInfo[];
  onUpdateSessions: (s: SessionInfo[]) => void;
  usage: any;
  remoteInfo: { ips: string[]; port: number; token: string; tunnelUrl: string };
  onOpenPluginsView: () => void;
}

const TABS = [
  { id: 'account', label: 'Compte', icon: <User className="w-4 h-4" />, section: 'main' },
  { id: 'billing', label: 'Facturation / Coûts API', icon: <CreditCard className="w-4 h-4" />, section: 'main' },
  { id: 'usage', label: 'Utilisation', icon: <BarChart3 className="w-4 h-4" />, section: 'main' },
  { id: 'appearance', label: 'Apparence', icon: <Palette className="w-4 h-4" />, section: 'main' },
  { id: 'assistant', label: 'Votre Assistant', icon: <Bot className="w-4 h-4" />, section: 'main' },
  { id: 'capabilities', label: 'Capacités', icon: <Cpu className="w-4 h-4" />, section: 'main' },
  { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" />, section: 'main' },
  { id: 'privacy', label: 'Confidentialité', icon: <Shield className="w-4 h-4" />, section: 'main' },
  { id: 'wellness', label: 'Bien-être', icon: <Heart className="w-4 h-4" />, section: 'main' },
  { id: 'plugins', label: 'Plug-ins (MCP)', icon: <Plug className="w-4 h-4" />, section: 'bottom' },
  { id: 'code', label: 'Environnement Code', icon: <Code2 className="w-4 h-4" />, section: 'bottom' },
  { id: 'desktop', label: 'Application de bureau', icon: <Monitor className="w-4 h-4" />, section: 'bottom' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'account',
  onClose,
  settings,
  onUpdateSetting,
  providers,
  onUpdateProviders,
  sessions,
  onUpdateSessions,
  usage,
  remoteInfo,
  onOpenPluginsView,
}) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [search, setSearch] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [tunnelUrl, setTunnelUrl] = useState(remoteInfo.tunnelUrl || '');

  if (!open) return null;

  const filteredTabs = TABS.filter((t) => t.label.toLowerCase().includes(search.toLowerCase()));
  const mainTabs = filteredTabs.filter((t) => t.section === 'main');
  const bottomTabs = filteredTabs.filter((t) => t.section === 'bottom');

  const lanUrl = `http://${remoteInfo.ips[0] || '127.0.0.1'}:${remoteInfo.port}/?token=${remoteInfo.token}`;

  const copyLanUrl = () => {
    navigator.clipboard.writeText(lanUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-5xl h-[84vh] bg-[#191919] border border-[#333333] rounded-2xl shadow-2xl flex overflow-hidden">
        {/* Left Navigation Column */}
        <aside className="w-64 shrink-0 bg-[#141414] border-r border-[#262626] flex flex-col p-3">
          <div className="relative mb-3">
            <Search className="w-3.5 h-3.5 text-[#71717a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#1f1f1f] border border-[#2d2d2d] text-xs text-[#ececec] placeholder-[#71717a] focus:outline-none focus:border-[#D97757]"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5">
            {mainTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors ${
                  activeTab === t.id
                    ? 'bg-[#262626] text-[#ececec] font-medium'
                    : 'text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#1e1e1e]'
                }`}
              >
                <span className={activeTab === t.id ? 'text-[#D97757]' : ''}>{t.icon}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="pt-2 mt-2 border-t border-[#262626] space-y-0.5">
            {bottomTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors ${
                  activeTab === t.id
                    ? 'bg-[#262626] text-[#ececec] font-medium'
                    : 'text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#1e1e1e]'
                }`}
              >
                <span className={activeTab === t.id ? 'text-[#D97757]' : ''}>{t.icon}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Right Content Column */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-14 px-6 border-b border-[#262626] flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#ececec]">
              {TABS.find((t) => t.id === activeTab)?.label}
            </h2>
            <button onClick={onClose} className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-white hover:bg-[#262626]">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* ACCOUNT TAB */}
            {activeTab === 'account' && (
              <div className="space-y-6">
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-[#262626] border border-[#333333]">
                  <div
                    className="w-14 h-14 rounded-full flex items-center justify-center text-lg font-bold text-white"
                    style={{ backgroundColor: settings.profile.avatarColor || '#D97757' }}
                  >
                    {settings.profile.avatarInitials}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                    <div>
                      <label className="block text-[11px] text-[#71717a] mb-1">Nom complet</label>
                      <input
                        value={settings.profile.fullName}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, fullName: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#71717a] mb-1">Surnom (salutations)</label>
                      <input
                        value={settings.profile.nickname}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, nickname: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#71717a] mb-1">Catégorie professionnelle</label>
                      <input
                        value={settings.profile.role}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, role: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                      />
                    </div>
                  </div>
                </div>

                {/* Remote Control & Active Sessions */}
                <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-medium text-[#ececec]">Contrôle à distance (Remote Control)</h3>
                      <p className="text-xs text-[#a1a1aa]">
                        Accédez à cette exacte interface depuis votre smartphone ou un autre navigateur sur le réseau local.
                      </p>
                    </div>
                    <button
                      onClick={copyLanUrl}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#191919] border border-[#333333] text-xs text-[#ececec]"
                    >
                      {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#D97757]" />}
                      <span>Copier URL Mobile</span>
                    </button>
                  </div>

                  <div className="p-2.5 rounded-xl bg-[#141414] border border-[#2d2d2d] font-mono-code text-[11px] text-[#a1a1aa] break-all">
                    {lanUrl}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        const res = await api.toggleTunnel(tunnelUrl ? 'stop' : 'start', 'cloudflare');
                        setTunnelUrl(res.tunnelUrl || '');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#c56647] text-xs text-white font-medium"
                    >
                      {tunnelUrl ? 'Arrêter Tunnel Cloudflare' : 'Activer Tunnel Cloudflare (1 clic)'}
                    </button>
                    {tunnelUrl && (
                      <span className="text-xs font-mono-code text-emerald-400">{tunnelUrl}</span>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#303030]">
                    <div className="text-xs font-medium text-[#ececec] mb-2">
                      Connexions et sessions actives ({sessions.length})
                    </div>
                    <div className="space-y-2">
                      {sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#191919] border border-[#2d2d2d]"
                        >
                          <div className="flex items-center gap-2.5">
                            {s.device_type === 'mobile' ? (
                              <Smartphone className="w-4 h-4 text-[#D97757]" />
                            ) : s.device_type === 'desktop' ? (
                              <Monitor className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <Globe className="w-4 h-4 text-sky-400" />
                            )}
                            <div>
                              <div className="text-xs font-medium text-[#ececec]">{s.device_name}</div>
                              <div className="text-[10px] text-[#71717a]">{s.ip_address}</div>
                            </div>
                          </div>
                          <button
                            onClick={async () => {
                              const res = await api.revokeSession(s.id);
                              onUpdateSessions(res.sessions);
                            }}
                            className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Révoquer
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* BILLING / API PROVIDERS TAB */}
            {activeTab === 'billing' && (
              <div className="space-y-3">
                <p className="text-xs text-[#a1a1aa]">
                  Branchez simultanément vos moteurs locaux (Ollama, LM Studio, llama.cpp) et vos fournisseurs Cloud (OpenRouter, Anthropic, OpenAI, Gemini, Groq, Mistral, DeepSeek).
                </p>
                {providers.map((p) => (
                  <div key={p.id} className="p-4 rounded-2xl bg-[#262626] border border-[#333333] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-[#ececec]">{p.name}</span>
                      <label className="flex items-center gap-2 text-xs text-[#a1a1aa] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={p.enabled}
                          onChange={async (e) => {
                            const res = await api.saveProvider({ ...p, enabled: e.target.checked });
                            onUpdateProviders(res.providers);
                          }}
                          className="accent-[#D97757]"
                        />
                        Activé
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        defaultValue={p.base_url}
                        onBlur={async (e) => {
                          const res = await api.saveProvider({ ...p, base_url: e.target.value });
                          onUpdateProviders(res.providers);
                        }}
                        placeholder="Base URL"
                        className="px-3 py-1.5 rounded-lg bg-[#191919] border border-[#333333] text-xs font-mono-code text-[#ececec]"
                      />
                      <input
                        type="password"
                        defaultValue={p.api_key}
                        onBlur={async (e) => {
                          const res = await api.saveProvider({ ...p, api_key: e.target.value });
                          onUpdateProviders(res.providers);
                        }}
                        placeholder="Clé API (laisser vide pour local)"
                        className="px-3 py-1.5 rounded-lg bg-[#191919] border border-[#333333] text-xs font-mono-code text-[#ececec]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* USAGE TAB */}
            {activeTab === 'usage' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333]">
                    <div className="text-[11px] text-[#71717a]">Requêtes totales</div>
                    <div className="text-2xl font-semibold text-[#ececec] mt-1">
                      {usage?.summary?.total_requests || 0}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333]">
                    <div className="text-[11px] text-[#71717a]">Tokens Locaux</div>
                    <div className="text-2xl font-semibold text-emerald-400 mt-1">
                      {(usage?.summary?.local_tokens || 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333]">
                    <div className="text-[11px] text-[#71717a]">Tokens API Cloud</div>
                    <div className="text-2xl font-semibold text-[#D97757] mt-1">
                      {(usage?.summary?.api_tokens || 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333]">
                    <div className="text-[11px] text-[#71717a]">Coût API estimé</div>
                    <div className="text-2xl font-semibold text-[#ececec] mt-1">
                      ${(usage?.summary?.total_cost_usd || 0).toFixed(4)}
                    </div>
                  </div>
                </div>

                {/* Bar Chart */}
                <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                  <div className="text-xs font-medium text-[#ececec]">Consommation par jour (Local vs API)</div>
                  <div className="h-36 flex items-end gap-2 pt-4">
                    {(usage?.byDay || []).length === 0 ? (
                      <div className="w-full text-center text-xs text-[#71717a] self-center">
                        Aucune donnée d’utilisation enregistrée.
                      </div>
                    ) : (
                      usage.byDay.map((d: any) => {
                        const max = Math.max(...usage.byDay.map((x: any) => x.local_tokens + x.api_tokens), 1);
                        const hLocal = Math.round((d.local_tokens / max) * 100);
                        const hApi = Math.round((d.api_tokens / max) * 100);
                        return (
                          <div key={d.day} className="flex-1 flex flex-col items-center gap-1">
                            <div className="w-full flex flex-col justify-end h-24 gap-0.5">
                              <div style={{ height: `${hApi}%` }} className="w-full bg-[#D97757] rounded-t" />
                              <div style={{ height: `${hLocal}%` }} className="w-full bg-emerald-500 rounded-b" />
                            </div>
                            <span className="text-[9px] text-[#71717a]">{d.day.slice(5)}</span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ASSISTANT TAB */}
            {activeTab === 'assistant' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs text-[#a1a1aa] mb-1.5">Instructions personnalisées globales</label>
                  <textarea
                    rows={5}
                    value={settings.assistant.globalInstructions}
                    onChange={(e) =>
                      onUpdateSetting('assistant', { ...settings.assistant, globalInstructions: e.target.value })
                    }
                    className="w-full p-3 rounded-xl bg-[#262626] border border-[#333333] text-sm text-[#ececec]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333]">
                    <div className="flex justify-between text-xs mb-2">
                      <span className="text-[#a1a1aa]">Température</span>
                      <span className="text-[#D97757] font-mono-code">{settings.assistant.temperature}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1.5"
                      step="0.1"
                      value={settings.assistant.temperature}
                      onChange={(e) =>
                        onUpdateSetting('assistant', { ...settings.assistant, temperature: Number(e.target.value) })
                      }
                      className="w-full accent-[#D97757]"
                    />
                  </div>
                  <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333]">
                    <div className="flex justify-between text-xs mb-2">
                      <span className="text-[#a1a1aa]">Max Tokens</span>
                      <span className="text-[#D97757] font-mono-code">{settings.assistant.maxTokens}</span>
                    </div>
                    <input
                      type="range"
                      min="512"
                      max="32768"
                      step="512"
                      value={settings.assistant.maxTokens}
                      onChange={(e) =>
                        onUpdateSetting('assistant', { ...settings.assistant, maxTokens: Number(e.target.value) })
                      }
                      className="w-full accent-[#D97757]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* CAPABILITIES / PRIVACY / NOTIFICATIONS / WELLNESS / APPEARANCE */}
            {activeTab === 'capabilities' && (
              <div className="space-y-3">
                {[
                  ['artifactsEnabled', 'Panneau d’Artéfacts interactifs (React, HTML, SVG, Mermaid)'],
                  ['codeExecutionEnabled', 'Mode Code & édition locale avec validation diff'],
                  ['mcpEnabled', 'Client natif Model Context Protocol (MCP)'],
                  ['ragEnabled', 'Base vectorielle RAG locale embarquée'],
                  ['voiceEnabled', 'Contrôles vocaux & dictée'],
                  ['webSearchEnabled', 'Connecteur de recherche Web'],
                ].map(([k, label]) => (
                  <label key={k} className="flex items-center justify-between p-3.5 rounded-xl bg-[#262626] border border-[#333333] cursor-pointer">
                    <span className="text-sm text-[#ececec]">{label}</span>
                    <input
                      type="checkbox"
                      checked={(settings.capabilities as any)[k]}
                      onChange={(e) =>
                        onUpdateSetting('capabilities', { ...settings.capabilities, [k]: e.target.checked })
                      }
                      className="accent-[#D97757] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            )}

            {activeTab === 'appearance' && (
              <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                <div className="text-sm font-medium text-[#ececec]">Design System OpenLab</div>
                <p className="text-xs text-[#a1a1aa]">
                  Fond anthracite profond (#191919), barre latérale (#141414), typographie éditoriale Newsreader + Inter et accent terracotta (#D97757).
                </p>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="space-y-3">
                {[
                  ['taskCompletion', 'Notifier à la fin d’une tâche planifiée'],
                  ['desktopAlerts', 'Alertes système natives'],
                  ['soundEnabled', 'Effets sonores discrets'],
                ].map(([k, label]) => (
                  <label key={k} className="flex items-center justify-between p-3.5 rounded-xl bg-[#262626] border border-[#333333] cursor-pointer">
                    <span className="text-sm text-[#ececec]">{label}</span>
                    <input
                      type="checkbox"
                      checked={(settings.notifications as any)[k]}
                      onChange={(e) =>
                        onUpdateSetting('notifications', { ...settings.notifications, [k]: e.target.checked })
                      }
                      className="accent-[#D97757] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            )}

            {activeTab === 'privacy' && (
              <div className="space-y-3">
                {[
                  ['localOnlyMode', 'Mode 100% Hors-ligne (bloquer les appels API externes)'],
                  ['storeHistoryLocally', 'Conserver l’historique dans SQLite local'],
                  ['anonymizeLogs', 'Anonymiser les journaux de télémétrie locale'],
                ].map(([k, label]) => (
                  <label key={k} className="flex items-center justify-between p-3.5 rounded-xl bg-[#262626] border border-[#333333] cursor-pointer">
                    <span className="text-sm text-[#ececec]">{label}</span>
                    <input
                      type="checkbox"
                      checked={(settings.privacy as any)[k]}
                      onChange={(e) =>
                        onUpdateSetting('privacy', { ...settings.privacy, [k]: e.target.checked })
                      }
                      className="accent-[#D97757] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            )}

            {activeTab === 'wellness' && (
              <div className="p-4 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-sm text-[#ececec]">Rappel bienveillant tard le soir</span>
                  <input
                    type="checkbox"
                    checked={settings.wellness.lateNightReminder}
                    onChange={(e) =>
                      onUpdateSetting('wellness', { ...settings.wellness, lateNightReminder: e.target.checked })
                    }
                    className="accent-[#D97757] w-4 h-4"
                  />
                </label>
              </div>
            )}

            {activeTab === 'plugins' && (
              <div className="p-5 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                <h3 className="text-sm font-medium text-[#ececec]">Gestionnaire MCP, Connecteurs & Skills</h3>
                <p className="text-xs text-[#a1a1aa]">
                  Configurez vos serveurs MCP (stdio/SSE/HTTP), connecteurs natifs et Skills modulaires depuis le hub dédié.
                </p>
                <button
                  onClick={() => {
                    onClose();
                    onOpenPluginsView();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#D97757] text-xs text-white font-medium"
                >
                  Ouvrir le hub Plug-ins
                </button>
              </div>
            )}

            {activeTab === 'code' && (
              <div className="p-5 rounded-2xl bg-[#262626] border border-[#333333] space-y-3">
                <label className="block text-xs text-[#a1a1aa]">Dossier de travail Code par défaut</label>
                <input
                  value={settings.codeWorkspace.activeFolder}
                  onChange={(e) =>
                    onUpdateSetting('codeWorkspace', { ...settings.codeWorkspace, activeFolder: e.target.value })
                  }
                  placeholder="C:\Users\...\mon-projet"
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-xs font-mono-code text-[#ececec]"
                />
              </div>
            )}

            {activeTab === 'desktop' && (
              <div className="p-5 rounded-2xl bg-[#262626] border border-[#333333] space-y-2 text-xs text-[#a1a1aa]">
                <div className="text-sm font-medium text-[#ececec]">OpenLab Desktop v1.0.0</div>
                <p>Base de données : SQLite embarquée (node:sqlite) · Zéro Docker</p>
                <p>Serveur Web & WebSocket : Port {remoteInfo.port}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
