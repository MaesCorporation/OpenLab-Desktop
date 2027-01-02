import { keepOriginals } from './lib/attachments';
import { Bot, Brain, Clock, FolderKanban, Inbox, Layers, MessageCircleDashed, MessageSquare, PanelLeft, Pause, Play, Plug, Plus, Settings, Upload } from 'lucide-react';
import { isAutoRead, speak, stopSpeaking } from './lib/speech';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { applyAppearance } from './theme/theme';
import { getLang, setLang, tx, useTx } from './i18n';
import { levelOf } from './lib/reasoning';
import { missingModel } from './lib/models';
import { CustomizationStyles, registerContribution, reloadCustomization, useCustomization } from './extensions/registry';
import { api, AuthError, clearDeviceToken, getCredentials, hasCredentials, onLocked, type AccountStatus } from './services/api';
import type {
  FileAbout,
  Agent,
  AIModel,
  AppMode,
  AppSettings,
  Artifact,
  Attachment,
  Connector,
  Conversation,
  MCPServer,
  Message,
  NavView,
  Project,
  ProviderConfig,
  RemoteInfo,
  ScheduledTask,
  DeviceInfo,
  Skill,
  ToolApproval,
  ToolCallRecord,
  TraceStep,
} from './types';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { WelcomeView } from './components/WelcomeView';
import { ChatView } from './components/ChatView';
import type { MediaProgress } from './components/MediaSteps';
import { ArtifactPanel } from './components/ArtifactPanel';
import { CodePanel } from './components/CodePanel';
import { FolderCard, openFolder } from './components/FolderAccess';
import { ProjectsView } from './components/projects/ProjectsView';
import { interrupt, voiceDelta, voiceDone, voiceFailed, voiceOn, wireVoice } from './lib/voiceChat';
import { addFromCatalog } from './components/agents/CatalogView';
import { catalog } from './components/agents/catalog';
import { ImportChats } from './components/ImportChats';
import { ProjectIcon } from './components/projects/shared';
import { ArtifactsView } from './components/ArtifactsView';
import { TasksView } from './components/TasksView';
import { ActivityView } from './components/proactive/ActivityView';
import { MemoryView } from './components/memory/MemoryView';
import { AgentsView } from './components/AgentsView';
import { AgentChatHeader, AgentSidePanel } from './components/agents/AgentChat';
import { AgentAvatar } from './components/agents/shared';
import { WatchPanel } from './components/proactive/WatchPanel';
import { Screen, Tabs } from './components/ui';
import { DesignView } from './components/DesignView';
import { PluginsView } from './components/PluginsView';
import { SearchModal, type Command } from './components/SearchModal';
import { SettingsModal } from './components/SettingsModal';
import { PairingScreen } from './components/PairingScreen';
import { RegimeNotice } from './components/RegimeNotice';
import { ToolApprovals } from './components/ToolApprovals';
import { Notices, type Notice } from './components/Notices';
import { AccountSetupScreen, LockScreen } from './components/AccountGate';
import { ConfirmIdentity } from './components/ConfirmIdentity';
import { WhatsNew } from './components/WhatsNew';
import { OnboardingWizard } from './components/OnboardingWizard';
import { TerminalPanel } from './components/TerminalPanel';
import { PluginHost, handlePluginCall, reloadPlugins } from './plugins/host';
import { playSound } from './sounds';
import { comboFromEvent, getShortcuts, setShortcutOverrides, setShortcutSaver } from './shortcuts';
import { UsageWidget } from './components/UsageWidget';
import { loadSubscriptions } from './components/Subscriptions';
import { appStore, DEFAULT_USAGE_DISPLAY, type LongWork, NO_LIMITS, NO_LONG_WORK, useAppStore, usageDisplayOf } from './store/appStore';

const EMPTY_REMOTE: RemoteInfo = { enabled: false, ips: [], port: 0, listening: [], tunnelUrl: '', keyStorage: 'os' };

