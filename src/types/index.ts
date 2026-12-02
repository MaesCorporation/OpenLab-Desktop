export type AppMode = 'chat' | 'code';
export type NavView = 'chat' | 'projects' | 'artifacts' | 'tasks' | 'design' | 'plugins';

export interface ProviderConfig {
  id: string;
  name: string;
  type: string;
  base_url: string;
  /** Always empty when read from the backend; set only to send a new key. */
  api_key?: string;
  api_key_masked?: string;
  has_key?: boolean;
  enabled: boolean;
}

export interface AIModel {
  fullId: string;
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  isLocal: boolean;
  context: number;
  priceIn: number;
  priceOut: number;
  supportsReasoning?: boolean;
  hasKey?: boolean;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  output: string;
  isError?: boolean;
}

export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  textContent?: string;
  dataUrl?: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model?: string;
  provider?: string;
  tokens_in?: number;
  tokens_out?: number;
  cost_usd?: number;
  tool_calls?: ToolCallRecord[];
  attachments?: Attachment[];
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  project_id?: string | null;
  mode: AppMode;
  model: string;
  provider: string;
  reasoning_effort: 'Faible' | 'Moyen' | 'Élevé';
  execution_mode: 'Auto' | 'Demander' | 'Plan';
  icon_type: 'chat' | 'project' | 'task' | 'code';
  pinned: boolean;
  created_at: string;
  updated_at: string;
  messages?: Message[];
}

export interface ArtifactVersion {
  id: string;
  artifact_id: string;
  version: number;
  content: string;
  created_at: string;
}

export interface Artifact {
  id: string;
  conversation_id: string;
  message_id?: string;
  title: string;
  type: 'html' | 'react' | 'svg' | 'mermaid';
  language: string;
  current_version: number;
  created_at: string;
  updated_at: string;
  versions: ArtifactVersion[];
}

export interface ProjectDocument {
  id: string;
  project_id: string;
  filename: string;
  file_path: string;
  mime_type: string;
  chunks_count: number;
  created_at: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  system_prompt: string;
  default_model: string;
  folder_path: string;
  created_at: string;
  updated_at: string;
  documents: ProjectDocument[];
}

export interface MCPServer {
  id: string;
  name: string;
  transport: 'stdio' | 'sse' | 'http';
  command: string;
  args: string[];
  env: Record<string, string>;
  url: string;
  headers: Record<string, string>;
  enabled: boolean;
  auto_start: boolean;
  status: 'running' | 'stopped' | 'starting' | 'error';
  tools: Array<{ name: string; description?: string }>;
  resources: Array<{ uri: string; name?: string }>;
  prompts: Array<{ name: string; description?: string }>;
  logs: Array<{ ts: string; level: string; msg: string }>;
}

export interface Connector {
  id: string;
  name: string;
  category: string;
  description: string;
  config: Record<string, unknown>;
  permissions: Record<string, boolean>;
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'error';
  updated_at: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  triggers: string[];
  scripts: Array<{ name: string; command: string }>;
  connectors: string[];
  enabled: boolean;
  is_builtin: boolean;
  folder_path: string;
}

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  cron_expr: string;
  project_id?: string | null;
  model: string;
  enabled: boolean;
  last_run_at?: string | null;
  last_status: string;
  last_output: string;
  created_at: string;
}

/** A paired remote-control device (phone, other browser). */
export interface DeviceInfo {
  id: string;
  name: string;
  device_type: 'mobile' | 'browser';
  ip_address: string;
  user_agent: string;
  created_at: string;
  last_seen_at: string;
}

export interface RemoteInfo {
  enabled: boolean;
  ips: string[];
  port: number;
  listening: string[];
  tunnelUrl: string;
  /** How provider API keys are protected at rest. */
  keyStorage: 'os' | 'weak' | 'file';
}

export interface ToolApproval {
  id: string;
  conversationId?: string;
  tool: string;
  args: Record<string, unknown>;
  toolClass: 'read' | 'write' | 'gated';
  executionMode: 'Auto' | 'Demander' | 'Plan';
  createdAt: string;
}

export interface CodeDiffProposal {
  id: string;
  relativePath: string;
  fullPath: string;
  oldContent: string;
  newContent: string;
  summary: string;
  diff: Array<{ type: 'context' | 'add' | 'remove'; line: number; text: string }>;
  status: 'pending' | 'approved' | 'rejected';
}

export interface AppSettings {
  profile: {
    fullName: string;
    nickname: string;
    role: string;
    email: string;
    avatarInitials: string;
    avatarColor: string;
  };
  appearance: {
    theme: 'dark' | 'darker';
    accentColor: string;
    fontFamily: string;
    editorialFont: string;
    fontSize: 'small' | 'medium' | 'large';
    compactMode: boolean;
  };
  assistant: {
    globalInstructions: string;
    temperature: number;
    maxTokens: number;
    reasoningEffort: 'Faible' | 'Moyen' | 'Élevé';
    defaultModel: string;
    executionMode: 'Auto' | 'Demander' | 'Plan';
  };
  capabilities: {
    artifactsEnabled: boolean;
    codeExecutionEnabled: boolean;
    mcpEnabled: boolean;
    ragEnabled: boolean;
    voiceEnabled: boolean;
    webSearchEnabled: boolean;
  };
  notifications: {
    taskCompletion: boolean;
    soundEnabled: boolean;
    desktopAlerts: boolean;
  };
  privacy: {
    localOnlyMode: boolean;
    storeHistoryLocally: boolean;
    anonymizeLogs: boolean;
  };
  wellness: {
    lateNightReminder: boolean;
    breakIntervalMinutes: number;
  };
  remote: {
    enabled: boolean;
    tunnelProvider?: 'none' | 'cloudflare';
  };
  toolPermissions?: Record<string, 'always' | 'ask' | 'deny'>;
  codeWorkspace: {
    activeFolder: string;
    autoApproveReads: boolean;
    requireDiffApproval: boolean;
  };
}
