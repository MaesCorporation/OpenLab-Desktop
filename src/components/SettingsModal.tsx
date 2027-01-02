import { useT, useTx, type MessageKey } from '../i18n';
import React, { useEffect, useState } from 'react';
import {
  Accessibility,
  Box,
  CircleHelp,
  MessageCircle,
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
  Wand2,
  Download,
  ShieldCheck,
  KeyRound,
  Globe,
} from 'lucide-react';
import type { Agent as AgentInfo, AIModel, AppSettings, DeviceInfo, ProviderConfig, RemoteInfo } from '../types';
import { api } from '../services/api';
import { RemoteControlPanel } from './RemoteControlPanel';
import { BackupsPanel } from './BackupsPanel';
import { ImportEntry } from './ImportChats';
import { ApiPanel } from './ApiPanel';
import { BrowserPanel } from './BrowserPanel';
import { SandboxPanel } from './SandboxPanel';
import { ProactivitySettings } from './proactive/ProactivitySettings';
import { AccountSecurityPanel } from './AccountSecurityPanel';
import { UsageSettingsPanel } from './UsageSettingsPanel';
import { RagSettings } from './RagSettings';
import { LocalModelsPanel } from './LocalModelsPanel';
import { DesktopSettingsPanel } from './DesktopSettingsPanel';
import { ToolPermissionsPanel } from './ToolPermissionsPanel';
import { AppearancePanel } from './AppearancePanel';
import { CustomizationPanel } from './CustomizationPanel';
import { AccessibilityPanel } from './AccessibilityPanel';
import { HelpPanel } from './HelpPanel';
import { ChannelsPanel } from './agents/ChannelsPanel';
import { Sure, SwitchRow, useDialog } from './dialog';
import { btn, field } from './ui';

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
  usage?: unknown;
  remoteInfo: RemoteInfo;
  onUpdateRemoteInfo: (r: RemoteInfo) => void;
  onLocked: () => void;
  onOpenPluginsView: () => void;
  onUseModel: (fullId: string) => void;
  agents: AgentInfo[];
}