export function App() {
  const [sidebarOpen, setSidebarOpenState] = useState(() => localStorage.getItem('openlab_sidebar') !== 'rail' && window.innerWidth >= 760);
  const setSidebarOpen = useCallback((next: boolean | ((v: boolean) => boolean)) => setSidebarOpenState(next), []);
  useEffect(() => localStorage.setItem('openlab_sidebar', sidebarOpen ? 'open' : 'rail'), [sidebarOpen]);
  const [activeView, setActiveView] = useState<NavView>('chat');
  /** What was open in the other half, found again when coming back. */
  const lastOpen = useRef<Record<AppMode, string | null>>({ chat: null, code: null });
  /**
   * Chat and Code are two places, as two tabs: each has its own conversations and its own home. The switch always leads to
   * the one asked for, from any screen; a conversation of the other never stays on the screen.
   */
  const changeMode = (m: AppMode) => {
    setActiveView('chat');
    if (m === mode) return;
    lastOpen.current[mode] = activeConvId;
    const back = lastOpen.current[m];
    setMode(m);
    // On a home, what is being typed goes along. A temporary chat is kept nowhere: it is not thrown away by a click.
    if ((!activeConvId && !messages.length && !back) || (temporaryRef.current && messages.length)) {
      if (!activeConvId && !messages.length) appStore.set({ kind: '', folder: appStore.get().folder || usualFolder(m) });
      return;
    }
    void openConversation(back && conversations.some((c) => c.id === back) ? back : null, true, m);
  };
  const [mode, setMode] = useState<AppMode>('chat');

  const [settings, setSettings] = useState<AppSettings | null>(null);
  useEffect(() => {
    if (settings?.appearance) {
      applyAppearance(settings.appearance);
      // First start: the language of the system, or the one chosen on the first screen, is kept from now on.
      if (settings.appearance.language) setLang(settings.appearance.language);
      else handleUpdateSettingRef.current('appearance', { ...settings.appearance, language: getLang() });
    }
  }, [settings?.appearance]);
  useEffect(() => {
    setShortcutOverrides(settings?.shortcuts);
  }, [settings?.shortcuts]);
  // Read from event handlers that outlive a render (WebSocket, streams).
  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;
  const notify = (text: string, sound?: 'done' | 'attention' | 'error', onlyInBackground = false) => {
    const n = settingsRef.current?.notifications;
    const background = document.hidden || !document.hasFocus();
    if (sound && n?.soundEnabled && (!onlyInBackground || background)) playSound(sound);
    if (!text || n?.desktopAlerts === false || (onlyInBackground && !background)) return;
    try {
      if ('Notification' in window && Notification.permission !== 'denied') new Notification('OpenLab', { body: text });
    } catch {
      // notifications unavailable
    }
  };
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [models, setModels] = useState<AIModel[]>([]);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [projects, setProjects] = useState<Project[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [activeArtifact, setActiveArtifact] = useState<Artifact | null>(null);
  // Another conversation opened: an artifact of the previous one does not stay beside it, as if it were its own.
  useEffect(() => {
    if (activeConvId) setActiveArtifact((a) => (a && a.conversation_id && a.conversation_id !== activeConvId ? null : a));
  }, [activeConvId]);
  const [artifactFullscreen, setArtifactFullscreen] = useState(false);
  const [mcpServers, setMcpServers] = useState<MCPServer[]>([]);
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [pluginsTab, setPluginsTab] = useState<{ tab: 'mcp' | 'connectors' | 'skills'; n: number }>({ tab: 'mcp', n: 0 });
  const [searchesVersion, setSearchesVersion] = useState(0);
  useEffect(() => appStore.set({ connectors, skills }), [connectors, skills]);
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [remoteInfo, setRemoteInfo] = useState<RemoteInfo>(EMPTY_REMOTE);
  const [approvals, setApprovals] = useState<ToolApproval[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  // Changes each time a run moves: the views that show runs read them again.
  const [runsVersion, setRunsVersion] = useState(0);
  const [inboxVersion, setInboxVersion] = useState(0);
  const [memoryVersion, setMemoryVersion] = useState(0);
  const [sourcesVersion, setSourcesVersion] = useState(0);
  const [attention, setAttention] = useState(0);
  const [proposed, setProposed] = useState(0);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsVersion, setAgentsVersion] = useState(0);
  /** The builder, in the agents screen: {} for a new agent. */
  const [building, setBuilding] = useState<{ agentId?: string; draftId?: string } | null>(null);
  const newAgent = () => (setBuilding({}), setActiveView('agents'));
  const [agentPanel, setAgentPanel] = useState(false);
  const [agentsAt, setAgentsAt] = useState<{ id: string } | null>(null);
  const [memoryFile, setMemoryFile] = useState('');
  const [tasksTab, setTasksTab] = useState<'tasks' | 'watch'>('tasks');
  const [running, setRunning] = useState(0);
  // Browsers/phones without a device token must pair first. The desktop window always has its secret.
  const [needsPairing, setNeedsPairing] = useState(() => !hasCredentials());
  const [pairingNotice, setPairingNotice] = useState('');
  const [authVersion, setAuthVersion] = useState(0);
  // Local account gate: 'checking' → 'setup' (first launch) | 'locked' | 'open'.
  const [gate, setGate] = useState<'checking' | 'setup' | 'locked' | 'open'>('checking');
  const [accountStatus, setAccountStatus] = useState<AccountStatus | null>(null);

  useEffect(() => onLocked(() => setGate('locked')), []);

  useEffect(() => {
    if (needsPairing) return;
    let cancelled = false;
    api
      .authStatus()
      .then((s) => {
        if (cancelled) return;
        setAccountStatus(s);
        if (!s.setupDecided && getCredentials().kind === 'app') setGate('setup');
        else if (s.enabled && !s.unlocked) setGate('locked');
        else setGate('open');
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof AuthError) setNeedsPairing(true);
        else setGate('open');
      });
    return () => {
      cancelled = true;
    };
  }, [needsPairing, authVersion]);


  const [selectedModel, setSelectedModel] = useState('ollama:llama3.2');
  useTx(); // re-render the whole tree when the language changes
  /** How much the model thinks, among the levels it really has; '' lets it decide. */
  const [reasoningEffort, setReasoningEffort] = useState('');
  const keptEffort = (model: string) => settingsRef.current?.assistant?.reasoningByModel?.[model] || '';
  /** What is chosen here is kept with this conversation, at once: another one, opened meanwhile, keeps its own. */
  const keepInConversation = (patch: Partial<Conversation>) => {
    const conv = activeConvId && conversations.find((c) => c.id === activeConvId);
    if (!conv || conv.agent_id) return;
    setConversations((list) => list.map((c) => (c.id === conv.id ? { ...c, ...patch } : c)));
    api.updateConversation(conv.id, patch).catch((e) => setNotices((n) => [...n, { id: `keep-${Date.now()}`, level: 'error', message: e.message }]));
  };
  /** Another model comes back with the level it was last given. */
  const chooseModel = (id: string) => {
    setSelectedModel(id);
    setReasoningEffort(keptEffort(id));
    keepInConversation({ model: id, reasoning_effort: keptEffort(id) || 'auto' });
  };
  const chooseExecutionMode = (m: Conversation['execution_mode']) => {
    setExecutionMode(m);
    keepInConversation({ execution_mode: m });
  };
  const chooseEffort = (level: string) => {
    setReasoningEffort(level);
    keepInConversation({ reasoning_effort: level || 'auto' });
    const assistant = settingsRef.current?.assistant;
    if (assistant) handleUpdateSetting('assistant', { ...assistant, reasoningByModel: { ...assistant.reasoningByModel, [selectedModel]: level } });
  };
  const [executionMode, setExecutionMode] = useState<'Auto' | 'Demander' | 'Plan'>('Auto');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  /** The project on the screen of the projects, or null for their list. */
  /** Where the chat on the screen comes from, when it was imported. */
  const [importedFrom, setImportedFrom] = useState<{ source: string; at: string } | null>(null);
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [projectsVersion, setProjectsVersion] = useState(0);
  const [longWork, setLongWork] = useState<Record<string, LongWork[]>>({});

  // One live answer per conversation: a slow model in one conversation never blocks
  // another. `view` identifies the chat screen a stream was started from, so a stream
  // started from "new chat" stays attached to it until the server names the conversation.
  type LiveStream = {
    view: number;
    convId: string | null;
    text: string;
    thinking: string;
    tools: ToolCallRecord[];
    steps: TraceStep[];
    skills: string[];
    media?: MediaProgress;
    controller: AbortController;
  };
  const [streams, setStreams] = useState<Record<string, LiveStream>>({});
  // Temporary chat: its messages exist only in this window.
  const [temporary, setTemporaryState] = useState(false);
  const temporaryRef = useRef(false);
  const setTemporary = (on: boolean) => {
    temporaryRef.current = on;
    setTemporaryState(on);
  };
  /** "Keep history" off (Settings › Privacy): every new chat is temporary. */
  const keepsHistory = () => settingsRef.current?.privacy?.storeHistoryLocally !== false;
  const viewRef = useRef(0);
  const [view, setView] = useState(0);
  const activeConvIdRef = useRef<string | null>(null);
  // Conversations being answered: what arrives from elsewhere must not replace what is on the screen.
  const streamsRef = useRef(new Set<string | null>());
  streamsRef.current = new Set(Object.values(streams).map((s) => s.convId));
  activeConvIdRef.current = activeConvId;
  const isViewing = (s: { view: number; convId: string | null }) =>
    s.view === viewRef.current || (s.convId !== null && s.convId === activeConvIdRef.current);
  const activeStream = Object.values(streams).find((s) => s.view === view || (s.convId !== null && s.convId === activeConvId));
  const isStreaming = Boolean(activeStream);
  const streamingText = activeStream?.text || '';
  const streamingThinking = activeStream?.thinking || '';
  const streamingTools = activeStream?.tools || [];
  const streamingSteps = activeStream?.steps || [];
  const matchedSkills = activeStream?.skills || [];

  /** Beside a session of code: its panel, and the terminal of the user. */
  const [panel, setPanel] = useState(true);
  const [terminal, setTerminal] = useState(false);
  const inFolder = useAppStore((s) => Boolean(s.folder));
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsModal, setSettingsModal] = useState<{ open: boolean; tab: string }>({ open: false, tab: 'account' });
  const [wsConnected, setWsConnected] = useState(false);

  // Simple navigation history
  const [history, setHistory] = useState<Array<string | null>>([null]);
  const [historyIdx, setHistoryIdx] = useState(0);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await api.bootstrap();
      setSettings(data.settings);
      setProviders(data.providers || []);
      setConversations(data.conversations || []);
      setProjects(data.projects || []);
      setArtifacts(data.artifacts || []);
      setMcpServers(data.mcpServers || []);
      setConnectors(data.connectors || []);
      setSkills(data.skills || []);
      setTasks(data.tasks || []);
      setDevices(data.devices || []);
      appStore.set({ usage: data.usage, usageDisplay: usageDisplayOf(data.settings?.usageDisplay, data.settings?.appearance?.language || 'fr'), traces: data.settings?.appearance?.traces || 'summary' });
      setRemoteInfo(data.remoteInfo || EMPTY_REMOTE);
      setApprovals(data.pendingApprovals || []);
      setAttention(data.inboxAttention || 0);
      setProposed(data.memoryProposed || 0);
      setAgents(data.agents || []);
      setNotices(data.notices || []);
      if (data.settings?.assistant?.defaultModel) {
        setSelectedModel(data.settings.assistant.defaultModel);
      }
      setReasoningEffort(data.settings?.assistant?.reasoningByModel?.[data.settings.assistant.defaultModel] || levelOf(data.settings?.assistant?.reasoningEffort));
    } catch (e) {
      if (e instanceof AuthError) {
        if (getCredentials().kind === 'device') {
          clearDeviceToken();
          setPairingNotice(
            tx(
              'Cet appareil n’est plus autorisé (révoqué, ou contrôle à distance désactivé). Appairez-le à nouveau.',
              'This device is no longer allowed (revoked, or remote control turned off). Pair it again.'
            )
          );
        }
        setNeedsPairing(true);
        return;
      }
      console.error('Bootstrap failed:', e);
    }
  }, []);

  const loadModels = useCallback(async () => {
    void loadSubscriptions();
    appStore.set({ modelsLoading: true });
    try {
      const res = await api.getModels();
      setModels(res.models || []);
      appStore.set({ models: res.models || [], providerStatus: res.providers || [], ...(res.defaults ? { modelDefaults: res.defaults } : {}) });
      // A model that is not there now stays chosen: its server may only be stopped, and another one,
      // online, is never taken in its place. Without any choice: the first one of this computer.
      setSelectedModel((prev) => prev || res.models?.find((m: AIModel) => m.isLocal)?.fullId || '');
    } catch {
      // ignore
    } finally {
      appStore.set({ modelsLoading: false });
    }
  }, []);

  useEffect(() => {
    if (needsPairing || gate !== 'open') return;
    loadBootstrap();
    loadModels();
  }, [loadBootstrap, loadModels, needsPairing, authVersion, gate]);

  // "Refresh" in the model picker.
  useEffect(() => {
    window.addEventListener('openlab:refresh-models', loadModels);
    return () => window.removeEventListener('openlab:refresh-models', loadModels);
  }, [loadModels]);

  // "Download a model" in the model picker.
  useEffect(() => {
    const open = () => setSettingsModal({ open: true, tab: 'models' });
    window.addEventListener('openlab:open-local-models', open);
    return () => window.removeEventListener('openlab:open-local-models', open);
  }, []);

  // "Import from ChatGPT or Claude": from the settings, the projects, the palette or the welcome.
  useEffect(() => {
    const open = () => {
      setSettingsModal((s) => ({ ...s, open: false }));
      setImportOpen(true);
    };
    window.addEventListener('openlab:import-chats', open);
    return () => window.removeEventListener('openlab:import-chats', open);
  }, []);

  // A task made from something else: its form opens already filled.
  useEffect(() => {
    const onTask = (e: Event) => {
      if (!(e as CustomEvent).detail || (e as CustomEvent).detail.ready) return;
      setTasksTab('tasks');
      setActiveView('tasks');
      setTimeout(() => window.dispatchEvent(new CustomEvent('openlab:new-task', { detail: { ...(e as CustomEvent).detail, ready: true } })), 60);
    };
    window.addEventListener('openlab:new-task', onTask);
    return () => window.removeEventListener('openlab:new-task', onTask);
  }, []);

  // The shortcut to speak, from anywhere in the system.
  useEffect(
    () =>
      (window as any).electronAPI?.onTalk?.(() => {
        setActiveView('chat');
        setTimeout(() => window.dispatchEvent(new Event('openlab:talk')), 60);
      }),
    []
  );

  // The user clicked a system notification.
  useEffect(() => (window as any).electronAPI?.onOpenNotification?.(() => setActiveView('activity')), []);
  // Another screen: the builder is closed, and what was being written is a draft.
  useEffect(() => {
    if (activeView !== 'agents') setBuilding(null);
  }, [activeView]);
  useEffect(() => appStore.set({ setConnectors, openPlugins: (tab) => (setPluginsTab((p) => ({ tab, n: p.n + 1 })), setBuilding(null), setActiveView('plugins')) }), []);

  // WebSocket Real-time Sync (authenticated like the REST API), with reconnection.
  useEffect(() => {
    if (needsPairing || gate !== 'open') return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const onMessage = (msg: any) => {
      if (msg.type === 'customization_updated') {
        reloadCustomization();
      } else if (msg.type === 'conversations_updated') {
        api
          .listConversations()
          .then((r) => setConversations(r.conversations))
          .catch(() => {});
        // An answer finished elsewhere (other window, paired phone, scheduled task) may carry artifacts.
        api
          .listArtifacts()
          .then((r) =>
            // Keep unchanged artifacts as the same objects: no re-render of a preview being shown.
            setArtifacts((prev) => {
              const next: Artifact[] = r.artifacts || [];
              const same = (a: Artifact, b: Artifact) => a.current_version === b.current_version && a.updated_at === b.updated_at;
              const merged = next.map((n) => prev.find((p) => p.id === n.id && same(p, n)) || n);
              return merged.length === prev.length && merged.every((a, i) => a === prev[i]) ? prev : merged;
            })
          )
          .catch(() => {});
      } else if (msg.type === 'tool_waits') {
        setLongWork((prev) => ({ ...prev, [msg.conversationId]: msg.calls }));
      } else if (msg.type === 'api_updated') {
        window.dispatchEvent(new Event('openlab:api'));
      } else if (msg.type === 'import_progress') {
        window.dispatchEvent(new CustomEvent('openlab:import-progress', { detail: msg }));
      } else if (msg.type === 'sandbox_updated' || msg.type === 'sandbox_output') {
        window.dispatchEvent(new CustomEvent('openlab:sandbox', { detail: msg }));
      } else if (msg.type === 'media_convert') {
        window.dispatchEvent(new CustomEvent('openlab:media-convert', { detail: msg }));
      } else if (msg.type === 'files_updated') {
        window.dispatchEvent(new Event('openlab:files'));
        // A file of this chat was changed or deleted: its message says so.
        const shown = activeConvIdRef.current;
        if (shown && msg.ids?.length && messagesRef.current.some((m: Message) => [...(m.attachments || []), ...(m.meta?.files || [])].some((f) => msg.ids.includes(f.id))))
          api
            .getConversation(shown)
            .then((r) => activeConvIdRef.current === shown && !streamsRef.current.has(shown) && setMessages(r.conversation.messages || []))
            .catch(() => {});
      } else if (msg.type === 'projects_updated') {
        setProjectsVersion((v) => v + 1);
        api
          .listProjects()
          .then((r) => setProjects(r.projects))
          .catch(() => {});
        api
          .listArtifacts()
          .then((r) => {
            setArtifacts(r.artifacts);
            // The one on the screen changed, or was deleted.
            setActiveArtifact((a) => a && (r.artifacts.find((x: Artifact) => x.id === a.id) || null));
          })
          .catch(() => {});
      } else if (msg.type === 'mcp_updated') {
        setMcpServers(msg.servers);
      } else if (msg.type === 'connectors_updated') {
        setConnectors(msg.connectors);
      } else if (msg.type === 'skills_updated') {
        setSkills(msg.skills);
      } else if (msg.type === 'searches_updated' || msg.type === 'skill_log_updated') {
        setSearchesVersion((v) => v + 1);
      } else if (msg.type === 'devices_updated') {
        setDevices(msg.devices || []);
      } else if (msg.type === 'remote_updated') {
        if (msg.remoteInfo) setRemoteInfo(msg.remoteInfo);
      } else if (msg.type === 'tool_approval_required') {
        setApprovals((prev) => (prev.some((a) => a.id === msg.approval.id) ? prev : [...prev, msg.approval]));
        // A run without a user is announced by the server, even with the window closed.
        notify(msg.approval.runId ? '' : tx('Une action attend votre approbation.', 'An action is waiting for your approval.'), 'attention', true);
      } else if (msg.type === 'tool_approval_resolved') {
        setApprovals((prev) => prev.filter((a) => a.id !== msg.id));
      } else if (msg.type === 'settings_updated' && msg.key === 'proactivity') {
        setSettings((s) => (s ? { ...s, proactivity: msg.value } : s));
      } else if (msg.type === 'runs_updated') {
        setRunsVersion((v) => v + 1);
        setRunning(msg.counts?.running || 0);
      } else if (msg.type === 'tasks_updated') {
        setTasks(msg.tasks || []);
      } else if (msg.type === 'task_executed') {
        // The server decides whether this is worth a notification; the window only plays its sound.
        if (settingsRef.current?.notifications?.taskCompletion !== false && !msg.nothingNew) notify('', msg.ok ? 'done' : 'error');
      } else if (msg.type === 'desktop_notification') {
        notify([msg.notification.title, msg.notification.body].filter(Boolean).join('\n'));
      } else if (msg.type === 'inbox_updated') {
        setAttention(msg.attention || 0);
        setInboxVersion((v) => v + 1);
      } else if (msg.type === 'sources_updated') {
        setSourcesVersion((v) => v + 1);
      } else if (msg.type === 'memory_updated') {
        setMemoryVersion((v) => v + 1);
        setProposed(msg.proposed || 0);
      } else if (msg.type === 'agents_updated') {
        setAgentsVersion((v) => v + 1);
        api
          .agents()
          .then((r) => setAgents(r.agents.filter((a) => a.status !== 'archived')))
          .catch(() => {});
      } else if (msg.type === 'agent_message') {
        // An agent spoke by itself, or the user wrote to it from their phone.
        if (msg.conversationId === activeConvIdRef.current) setMessages((prev) => (prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message]));
        if (msg.message.meta?.proactive) notify('', 'attention', true);
      } else if (msg.type === 'conversation_changed') {
        const id = msg.conversationId;
        if (id === activeConvIdRef.current && !streamsRef.current.has(id))
          api
            .getConversation(id)
            .then((r) => activeConvIdRef.current === id && !streamsRef.current.has(id) && setMessages(r.conversation.messages || []))
            .catch(() => {});
      } else if (msg.type === 'channels_updated') {
        window.dispatchEvent(new Event('openlab:channels'));
      } else if (msg.type === 'telegram_updated') {
        window.dispatchEvent(new Event('openlab:telegram'));
      } else if (msg.type === 'subscriptions_updated') {
        void loadSubscriptions();
      } else if (msg.type === 'usage_updated') {
        appStore.set({ usage: msg.usage });
      } else if (msg.type === 'budget_alert') {
        const text =
          msg.level >= 100
            ? tx(
                `Budget mensuel atteint : ${msg.spentUsd.toFixed(2)} $ sur ${msg.capUsd.toFixed(2)} $.`,
                `Monthly budget reached: $${msg.spentUsd.toFixed(2)} of $${msg.capUsd.toFixed(2)}.`
              )
            : tx(
                `80 % du budget mensuel consommé : ${msg.spentUsd.toFixed(2)} $ sur ${msg.capUsd.toFixed(2)} $.`,
                `80% of the monthly budget used: $${msg.spentUsd.toFixed(2)} of $${msg.capUsd.toFixed(2)}.`
              );
        setNotices((n) => [...n, { id: `budget-${msg.level}-${Date.now()}`, level: msg.level >= 100 ? 'error' : 'warning', message: text }]);
        notify('', 'attention');
      } else if (msg.type === 'locked') {
        setGate('locked');
      } else if (msg.type === 'session_revoked') {
        if (getCredentials().kind === 'device') {
          clearDeviceToken();
          setPairingNotice(tx('Cet appareil a été déconnecté depuis l’ordinateur.', 'This device was disconnected from the computer.'));
          setNeedsPairing(true);
        }
      } else if (msg.type === 'plugin_call') {
        handlePluginCall(msg);
      } else if (msg.type === 'plugins_updated') {
        reloadPlugins();
      } else if (msg.type === 'local_models_updated') {
        window.dispatchEvent(new Event('openlab:local-models'));
        if (msg.installed) loadModels();
      }
    };
    const connect = () => {
      ws = api.connectWebSocket(onMessage);
      ws.onopen = () => {
        setWsConnected(true);
        api
          .listApprovals()
          .then((r) => setApprovals(r.approvals || []))
          .catch(() => {});
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!stopped) retry = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, [needsPairing, authVersion, gate, loadModels]);

  // Global shortcuts (editable: Profile menu → Shortcuts). Read at key time so edits apply at once.
  const openConversationRef = useRef<(id: string | null) => void>(null as any);
  const togglePauseRef = useRef<() => void>(() => {});
  const lockEnabledRef = useRef(false);
  lockEnabledRef.current = Boolean(accountStatus?.enabled);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const combo = comboFromEvent(e);
      if (!combo) return;
      const map = getShortcuts();
      const action = (Object.keys(map) as (keyof typeof map)[]).find((k) => map[k] === combo);
      if (!action) return;
      if (action === 'lock' && !lockEnabledRef.current) return;
      e.preventDefault();
      if (action === 'search') setSearchOpen((v) => !v);
      else if (action === 'newChat') openConversationRef.current?.(null);
      else if (action === 'sidebar') setSidebarOpen((v) => !v);
      else if (action === 'settings') setSettingsModal({ open: true, tab: 'account' });
      else if (action === 'agents') setActiveView('agents');
      else if (action === 'activity') setActiveView('activity');
      else if (action === 'memory') setActiveView('goals');
      else if (action === 'pause') togglePauseRef.current();
      else if (action === 'lock') api.lockNow().then(() => setGate('locked'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** In Code, the folder set in the settings; a conversation of Chat starts without any. */
  const usualFolder = (m: AppMode) => (m === 'code' && settingsRef.current?.codeWorkspace?.activeFolder ? { path: settingsRef.current.codeWorkspace.activeFolder, access: 'write' as const } : null);
  const agentsRef = useRef<Agent[]>([]);
  agentsRef.current = agents;
  // An action the server refused, and that no screen caught: said, never lost. Only what the server answered, in its own words.
  useEffect(() => {
    const said = (e: PromiseRejectionEvent) => {
      const why = e.reason;
      if (!why?.data || !why.message) return;
      e.preventDefault();
      setNotices((n) => (n.some((x) => x.message === why.message) ? n : [...n, { id: `refused-${Date.now()}`, level: 'error', message: why.message }]));
    };
    window.addEventListener('unhandledrejection', said);
    return () => window.removeEventListener('unhandledrejection', said);
  }, []);

  const openConversation = async (id: string | null, pushHistory = true, place: AppMode = mode) => {
    setActiveView('chat');
    if (voiceOn()) interrupt();
    stopSpeaking();
    if (temporaryRef.current) {
      activeStream?.controller.abort();
      setTemporary(false);
    }
    setActiveConvId(id);
    activeConvIdRef.current = id;
    const thisView = ++viewRef.current;
    setView(thisView);
    setImportedFrom(null);
    if (!id) {
      if (!keepsHistory()) setTemporary(true);
      setMessages([]);
      // A new conversation starts from the settings of the user, not from what the last one was given.
      const assistant = settingsRef.current?.assistant;
      const model = assistant?.defaultModel && models.some((m) => m.fullId === assistant.defaultModel) ? assistant.defaultModel : selectedModel;
      setSelectedModel(model);
      setReasoningEffort(keptEffort(model));
      setExecutionMode(assistant?.executionMode || 'Auto');
      appStore.set({ limits: NO_LIMITS, regime: '', regimeUsed: null, folderAsk: null, kind: '', verify: false, folder: usualFolder(place) });
      setPanel(true);
      setTerminal(false);
    } else {
      const res = await api.getConversation(id).catch((e) => {
        // Deleted since, from the activity or another device: said, and a new one is opened instead of an empty screen.
        if (viewRef.current === thisView) void openConversation(null, false);
        throw e;
      });
      // The user may have opened something else while this was loading.
      if (viewRef.current !== thisView) return;
      setMessages(res.conversation.messages || []);
      const kept = res.conversation.settings;
      appStore.set({ verify: Boolean(kept?.verify), folder: kept?.folder || null, folderAsk: null, kind: '', limits: kept?.limits || NO_LIMITS, regime: kept?.regime || '', regimeUsed: [...(res.conversation.messages || [])].reverse().find((m: Message) => m.meta?.regime)?.meta.regime || null });
      setImportedFrom(res.conversation.imported || null);
      if (res.conversation.mode) setMode(res.conversation.mode);
      if (res.conversation.project_id !== undefined) setSelectedProjectId(res.conversation.project_id);
      const own = res.conversation.agent_id && agentsRef.current.find((a) => a.id === res.conversation.agent_id);
      if (own) {
        const model = own.effective_model || own.model || settingsRef.current?.assistant?.defaultModel || selectedModel;
        setSelectedModel(model);
        setReasoningEffort(levelOf(res.conversation.reasoning_effort) || own.reasoning || keptEffort(model));
        setExecutionMode(own.execution_mode);
      } else {
        const { model, reasoning_effort: level, execution_mode: execution } = res.conversation;
        // Kept even when it cannot be used now: another one is never taken in its place without a word.
        const own = model || settingsRef.current?.assistant?.defaultModel || selectedModel;
        setSelectedModel(own);
        setReasoningEffort(level === 'auto' ? '' : levelOf(level) || keptEffort(own));
        setExecutionMode(execution || 'Auto');
      }
    }
    if (pushHistory) {
      const nextHist = history.slice(0, historyIdx + 1);
      nextHist.push(id);
      setHistory(nextHist);
      setHistoryIdx(nextHist.length - 1);
    }
  };

  /** Messages written while an answer was being given, in the order they were written. */
  type Waiting = { id: string; text: string; files: Attachment[]; skills: string[]; eyes?: string; view: number; convId: string | null; state: 'waiting' | 'next' | 'held' };
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const shownLong = (activeConvId && longWork[activeConvId]) || NO_LONG_WORK;
  useEffect(() => appStore.set({ longWork: shownLong }), [shownLong]);
  const handleSendRef = useRef<(...args: Parameters<typeof handleSend>) => Promise<void>>(async () => {});
  const handleSend = async (text: string, attachments: Attachment[], explicitSkillIds: string[], convIdOverride?: string | null, replace?: Message, eyes?: string) => {
    // Sent just after opening, on a slow computer: the chosen model, and whether the chat is kept, are not known yet.
    if (!settingsRef.current) {
      for (let i = 0; !settingsRef.current && i < 300; i++) await new Promise((r) => setTimeout(r, 50));
      if (settingsRef.current) return handleSendRef.current(text, attachments, explicitSkillIds, convIdOverride, replace, eyes);
    }
    const targetConvId = convIdOverride !== undefined ? convIdOverride : activeConvIdRef.current;
    // Already answering in this conversation: the model reads it at its next step, or it is asked right after.
    const going = Object.values(streams).find((s) => (targetConvId ? s.convId === targetConvId : s.view === viewRef.current));
    if (going) {
      if (replace || convIdOverride !== undefined) return;
      const id = crypto.randomUUID();
      setWaiting((prev) => [...prev, { id, text, files: attachments, skills: explicitSkillIds, eyes, view: going.view, convId: going.convId, state: 'waiting' }]);
      // With a file or a skill it is a question of its own. Refused: the answer is just over.
      if (going.convId && !attachments.length && !explicitSkillIds.length && !temporaryRef.current) api.addToAnswer(going.convId, id, text).catch(() => {});
      return;
    }
    setActiveView('chat');

    // In a voice conversation, what reads the answer is already waiting for it.
    if (!voiceOn()) stopSpeaking();
    const isTemporary = temporaryRef.current && convIdOverride === undefined;
    const before = messages;
    const kept = replace ? before.slice(0, before.indexOf(replace)) : before;

    const key = `s_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const controller = new AbortController();
    const live: LiveStream = { view: viewRef.current, convId: targetConvId, text: '', thinking: '', tools: [], steps: [], skills: [], controller };
    const patch = (f: (s: LiveStream) => Partial<LiveStream>) =>
      setStreams((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev[key], ...f(prev[key]) };
        live.convId = next.convId;
        return { ...prev, [key]: next };
      });
    setStreams((prev) => ({ ...prev, [key]: live }));

    const optimisticUser: Message = {
      id: `temp_${Date.now()}`,
      conversation_id: targetConvId || '',
      role: 'user',
      content: text,
      attachments,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...(replace ? kept : prev), optimisticUser]);

    // Results of this stream only touch the screen if the user is still looking at it.
    const addIfViewing = (m: Message) => {
      if (isViewing(live)) setMessages((prev) => [...prev, m]);
    };
    // A replaced message comes back when its new answer fails or is stopped.
    const restore = () => {
      if (!replace || !isViewing(live)) return;
      setMessages(before);
      // The edited text is not lost: back in the composer.
      if (text !== replace.content) window.dispatchEvent(new CustomEvent('openlab:insert-text', { detail: text }));
    };
    const errorMessage = (content: string): Message => ({
      id: `err_${Date.now()}`,
      conversation_id: live.convId || '',
      role: 'assistant',
      content,
      created_at: new Date().toISOString(),
    });

    let said = '';
    let ended = false;
    try {
      // A temporary chat leaves nothing on the disk.
      const files = isTemporary ? attachments : await keepOriginals(attachments, controller.signal);
      if (controller.signal.aborted) throw new DOMException('', 'AbortError');
      await api.streamChat(
        {
          conversationId: targetConvId,
          content: text,
          model: selectedModel,
          reasoningEffort,
          executionMode,
          projectId: selectedProjectId,
          mode,
          explicitSkillIds,
          attachments: files,
          eyes,
          limits: appStore.get().limits,
          regime: appStore.get().regime,
          folder: appStore.get().folder,
          kind: appStore.get().kind || undefined,
          verify: appStore.get().verify,
          ...(isTemporary
            ? { temporary: true, history: kept.filter((m) => !m.id.startsWith('err_')).map(({ role, content, attachments }) => ({ role, content, attachments })) }
            : { replaceFrom: replace && !replace.id.startsWith('temp_') ? replace.id : undefined }),
        },
        (ev) => {
          if (ev.type === 'init') {
            const stillHere = isViewing(live);
            if (stillHere) setMessages((prev) => prev.map((m) => (m.id === optimisticUser.id ? { ...m, id: ev.messageId, attachments: files } : m)));
            live.convId = ev.conversationId;
            if (stillHere) {
              appStore.set({ regimeUsed: ev.regime || null, kind: '' });
              if (JSON.stringify(ev.folder || null) !== JSON.stringify(appStore.get().folder)) openFolder(ev.folder || null);
            }
            patch(() => ({ convId: ev.conversationId, skills: ev.matchedSkills || [] }));
            if (stillHere && !activeConvIdRef.current) {
              activeConvIdRef.current = ev.conversationId;
              setActiveConvId(ev.conversationId);
            }
            api
              .listConversations()
              .then((r) => setConversations(r.conversations))
              .catch(() => {});
          } else if (ev.type === 'taken') {
            setWaiting((prev) => prev.filter((w) => w.id !== ev.message.id));
            addIfViewing(ev.message);
          } else if (ev.type === 'started') {
            // Named at once: a question can come before the answer starts.
            live.convId = ev.conversationId || live.convId;
            patch(() => ({ convId: live.convId }));
          } else if (ev.type === 'folder_request') {
            if (isViewing(live)) appStore.set({ folderAsk: { path: ev.path, id: ev.id } });
          } else if (ev.type === 'folder_answer') {
            if (appStore.get().folderAsk?.id === ev.id) appStore.set({ folderAsk: null });
          } else if (ev.type === 'media') {
            patch((s) => ({ media: { ...ev, errors: [...(s.media?.errors || []), ...(ev.error ? [{ name: ev.name, why: ev.error }] : [])] } }));
            // Kept with the message at once: stopped now, it goes on from there.
            if (ev.seen && isViewing(live)) setMessages((prev) => prev.map((m) => (m.attachments?.some((a) => a.id === ev.id) ? { ...m, attachments: m.attachments.map((a) => (a.id === ev.id ? { ...a, seen: ev.seen } : a)) } : m)));
            if (ev.error) notify(tx(`${ev.name} n’a pas pu être regardé : ${ev.error}`, `${ev.name} could not be looked at: ${ev.error}`), 'error');
          } else if (ev.type === 'notice') {
            notify(ev.message);
          } else if (ev.type === 'delta') {
            patch((s) => ({ text: s.text + ev.content }));
            said += ev.content;
            if (isViewing(live)) voiceDelta(said);
          } else if (ev.type === 'rewind') {
            // A first try that OpenLab had done again: the answer goes on from what is kept.
            patch(() => ({ text: ev.text }));
            said = ev.text;
          } else if (ev.type === 'thinking') {
            // Reasoning models (Qwen, DeepSeek…) think before answering: show it live,
            // otherwise the answer looks stuck. Only the last 20 000 characters are kept.
            patch((s) => {
              const last = s.steps.at(-1);
              return { thinking: (s.thinking + ev.content).slice(-20000), steps: last?.think !== undefined ? [...s.steps.slice(0, -1), { think: last.think + ev.content }] : [...s.steps, { think: ev.content }] };
            });
          } else if (ev.type === 'tool_start') {
            patch((s) => ({ tools: [...s.tools, { id: ev.id, name: ev.name, args: ev.args, output: '' }], steps: [...s.steps, { tool: ev.id }] }));
          } else if (ev.type === 'tool_result') {
            patch((s) => ({ tools: s.tools.map((t) => (t.id === ev.id ? { ...t, output: ev.output, isError: ev.isError, ms: ev.ms, asked: ev.asked, retry: ev.retry, guard: ev.guard, view: ev.view } : t)) }));
          } else if (ev.type === 'done') {
            ended = true;
            addIfViewing(ev.message);
            if (isViewing(live) && ev.message.meta?.regime?.trouble) appStore.set({ regimeUsed: { ...appStore.get().regimeUsed!, trouble: ev.message.meta.regime.trouble } });
            if (voiceOn() && isViewing(live)) voiceDone(ev.message.content);
            else if (isAutoRead() && isViewing(live)) speak(ev.message.id, ev.message.content).catch((e) => notify(e.message, 'error'));
            notify(tx('Réponse prête.', 'Answer ready.'), 'done', true);
            if (ev.artifacts?.length > 0) {
              // A new version of an existing artifact replaces it in the list.
              setArtifacts((prev) => [...ev.artifacts, ...prev.filter((a) => !ev.artifacts.some((n: Artifact) => n.id === a.id))]);
              if (isViewing(live)) setActiveArtifact(ev.artifacts[0]);
            }
            api.listConversations().then((r) => setConversations(r.conversations));
            api.getUsage().then((u) => {
              appStore.set({ usage: u });
            });
          } else if (ev.type === 'error') {
            restore();
            if (isViewing(live)) voiceFailed(ev.error);
            if (isViewing(live)) addIfViewing(errorMessage(tx(`⚠️ **Erreur :** ${ev.error}`, `⚠️ **Error:** ${ev.error}`)));
            else notify(tx(`Erreur dans une autre discussion : ${ev.error}`, `Error in another chat: ${ev.error}`), 'error');
          }
        },
        controller.signal
      );
    } catch (err: any) {
      restore();
      if (err.name !== 'AbortError') addIfViewing(errorMessage(tx(`⚠️ **Erreur de connexion :** ${err.message}`, `⚠️ **Connection error:** ${err.message}`)));
    } finally {
      setStreams((prev) => {
        const { [key]: _done, ...rest } = prev;
        return rest;
      });
      // What the model did not read: asked now. Stopped, failed, or elsewhere on the screen: the user says when.
      const next = ended && isViewing(live) ? 'next' : 'held';
      setWaiting((prev) => prev.map((w) => (w.state === 'waiting' && (w.view === live.view || (w.convId && w.convId === live.convId)) ? { ...w, convId: live.convId, state: next } : w)));
    }
  };
  handleSendRef.current = handleSend;

  const mine = waiting.filter((w) => w.view === view || (w.convId !== null && w.convId === activeConvId));
  const shownWaiting = JSON.stringify(mine.map((w) => ({ id: w.id, text: w.text || w.files.map((f) => f.name).join(', '), held: w.state === 'held' })));
  useEffect(() => appStore.set({ waiting: JSON.parse(shownWaiting) }), [shownWaiting]);
  const sendWaiting = (list: Waiting[]) => {
    setWaiting((prev) => prev.filter((w) => !list.includes(w)));
    void handleSendRef.current(list.map((w) => w.text).filter(Boolean).join('\n\n'), list.flatMap((w) => w.files), [...new Set(list.flatMap((w) => w.skills))], undefined, undefined, list.find((w) => w.eyes)?.eyes);
  };
  const ready = !isStreaming && mine.some((w) => w.state === 'next');
  const waitingRef = useRef({ mine, sendWaiting });
  waitingRef.current = { mine, sendWaiting };
  useEffect(() => {
    if (ready) waitingRef.current.sendWaiting(waitingRef.current.mine);
  }, [ready]);
  useEffect(() => {
    const on = (e: Event) => {
      const { id, send } = (e as CustomEvent).detail;
      const w = waitingRef.current.mine.find((x) => x.id === id);
      if (!w) return;
      if (send) return waitingRef.current.sendWaiting(waitingRef.current.mine);
      setWaiting((prev) => prev.filter((x) => x.id !== id));
      if (w.convId && w.state === 'waiting') api.addToAnswer(w.convId, id).catch(() => {});
    };
    window.addEventListener('openlab:waiting', on);
    return () => window.removeEventListener('openlab:waiting', on);
  }, []);

  // Built-in contribution of the `sidebar.footer` slot (hideable through layout.json).
  const updateSettingRef = useRef<typeof handleUpdateSetting>(null as any);
  useEffect(
    () =>
      registerContribution('sidebar.footer', {
        id: 'usage',
        render: () => (
          <UsageWidget
            onOpenSettings={() => setSettingsModal({ open: true, tab: 'usage' })}
            onUpdateDisplay={(patch) => {
              // Only what changed is written: the currency keeps following the language until it is chosen.
              updateSettingRef.current?.('usageDisplay', { ...DEFAULT_USAGE_DISPLAY, ...settingsRef.current?.usageDisplay, ...patch });
            }}
          />
        ),
      }),
    []
  );
  const { customization } = useCustomization();

  const handleUpdateSettingRef = useRef<(key: 'appearance', value: AppSettings['appearance']) => void>(() => {});
  const handleUpdateSetting = async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    if (!settings) return;
    setSettings({ ...settings, [key]: value });
    if (key === 'usageDisplay' || key === 'appearance') {
      const next = { ...settings, [key]: value } as AppSettings;
      appStore.set({ usageDisplay: usageDisplayOf(next.usageDisplay, next.appearance?.language || 'fr'), traces: next.appearance?.traces || 'summary' });
    }
    await api.saveSetting(key, value);
    if (['modelPrices', 'pricing', 'assistant', 'proactivity', 'privacy'].includes(key)) loadModels();
    if (key === 'appearance' && (value as AppSettings['appearance']).language !== settings.appearance?.language) {
      // The server writes some texts in the app language (built-in connectors and skills,
      // stock instructions): read them again.
      const data = await api.bootstrap();
      setSettings(data.settings);
      setConnectors(data.connectors || []);
      setSkills(data.skills || []);
    }
  };
  handleUpdateSettingRef.current = handleUpdateSetting;

  updateSettingRef.current = handleUpdateSetting;
  setShortcutSaver((o) => updateSettingRef.current?.('shortcuts', o));
  // Read by the global shortcut handler at key time; kept current after each render.
  useEffect(() => {
    openConversationRef.current = (id) => openConversation(id);
  });

  useEffect(() => {
    if (!activeConvId && settings?.privacy?.storeHistoryLocally === false) setTemporary(true);
    // Only when the setting changes: the user can open a saved chat meanwhile.
  }, [settings?.privacy?.storeHistoryLocally]);

  useEffect(() => appStore.set({ inFolder: mode === 'code' || inFolder }), [mode, inFolder]);
  /** Questions of the conversations in progress: each one is shown in its own, and only told of elsewhere. */
  const asks = approvals.filter((a) => !a.runId);
  const activeConv = conversations.find((c) => c.id === activeConvId);
  const activeAgent = (activeConv?.agent_id && agents.find((a) => a.id === activeConv.agent_id)) || null;
  // What is on the screen is read, unless the user is elsewhere.
  const unreadHere = activeView === 'chat' ? activeConv?.unread || 0 : 0;
  useEffect(() => {
    if (!unreadHere || !activeConvId) return;
    const seen = () => document.hasFocus() && api.readConversation(activeConvId).catch(() => {});
    seen();
    window.addEventListener('focus', seen);
    return () => window.removeEventListener('focus', seen);
  }, [unreadHere, activeConvId]);

  const guideSeen = () => {
    if (!settings) return;
    const onboarding = { ...settings.onboarding, done: true, guide: 1 };
    setSettings({ ...settings, onboarding });
    api.saveSetting('onboarding', onboarding).catch(() => {});
  };

  const recheckGate = () => {
    setGate('checking');
    setAuthVersion((v) => v + 1);
  };

  const placesRef = useRef<{ go: (kind: string, id: string) => void; ask: (file: FileAbout, text: string) => Promise<void> } | null>(null);
  useEffect(() => {
    const go = (e: Event) => placesRef.current?.go((e as CustomEvent).detail.kind, (e as CustomEvent).detail.id);
    const ask = (e: Event) => void placesRef.current?.ask((e as CustomEvent).detail.file, (e as CustomEvent).detail.text);
    window.addEventListener('openlab:go', go);
    window.addEventListener('openlab:ask-file', ask);
    return () => {
      window.removeEventListener('openlab:go', go);
      window.removeEventListener('openlab:ask-file', ask);
    };
  }, []);

  if (!needsPairing && gate === 'setup') {
    return <AccountSetupScreen onDone={recheckGate} />;
  }
  if (!needsPairing && gate === 'locked') {
    return <LockScreen onUnlocked={recheckGate} canRecover={getCredentials().kind === 'app'} username={accountStatus?.username || ''} status={accountStatus} />;
  }
  if (!needsPairing && gate === 'checking') {
    return <div className="h-screen w-screen bg-[var(--bg-main)]" aria-busy="true" />;
  }

  if (needsPairing) {
    return (
      <PairingScreen
        notice={pairingNotice}
        onPaired={() => {
          setPairingNotice('');
          setNeedsPairing(false);
          setAuthVersion((v) => v + 1);
        }}
      />
    );
  }

  const paused = Boolean(settings?.proactivity?.paused);
  // A paired device can stop the agents, not start them again.
  const togglePause =
    getCredentials().kind !== 'app' && paused
      ? undefined
      : () => void api.setPaused({ paused: !paused }).catch((e) => setNotices((n) => [...n, { id: `pause-${Date.now()}`, level: 'error', message: e.message }]));
  togglePauseRef.current = togglePause || (() => {});
  wireVoice({ send: (text) => void handleSend(text, [], []), stop: () => activeStream?.controller.abort() });
  const currentModel = models.find((m) => m.fullId === selectedModel);
  const keys = getShortcuts();
  const actions = tx('Actions', 'Actions');
  const openProject = (id: string | null) => {
    setOpenProjectId(id);
    setActiveView('projects');
  };
  /** A chat with a message already written: the user sends it, changes it or erases it. */
  const openFirst = async (id: string, first?: string) => {
    await openConversation(id);
    if (first) setTimeout(() => window.dispatchEvent(new CustomEvent('openlab:insert-text', { detail: first })), 80);
  };
  // The window of a file leads to where it comes from, or takes it to a chat with a request.
  placesRef.current = {
    go: (kind, id) => {
      if (kind === 'project') openProject(id);
      else void openConversation(id);
    },
    ask: async (file, text) => {
      const chat = file.origin && (['chat', 'joined'].includes(file.origin.kind) ? file.origin.id : file.origin.conversation_id);
      // There, the model already knows the file; elsewhere it is joined again.
      if (chat && !file.origin!.hidden) return openFirst(chat, text);
      const bytes = await api.file(file.id);
      await openConversation(null);
      if (file.origin?.project_id) setSelectedProjectId(file.origin.project_id);
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('openlab:join', { detail: [new File([bytes], file.name)] }));
        window.dispatchEvent(new CustomEvent('openlab:insert-text', { detail: text }));
      }, 80);
    },
  };
  const newProject = () => {
    openProject(null);
    setTimeout(() => window.dispatchEvent(new Event('openlab:new-project')), 50);
  };
  const toView = (id: NavView, label: string, icon: React.ReactNode, combo?: string): Command => ({ id: `go-${id}`, label, icon, combo, group: tx('Aller à', 'Go to'), run: () => setActiveView(id) });
  const commands: Command[] = [
    { id: 'new-chat', label: tx('Nouvelle conversation', 'New chat'), icon: <Plus className="w-4 h-4" />, combo: keys.newChat, group: tx('Créer', 'Create'), run: () => openConversation(null) },
    ...(getCredentials().kind === 'app' ? [{ id: 'new-agent', label: tx('Nouvel agent', 'New agent'), icon: <Bot className="w-4 h-4" />, group: tx('Créer', 'Create'), run: newAgent }] : []),
    { id: 'new-task', label: tx('Nouvelle tâche', 'New task'), icon: <Clock className="w-4 h-4" />, group: tx('Créer', 'Create'), run: () => (setTasksTab('tasks'), setActiveView('tasks'), setTimeout(() => window.dispatchEvent(new Event('openlab:new-task')), 50)) },
    { id: 'new-project', label: tx('Nouveau projet', 'New project'), icon: <FolderKanban className="w-4 h-4" />, group: tx('Créer', 'Create'), run: newProject },
    ...(getCredentials().kind === 'app' ? [{ id: 'import-chats', label: tx('Importer depuis ChatGPT ou Claude', 'Import from ChatGPT or Claude'), words: 'import export migration', icon: <Upload className="w-4 h-4" />, group: tx('Créer', 'Create'), run: () => setImportOpen(true) }] : []),
    ...projects.map((p): Command => ({ id: `project-${p.id}`, label: p.name, words: `projet project ${p.goal}`, icon: <ProjectIcon color={p.color} />, group: tx('Vos projets', 'Your projects'), run: () => openProject(p.id) })),
    ...agents.map((a): Command => ({ id: `agent-${a.id}`, label: a.name, words: 'agent', icon: <AgentAvatar agent={a} size={16} dot={false} />, group: tx('Vos agents', 'Your agents'), run: () => openConversation(a.conversation_id) })),
    toView('agents', 'Agents', <Bot className="w-4 h-4" />, keys.agents),
    toView('activity', tx('Activité', 'Activity'), <Inbox className="w-4 h-4" />, keys.activity),
    toView('projects', tx('Projets', 'Projects'), <FolderKanban className="w-4 h-4" />),
    toView('tasks', tx('Tâches', 'Tasks'), <Clock className="w-4 h-4" />),
    toView('artifacts', tx('Bibliothèque', 'Library'), <Layers className="w-4 h-4" />),
    toView('goals', tx('Mémoire', 'Memory'), <Brain className="w-4 h-4" />, keys.memory),
    toView('plugins', 'Plug-ins', <Plug className="w-4 h-4" />),
    toView('chat', tx('Conversation en cours', 'Current chat'), <MessageSquare className="w-4 h-4" />),
    ...(togglePause
      ? [
          {
            id: 'pause',
            label: paused ? tx('Relancer les agents', 'Start the agents again') : tx('Mettre tous les agents en pause', 'Pause all agents'),
            words: 'pause stop arrêter reprendre resume',
            icon: paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />,
            combo: keys.pause,
            group: actions,
            run: togglePause,
          },
        ]
      : []),
    { id: 'sidebar', label: tx('Replier ou déplier la barre latérale', 'Collapse or expand the sidebar'), icon: <PanelLeft className="w-4 h-4" />, combo: keys.sidebar, group: actions, run: () => setSidebarOpen((v) => !v) },
    { id: 'settings', label: tx('Paramètres', 'Settings'), words: tx('réglages modèles clés thème', 'options models keys theme'), icon: <Settings className="w-4 h-4" />, combo: keys.settings, group: actions, run: () => setSettingsModal({ open: true, tab: 'account' }) },
  ];

  return (
    <div className="h-screen w-screen flex bg-[var(--bg-main)] text-[var(--text-primary)] overflow-hidden">
      <CustomizationStyles />
      {/* Left Collapsible Sidebar */}
      <Sidebar
        open={sidebarOpen}
        activeView={activeView}
        onSelectView={(v) => (v === 'projects' ? openProject(null) : setActiveView(v))}
        projects={projects}
        openProjectId={activeView === 'projects' ? openProjectId : null}
        onOpenProject={openProject}
        onNewProject={newProject}
        onNewAgent={newAgent}
        engine={{ connected: wsConnected, paused, running, model: currentModel?.name || (selectedModel && missingModel(selectedModel, providerStatus).name) || '', isLocal: currentModel?.isLocal ?? missingModel(selectedModel, providerStatus).isLocal, localOnly: settings?.privacy?.localOnlyMode === true }}
        onTogglePause={togglePause}
        conversations={conversations}
        activityCount={approvals.filter((a) => a.runId).length + proposed + attention}
        activeConversationId={activeConvId}
        busy={{ asks: asks.map((a) => a.conversationId || ''), running: Object.values(streams).map((s) => s.convId || '') }}
        onSelectConversation={(id) => openConversation(id)}
        onNewChat={(folder) => void openConversation(null).then(() => folder && appStore.set({ folderAsk: { path: folder } }))}
        onDeleteConversation={async (id) => {
          const agent = agents.find((a) => a.conversation_id === id);
          if (agent && !window.confirm(tx(`Effacer votre conversation avec « ${agent.name} » ? L’agent reste, avec sa mémoire et ses tâches.`, `Erase your chat with “${agent.name}”? The agent stays, with its memory and tasks.`))) return;
          await api.deleteConversation(id);
          setConversations((prev) => prev.filter((c) => c.id !== id));
          if (activeConvId === id) openConversation(null, false);
        }}
        onPinConversation={async (id, pinned) => {
          await api.updateConversation(id, { pinned });
          setConversations((await api.listConversations()).conversations);
        }}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettings={(tab = 'account') => setSettingsModal({ open: true, tab })}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onChangeLanguage={(language) => {
          setLang(language);
          if (settings) handleUpdateSetting('appearance', { ...settings.appearance, language });
        }}
        onLock={accountStatus?.enabled ? () => api.lockNow().then(() => setGate('locked')) : undefined}
        mode={mode}
        onChangeMode={changeMode}
        profile={
          settings?.profile || {
            fullName: '',
            nickname: '',
            role: 'Architecte IA',
            email: '',
            avatarInitials: '',
            avatarColor: '',
          }
        }
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        <TopBar
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          canGoBack={historyIdx > 0}
          canGoForward={historyIdx < history.length - 1}
          onBack={() => {
            if (historyIdx > 0) {
              const idx = historyIdx - 1;
              setHistoryIdx(idx);
              openConversation(history[idx], false);
            }
          }}
          onForward={() => {
            if (historyIdx < history.length - 1) {
              const idx = historyIdx + 1;
              setHistoryIdx(idx);
              openConversation(history[idx], false);
            }
          }}
          mode={mode}
          onChangeMode={changeMode}
          activeTitle={activeView === 'chat' ? activeConv?.title : undefined}
          isConnected={wsConnected}
          remoteActive={remoteInfo.enabled}
          onOpenSettings={(tab = 'account') => setSettingsModal({ open: true, tab })}
        />

        {customization.safeMode && (
          <div role="status" className="mx-4 mt-2 px-3 py-2 rounded-xl text-xs border border-amber-500/40 bg-amber-500/10 text-[var(--warning)]">
            {tx(
              'Mode sans échec : thème personnalisé, user.css et extensions sont ignorés. Relancez OpenLab normalement pour les retrouver.',
              'Safe mode: custom theme, user.css and extensions are ignored. Restart OpenLab normally to get them back.'
            )}
          </div>
        )}
        <Notices notices={notices} />

        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Active View */}
          {activeView === 'chat' && (
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              {(temporary || (mode === 'chat' && !activeConvId && messages.length === 0 && !isStreaming)) && (
                <div className="shrink-0 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 px-4 pt-3 text-xs text-[var(--text-secondary)]">
                  {temporary && (
                    <span role="status">
                      {tx('Vos messages ne sont pas enregistrés et disparaissent quand vous quittez cette conversation.', 'Your messages are not saved and disappear when you leave this chat.')}
                      {!models.find((m) => m.fullId === selectedModel)?.isLocal && ' ' + tx('Le fournisseur du modèle les reçoit quand même.', 'The model provider still receives them.')}
                    </span>
                  )}
                  <button
                    onClick={() => setTemporary(!temporary)}
                    disabled={messages.length > 0 || isStreaming || (temporary && !keepsHistory())}
                    aria-pressed={temporary}
                    data-testid="temporary-chat"
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                      temporary ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                    }`}
                  >
                    <MessageCircleDashed className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Conversation temporaire', 'Temporary chat')}
                  </button>
                </div>
              )}
              {importedFrom && (
                <p data-testid="imported-from" className="shrink-0 px-5 py-1.5 text-center text-xs text-[var(--text-secondary)] border-b border-[var(--border-subtle)]">
                  {tx(`Importée de ${importedFrom.source === 'claude' ? 'Claude' : 'ChatGPT'} le ${new Date(importedFrom.at).toLocaleDateString('fr-FR')}`, `Imported from ${importedFrom.source === 'claude' ? 'Claude' : 'ChatGPT'} on ${new Date(importedFrom.at).toLocaleDateString('en-US')}`)}
                </p>
              )}
              {activeAgent && <AgentChatHeader agent={activeAgent} open={agentPanel} onToggle={() => setAgentPanel(!agentPanel)} />}
              <div className="flex-1 flex min-h-0 min-w-0">
                {messages.length === 0 && !isStreaming && !activeAgent ? (
                  <WelcomeView
                    code={mode === 'code'}
                    nickname={settings?.profile?.nickname || ''}
                    onSend={(text, files, ids, eyes) => void handleSend(text, files, ids, undefined, undefined, eyes)}
                    isStreaming={isStreaming}
                    models={models}
                    selectedModel={selectedModel}
                    onSelectModel={chooseModel}
                    reasoningEffort={reasoningEffort}
                    onChangeEffort={chooseEffort}
                    executionMode={executionMode}
                    onChangeExecutionMode={chooseExecutionMode}
                    projects={projects}
                    selectedProjectId={selectedProjectId}
                    onSelectProject={setSelectedProjectId}
                    skills={skills}
                  />
                ) : (
                  <ChatView
                    asks={
                      <>
                        <FolderCard />
                        <RegimeNotice
                          onRemember={(model, regime) => {
                            const assistant = settingsRef.current?.assistant;
                            if (assistant) handleUpdateSetting('assistant', { ...assistant, regimeByModel: { ...assistant.regimeByModel, [model]: regime } });
                          }}
                        />
                        <ToolApprovals approvals={asks.filter((a) => a.conversationId === (activeStream?.convId || activeConvId))} onResolved={(id) => setApprovals((prev) => prev.filter((a) => a.id !== id))} />
                      </>
                    }
                    conversationId={activeStream?.convId || activeConvId}
                    agent={activeAgent}
                    messages={messages}
                    streamingText={streamingText}
                    streamingThinking={streamingThinking}
                    streamingTools={streamingTools}
                    streamingSteps={streamingSteps}
                    code={mode === 'code'}
                    media={activeStream?.media}
                    matchedSkills={matchedSkills}
                    isStreaming={isStreaming}
                    onStop={() => activeStream?.controller.abort()}
                    onSend={(text, files, ids, eyes) => void handleSend(text, files, ids, undefined, undefined, eyes)}
                    onResend={(m, text) => handleSend(text, m.attachments || [], [], undefined, m)}
                    artifacts={artifacts}
                    onOpenArtifact={(art, opts) => {
                      setActiveArtifact(art);
                      setArtifactFullscreen(Boolean(opts?.fullscreen));
                    }}
                    models={models}
                    selectedModel={selectedModel}
                    onSelectModel={chooseModel}
                    reasoningEffort={reasoningEffort}
                    onChangeEffort={chooseEffort}
                    executionMode={executionMode}
                    onChangeExecutionMode={chooseExecutionMode}
                    projects={projects}
                    selectedProjectId={selectedProjectId}
                    onSelectProject={(pid) => {
                      setSelectedProjectId(pid);
                      // A chat that exists moves at once, with its messages and its artifacts.
                      if (activeConvId && !activeAgent) api.updateConversation(activeConvId, { project_id: pid }).catch((e) => setNotices((n) => [...n, { id: `move-${Date.now()}`, level: 'error', message: e.message }]));
                    }}
                    skills={skills}
                  />
                )}
              </div>
              {terminal && activeConvId && !activeAgent && <TerminalPanel key={activeConvId} conversationId={activeConvId} onClose={() => setTerminal(false)} />}
            </div>
          )}

          {activeView === 'chat' && activeAgent && agentPanel && (
            <AgentSidePanel
              agent={activeAgent}
              agents={agents}
              models={models}
              projects={projects}
              skills={skills}
              version={agentsVersion + runsVersion + memoryVersion + sourcesVersion}
              onClose={() => setAgentPanel(false)}
              onOpenConversation={(id) => openConversation(id)}
              onOpenAgents={() => {
                setAgentsAt({ id: activeAgent.id });
                setActiveView('agents');
              }}
            />
          )}

          {activeView === 'agents' && (
            <AgentsView
              models={models}
              projects={projects}
              skills={skills}
              version={agentsVersion + runsVersion + memoryVersion + sourcesVersion}
              selected={agentsAt}
              building={building}
              onBuild={setBuilding}
              onCreated={async (conversationId) => {
                setBuilding(null);
                const [a, c] = await Promise.all([api.agents(), api.listConversations()]);
                setAgents(a.agents.filter((x) => x.status !== 'archived'));
                agentsRef.current = a.agents;
                setConversations(c.conversations);
                openConversation(conversationId);
              }}
              onOpenSkills={() => appStore.get().openPlugins('skills')}
              servers={mcpServers}
              onUpdateServers={setMcpServers}
              onUpdateSkills={setSkills}
              onOpenConversation={openFirst}
            />
          )}

          {activeView === 'projects' && (
            <ProjectsView
              openId={openProjectId}
              onOpen={setOpenProjectId}
              projects={projects}
              models={models}
              agents={agents}
              conversations={conversations}
              artifacts={artifacts}
              tasks={tasks}
              version={projectsVersion + runsVersion}
              onOpenArtifact={setActiveArtifact}
              onOpenConversation={(id) => openConversation(id)}
              onOpenTasks={() => setActiveView('tasks')}
              onRefresh={setProjects}
              onStartChat={(pid, text) => {
                setSelectedProjectId(pid);
                const own = projects.find((p) => p.id === pid)?.default_model;
                if (own && models.some((m) => m.fullId === own)) setSelectedModel(own);
                openConversation(null);
                if (text) setTimeout(() => window.dispatchEvent(new CustomEvent('openlab:insert-text', { detail: text })), 60);
              }}
            />
          )}

          {activeView === 'artifacts' && (
            <ArtifactsView
              artifacts={artifacts}
              conversations={conversations}
              agents={agents}
              projects={projects}
              onOpenConversation={(id) => openConversation(id)}
              onOpenArtifact={(art) => {
                setActiveArtifact(art);
              }}
              onDelete={async (art) => setArtifacts((await api.deleteArtifact(art.id)).artifacts)}
            />
          )}

          {activeView === 'tasks' && (
            <Screen title={tx('Tâches', 'Tasks')} width="max-w-5xl" testId="tasks">
              <Tabs
                label={tx('Tâches', 'Tasks')}
                value={tasksTab}
                onChange={setTasksTab}
                tabs={[
                  { id: 'tasks', label: tx('Planifiées', 'Scheduled') },
                  { id: 'watch', label: tx('Surveillance', 'Watching') },
                ]}
              />
              {tasksTab === 'tasks' ? (
                <TasksView tasks={tasks} agents={agents} projects={projects} models={models} skills={skills} proactivity={settings?.proactivity} locks={Boolean(accountStatus?.enabled)} onRefresh={setTasks} onOpenConversation={(id) => openConversation(id)} />
              ) : (
                <WatchPanel projects={projects} version={sourcesVersion} />
              )}
            </Screen>
          )}

          {activeView === 'goals' && (
            <MemoryView
              key={memoryFile}
              openPath={memoryFile}
              agents={agents}
              projects={projects}
              version={memoryVersion}
              enabled={settings?.capabilities?.memoryEnabled !== false}
              onOpenConversation={(id) => openConversation(id)}
            />
          )}

          {activeView === 'activity' && (
            <ActivityView
              approvals={approvals}
              onApprovalResolved={(id) => setApprovals((prev) => prev.filter((a) => a.id !== id))}
              version={runsVersion}
              inboxVersion={inboxVersion}
              sourcesVersion={sourcesVersion}
              memoryVersion={memoryVersion}
              searchesVersion={searchesVersion}
              agents={agents}
              onNewAgent={newAgent}
              onOpenConversation={(id) => openConversation(id)}
            />
          )}

          {activeView === 'design' && (
            <DesignView
              artifacts={artifacts}
              onUsePrompt={(prompt) => {
                openConversation(null);
                setTimeout(() => handleSend(prompt, [], [], null), 50);
              }}
              onSendToModel={async (conversationId, prompt) => {
                await openConversation(conversationId);
                handleSend(prompt, [], [], conversationId);
              }}
            />
          )}

          {activeView === 'plugins' && (
            <PluginsView
              key={pluginsTab.n}
              initialTab={pluginsTab.tab}
              mcpServers={mcpServers}
              connectors={connectors}
              skills={skills}
              agents={agents}
              onUpdateMCP={setMcpServers}
              onUpdateConnectors={setConnectors}
              onUpdateSkills={setSkills}
            />
          )}

          {activeView === 'chat' && inFolder && activeConvId && panel && !activeAgent && !activeArtifact && (
            <CodePanel conversationId={activeConvId} tools={[...messages.flatMap((m) => m.tool_calls || []), ...streamingTools]} busy={isStreaming} onClose={() => setPanel(false)} onTerminal={() => setTerminal(!terminal)} />
          )}

          {/* Right Artifact Panel */}
          {activeArtifact && (
            <ArtifactPanel
              artifact={activeArtifact}
              onClose={() => {
                setActiveArtifact(null);
                setArtifactFullscreen(false);
              }}
              fullscreen={artifactFullscreen}
              onToggleFullscreen={() => setArtifactFullscreen((f) => !f)}
              onSave={async (art, content) => {
                const { artifact } = await api.saveArtifact({ id: art.id, content });
                setArtifacts((prev) => [artifact, ...prev.filter((a) => a.id !== artifact.id)]);
                setActiveArtifact(artifact);
              }}
              onFix={async (art, error) => {
                // Its chat may be gone: a new one, in the same project, can still change it.
                if (!art.conversation_id) setSelectedProjectId(art.project_id || null);
                if (!art.conversation_id || activeConvId !== art.conversation_id) await openConversation(art.conversation_id || null);
                handleSend(
                  tx(
                    `L'artéfact « ${art.title} » (id="${art.id}") affiche cette erreur au rendu :\n\n${error}\n\nCorrige-le et renvoie le bloc complet avec le même titre et id="${art.id}".`,
                    `The artifact “${art.title}” (id="${art.id}") shows this error when rendering:\n\n${error}\n\nFix it and send back the complete block with the same title and id="${art.id}".`
                  ),
                  [],
                  [],
                  art.conversation_id || null
                );
              }}
            />
          )}
        </div>
      </div>

      <ImportChats open={importOpen} onClose={() => setImportOpen(false)} onOpenMemory={() => setActiveView('goals')} />

      {/* Plugins run only in the desktop window, never on a paired device. */}
      {typeof window !== 'undefined' && (window as any).electronAPI && <PluginHost />}

      {/* Instant Search Modal */}
      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} onSelectConversation={(id) => openConversation(id)} commands={commands} onOpenFile={(path) => (setMemoryFile(path), setActiveView('goals'))} />

      {/* First launch: pick a local model or add a cloud key (skipped for existing users). */}
      {settings && !settings.onboarding?.done && conversations.length === 0 && getCredentials().kind === 'app' && (
        <OnboardingWizard
          providers={providers}
          settings={settings}
          onLanguage={(language) => handleUpdateSetting('appearance', { ...settings.appearance, language })}
          onDone={async (model, list, choices) => {
            if (list) setProviders(list);
            const onboarding = { done: true, at: new Date().toISOString(), guide: 1 };
            const assistant = model ? { ...settings.assistant, defaultModel: model } : settings.assistant;
            if (model) setSelectedModel(model);
            const proactivity = choices && settings.proactivity ? { ...settings.proactivity, notify: { ...settings.proactivity.notify, quiet: choices.quiet } } : settings.proactivity;
            const budget = choices ? { blockPaidOverCap: true, ...settings.budget, monthlyCapUsd: choices.monthlyCapUsd } : settings.budget;
            setSettings({ ...settings, assistant, onboarding, proactivity, budget });
            // All at once: a state still on its way does not open this window again.
            await Promise.all([
              api.saveSetting('onboarding', onboarding),
              choices && api.saveSetting('proactivity', proactivity),
              choices && choices.monthlyCapUsd > 0 && api.saveSetting('budget', budget),
              model && api.saveSetting('assistant', assistant),
            ]);
            await loadModels();
            const a = choices?.assistant;
            if (!a) return;
            try {
              const star = catalog()[0];
              const { conversationId } = await addFromCatalog(star, { name: a.name, personality: a.personality, task: a.morning, proactivity: { level: a.level } as Agent['proactivity'] });
              await openFirst(conversationId, star.first);
            } catch (e: any) {
              setNotices((n) => [...n, { id: `assistant-${Date.now()}`, level: 'error', message: e.message || String(e) }]);
            }
          }}
        />
      )}

      {/* Someone who already used OpenLab: what changed, once. */}
      {settings && gate === 'open' && !settings.onboarding?.guide && (settings.onboarding?.done || conversations.length > 0) && getCredentials().kind === 'app' && (
        <WhatsNew
          onClose={guideSeen}
          onMemory={() => {
            guideSeen();
            setActiveView('goals');
          }}
          onNewAgent={() => {
            guideSeen();
            newAgent();
          }}
        />
      )}

      <ConfirmIdentity />
      {/* 2-Column Settings Modal */}
      {settings && (
        <SettingsModal
          open={settingsModal.open}
          initialTab={settingsModal.tab}
          onClose={() => setSettingsModal({ ...settingsModal, open: false })}
          settings={settings}
          models={models}
          onUpdateSetting={handleUpdateSetting}
          providers={providers}
          onUpdateProviders={(p) => {
            setProviders(p);
            loadModels();
          }}
          devices={devices}
          onUpdateDevices={setDevices}
          agents={agents}
          remoteInfo={remoteInfo}
          onUpdateRemoteInfo={setRemoteInfo}
          onLocked={() => {
            setSettingsModal((m) => ({ ...m, open: false }));
            setGate('locked');
          }}
          onOpenPluginsView={() => setActiveView('plugins')}
          onUseModel={(id) => {
            setSelectedModel(id);
            setSettingsModal((m) => ({ ...m, open: false }));
          }}
        />
      )}
    </div>
  );
}

export default App;
