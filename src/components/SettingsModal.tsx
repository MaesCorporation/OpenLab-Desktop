import { useT, useTx, type MessageKey } from '../i18n';
import React, { useEffect, useState } from 'react';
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
  Bot as Agent,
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
  Wand2,
  Download,
  ShieldCheck,
} from 'lucide-react';
import type { AIModel, AppSettings, DeviceInfo, ProviderConfig, RemoteInfo } from '../types';
import { api } from '../services/api';
import { RemoteControlPanel } from './RemoteControlPanel';
import { BackupsPanel } from './BackupsPanel';
import { ImportPanel } from './ImportPanel';
import { ProactivitySettings } from './proactive/ProactivitySettings';
import { AccountSecurityPanel } from './AccountSecurityPanel';
import { UsageSettingsPanel } from './UsageSettingsPanel';
import { RagSettings } from './RagSettings';
import { LocalModelsPanel } from './LocalModelsPanel';
import { DesktopSettingsPanel } from './DesktopSettingsPanel';
import { ToolPermissionsPanel } from './ToolPermissionsPanel';
import { AppearancePanel } from './AppearancePanel';
import { CustomizationPanel } from './CustomizationPanel';

interface SettingsModalProps {
  open: boolean;
  initialTab?: string;
  onClose: () => void;
  settings: AppSettings;
  models: AIModel[];
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
  providers: ProviderConfig[];
  onUpdateProviders: (p: ProviderConfig[]) => void;
  devices: DeviceInfo[];
  onUpdateDevices: (d: DeviceInfo[]) => void;
  usage: any;
  remoteInfo: RemoteInfo;
  onUpdateRemoteInfo: (r: RemoteInfo) => void;
  onLocked: () => void;
  onOpenPluginsView: () => void;
  onUseModel: (fullId: string) => void;
}