/** `words`: what people type when they look for it. */
const TABS: { id: string; label: string; icon: React.ReactNode; group: 'you' | 'models' | 'agents' | 'computer'; words?: string }[] = [
  { id: 'account', label: 'settings.tab.account', icon: <User className="w-4 h-4" />, group: 'you', words: 'nom name password mot de passe verrouillage lock' },
  { id: 'appearance', label: 'settings.tab.appearance', icon: <Palette className="w-4 h-4" />, group: 'you', words: 'thème theme couleur color langue language densité density' },
  { id: 'accessibility', label: 'tx:accessibility', icon: <Accessibility className="w-4 h-4" />, group: 'you', words: 'contraste contrast animation motion texte text zoom' },
  { id: 'notifications', label: 'settings.tab.notifications', icon: <Bell className="w-4 h-4" />, group: 'you', words: 'alerte alert son sound silence quiet' },
  { id: 'wellness', label: 'settings.tab.wellness', icon: <Heart className="w-4 h-4" />, group: 'you' },
  { id: 'billing', label: 'settings.tab.billing', icon: <CreditCard className="w-4 h-4" />, group: 'models', words: 'clé api key openrouter openai gemini ollama fournisseur provider' },
  { id: 'models', label: 'tx:models', icon: <Download className="w-4 h-4" />, group: 'models', words: 'télécharger download gguf' },
  { id: 'assistant', label: 'settings.tab.assistant', icon: <Bot className="w-4 h-4" />, group: 'models', words: 'instructions température temperature longueur length' },
  { id: 'usage', label: 'settings.tab.usage', icon: <BarChart3 className="w-4 h-4" />, group: 'models', words: 'budget coût cost tokens prix price' },
  { id: 'proactivity', label: 'tx:proactivity', icon: <Agent className="w-4 h-4" />, group: 'agents', words: 'pause silence quiet budget heartbeat vérification' },
  { id: 'permissions', label: 'settings.tab.permissions', icon: <ShieldCheck className="w-4 h-4" />, group: 'agents', words: 'autorisation outil tool' },
  { id: 'channels', label: 'tx:channels', icon: <MessageCircle className="w-4 h-4" />, group: 'agents', words: 'telegram discord slack whatsapp messagerie' },
  { id: 'capabilities', label: 'settings.tab.capabilities', icon: <Cpu className="w-4 h-4" />, group: 'agents', words: 'mémoire memory voix voice web rag' },
  { id: 'plugins', label: 'settings.tab.plugins', icon: <Plug className="w-4 h-4" />, group: 'agents', words: 'mcp skill connecteur connector' },
  {
    id: 'browser',
    label: 'tx:browser',
    icon: <Globe className="w-4 h-4" />,
    group: 'agents',
    words: 'navigateur browser chromium web site page onglet tab profil cookies journal',
  },
  {
    id: 'sandbox',
    label: 'tx:sandbox',
    icon: <Box className="w-4 h-4" />,
    group: 'agents',
    words: 'bac à sable sandbox boîte box programme program script python isolation réseau network limite limit',
  },
  { id: 'code', label: 'settings.tab.code', icon: <Code2 className="w-4 h-4" />, group: 'agents', words: 'dossier folder terminal' },
  { id: 'privacy', label: 'settings.tab.privacy', icon: <Shield className="w-4 h-4" />, group: 'computer', words: 'local historique history' },
  { id: 'remote', label: 'tx:remote', icon: <Smartphone className="w-4 h-4" />, group: 'computer', words: 'téléphone phone tailscale qr appareil device' },
  { id: 'api', label: 'tx:api', icon: <KeyRound className="w-4 h-4" />, group: 'computer', words: 'api mcp jeton token claude code script programme' },
  { id: 'desktop', label: 'tx:desktop', icon: <Monitor className="w-4 h-4" />, group: 'computer', words: 'sauvegarde backup importer import mise à jour update démarrage startup' },
  { id: 'customize', label: 'settings.tab.customize', icon: <Wand2 className="w-4 h-4" />, group: 'computer', words: 'css raccourci shortcut slot' },
  { id: 'help', label: 'tx:help', icon: <CircleHelp className="w-4 h-4" />, group: 'computer', words: 'guide dépannage troubleshooting documentation' },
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
  remoteInfo,
  onUpdateRemoteInfo,
  onLocked,
  onOpenPluginsView,
  onUseModel,
  agents,
}) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);
  const [search, setSearch] = useState('');
  const tr = useT();
  const tx = useTx();
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});

  const dialog = useDialog(open, onClose);

  if (!open) return null;

  const NAMES: Record<string, string> = {
    'tx:models': tx('Modèles locaux', 'Local models'),
    'tx:accessibility': tx('Accessibilité', 'Accessibility'),
    'tx:proactivity': tx('Agent proactif', 'Proactive agent'),
    'tx:channels': tx('Messageries', 'Messaging'),
    'tx:remote': tx('Contrôle à distance', 'Remote control'),
    'tx:api': tx('API et MCP', 'API and MCP'),
    'tx:browser': tx('Navigateur', 'Browser'),
    'tx:sandbox': tx('Bac à sable', 'Sandbox'),
    'tx:desktop': tx('Application de bureau', 'Desktop app'),
    'tx:help': tx('Aide', 'Help'),
  };
  const label = (l: string) => NAMES[l] || (l.startsWith('settings.tab.') ? tr(l as MessageKey) : l);
  const q = search.trim().toLowerCase();
  const found = TABS.filter((t) => !q || `${label(t.label)} ${t.words || ''}`.toLowerCase().includes(q));
  const groups = (
    [
      ['you', tx('Vous', 'You')],
      ['models', tx('Modèles et budget', 'Models and budget')],
      ['agents', tx('Agents et outils', 'Agents and tools')],
      ['computer', tx('Cet ordinateur', 'This computer')],
    ] as const
  )
    .map(([id, name]) => ({ id, name, tabs: found.filter((t) => t.group === id) }))
    .filter((g) => g.tabs.length);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={tx('Paramètres', 'Settings')}
        className="w-full max-w-5xl h-[94vh] sm:h-[84vh] bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-[var(--radius-dialog)] shadow-lg flex overflow-hidden"
      >
        <aside className="hidden md:flex w-60 shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex-col p-3">
          <div className="relative mb-2">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && found[0] && setActiveTab(found[0].id)}
              placeholder={tx('Rechercher…', 'Search…')}
              aria-label={tx('Rechercher un réglage', 'Search settings')}
              className={`${field} !pl-8 !py-1.5 !text-[13px]`}
            />
          </div>
          <div className="flex-1 overflow-y-auto">
            {groups.map((g) => (
              <div key={g.id} role="group" aria-label={g.name}>
                <p className="px-2.5 pt-3 pb-1 text-[11px] font-medium text-[var(--text-secondary)]" aria-hidden="true">
                  {g.name}
                </p>
                {g.tabs.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    aria-current={activeTab === t.id ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-control)] text-[13px] text-left ${
                      activeTab === t.id ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                    }`}
                  >
                    <span aria-hidden="true">{t.icon}</span>
                    <span>{label(t.label)}</span>
                  </button>
                ))}
              </div>
            ))}
            {groups.length === 0 && <p className="px-2.5 py-3 text-[13px] text-[var(--text-secondary)]">{tx('Aucun réglage ne correspond.', 'No setting matches.')}</p>}
          </div>
        </aside>

        {/* Right Content Column */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="shrink-0 min-h-14 px-4 sm:px-6 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <select value={activeTab} onChange={(e) => setActiveTab(e.target.value)} aria-label={tx('Section des paramètres', 'Settings section')} className={`${field} md:hidden flex-1`}>
              {TABS.map((t) => (
                <option key={t.id} value={t.id}>
                  {label(t.label)}
                </option>
              ))}
            </select>
            <h2 className="hidden md:block text-base font-semibold text-[var(--text-primary)]">
              {label(TABS.find((t) => t.id === activeTab)?.label || '')}
            </h2>
            <button onClick={onClose} aria-label={tx('Fermer les paramètres', 'Close the settings')} className={btn.icon}>
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
            {/* ACCOUNT TAB */}
            {activeTab === 'account' && (
              <div className="space-y-6">
                <div className="flex items-center gap-4 p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)]">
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
                    <label className="block text-xs text-[var(--text-secondary)] space-y-1">
                      {tx('Nom complet', 'Full name')}
                      <input
                        value={settings.profile.fullName}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, fullName: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      />
                    </label>
                    <label className="block text-xs text-[var(--text-secondary)] space-y-1">
                      {tx('Surnom (salutations)', 'Nickname (greetings)')}
                      <input
                        value={settings.profile.nickname}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, nickname: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      />
                    </label>
                    <label className="block text-xs text-[var(--text-secondary)] space-y-1">
                      {tx('Catégorie professionnelle', 'Occupation')}
                      <input
                        value={settings.profile.role}
                        onChange={(e) =>
                          onUpdateSetting('profile', { ...settings.profile, role: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      />
                    </label>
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

            {activeTab === 'api' && <ApiPanel />}
            {activeTab === 'browser' && <BrowserPanel />}
            {activeTab === 'sandbox' && <SandboxPanel />}
            {activeTab === 'remote' && (
              <RemoteControlPanel
                remoteInfo={remoteInfo}
                onRemoteInfo={onUpdateRemoteInfo}
                devices={devices}
                onDevices={onUpdateDevices}
                role={settings.proactivity?.deviceApprovals}
                onRole={(deviceApprovals) => onUpdateSetting('proactivity', { ...settings.proactivity!, deviceApprovals })}
              />
            )}

            {activeTab === 'accessibility' && <AccessibilityPanel settings={settings} onUpdateSetting={onUpdateSetting} />}
            {activeTab === 'channels' && <ChannelsPanel agents={agents.filter((a) => a.status !== 'archived')} />}
            {activeTab === 'help' && <HelpPanel onOpen={setActiveTab} />}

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
                  <div key={p.id} className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-2.5">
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
                          const field = e.target;
                          if (field.value.trim() === p.base_url) return;
                          const res = await api.saveProvider({ ...p, api_key: undefined, base_url: field.value }).catch((err) => {
                            field.value = p.base_url;
                            throw err;
                          });
                          onUpdateProviders(res.providers);
                        }}
                        placeholder={tx('URL de base', 'Base URL')}
                        aria-label={`${tx('URL de base', 'Base URL')} ${p.name}`}
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)]"
                      />
                      <div className="flex flex-wrap items-center gap-2">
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
                          <Sure
                            label={tx('Supprimer', 'Remove')}
                            ariaLabel={`${tx('Supprimer la clé API', 'Remove the API key')} ${p.name}`}
                            confirm={tx('Supprimer la clé', 'Remove the key')}
                            consequence={tx(`La clé est effacée de cet ordinateur. Les modèles de ${p.name} ne répondront plus tant que vous n’en mettrez pas une autre.`, `The key is erased from this computer. The models of ${p.name} will not answer until you enter another one.`)}
                            onConfirm={async () => onUpdateProviders((await api.saveProvider({ ...p, api_key: '' })).providers)}
                          />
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
                  <label htmlFor="global-instructions" className="block text-xs text-[var(--text-secondary)] mb-1.5">
                    {tx('Instructions personnalisées globales', 'Global custom instructions')}
                  </label>
                  <textarea
                    id="global-instructions"
                    rows={5}
                    value={settings.assistant.globalInstructions}
                    onChange={(e) =>
                      onUpdateSetting('assistant', { ...settings.assistant, globalInstructions: e.target.value })
                    }
                    className="w-full p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)]">
                    <div className="flex justify-between text-xs mb-2">
                      <span className="text-[var(--text-secondary)]">{tx('Température', 'Temperature')}</span>
                      <span className="text-[var(--accent)] font-mono-code">{settings.assistant.temperature}</span>
                    </div>
                    <input
                      type="range"
                      aria-label={tx('Température', 'Temperature')}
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
                  <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)]" data-testid="max-tokens">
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
                  <SwitchRow key={k} label={label} checked={(settings.capabilities as any)[k] !== false} onChange={(on) => onUpdateSetting('capabilities', { ...settings.capabilities, [k]: on })} />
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
                  <SwitchRow key={k} label={label} checked={Boolean((settings.notifications as any)[k])} onChange={(on) => onUpdateSetting('notifications', { ...settings.notifications, [k]: on })} />
                ))}
                <p className="pt-3 text-[13px] text-[var(--text-secondary)]">
                  {tx('Heures de silence et nombre de notifications :', 'Quiet hours and number of notifications:')}{' '}
                  <button onClick={() => setActiveTab('proactivity')} className="underline text-[var(--text-primary)]">
                    {label('tx:proactivity')}
                  </button>
                </p>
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
                  <SwitchRow key={k} label={label} help={help} checked={Boolean((settings.privacy as any)[k])} onChange={(on) => onUpdateSetting('privacy', { ...settings.privacy, [k]: on })} />
                ))}
              </div>
            )}

            {activeTab === 'wellness' && (
              <SwitchRow
                label={tx('Rappel bienveillant tard le soir', 'Gentle late-night reminder')}
                checked={settings.wellness.lateNightReminder}
                onChange={(on) => onUpdateSetting('wellness', { ...settings.wellness, lateNightReminder: on })}
              />
            )}

            {activeTab === 'plugins' && (
              <div className="p-5 rounded-[var(--radius-panel)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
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
                  className={btn.primary}
                >
                  {tx('Ouvrir le hub Plug-ins', 'Open the plug-ins hub')}
                </button>
              </div>
            )}

            {activeTab === 'code' && (
              <div className="p-5 rounded-[var(--radius-panel)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <label htmlFor="code-folder" className="block text-xs text-[var(--text-secondary)]">
                  {tx('Dossier de travail Code par défaut', 'Default Code workspace folder')}
                </label>
                <input
                  id="code-folder"
                  value={settings.codeWorkspace.activeFolder}
                  onChange={(e) => onUpdateSetting('codeWorkspace', { ...settings.codeWorkspace, activeFolder: e.target.value })}
                  placeholder={tx('C:\\Users\\...\\mon-projet', 'C:\\Users\\...\\my-project')}
                  className="w-full px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)]"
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
                <ImportEntry />
                <BackupsPanel />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