const TABS = [
  { id: 'account', label: 'settings.tab.account', icon: <User className="w-4 h-4" />, section: 'main' },
  { id: 'billing', label: 'settings.tab.billing', icon: <CreditCard className="w-4 h-4" />, section: 'main' },
  { id: 'models', label: 'tx:models', icon: <Download className="w-4 h-4" />, section: 'main' },
  { id: 'usage', label: 'settings.tab.usage', icon: <BarChart3 className="w-4 h-4" />, section: 'main' },
  { id: 'appearance', label: 'settings.tab.appearance', icon: <Palette className="w-4 h-4" />, section: 'main' },
  { id: 'customize', label: 'settings.tab.customize', icon: <Wand2 className="w-4 h-4" />, section: 'main' },
  { id: 'assistant', label: 'settings.tab.assistant', icon: <Bot className="w-4 h-4" />, section: 'main' },
  { id: 'proactivity', label: 'tx:proactivity', icon: <Agent className="w-4 h-4" />, section: 'main' },
  { id: 'capabilities', label: 'settings.tab.capabilities', icon: <Cpu className="w-4 h-4" />, section: 'main' },
  { id: 'notifications', label: 'settings.tab.notifications', icon: <Bell className="w-4 h-4" />, section: 'main' },
  { id: 'permissions', label: 'settings.tab.permissions', icon: <ShieldCheck className="w-4 h-4" />, section: 'main' },
  { id: 'privacy', label: 'settings.tab.privacy', icon: <Shield className="w-4 h-4" />, section: 'main' },
  { id: 'wellness', label: 'settings.tab.wellness', icon: <Heart className="w-4 h-4" />, section: 'main' },
  { id: 'plugins', label: 'settings.tab.plugins', icon: <Plug className="w-4 h-4" />, section: 'bottom' },
  { id: 'code', label: 'settings.tab.code', icon: <Code2 className="w-4 h-4" />, section: 'bottom' },
  { id: 'remote', label: 'tx:remote', icon: <Smartphone className="w-4 h-4" />, section: 'bottom' },
  { id: 'desktop', label: 'tx:desktop', icon: <Monitor className="w-4 h-4" />, section: 'bottom' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'account',
  onClose,
  settings,
  models,
  onUpdateSetting,
  providers,
  onUpdateProviders,
  devices,
  onUpdateDevices,
  usage,
  remoteInfo,
  onUpdateRemoteInfo,
  onLocked,
  onOpenPluginsView,
  onUseModel,
}) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);
  const [search, setSearch] = useState('');
  const tr = useT();
  const tx = useTx();
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});

  if (!open) return null;

  const label = (l: string) =>
    l === 'tx:models'
      ? tx('Modèles locaux', 'Local models')
      : l === 'tx:proactivity'
      ? tx('Agent proactif', 'Proactive agent')
      : l === 'tx:remote'
      ? tx('Contrôle à distance', 'Remote control')
      : l === 'tx:desktop'
        ? tx('Application de bureau', 'Desktop app')
        : l.startsWith('settings.tab.')
          ? tr(l as MessageKey)
          : l;
  const filteredTabs = TABS.filter((t) => label(t.label).toLowerCase().includes(search.toLowerCase()));
  const mainTabs = filteredTabs.filter((t) => t.section === 'main');
  const bottomTabs = filteredTabs.filter((t) => t.section === 'bottom');


  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tx('Paramètres', 'Settings')}
        className="w-full max-w-5xl h-[84vh] bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl flex overflow-hidden"
      >
        {/* Left Navigation Column */}
        <aside className="w-64 shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--bg-surface)] flex flex-col p-3">
          <div className="relative mb-3">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx('Rechercher…', 'Search…')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--bg-surface-hover)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5">
            {mainTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors ${
                  activeTab === t.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <span className={activeTab === t.id ? 'text-[var(--accent)]' : ''}>{t.icon}</span>
                <span>{label(t.label)}</span>
              </button>
            ))}
          </div>

          <div className="pt-2 mt-2 border-t border-[var(--bg-surface)] space-y-0.5">
            {bottomTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors ${
                  activeTab === t.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <span className={activeTab === t.id ? 'text-[var(--accent)]' : ''}>{t.icon}</span>
                <span>{label(t.label)}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Right Content Column */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-14 px-6 border-b border-[var(--bg-surface)] flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {label(TABS.find((t) => t.id === activeTab)?.label || '')}
            </h2>
            <button onClick={onClose} className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* ACCOUNT TAB */}
            {activeTab === 'account' && (
              <div className="space-y-6">
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <div
                    className="w-14 h-14 rounded-full flex items-center justify-center text-lg font-bold text-white"
                    style={{ backgroundColor: settings.profile.avatarColor || 'oklch(0.45 0 0)' }}
                  >
                    {settings.profile.avatarInitials ||
                      (settings.profile.fullName || settings.profile.nickname || '?')
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((p) => p[0]?.toUpperCase() || '')
                        .join('')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">{tx('Nom complet', 'Full name')}</label>
                      <input
                        value={settings.profile.fullName}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, fullName: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">{tx('Surnom (salutations)', 'Nickname (greetings)')}</label>
                      <input
                        value={settings.profile.nickname}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, nickname: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">{tx('Catégorie professionnelle', 'Occupation')}</label>
                      <input
                        value={settings.profile.role}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, role: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                </div>

                <AccountSecurityPanel onLocked={onLocked} />
                <p className="text-xs text-[var(--text-secondary)]">
                  {tx(
                    'Appareils connectés et contrôle à distance : onglet « Contrôle à distance ».',
                    'Connected devices and remote access: “Remote control” tab.'
                  )}
                </p>
              </div>
            )}

            {activeTab === 'remote' && (
              <RemoteControlPanel
                remoteInfo={remoteInfo}
                onRemoteInfo={onUpdateRemoteInfo}
                devices={devices}
                onDevices={onUpdateDevices}
              />
            )}

            {activeTab === 'models' && <LocalModelsPanel onUse={onUseModel} />}

            {/* BILLING / API PROVIDERS TAB */}
            {activeTab === 'billing' && (
              <div className="space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  {tx(
                    'Branchez simultanément vos moteurs locaux (Ollama, LM Studio, llama.cpp) et vos fournisseurs cloud (OpenRouter, OpenAI, Gemini, Groq, Mistral, DeepSeek…).',
                    'Use your local engines (Ollama, LM Studio, llama.cpp) and cloud providers (OpenRouter, OpenAI, Gemini, Groq, Mistral, DeepSeek…) side by side.'
                  )}
                </p>
                {providers.map((p) => (
                  <div key={p.id} className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-[var(--text-primary)]">{p.name}</span>
                      <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={p.enabled}
                          onChange={async (e) => {
                            const res = await api.saveProvider({ ...p, api_key: undefined, enabled: e.target.checked });
                            onUpdateProviders(res.providers);
                          }}
                          className="accent-[var(--accent)]"
                        />
                        {tx('Activé', 'Enabled')}
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        defaultValue={p.base_url}
                        onBlur={async (e) => {
                          const res = await api.saveProvider({ ...p, api_key: undefined, base_url: e.target.value });
                          onUpdateProviders(res.providers);
                        }}
                        placeholder={tx('URL de base', 'Base URL')}
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)]"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          autoComplete="off"
                          aria-label={`${tx('Clé API', 'API key')} ${p.name}`}
                          value={keyDrafts[p.id] ?? ''}
                          onChange={(e) => setKeyDrafts({ ...keyDrafts, [p.id]: e.target.value })}
                          onBlur={async () => {
                            const draft = keyDrafts[p.id];
                            if (!draft) return;
                            const res = await api.saveProvider({ ...p, api_key: draft });
                            setKeyDrafts({ ...keyDrafts, [p.id]: '' });
                            onUpdateProviders(res.providers);
                          }}
                          placeholder={
                            p.has_key
                              ? tx(`Clé enregistrée (${p.api_key_masked}) — saisir pour remplacer`, `Key saved (${p.api_key_masked}) — type to replace`)
                              : tx('Clé API (vide pour un modèle local)', 'API key (empty for a local model)')
                          }
                          className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)]"
                        />
                        {p.has_key && (
                          <button
                            onClick={async () => {
                              const res = await api.saveProvider({ ...p, api_key: '' });
                              onUpdateProviders(res.providers);
                            }}
                            className="text-[11px] text-[var(--danger)] hover:text-[var(--danger)] shrink-0"
                            aria-label={`${tx('Supprimer la clé API', 'Remove the API key')} ${p.name}`}
                          >
                            {tx('Supprimer', 'Remove')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* USAGE TAB */}
            {activeTab === 'usage' && <UsageSettingsPanel settings={settings} onUpdateSetting={onUpdateSetting} />}

            {activeTab === 'assistant' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">
                    {tx('Instructions personnalisées globales', 'Global custom instructions')}
                  </label>
                  <textarea
                    rows={5}
                    value={settings.assistant.globalInstructions}
                    onChange={(e) =>
                      onUpdateSetting('assistant', { ...settings.assistant, globalInstructions: e.target.value })
                    }
                    className="w-full p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                    <div className="flex justify-between text-xs mb-2">
                      <span className="text-[var(--text-secondary)]">{tx('Température', 'Temperature')}</span>
                      <span className="text-[var(--accent)] font-mono-code">{settings.assistant.temperature}</span>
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
                      className="w-full accent-[var(--accent)]"
                    />
                  </div>
                  <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]" data-testid="max-tokens">
                    <div className="flex justify-between items-center text-xs mb-2 gap-2">
                      <span className="text-[var(--text-secondary)]">{tx('Longueur max. des réponses', 'Max response length')}</span>
                      <span className="text-[var(--accent)] font-mono-code">
                        {settings.assistant.maxTokens > 0 ? `${settings.assistant.maxTokens.toLocaleString(tx('fr-FR', 'en-US'))} tokens` : 'Auto'}
                      </span>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer mb-2">
                      <input
                        type="checkbox"
                        checked={!(settings.assistant.maxTokens > 0)}
                        onChange={(e) =>
                          onUpdateSetting('assistant', { ...settings.assistant, maxTokens: e.target.checked ? 0 : 16384 })
                        }
                        className="accent-[var(--accent)] w-4 h-4"
                        data-testid="max-tokens-auto"
                      />
                      {tx('Auto : maximum du modèle (recommandé)', 'Auto: the model’s maximum (recommended)')}
                    </label>
                    {settings.assistant.maxTokens > 0 ? (
                      <input
                        type="range"
                        min="1024"
                        max="131072"
                        step="1024"
                        value={settings.assistant.maxTokens}
                        aria-label={tx('Limite de longueur des réponses, en tokens', 'Response length limit, in tokens')}
                        onChange={(e) => onUpdateSetting('assistant', { ...settings.assistant, maxTokens: Number(e.target.value) })}
                        className="w-full accent-[var(--accent)]"
                      />
                    ) : null}
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                      {tx(
                        'La réflexion des modèles qui raisonnent compte dans cette limite. Une limite sert surtout à contenir le coût des modèles payants ; sans limite, chaque modèle s’arrête à son propre maximum.',
                        'Reasoning models’ thinking counts toward this limit. A limit is mainly useful to contain the cost of paid models; without one, each model stops at its own maximum.'
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* CAPABILITIES / PRIVACY / NOTIFICATIONS / WELLNESS / APPEARANCE */}
            {activeTab === 'capabilities' && (
              <div className="space-y-3">
                <RagSettings settings={settings} onUpdateSetting={onUpdateSetting} />
                {[
                  [
                    'artifactsEnabled',
                    tx('Panneau d’Artéfacts interactifs (React, HTML, SVG, Mermaid)', 'Interactive artifacts panel (React, HTML, SVG, Mermaid)'),
                  ],
                  ['codeExecutionEnabled', tx('Mode Code & édition locale avec validation diff', 'Code mode & local editing with diff review')],
                  ['mcpEnabled', tx('Client natif Model Context Protocol (MCP)', 'Built-in Model Context Protocol (MCP) client')],
                  ['ragEnabled', tx('Base vectorielle RAG locale embarquée', 'Built-in local RAG vector store')],
                  ['memoryEnabled', tx('Mémoire et objectifs, connus du modèle', 'Memory and goals, known to the model')],
                  ['voiceEnabled', tx('Contrôles vocaux & dictée', 'Voice controls & dictation')],
                  ['webSearchEnabled', tx('Connecteur de recherche Web', 'Web search connector')],
                ].map(([k, label]) => (
                  <label key={k} className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer">
                    <span className="text-sm text-[var(--text-primary)]">{label}</span>
                    <input
                      type="checkbox"
                      checked={(settings.capabilities as any)[k] !== false}
                      onChange={(e) =>
                        onUpdateSetting('capabilities', { ...settings.capabilities, [k]: e.target.checked })
                      }
                      className="accent-[var(--accent)] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            )}

            {activeTab === 'proactivity' && <ProactivitySettings settings={settings} models={models} onChange={(next) => onUpdateSetting('proactivity', next)} />}
            {activeTab === 'appearance' && <AppearancePanel settings={settings} onUpdateSetting={onUpdateSetting} />}
            {activeTab === 'customize' && <CustomizationPanel />}

            {activeTab === 'notifications' && (
              <div className="space-y-3">
                {[
                  ['taskCompletion', tx('Notifier à la fin d’une tâche planifiée', 'Notify when a scheduled task finishes')],
                  ['desktopAlerts', tx('Alertes système natives', 'Native system alerts')],
                  ['soundEnabled', tx('Effets sonores discrets', 'Subtle sound effects')],
                ].map(([k, label]) => (
                  <label key={k} className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer">
                    <span className="text-sm text-[var(--text-primary)]">{label}</span>
                    <input
                      type="checkbox"
                      checked={(settings.notifications as any)[k]}
                      onChange={(e) =>
                        onUpdateSetting('notifications', { ...settings.notifications, [k]: e.target.checked })
                      }
                      className="accent-[var(--accent)] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            )}

            {activeTab === 'permissions' && (
              <ToolPermissionsPanel permissions={settings.toolPermissions} onChange={(next) => onUpdateSetting('toolPermissions', next)} />
            )}

            {activeTab === 'privacy' && (
              <div className="space-y-3">
                {[
                  [
                    'localOnlyMode',
                    tx('Mode local uniquement', 'Local-only mode'),
                    tx(
                      'Bloque les modèles en ligne, la recherche web, les requêtes vers Internet et les serveurs MCP distants. Un serveur MCP lancé sur cet ordinateur ou une commande que vous approuvez peut encore utiliser le réseau.',
                      'Blocks online models, web search, requests to the Internet and remote MCP servers. An MCP server started on this computer, or a command you approve, can still use the network.'
                    ),
                  ],
                  [
                    'storeHistoryLocally',
                    tx('Conserver l’historique', 'Keep history'),
                    tx(
                      'Décoché : vos nouvelles conversations sont temporaires. Celles qui existent restent, et les tâches planifiées gardent leurs résultats.',
                      'Unchecked: your new chats are temporary. Existing ones stay, and scheduled tasks keep their results.'
                    ),
                  ],
                ].map(([k, label, help]) => (
                  <label key={k} className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer">
                    <span className="pr-4">
                      <span className="block text-sm text-[var(--text-primary)]">{label}</span>
                      <span className="block text-xs text-[var(--text-secondary)] mt-1">{help}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={(settings.privacy as any)[k]}
                      onChange={(e) =>
                        onUpdateSetting('privacy', { ...settings.privacy, [k]: e.target.checked })
                      }
                      className="accent-[var(--accent)] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            )}

            {activeTab === 'wellness' && (
              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-sm text-[var(--text-primary)]">{tx('Rappel bienveillant tard le soir', 'Gentle late-night reminder')}</span>
                  <input
                    type="checkbox"
                    checked={settings.wellness.lateNightReminder}
                    onChange={(e) =>
                      onUpdateSetting('wellness', { ...settings.wellness, lateNightReminder: e.target.checked })
                    }
                    className="accent-[var(--accent)] w-4 h-4"
                  />
                </label>
              </div>
            )}

            {activeTab === 'plugins' && (
              <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <h3 className="text-sm font-medium text-[var(--text-primary)]">
                  {tx('Gestionnaire MCP, Connecteurs & Skills', 'MCP, connectors & skills manager')}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {tx(
                    'Configurez vos serveurs MCP (stdio/SSE/HTTP), connecteurs natifs et Skills modulaires depuis le hub dédié.',
                    'Set up your MCP servers (stdio/SSE/HTTP), built-in connectors and modular skills from the dedicated hub.'
                  )}
                </p>
                <button
                  onClick={() => {
                    onClose();
                    onOpenPluginsView();
                  }}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] text-xs text-[var(--accent-fg)] font-medium"
                >
                  {tx('Ouvrir le hub Plug-ins', 'Open the plug-ins hub')}
                </button>
              </div>
            )}

            {activeTab === 'code' && (
              <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <label className="block text-xs text-[var(--text-secondary)]">
                  {tx('Dossier de travail Code par défaut', 'Default Code workspace folder')}
                </label>
                <input
                  value={settings.codeWorkspace.activeFolder}
                  onChange={(e) => onUpdateSetting('codeWorkspace', { ...settings.codeWorkspace, activeFolder: e.target.value })}
                  placeholder={tx('C:\\Users\\...\\mon-projet', 'C:\\Users\\...\\my-project')}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)]"
                />
              </div>
            )}

            {activeTab === 'desktop' && (
              <div className="space-y-4">
                <DesktopSettingsPanel />
                <p className="text-[11px] text-[var(--text-muted)]">
                  {tx('Données : SQLite sur cet ordinateur uniquement · serveur local', 'Data: SQLite on this computer only · local server')} 127.0.0.1:
                  {remoteInfo.port}
                </p>
                <ImportPanel />
                <BackupsPanel />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
