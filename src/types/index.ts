export type AppMode = 'chat' | 'code';
export type NavView = 'chat' | 'agents' | 'studies' | 'projects' | 'artifacts' | 'activity' | 'goals' | 'tasks' | 'design' | 'plugins';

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

export interface LocalModelJob {
  id: string;
  name: string;
  status: 'queued' | 'engine' | 'downloading' | 'verifying' | 'paused' | 'error';
  received: number;
  total: number;
  error: string;
}

/** Models downloaded and run by OpenLab itself (server/engine). */
/** Read on this computer and kept there. `vram` is 0 unless `kind` is 'dedicated'. */
export interface Hardware {
  os: string;
  arch: string;
  cpu: string;
  cores: number;
  ramTotal: number;
  ramFree: number;
  gpu: { kind: 'dedicated' | 'unified' | 'none' | 'unknown'; name: string; vram: number };
}

/** Will a model run well here? The speed is an estimate. */
export interface ModelFit {
  verdict: 'fits' | 'partial' | 'too-big';
  speed: 'fast' | 'ok' | 'slow' | '';
  need: number;
}

export interface LocalModelsState {
  hardware: Hardware | null;
  picks: { recommended: string | null; light: string | null; powerful: string | null };
  supported: boolean;
  engineInstalled: boolean;
  engineSize: number;
  freeBytes: number;
  totalRam: number;
  recommended: string;
  catalog: { id: string; name: string; repo: string; size: number; license: string; use: string; tools: boolean; vision: boolean; fit: ModelFit | null; installed: boolean }[];
  /** `vision`: it sees pictures; `sight`: bytes to download for it to see them, 0 when it already does or never will. */
  installed: { id: string; name: string; repo: string; size: number; vision: boolean; sight: number; fit: ModelFit | null }[];
  /** Speech-to-text model used by dictation. */
  voice: { id: string; name: string; size: number; license: string; installed: boolean };
  jobs: LocalModelJob[];
}

export interface AIModel {
  fullId: string;
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  isLocal: boolean;
  /** Context window in tokens, null when the provider does not say. */
  context: number | null;
  /** USD per million tokens; null = price unknown (never invented). */
  priceIn: number | null;
  priceOut: number | null;
  priceCacheRead?: number | null;
  /** USD for each request, whatever its length: a model at zero by token is not free with it. */
  priceRequest?: number;
  /** The longest answer, in tokens, when its provider says it. */
  maxOutput?: number | null;
  priceSource: 'local' | 'override' | 'openrouter' | 'openrouter-reference' | 'unknown';
  supportsReasoning?: boolean | null;
  /** The thinking levels this model really has; null when it has none or does not say. */
  reasoning?: { levels: string[]; default: string | null } | null;
  /** Local models: does it fit in this computer? */
  fit?: ModelFit | null;
  sizeBytes?: number;
  supportsTools?: boolean | null;
  supportsVision?: boolean | null;
  hasKey?: boolean;
}

export interface ProviderStatus {
  id: string;
  name: string;
  kind: 'local' | 'cloud';
  /** `disabled`: a local server that is not turned on in OpenLab. `detected`: it answers all the same. */
  status: 'online' | 'offline' | 'disabled' | 'no-key' | 'bad-key' | 'locked' | 'error';
  detected?: boolean;
  /** Models it offered the last time it answered. */
  known?: string[];
  error: string;
  count: number;
  hasKey: boolean;
}

/** Usage of one assistant message (server: messageUsage()). */
export interface MessageUsage {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  reasoning: number;
  estimated: boolean;
  costUsd: number | null;
  costKnown: boolean;
  costSource: 'local' | 'reported' | 'price' | 'unknown';
  priceSource: string;
  price: { in: number; out: number; cacheRead?: number | null; cacheWrite?: number | null } | null;
  latencyMs: number;
  firstTokenMs: number | null;
  tokensPerSec: number | null;
  rounds: number;
  toolsDisabled?: boolean;
}

export interface UsageAggregate {
  requests: number;
  tokens_in: number;
  tokens_out: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  cost_usd: number;
  local_tokens: number;
  api_tokens: number;
  estimated: number;
  unknown_cost: number;
}

export interface UsageGroupRow {
  provider: string;
  model?: string;
  is_local: number;
  requests: number;
  tokens_in: number;
  tokens_out: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  cost_usd: number;
  estimated: number;
  unknown_cost: number;
}

export interface UsageStats {
  period: 'day' | '7d' | '30d' | 'month' | 'all';
  summary: UsageAggregate;
  today: UsageAggregate;
  month: UsageAggregate;
  byDay: Array<{ day: string; local_tokens: number; api_tokens: number; cost_usd: number }>;
  byModel: UsageGroupRow[];
  byProvider: UsageGroupRow[];
}

export interface UsageDisplay {
  currency: 'USD' | 'EUR';
  /** The user picked it. Otherwise it follows the language. */
  currencyChosen?: boolean;
  /** User-entered rate (no network call). */
  eurPerUsd: number;
  showWidget: boolean;
  widgetCollapsed: boolean;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  output: string;
  isError?: boolean;
  /** How long it took, not counting the time to agree. */
  ms?: number;
  /** The user was asked first. */
  asked?: boolean;
  retry?: boolean;
  /** Answered by OpenLab instead of being sent: repeated, or too many. */
  guard?: string;
}

/** What is told above an answer. `thinking` is null when the model gave none. */
export interface AnswerTrace {
  ms: number;
  thinking: { ms: number; text?: string; cut?: boolean } | null;
  model?: string;
  tools?: ToolCallRecord[];
  /** Studies: how many, before the whole is read. */
  actions?: number;
}
/** Said by the model as done, while nothing recorded shows it. */
export interface Unconfirmed {
  kind: 'search' | 'file' | 'run' | 'send' | 'missing-file' | 'link' | 'figure';
  quote: string;
}
export type TraceLevel = 'hidden' | 'summary' | 'detailed';

export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  textContent?: string;
  /** The text was longer than what is sent. */
  truncated?: boolean;
  dataUrl?: string;
  width?: number;
  height?: number;
  /** Video: still pictures taken along it, and its length in seconds. */
  frames?: { time: number; dataUrl: string }[];
  duration?: number;
  /** A scanned document: its pages as pictures. */
  pages?: { n: number; dataUrl: string }[];
  /** A sound or a video: what is said in it, with the second it is said at. */
  speech?: { time: number; text: string }[];
  /** `unread`: there may be something in it, that nobody listened to; the note says why. */
  sound?: 'written' | 'silent' | 'none' | 'unread';
  /** What a model saw in it, kept for the next questions (server/ai/media.mjs). */
  seen?: { model: string; text: string };
  /** The original is kept on the computer: it opens again, and a program can work on it. */
  stored?: boolean;
  /** What could not be read in it. */
  note?: string;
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
  usage?: MessageUsage | null;
  attachments?: Attachment[];
  /** An agent spoke by itself: why, and what it cost. */
  meta?: {
    proactive?: boolean;
    why?: string;
    trigger?: string;
    runId?: string;
    costUsd?: number | null;
    notificationId?: string;
    actions?: { title: string; prompt: string }[];
    channel?: string;
    search?: SearchReport;
    trace?: AnswerTrace;
    unconfirmed?: Unconfirmed[];
    /** The files this answer made, or names again. */
    files?: MadeFile[];
    /** The thinking level of this answer, and the parameter that was really sent. */
    reasoning?: { level: string; sent: Record<string, unknown> };
    /** Extracts of the project that were given to the model. */
    documents?: { id: string; title: string; excerpt: string }[];
    /** What OpenLab's browser really did for this answer, from the tools (server/browser/report.mjs). */
    browser?: { pages: number; agreed: string[]; alone?: string[]; refused: string[]; ruled?: string[]; never: string[]; blocked: string[] };
  } | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  project_id?: string | null;
  mode: AppMode;
  model: string;
  provider: string;
  reasoning_effort: string;
  execution_mode: 'Auto' | 'Demander' | 'Plan';
  icon_type: 'chat' | 'project' | 'task' | 'code' | 'agent';
  pinned: boolean;
  /** Code: put away, still whole. */
  archived?: boolean;
  /** Code: the folder it works in. */
  folder?: string;
  agent_id?: string;
  agent_name?: string | null;
  agent_avatar?: string | null;
  agent_status?: Agent['status'] | null;
  /** Messages of an agent not read yet. */
  unread?: number;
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
  /** '' when its chat was deleted: `origin_title` says which one it was. */
  conversation_id: string;
  project_id?: string | null;
  origin_title?: string;
  /** `study:…` when a study made it. */
  message_id?: string;
  /** The study it comes from, while it exists. */
  study_id?: string | null;
  study_title?: string | null;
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
  /** Its file, when it was kept. */
  file_id?: string;
  /** false: kept in the project, never given to a model. */
  in_context: boolean;
  /** Recording of a voice note, or ''. */
  audio_id: string;
  created_at: string;
  updated_at: string;
}

export type ProjectStatus = 'active' | 'paused' | 'done';

export interface Project {
  id: string;
  name: string;
  description: string;
  goal: string;
  status: ProjectStatus;
  color: string;
  /** Last time something moved in it. */
  activity_at: string;
  system_prompt: string;
  default_model: string;
  folder_path: string;
  created_at: string;
  updated_at: string;
  documents: ProjectDocument[];
}

export interface ProjectEvent {
  at: string;
  event: string;
  subject: string;
  ref_id: string;
  detail: string;
  agent?: string;
}

export interface ProjectDetail {
  project: Project;
  conversations: { id: string; title: string; created_at: string; updated_at: string }[];
  artifacts: Artifact[];
  studies: StudySummary[];
  journal: ProjectEvent[];
}

export type StudyCheck = 'contains' | 'absent' | 'equals' | 'number' | 'human';

export interface StudyCase {
  id: string;
  prompt: string;
  check: StudyCheck;
  expected: string;
  tolerance: number;
}

/** Computed by the backend from the stored answers: no model decides it. */
export interface StudyMeasure {
  model: string;
  verdict: 'passed' | 'failed' | 'incomplete' | 'unmeasured';
  fragile: boolean;
  wanted: number;
  done: number;
  errors: number;
  checked: number;
  passed: number;
  rate: number | null;
  interval: [number, number] | null;
  questions: number;
  medianMs: number | null;
  costUsd: number | null;
  human: { wanted: number; good: number; bad: number };
  reasons: { kind: 'rate' | 'latency' | 'cost'; ok: boolean; value: number | null; limit: number }[];
}

export interface StudyDefinition {
  question: string;
  protocol: string;
  instruction: string;
  useDocuments: boolean;
  models: string[];
  turns: number;
  temperature: number;
  criteria: { minRate: number; maxMedianMs: number; maxCostUsd: number };
}

interface StudyBase extends StudyDefinition {
  id: string;
  project_id: string;
  title: string;
  status: 'draft' | 'running' | 'stopped' | 'done';
  message: string;
  frozen_at: string;
  frozen_hash: string;
  created_at: string;
  updated_at: string;
  /** Why it cannot run yet, or ''. */
  missing: string;
  wanted: number;
  measures: StudyMeasure[];
}

export interface StudySummary extends StudyBase {
  questions: number;
  done: number;
}

export interface StudyResult {
  id: string;
  model: string;
  case_id: string;
  turn: number;
  answer: string;
  error: string;
  latency_ms: number;
  cost_usd: number | null;
  sources: { id: string; title: string }[];
  rating: '' | 'good' | 'bad';
  /** null: only a person can tell. */
  passed: boolean | null;
}

export interface Study extends StudyBase {
  cases: StudyCase[];
  results: StudyResult[];
}

/** What an export of ChatGPT or Claude holds. Nothing is written yet. */
export interface ImportPreview {
  token: string;
  filename: string;
  size: number;
  source: 'chatgpt' | 'claude';
  conversations: {
    id: string;
    title: string;
    created_at: string;
    updated_at: string;
    messages: number;
    files: number;
    /** Other versions of the chat, after an edited question or a second answer. */
    branches: number;
    /** Key of its project, or ''. */
    group: string;
    /** erased: imported before, then deleted by the user. */
    state: 'new' | 'updated' | 'same' | 'erased';
    added: number;
  }[];
  /** `named` false: the export does not give the name of the project. */
  projects: { key: string; name: string; named: boolean; description: string; instructions: string; documents: { name: string; chars: number }[]; conversations: number; here: boolean }[];
  memories: string[];
  files: { present: number; absent: number };
  skipped: { what: string; why: string }[];
}

export interface ImportChoice {
  token: string;
  conversations: string[];
  projects: { key: string; name: string }[];
  groups: Record<string, string>;
  memories: number[];
  branches: boolean;
  files: boolean;
}

export interface ImportRecord {
  id: string;
  source: 'chatgpt' | 'claude';
  filename: string;
  at: string;
  undone_at: string;
  counts: { conversations: number; updated: number; messages: number; projects: number; documents: number; files: number; memories: number };
}

export interface ProjectPreview {
  token: string;
  exported_at: string;
  project: { name: string; description: string; goal: string; system_prompt: string };
  documents: { title: string; chars: number }[];
  conversations: { title: string; messages: number; updated_at: string }[];
  artifacts: { title: string; type: string; versions: number }[];
  studies: { title: string; answers: number; frozen: boolean }[];
  agents: string[];
  skipped: { what: string; why: string }[];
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
  /** What a local server can reach; null for one that is online. */
  box?: {
    closed: boolean;
    hosts: string[];
    folders: { path: string; write: boolean }[];
    /** Folders its command names, still closed. */
    wanted: string[];
    reached: { host: string; port: number; ok: number; why: string; count: number; last_at: string }[];
  } | null;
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
  /** Web search only: can the models really search now? */
  search?: { ready: boolean; code: string; message: string; engine: string; limited: boolean };
  engines?: { id: string; label: string; about: string; privacy: string; needsKey: boolean; needsUrl: boolean; needsBrowser?: boolean; limited: boolean }[];
  /** The engines OpenLab's browser can open, and whether this app has the browser (not on a server). */
  browserEngines?: { id: string; label: string }[];
  browserAvailable?: boolean;
}

/** What the searches of an answer gave. Made by the backend from what the tools returned. */
export interface SearchReport {
  status: 'ok' | 'empty' | 'failed' | 'blocked';
  engine: string;
  searches: number;
  message: string;
  sources: { title: string; domain: string; url: string }[];
}

export interface SearchEntry {
  id: number;
  at: string;
  agent_id: string;
  conversation_id: string;
  engine: string;
  query: string;
  status: 'ok' | 'empty' | 'error' | 'blocked' | 'duplicate' | 'stopped' | 'limit';
  results: number;
  latency_ms: number;
  cost_usd: number | null;
  detail: string;
}
export interface SearchesData {
  searches: SearchEntry[];
  today: { agent_id: string; engine: string; searches: number; found: number; cost_usd: number | null }[];
  stats: { engines: { engine: string; searches: number; found: number; latency_ms: number }[]; stopped: number };
  quota: { engine: string; used: number; limit: number; at: string } | null;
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
  /** Tools of OpenLab it asks for, named as in the form of an agent. */
  tools?: string[];
  /** What it still needs before it can be used. */
  missing?: string[];
  /** Comes from elsewhere. */
  external?: {
    origin: SkillOrigin;
    version: string;
    hash: string;
    level: 'low' | 'medium' | 'high';
    scripts: string[];
    files: number;
    install: { bins: string[]; how: string }[];
    homepage: string;
    everywhere: boolean;
    env: { name: string; required: boolean; set: boolean }[];
    missing: string[];
  };
}

export interface SkillOrigin {
  /** 'copy': one of the user's own, made from another skill. */
  type: 'clawhub' | 'github' | 'folder' | 'zip' | 'copy';
  of?: string;
  n?: number;
  rev?: number;
  name?: string;
  version?: string;
  from?: SkillOrigin;
  owner?: string;
  slug?: string;
  repo?: string;
  dir?: string;
  sha?: string;
  path?: string;
  file?: string;
  url?: string;
}
/** Where to read a skill: what the user typed, a folder, or an archive. */
export interface SkillSource {
  input?: string;
  type?: 'folder' | 'zip';
  path?: string;
  name?: string;
  dataBase64?: string;
  dir?: string;
}
export interface SkillChoice {
  label: string;
  source?: string;
  dir?: string;
}
export interface SkillFile {
  path: string;
  size: number;
  sha256: string;
  kind: 'skill' | 'script' | 'code' | 'text' | 'program' | 'binary';
  content?: string;
  cut?: boolean;
}
export interface SkillChange {
  path: string;
  kind: SkillFile['kind'];
  change: 'added' | 'changed' | 'removed';
  lines: DiffLine[] | null;
}
/** What a skill holds and could do, read from its files. A help to decide, never a guarantee. */
export interface SkillAbout {
  hash: string;
  scripts: string[];
  hosts: string[];
  folders: string[];
  can: string[];
  level: 'low' | 'medium' | 'high';
  label: string;
  signs: { kind: string; level: string; text: string }[];
  tools: string[];
  license: string;
  author: string;
  /** null: written here, or part of OpenLab. */
  origin: SkillOrigin | null;
  version: string;
  scan: SkillPreviewData['scan'];
}
export interface SkillText {
  id: string;
  name: string;
  text: string;
  /** Changed where it is; otherwise a change makes a copy, and `why` says so. */
  own: boolean;
  copy: boolean;
  why: string;
  versions: { n: number; at: string; author: string }[];
  about: SkillAbout;
}
export interface SkillPreviewData {
  token: string;
  id: string;
  name: string;
  description: string;
  version: string;
  license: string;
  compatibility: string;
  origin: SkillOrigin;
  hash: string;
  author: string;
  scan: { by: string; status: 'clean' | 'suspicious' | 'malicious' | 'unknown'; warnings: boolean; summary: string } | null;
  risk: { level: 'low' | 'medium' | 'high'; label: string; items: { kind: string; level: string; text: string; where: { file: string; line: number; text: string }[] }[]; hosts: string[]; folders: string[]; can: string[]; scripts: string[] };
  requires: { bins: string[]; anyBins: string[]; env: string[]; config: string[]; os: string[] };
  optionalEnv: string[];
  install: { bins: string[]; how: string }[];
  tools: string[];
  otherTools: string[];
  missing: string[];
  files: SkillFile[];
  update: { from: string; same: boolean; sensitive: boolean; changes: SkillChange[]; demands: { bins: string[]; env: string[]; tools: string[]; hosts: string[] } } | null;
  namesake: SkillOrigin | null;
}
export interface SkillLogEntry {
  id: number;
  at: string;
  skill_id: string;
  name: string;
  event: string;
  agent_id: string;
  detail: string;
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
  next_run_at?: string | null;
  last_status: string;
  last_output: string;
  created_at: string;
  timezone?: string;
  catch_up?: boolean;
  skill_ids?: string[];
  execution_mode?: 'Auto' | 'Demander' | 'Plan';
  timeout_ms?: number;
  max_attempts?: number;
  max_cost_usd?: number;
  notify_policy?: 'changes' | 'always' | 'errors' | 'never';
  agent_id?: string;
  /** The study this task follows, and the time of each check in minutes (0: a money limit only). */
  study_id?: string;
  study_minutes?: number;
}

/** First run of a task on a given day, and how many there are that day. */
export interface UpcomingRun {
  taskId: string;
  name: string;
  agent_id: string;
  at: string;
  times: number;
}

export interface AgentRun {
  id: string;
  kind: 'scheduled_task' | 'heartbeat' | 'event' | 'follow_up' | 'manual' | 'delegated';
  source_id: string;
  title: string;
  status: 'queued' | 'running' | 'waiting_approval' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
  trigger: string;
  scheduled_for: string | null;
  started_at: string | null;
  finished_at: string | null;
  next_retry_at: string | null;
  attempt: number;
  max_attempts: number;
  conversation_id: string;
  model: string;
  route_reason: string;
  output_text: string;
  nothing_new: boolean;
  unavailable: { name: string; reason: string }[];
  error_code: string;
  error_message: string;
  cost_usd: number | null;
  cost_estimated: number | null;
  parent_run_id: string | null;
  created_at: string;
  agent_id?: string;
}

/** One line of a run's journal. Secrets are removed by the server. */
export interface AgentRunStep {
  id: string;
  seq: number;
  type: 'model' | 'tool' | 'approval' | 'notification' | 'system';
  name: string;
  status: string;
  input_json_redacted: string;
  output_json_redacted: string;
  started_at: string;
  finished_at: string | null;
  error_message: string;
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
  /** Local network without Tailscale (plain HTTP, not encrypted). */
  lan?: boolean;
  /** Encrypted access through the user's Tailscale network. */
  tailscale?: { wanted: boolean; url: string; error: string; enableUrl: string };
  tunnelUrl: string;
  /** How provider API keys are protected at rest. */
  keyStorage: 'os' | 'weak' | 'file';
}

export interface ToolApproval {
  id: string;
  conversationId?: string;
  tool: string;
  args: Record<string, unknown>;
  toolClass: 'read' | 'write' | 'gated' | 'egress';
  executionMode: 'Auto' | 'Demander' | 'Plan';
  createdAt: string;
  /** Set when a run without a user asks: the request waits in Activity instead of the chat. */
  runId?: string | null;
  reason?: string;
  runTitle?: string;
  agentId?: string;
  agentName?: string;
  expiresAt?: string;
  /** false: this device cannot accept it (it holds a secret, or the user kept that right for the computer). */
  canAllow?: boolean;
  status?: 'pending' | 'approved' | 'denied' | 'expired' | 'executing' | 'executed' | 'failed';
  decidedAt?: string | null;
  decidedBy?: 'desktop' | 'paired_device' | 'telegram' | 'discord' | 'slack' | 'whatsapp' | null;
  result?: string;
}

/** A lasting permission, with its limits. `legacy`: an old "always allow" of a whole tool. */
export interface ToolGrant {
  id: string;
  tool: string;
  legacy: boolean;
  scope: 'global' | 'project' | 'task' | 'goal' | 'agent';
  scopeId?: string;
  scopeName: string;
  summary: string;
  usesCount: number | null;
  maxUses: number | null;
  expiresAt: string | null;
}

export interface GrantRequest {
  breadth: 'exact' | 'similar';
  scope: 'global' | 'project' | 'task' | 'agent';
  days: number;
  maxUses?: number;
}

/** A file changed in a Code session: proposed by its agent, or written by the user in the editor. */
export interface CodeChange {
  id: string;
  path: string;
  summary: string;
  author: 'agent' | 'you';
  /** The file did not exist before. */
  created: boolean;
  /** Null: too long to be compared. */
  lines: DiffLine[] | null;
  added: number;
  removed: number;
  status: 'pending' | 'approved' | 'rejected' | 'undone' | 'replaced';
  at: string;
  resolvedAt: string;
}
export interface CodeRun {
  id: string;
  kind: 'tests' | 'command';
  author: 'agent' | 'you';
  command: string;
  code: number;
  output: string;
  ms: number;
  at: string;
}
export interface CodeSession {
  folder: string;
  exists: boolean;
  changes: CodeChange[];
  runs: CodeRun[];
}
/** The open folder: what Git says of it, and how its tests are run. */
export interface CodeInfo {
  folder: string;
  exists: boolean;
  branch: string;
  testCommand: string;
  changed: number;
  commit: { hash: string; subject: string; at: string } | null;
}

export interface ProactivitySettings {
  paused: boolean;
  tasksPaused: boolean;
  maxParallel: number;
  approvalHours: number;
  deviceApprovals: 'all' | 'read' | 'none';
  egressHosts: string[];
  dailyCapUsd: number;
  retentionDays: number;
  routing: { mode: 'manual' | 'local' | 'cloud' | 'hybrid'; localModel: string; cloudModel: string; fallback: boolean };
  delegation: { enabled: boolean; maxPerRun: number; maxCostUsd: number; timeoutMs: number };
  heartbeat: {
    enabled: boolean;
    intervalMinutes: number;
    from: string;
    to: string;
    model: string;
    mode: 'observe' | 'act';
    maxActions: number;
    maxCostPerRunUsd: number;
    maxCostPerDayUsd: number;
  };
  notify: {
    quiet: { enabled: boolean; from: string; to: string };
    urgentBypass: boolean;
    maxPerHour: number;
    maxPerDay: number;
    digestHour: number;
  };
}

export interface InboxItem {
  id: string;
  kind: 'result' | 'approval' | 'error' | 'reminder' | 'insight' | 'budget' | 'system';
  title: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  count: number;
  run_id: string | null;
  conversation_id: string;
  payload: any;
  agent_id?: string;
  feedback?: string;
  dedupe_key?: string | null;
  source_type?: string;
  read_at: string | null;
  updated_at: string;
}

/** An agent: who it is, what it may use, and what it does by itself. */
export interface Agent {
  id: string;
  name: string;
  avatar: string;
  mission: string;
  personality: string;
  tool_notes: string;
  /** The finer settings, those of the Advanced page. */
  options: AgentOptions;
  /** What the form shows: sent back when saving, so that nothing written meanwhile is lost. */
  version: string;
  /** The same for each of its Markdown files. */
  versions: Record<string, string>;
  /** How much it thinks; '' is the default of its model. */
  reasoning?: string;
  model: string;
  fallback_model: string;
  /** What it answers with: its model, else the default one. '' when none fits. */
  effective_model?: string;
  locality: 'any' | 'local' | 'cloud';
  project_ids: string[];
  /** null: no limit of its own. */
  folders: string[] | null;
  tools: string[] | null;
  skill_ids: string[];
  execution_mode: 'Auto' | 'Demander' | 'Plan';
  shared_memory: boolean;
  daily_cap_usd: number;
  /** Web searches for one answer, at most. */
  max_searches: number;
  proactivity: { enabled: boolean; level: 'discreet' | 'balanced' | 'eager'; mode: 'observe' | 'act'; intervalMinutes: number; from: string; to: string; quiet: { enabled: boolean; from: string; to: string } };
  /** Instructions added to its mission. */
  system: string;
  flow: AgentBlock[];
  helpers: AgentHelper[];
  /** Group of tools → its rule. */
  perms: Record<string, ToolRule>;
  freedom: Freedom;
  conversation_id: string;
  template: string;
  status: 'active' | 'paused' | 'archived';
  created_at: string;
  /** Only from the agents screen. */
  waiting?: number;
  running?: number;
  failed?: boolean;
  last_activity?: string;
}

export type FreedomLevel = 'read' | 'ask' | 'free';
/** How far it goes alone, and the limits its user set. */
export interface Freedom {
  level: FreedomLevel;
  minutes: number;
  hosts: string[];
  recipients: string[];
  /** Euros a month, and the sites that may be paid. */
  pay: { cap: number; payees: string[] };
}
/** 'read' comes from older agents. */
export type ToolRule = 'deny' | 'ask' | 'read' | { rule: 'always'; hosts: string[]; folders: string[]; until: string };
export interface FreedomJournal {
  spent: number;
  actions: { id: string; at: string; author: string; tool: string; what: string; args: string; decision: 'allow' | 'ask' | 'deny'; reason: string; amount: number; payee: string; paid: boolean }[];
}

export type BlockKind = 'read' | 'search' | 'decide' | 'ask' | 'act' | 'tell';
/** One block of an agent: a sentence, and what does it. */
export interface AgentBlock {
  id: string;
  kind: BlockKind;
  text: string;
  /** '' : the model of the agent. */
  model: string;
  temperature: number | null;
  /** The specialist it is handed to, or ''. */
  helper: string;
  /** At the same time as the block before it. */
  together: boolean;
  /** A decision that answers no goes back to this earlier block, at most `times`. */
  back?: string;
  times?: number;
}
export interface AgentHelper {
  id: string;
  name: string;
  does: string;
  mission: string;
  model: string;
  /** isolated: it sees only what it is given. */
  context: 'shared' | 'isolated';
  on: boolean;
  personality?: string;
  /** When to call it, in words. */
  when?: string;
  /** null or nothing: all those of the agent. */
  tools?: string[] | null;
}
export interface AgentCase {
  question: string;
  check: 'contains' | 'absent' | 'equals' | 'number';
  expected: string;
}
export interface AgentOptions {
  language: string;
  tone: string;
  limits: string[];
  format: string;
  variables: { name: string; value: string }[];
  examples: { ask: string; answer: string }[];
  never: string[];
  /** For its user: never sent to a model. */
  model_note: string;
  /** What it looks at when it works by itself. */
  watch: string;
  /** null: the usual one of the model. */
  temperature: number | null;
  max_tokens: number;
  seed: number | null;
  auto: '' | 'cost' | 'speed' | 'quality';
  month_cap_usd: number;
  alert_pct: number;
  blocked_sites: string[];
  read_only: string[];
  /** Asks before what cannot be undone, even in full freedom. */
  confirm: boolean;
  tool_seconds: number;
  tries: number;
  together: boolean;
  keep_days: number;
  cite: boolean;
  zone: string;
  delegations: number;
  scenarios: AgentCase[];
}
export type DiffLine = { t: '+' | '-' | ' ' | '…'; text: string };
/** A Markdown file of an agent as it is on the screen, saved or not. */
export interface AgentFile {
  key: string;
  path: string;
  helper: string;
  exists: boolean;
  updatedAt: string | null;
  text: string;
  saved: string | null;
  /** What saving would change in it. */
  changes: DiffLine[] | null;
}
export interface AgentFileConflict {
  key: string;
  path: string;
  mine: string;
  theirs: string;
  /** The file was changed while OpenLab was not looking: already there when the page opened. */
  waiting?: boolean;
}
export interface AgentFiles {
  files: AgentFile[];
  versions: Record<string, string>;
  latest?: Record<string, string>;
  conflicts: AgentFileConflict[];
  /** Files changed elsewhere, that the fields follow. */
  followed: string[];
  spec?: Partial<Agent>;
}
/** What a model really takes; null when its server does not say. */
export interface ModelKnobs {
  temperature: boolean | null;
  seed: boolean | null;
  length: boolean | null;
  reasoning: boolean | null;
  why: { temperature?: string; seed?: string };
}
export interface AgentKnobs {
  model: string;
  models: Record<string, ModelKnobs>;
  picked: { model: string; reason: string } | null;
}
export interface AgentTracking {
  days: number;
  status: Agent['status'];
  total: number;
  ok: number;
  averageMs: number | null;
  costUsd: number;
  tasks: { name: string; kind: string; runs: number; ok: number; averageMs: number | null; costUsd: number; eachUsd: number }[];
  errors: { message: string; count: number; last: string; runId: string }[];
  refused: { at: string; tool: string; what: string; reason: string }[];
  refusedCount: number;
  budget: { cap: number; spent: number; today: number; alert: number; reached: boolean };
  runs: { id: string; title: string; kind: AgentRun['kind']; status: AgentRun['status']; at: string; ms: number | null; costUsd: number | null; model: string; error: string }[];
}
export interface AgentReplay {
  run: { id: string; title: string; status: AgentRun['status']; at: string; model: string; route: string; costUsd: number | null; error: string; output: string; prompt: string };
  actions: { seq: number; type: string; name: string; status: string; acts: boolean; at: string; ms: number | null; input: string; output: string; error: string }[];
  thoughts: { model: string; text: string; ms: number }[];
}
export interface AgentComparison {
  from: { n: number; note: string; at: string; mark: { ok?: number; total?: number } };
  to: { n: number; note: string; at: string; mark: { ok?: number; total?: number } };
  files: { key: string; name: string; there: boolean; lines: DiffLine[] | null }[];
  settings: { what: string; before: string; after: string }[];
}
export interface AgentVersion {
  n: number;
  note: string;
  created_at: string;
}
export interface AgentEvaluation {
  cases: AgentCase[];
  hash: string;
  frozen_at: string;
  results: { at: string; version: number; model: string; ok: number; total: number; costUsd: number | null; answers: { ok: boolean; answer: string; error: string }[] }[];
}
export interface AgentTrial {
  text: string;
  nothingNew: boolean;
  steps: { n: number; kind: BlockKind | ''; name: string; model: string; tools: string[]; text: string }[];
  refused: { tool: string; args: string }[];
  /** Figures of the answer that are in nothing it read. */
  stray: number[];
  costUsd: number | null;
  model: string;
  ms: number;
}
export interface AgentStoredDraft {
  id: string;
  updated_at: string;
  spec: any;
}

export interface AgentDecision {
  id: number;
  agent_id: string;
  at: string;
  trigger: string;
  action: 'noop' | 'prepare' | 'notify' | 'ask' | 'act' | 'snooze';
  reason: string;
  outcome: 'told' | 'acted' | 'quiet' | 'unsure' | 'muted' | 'limit' | 'cooldown' | 'budget' | 'refused' | 'proposed';
  confidence: number | null;
  cost_usd: number | null;
}

export interface AgentDetail {
  agent: Agent;
  goals: Goal[];
  items: TrackedItem[];
  memories: Memory[];
  proposed: Memory[];
  tasks: ScheduledTask[];
  sources: EventSource[];
  grants: ToolGrant[];
  runs: AgentRun[];
  channels: { channel: string; label: string; kind: 'private' | 'group'; title: string }[];
  decisions: AgentDecision[];
  check: { nextAt: string | null; lastAt: string | null; checks: number; quiet: number; told: number; slower: number } | null;
  cost: { today: number; month: number };
}

export interface WorkspaceStatus {
  enabled: boolean;
  path: string;
  missing: boolean;
  since: string | null;
  backup: string;
  files: { path: string; size: number; updatedAt: string; problem: string }[];
}
export interface WorkspaceFile {
  path: string;
  content: string;
  hash: string;
  problem: string;
  updatedAt?: string | null;
}

export interface ChannelStatus {
  id: string;
  label: string;
  /** telegram, discord, slack or whatsapp. */
  kind?: string;
  /** Set on the bot of one agent, which answers as that agent only. */
  agentId?: string;
  agentName?: string;
  enabled: boolean;
  configured: boolean;
  linked: boolean;
  ownerName: string;
  details: boolean;
  approve: boolean;
  code: { value: string; expiresAt: string } | null;
  link?: { url: string; expiresAt: string } | null;
  botName?: string;
  error: string;
  ignored: number;
  /** Only for the channels that need an address of their own. */
  webhook?: { path: string; verifyToken?: string };
}
export interface ChannelsData {
  channels: ChannelStatus[];
  sessions: { id: string; channel: string; kind: 'private' | 'group'; title: string; agent_id: string; agent_name: string | null; allowed: boolean; members: 'owner' | 'all'; updated_at: string }[];
  log: { channel: string; at: string; direction: 'in' | 'out'; event: string; detail: string }[];
  waiting: number;
}

export interface Goal {
  id: string;
  title: string;
  description: string;
  status: 'active' | 'paused' | 'completed' | 'abandoned';
  project_id: string | null;
  agent_id?: string;
}

export interface TrackedItem {
  id: string;
  goal_id: string | null;
  goal_title?: string | null;
  goal_status?: string | null;
  kind: 'commitment' | 'follow_up' | 'reminder' | 'waiting_for' | 'project_task';
  title: string;
  details: string;
  status: 'open' | 'waiting' | 'blocked' | 'done' | 'cancelled';
  due_at: string | null;
  next_check_at: string | null;
  action: 'notify' | 'run';
  prompt: string;
  agent_id?: string;
}

export interface Memory {
  id: string;
  kind: string;
  content: string;
  sensitive: boolean;
  source_type: string;
  source_id: string;
  supersedes_id: string | null;
  agent_id?: string;
  project_id?: string;
  created_at: string;
}

export interface MemoryData {
  goals: Goal[];
  items: TrackedItem[];
  memories: Memory[];
  proposed: Memory[];
}

export interface EventSource {
  id: string;
  kind: 'rss' | 'http' | 'file' | 'github';
  name: string;
  config: { url?: string; path?: string; repo?: string; what?: string[] };
  enabled: boolean;
  poll_interval_ms: number;
  action: 'inbox' | 'notify' | 'run';
  prompt: string;
  project_id: string | null;
  agent_id?: string;
  next_poll_at: string | null;
  last_polled_at: string | null;
  last_error: string | null;
  errors: number;
  events_count: number;
}

export interface WatchedEvent {
  id: string;
  source_name: string;
  title: string;
  url: string;
  detected_at: string;
  status: 'new' | 'processed' | 'ignored' | 'failed';
}

export interface SourcesData {
  sources: EventSource[];
  events: WatchedEvent[];
  hasGithubToken: boolean;
}

export interface AgentHealth {
  paused: boolean;
  /** The engine alone (not the window), measured since the last look. */
  resources: { cpuPercent: number; memoryMb: number; modelCallsToday: number; onlineCallsToday: number };
  tasksPaused: boolean;
  startedAt: string;
  runs: { queued: number; running: number; waiting_approval: number };
  failed: { id: string; title: string; status: string; finished_at: string; error_message: string }[];
  next: { what: 'task' | 'item'; title: string; at: string }[];
  heartbeat: { enabled: boolean; mode: string; nextAt: string | null; checks: number; quiet: number; asked: number; refused: number; costToday: number };
  sources: { id: string; name: string; last_error: string; errors: number; next_poll_at: string }[];
  notifications: { waiting: number; failed: number; sent: number; read: number; useless: number };
  expiringApprovals: number;
  cost: { today: number; reserved: number; dailyCap: number; month: number; monthlyCap: number };
  providers: { provider: string; why: string }[];
  mcp: string[];
  telegram: string;
}

export interface TelegramStatus {
  hasToken: boolean;
  enabled: boolean;
  linked: boolean;
  chatName: string;
  botName: string;
  details: boolean;
  approve: boolean;
  link: { url: string; expiresAt: string } | null;
  error: string;
  ignored: number;
}

export interface AppSettings {
  /** What the user marked in the Library: « file:… », « artifact:… », « task:… ». */
  library?: { favorites: string[] };
  profile: {
    fullName: string;
    nickname: string;
    role: string;
    email: string;
    avatarInitials: string;
    avatarColor: string;
  };
  appearance: {
    theme: 'dark' | 'light' | 'system' | 'darker';
    accentColor: string;
    fontFamily: string;
    editorialFont: string;
    fontSize: 'small' | 'medium' | 'large' | 'xlarge';
    compactMode: boolean;
    /** The thinking and the actions above the answers. */
    traces?: TraceLevel;
    highContrast?: boolean;
    reduceMotion?: boolean;
    language?: 'fr' | 'en';
  };
  assistant: {
    globalInstructions: string;
    temperature: number;
    maxTokens: number;
    reasoningEffort: string;
    /** The level chosen for each model, by its full id. */
    reasoningByModel?: Record<string, string>;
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
    /** Missing in older databases: on. */
    memoryEnabled?: boolean;
  };
  notifications: {
    taskCompletion: boolean;
    soundEnabled: boolean;
    desktopAlerts: boolean;
  };
  privacy: {
    localOnlyMode: boolean;
    storeHistoryLocally: boolean;
  };
  proactivity?: ProactivitySettings;
  wellness: {
    lateNightReminder: boolean;
    breakIntervalMinutes: number;
  };
  remote: {
    enabled: boolean;
    lan?: boolean;
    tailscale?: boolean;
    tunnelProvider?: 'none' | 'cloudflare';
  };
  toolPermissions?: Record<string, 'always' | 'ask' | 'deny'>;
  budget?: { monthlyCapUsd: number; blockPaidOverCap: boolean; alerted?: { month: string; level: number } };
  modelPrices?: Record<string, { in: number; out: number; cacheRead?: number; cacheWrite?: number }>;
  pricing?: { useOpenRouterReference?: boolean };
  usageDisplay?: UsageDisplay;
  rag?: { embeddings: 'hash' | 'ollama'; ollamaModel: string };
  /** `guide`: the last "what changes" that was shown. */
  onboarding?: { done: boolean; at?: string; guide?: number };
  /** Action id → key combination ("Ctrl+N"). Missing = default. */
  shortcuts?: Record<string, string>;
  codeWorkspace: {
    activeFolder: string;
    autoApproveReads: boolean;
    requireDiffApproval: boolean;
  };
}

/** A skill of the ClawHub catalogue. `ref` is what the skill preview reads. */
export interface CatalogSkill {
  ref: string;
  name: string;
  summary: string;
  owner: string;
  source: 'clawhub' | 'github';
  official: boolean;
  /** null: the source does not say. */
  downloads: number | null;
  stars: number | null;
  updatedAt: string;
  topics: string[];
  /** Its own catalogue has a doubt about it. */
  doubt: boolean;
  url: string;
}

/** An MCP server of the official registry that OpenLab can add without a typed command. */
export interface CatalogMcp {
  id: string;
  name: string;
  description: string;
  version: string;
  website: string;
  owner: string;
  updatedAt: string;
  downloads: number | null;
  stars: number | null;
  kind: 'remote' | 'npm';
  transport?: 'http' | 'sse';
  url?: string;
  package?: string;
  fields: { name: string; description: string; required: boolean; secret: boolean }[];
}

// --- Studies led by a team ---

export type ResearchLevel = 'quick' | 'balanced' | 'deep';
export interface ResearchRole {
  role: string;
  name: string;
  does: string;
  mission: string;
  /** The result expected of it, in one sentence. */
  gives?: string;
  /** English words of its trade, for the public catalogues; never the subject. */
  words?: string[];
  /** Of a detailed card: 3 to 7 steps, what it checks, where it stops, the kinds of sources it prefers. */
  method?: string[];
  checks?: string[];
  limits?: string;
  sources?: string[];
  refs?: SpecialistRef[];
}
/** A page a search found and the user validated. */
export interface SpecialistRef {
  title: string;
  url: string;
  found?: string;
}
export interface SpecialistCase {
  question: string;
  check: 'contains' | 'absent' | 'equals' | 'number';
  expected: string;
}
/** What a model did in four short trials, with their date (server/ai/probe.mjs). */
export interface ModelProbe {
  at: string;
  state: 'tested' | 'degraded';
  json: boolean;
  tools: boolean;
  follows: boolean;
  sums: boolean;
  ms: number;
}
/** What an agent of the user would not have in a study, with the reason and how to settle it. */
export interface AgentLack {
  agent_id: string;
  name: string;
  items: { name: string; reason: string; fix: string }[];
}
/** The same questions with the specialist and without it, compared by the code. */
export interface SpecialistTrial {
  at: string;
  model: string;
  with: number;
  without: number;
  total: number;
  verdict: 'better' | 'same' | 'worse' | 'incomplete';
  costUsd: number | null;
  answers: Record<'with' | 'without', { ok: boolean; answer: string; error: string }>[];
}
/** One of “My specialists”. */
export interface ResearchSpecialist extends Omit<ResearchRole, 'role'> {
  id: string;
  documents: { name: string; size: number }[];
  cases: SpecialistCase[];
  trial: SpecialistTrial | null;
  created_at: string;
  updated_at: string;
}
export interface ResearchProposal {
  /** One thing of its own only: an angle to search from, not an agent of a trade. */
  angle?: boolean;
  kind: 'existing' | 'created';
  why: string;
  miss: string;
  member: ResearchDraftMember;
  /** The bases it would search, chosen by the code, and their names. */
  sources?: string[];
  bases?: string[];
}
/** A skill or an MCP server that a specialist could work with. `outside`: not on this computer yet. */
export interface ResearchExtra {
  state: 'installed' | 'outside';
  name: string;
  id?: string;
  summary?: string;
  ref?: string;
  url?: string;
  tools?: number;
  /** `answers`, `silent`: only once the user pressed « Tester ». */
  answer?: 'key' | 'answers' | 'untested' | 'silent';
  entry?: CatalogMcp;
}
export interface ResearchExtras {
  /** May a search leave this computer? */
  can: boolean;
  words: string[];
  found: Record<string, { skill?: ResearchExtra; mcp?: ResearchExtra }>;
  errors: string[];
  /** The MCP servers that run now. */
  running: string[];
}
export interface ResearchAdvice {
  state: 'proposed' | 'none' | 'unusable' | 'silent' | 'no-model';
  said: string;
  proposals: ResearchProposal[];
  questions?: ResearchQuestion[];
}
/** Asked before the launch, only when the answer changes the result; the first answer is the one supposed without a word. */
export interface ResearchQuestion {
  q: string;
  answers: string[];
}
export interface ResearchDraftMember extends ResearchRole {
  agent_id?: string;
  /** What an agent of the user is asked here; none: to search. Producing is taking the place of the writer or of the developer. */
  duty?: 'review' | 'advise';
  /** One of “My specialists”. */
  spec_id?: string;
  model?: string;
  reasoning?: string;
  /** Its own level; none: the one of the study. */
  level?: FreedomLevel | '';
  /** Groups of tools given to it; none: the box. */
  tools?: string[];
  perms?: Record<string, ToolRule>;
  /** The bases it prefers. */
  sources?: string[];
  /** Installed skills the user attached to it, two at most: only their words. */
  skills?: { id: string; name: string }[];
  /** Its MCP server: the read-only tools of this one, and of no other. */
  mcp?: { id: string; name: string };
}
export interface ResearchMember extends ResearchRole {
  key: string;
  agent_id?: string;
  spec_id?: string;
  model: string;
  reasoning: string;
  level?: FreedomLevel | '';
  tools?: string[];
  perms?: Record<string, ToolRule>;
  sources?: string[];
  skills?: { id: string; name: string }[];
  mcp?: { id: string; name: string };
}
export interface ResearchCatalog {
  base: ResearchRole[];
  experts: ResearchRole[];
  mine?: ResearchSpecialist[];
  teams: { id: string; name: string; team: ResearchDraftMember[] }[];
  recipes?: ResearchRecipe[];
  /** Seconds a step really takes with a model on this computer, from the last studies. */
  pace?: Record<string, number>;
  /** Seconds each kind of result really took, by `recipe|model`. */
  timed?: Record<string, number>;
  /** What a call of a study reads and writes, measured here. null: too few of them. */
  tokens?: { read: number; wrote: number } | null;
}
/** A kind of result (server/research/recipes). */
export interface ResearchRecipe {
  id: string;
  name: string;
  help: string;
  gives: string;
  ask: { id: string; text: string; hint: string }[];
  specialists: string[];
  level: ResearchLevel | '';
  outline: boolean;
  validate: boolean;
  /** Its place among the results to tick at the launch, from 1; 0: under them. */
  place?: number;
  /** Who could help with this kind of result, and why: joins on a click. */
  suggests?: { role: string; why: string }[];
  limits: string;
  /** A recipe of the user or from a file, with the specialists of their own and the sources it names. */
  shared?: boolean;
  mine?: string[];
  sources?: string[];
}
/** The library of sources (server/research/library.mjs). */
export interface LibraryItem {
  id: number;
  kind: 'web' | 'document';
  title: string;
  url: string;
  base: string;
  published: string;
  read_at: string;
  card: string;
  collection: string;
  tags: string;
  private: boolean;
  kept: boolean;
  shared: boolean;
  valid: boolean;
  reliability: '' | 'official' | 'scientific' | 'press' | 'commercial' | 'unknown';
  doaj: boolean;
  uses: { id: string; title: string }[];
}
export interface SourceLibraryView {
  offer: boolean;
  meaning: boolean;
  meaningReady: boolean;
  total: number;
  collections: string[];
  items: LibraryItem[];
  added?: number;
}

/** A recipe as data (server/research/recipe-file.mjs): what is kept, exported and imported. */
export interface ResearchSharedRecipe {
  name: string;
  description: string;
  language: 'fr' | 'en';
  questions: { text: string; hint?: string }[];
  parts: { title: string; asks: string[] }[];
  facts: string[];
  specialists: string[];
  sources: string[];
  format: 'report' | 'slides';
  checks: string[];
  version: string;
  author: string;
}
/** A recipe before it is kept: what it names and is not here, and what was left out of a study. */
export interface RecipeDraft {
  id?: string;
  recipe: ResearchSharedRecipe;
  missing: { kind: 'specialist' | 'source'; name: string; suggestion: string }[];
  left: string[];
}
/** A fact of a study (server/research/facts.mjs). `value`: null for a sentence without a figure; `shown`: with its unit. */
export interface ResearchFact {
  n: number;
  label: string;
  value: number | null;
  unit: string;
  shown: string;
  date: string;
  sources: number[];
  passage: string;
  status: 'checked' | 'unverified' | 'hypothesis';
  why: string;
  version: number;
  /** Its value before the last change, as it is read; '' when it never changed. */
  was: string;
  /** `sum`: a total, worked out by the code from other facts. */
  how: string;
}
/** A figure that a document says and that is not the same now. */
export interface ResearchDueChange {
  n: number;
  label: string;
  old: string;
  now: string;
  version: number;
  sum: boolean;
  status: ResearchFact['status'];
  why: string;
  sources: number[];
  date: string;
}
/** Place by place, what an update would do. `asks`: the user changed the same place, or the code is not sure. */
export interface ResearchDifference {
  count: number;
  changes: ResearchDueChange[];
  lost: string[];
  files: {
    name: string;
    kind: 'file' | 'page' | 'screen';
    version: number;
    broken: boolean;
    places: { where: string; before: string; after: string; read: boolean }[];
    asks: { id: string; where: string; mine: string; now: string; why: 'hand' | 'doubt' }[];
  }[];
}
/** `due`: a figure it says changed. `last`: what its last update left to the user. */
export interface ResearchLiving {
  due?: { count: number; changes: ResearchDueChange[]; files: { name: string; kind: string; count: number }[] } | null;
  last?: { at: string; read: string[]; mended?: string[]; notes: string[]; lost: string[] };
}
export interface OutlinePart {
  title: string;
  asks: string[];
}
/** What the user chose on the launch screen. */
export interface RecipeChoice {
  id: string;
  answers: Record<string, string>;
  outline?: OutlinePart[];
}
export interface SheetField {
  key?: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'yesno' | 'choice';
  choices?: string[];
}
/** The construction sheet of a prototype, validated before anything is built. */
export interface BuildSheet {
  form?: undefined;
  name: string;
  goal: string;
  who: string;
  site: boolean;
  accent: string;
  data: { one: string; many: string; fields: SheetField[] };
  screens: { id?: string; title: string; kind: string; why?: string; cites?: number[] }[];
  choices: { what: string; why: string; cites: number[] }[];
}
export interface AppTable {
  key: string;
  one: string;
  many: string;
  fields: { key?: string; label: string; type: 'text' | 'long' | 'number' | 'money' | 'date' | 'time' | 'yesno' | 'choice' | 'link'; choices?: string[]; to?: string; required?: boolean; min?: number; max?: number }[];
}
/** A rule, a computed value, an action or a figure of an application: its name, and how it is worked out. */
export interface AppPart {
  key?: string;
  table?: string;
  label: string;
  how: string;
  type?: 'text' | 'number' | 'money' | 'date' | 'time' | 'yesno';
  /** Carried out by common code: only the server reads what is in it. */
  form?: object;
  /** Examples to agree to, in plain words. They judge what is built. */
  says?: string[];
  /** The sentence the person wrote, before it was read again: `says` then starts by saying it. */
  was?: string;
  /** No sure example was found: the person is asked to check the sentence. */
  asked?: boolean;
}
/** The construction sheet of a complete application. */
export interface AppSheet {
  form: 'application';
  name: string;
  goal: string;
  who: string;
  /** Nothing came from the model: a general sheet. */
  plain?: boolean;
  tables: AppTable[];
  screens: { key: string; title: string; kind: 'home' | 'list' | 'agenda'; table?: string }[];
  roles: { key?: string; label: string; can: 'all' | 'write' | 'read' }[];
  rules: AppPart[];
  computed: AppPart[];
  actions: AppPart[];
  indicators: AppPart[];
  /** Proposed, then set aside: it cannot be built from these data. */
  refused?: { label: string; how: string; why: string }[];
  /** Two rules that no line can follow together. */
  clashes?: { a: string; b: string }[];
  /** How it is made, when the person chose it. Absent: OpenLab chooses, from a trial of the model. */
  way?: 'guided' | 'supple' | 'free';
  out: string[];
  /** What the team supposed. `asked`: what it said before the person corrected it. */
  assumed?: { what: string; asked?: string }[];
  /** The need said again by the product manager. */
  need?: string;
  /** What the contradictor doubts, before anything is built. */
  remarks?: { where: string; what: string }[];
  /** What it must accept or refuse, written without seeing the rules. `gap`: the sheet does otherwise. */
  real?: { said: string; refused: boolean; words?: string; gap?: string; meant?: boolean }[];
  choices: { what: string; why: string; cites: number[] }[];
}
/** An application that a study made, and what can be done with it here. */
export interface MadeApplication {
  title: string;
  version: number;
  done: boolean;
  /** Start, data kept and tests were proved. Otherwise `missing` says why. */
  complete: boolean;
  missing: string[];
  /** Real cases that did not go as they must: to be corrected, or meant by the person. */
  gaps: { said: string; refused: boolean; why?: string }[];
  /** What someone who discovers its screens did not understand: said by a model, not by a person. */
  beginner?: { where: string; what: string }[];
  /** What came of the last correction or change. */
  mended?: { said?: string; ok: boolean; why?: string; changed?: string[] };
  ready: boolean;
  running: boolean;
  window: boolean;
  folder: boolean;
}
/** One of the results that were ticked, where it stands and what it gave. */
export interface ResearchOutcome {
  /** Said by the code alone: what was checked, on everything asked at the start. '' while it is not over. */
  verdict?: 'verified' | 'partial' | 'unproved' | 'blocked' | '';
  lines?: { done: number; total: number; left: string[] } | null;
  /** `report` for the usual report, else the id of its recipe. */
  id: string;
  name: string;
  state: 'waiting' | 'running' | 'sheet' | 'paused' | 'done' | 'part' | 'failed' | 'left';
  why: string;
  /** What its recipe says of its own work, one line each. */
  progress: string[];
  /** The kind of step it is at. */
  doing: string;
  files: MadeFile[];
  page: { title: string } | null;
  application: MadeApplication | null;
  /** The study that makes it: this one, or a small one of its own. '': not begun. */
  study: string;
  due: boolean;
}
export interface ResearchStep {
  id: string;
  kind: 'search' | 'work' | 'answer' | 'calc' | 'critique' | 'reply' | 'verify' | 'section' | 'change' | 'proof' | 'cross' | 'sheet' | 'build' | 'try' | 'fix' | 'point' | 'hand' | 'result';
  /** The result this step makes, and its name. */
  result?: string;
  title?: string;
  member: string;
  state: 'waiting' | 'running' | 'done' | 'skipped' | 'failed';
  error?: string;
  /** When it began, and how long it took. */
  at?: string;
  ms?: number;
}
export interface ResearchEvent {
  id: number;
  at: string;
  kind: 'plan' | 'status' | 'note' | 'search' | 'source' | 'instruction' | 'answer' | 'disagreement' | 'check' | 'user' | 'file' | 'run' | 'action' | 'error' | 'report';
  author: string;
  target: string;
  body: string;
  data: { tool?: string; ok?: boolean; fault?: string; detail?: string; sources?: number[]; event?: number; status?: 'open' | 'settled'; by?: string; decision?: string; results?: number; error?: string; state?: SearchState; bases?: { id: string; name: string; results: number; error: string; state?: SearchState }[]; claims?: ResearchClaim[]; run_id?: string; trace?: AnswerTrace; files?: MadeFile[] };
}
/** What a real request proved: it left and an answer came, it left for nothing, or it never left. */
export type SearchState = 'answered' | 'failed' | 'unsent';
/** A search engine asked to prove one is human. `end`: what the user chose, or `none`. */
export interface HumanCheck {
  engine: string;
  name: string;
  others: { id: string; name: string }[];
  at: number;
  end?: 'done' | 'other' | 'without' | 'none';
  over?: boolean;
}
export interface ResearchClaim {
  text: string;
  cites: number[];
  by: string;
  status: 'verified' | 'contradicted' | 'unverified';
  why: string;
}
export interface ResearchSource {
  n: number;
  kind: 'web' | 'document';
  title: string;
  url: string;
  snippet: string;
  was_read: boolean;
  found_by: string;
  status: 'added' | 'checked' | 'doubtful';
  at: string;
  /** The base it comes from, when it is not the web; its date; when its text was read, and whether it is only a summary. */
  base?: string;
  published?: string;
  read_at?: string;
  extent?: '' | 'read' | 'full' | 'summary';
  /** Above 0: taken from the library of sources, not read again. */
  library_id?: number;
  doi?: string;
}
/** Where a study can search besides the web (server/research/sources). */
export interface ResearchBase {
  id: string;
  name: string;
  family: string;
  about: string;
  privacy: string;
  /** Added by the user: '' for those of OpenLab. */
  own: '' | 'rss' | 'site' | 'folder' | 'mcp';
  where?: string;
  words?: string;
  key: { name: string; url: string; optional: boolean; has: boolean } | null;
  options: { id: string; label: string; placeholder: string; value: string }[];
  on: boolean;
  /** Its key or its address is not filled in yet. */
  missing: boolean;
  /** Written from its documentation only: nobody has tried it for real yet. */
  untried: boolean;
  last_ok: string;
  last_error: string;
  last_error_at: string;
}
export interface ResearchBases {
  bases: ResearchBase[];
  /** Read-only tools of the MCP servers that are running. */
  tools: { name: string; label: string }[];
  localOnly: boolean;
}
export type ResearchBaseBrief = Pick<ResearchBase, 'id' | 'name' | 'about' | 'privacy' | 'family'>;
export interface ResearchSummary {
  id: string;
  project_id: string;
  title: string;
  status: 'draft' | 'running' | 'paused' | 'stopped' | 'done';
  /** The plan of a model, or the construction sheet of a prototype. */
  awaiting: '' | 'plan' | 'sheet';
  level: ResearchLevel;
  spent_usd: number;
  cost_unknown: boolean;
  cap_usd: number;
  elapsed_ms: number;
  created_at: string;
  finished_at: string;
  updated_at: string;
  team: string[];
  /** Over, and someone could not work. */
  undone?: boolean;
  /** The study a result was made from. */
  from_id?: string;
  from_title?: string | null;
  /** A figure it says changed: it can be updated. */
  due?: boolean;
  /** The kinds of results it gives, by their recipe. */
  gives?: string[];
}
/** The questions of a study and what answers them, decided by the code from the sources kept. `said`: exact passages. */
export interface ResearchCoverage {
  asks: { q: string; part?: string; searches: string[]; state?: 'none' | 'partial' | 'covered' | 'disputed'; why?: string; cites?: number[]; said?: { n: number; text: string }[] }[];
  /** How many rounds of searches were made, for the study or for each part. */
  rounds: Record<string, number>;
  /** The documents of the user that do not give the same figure. */
  gaps?: { a: { n: number; text: string }; b: { n: number; text: string } }[];
}
/** A sentence of the report beside its source. `verdict`: found by the code, confirmed or contradicted by a model. */
export interface ReportCheck {
  text: string;
  cites: number[];
  verdict: 'found' | 'confirmed' | 'contradicted' | 'unverified';
  why: '' | 'none' | 'computed' | 'unread' | 'figure' | 'places' | 'words' | 'language' | 'absent' | 'disagree' | 'nowhere' | 'unjudged' | 'quantity';
  /** What was read of each source: 600 characters at most. */
  read: { n: number; text: string }[];
}
export interface ResearchStudy extends Omit<ResearchSummary, 'team'> {
  freedom: Freedom;
  question: string;
  parent_id: string;
  /** Who leads: the code, a model whose plan is shown first, or a model that proposes and the code that decides. */
  orchestrator: 'rules' | 'model' | 'hybrid';
  max_minutes: number;
  note: string;
  artifact_id: string;
  started_at: string;
  /** What its models read (`tokens_in`, the cache included) and wrote. `tokens_cached`: only when the provider gives it. */
  measure: { calls: number; tokens_in: number; tokens_cached: number | null; tokens_out: number; estimated: boolean; ms: number } | null;
  /** Where its tokens went, by member and by step. */
  spending?: { who: string; step: string; model: string; calls: number; read: number; cached: number; wrote: number; thought: number; ms: number; estimated: boolean }[];
  /** The steps of the project it belongs to; null outside a project. */
  path?: { need: string; steps: { recipe: string; name: string; state: 'waiting' | 'running' | 'sheet' | 'done' | 'part' | 'failed'; id: string; due: boolean }[]; next: string } | null;
  /** The page at the end, written by the code; null as long as it is not finished. */
  bilan?: { done: string[]; missing: string[]; unproved: string[]; cost: string[]; text: string } | null;
  team: ResearchMember[];
  /** `light`: the model of the searches and of the reading, when there are two. `check`: read again at the end, even without a checker. */
  use: { web: boolean; project: boolean; about?: number; light?: string; check?: boolean; /** The model that only judges the report. */ judge?: string; bases?: string[]; recipe?: RecipeChoice; from?: { title: string }; ticked?: string[]; quiet?: boolean; led?: string };
  steps: ResearchStep[];
  report: { human?: HumanCheck[]; sections?: { key: string; title: string; state: 'waiting' | 'writing' | 'done'; body: string; missing?: boolean; assembled?: boolean; inner?: boolean }[]; claims?: ResearchClaim[]; checks?: ReportCheck[]; coverage?: ResearchCoverage; from?: { ms: number; usd: number }; build?: { sheet?: BuildSheet | AppSheet; validated?: boolean; artifact_id?: string; version?: number; trial?: { state: 'wait' | 'late' | 'done'; n: number; problems?: string[] } | null; missing?: string[]; changed?: string[]; note?: string }; living?: ResearchLiving };
  events: ResearchEvent[];
  sources: ResearchSource[];
  files: { name: string; author: string; size: number; at: string }[];
  /** `kept`: files the user kept; `lost`: those that go away with the study. */
  results: { artifacts: { id: string; title: string; type: Artifact['type'] }[]; kept: string[]; lost: string[] };
  /** The results made from this study; `home`: for a result, the study it comes from, when it is still there. */
  made_from: { id: string; title: string; recipe: string; status: ResearchSummary['status']; awaiting: ResearchSummary['awaiting']; missing: string[]; due: boolean }[];
  /** The results ticked at the launch. null: a study launched without a choice, as before. */
  outcomes: ResearchOutcome[] | null;
  application: MadeApplication | null;
  home: { id: string; title: string; status: ResearchSummary['status']; searches: boolean; points: { ask: string; done?: boolean; facts: number[] }[] } | null;
  markdown: string;
  /** The same report, with the signs around each sentence that can be opened. Absent before a report was checked. */
  marked?: string;
}

/** One paragraph of a slide: sizes in points, colours as the file gives them. */
export interface DeckLine {
  align: 'left' | 'center' | 'right' | 'justify';
  level?: number;
  bullet?: boolean;
  words: { t: string; pt?: number; c?: string; b?: boolean; i?: boolean }[];
}
/** Placed in hundredths of the slide. */
export interface DeckShape {
  x: number;
  y: number;
  w: number;
  h: number;
  lines?: DeckLine[];
  rows?: DeckLine[][][];
  picture?: string;
  alt?: string;
  note?: string;
  fill?: string;
  round?: 'ellipse' | 'roundRect';
  anchor?: 'ctr' | 'b';
}
// --- Sandbox (server/sandbox) ---
export interface SandboxRun {
  id: string;
  box_id: string;
  owner: string;
  author: string;
  model: string;
  why: string;
  language: string;
  code: string;
  isolation: string;
  limits: Record<string, number>;
  hosts: string[];
  requests: { host: string; port: number; ok: boolean; at: string }[];
  files: { name: string; size: number; there: boolean }[];
  status: 'running' | 'succeeded' | 'failed' | 'stopped';
  message: string;
  exit_code: number | null;
  ms: number;
  output: string;
  started_at: string;
}
export interface SandboxBox {
  id: string;
  owner: string;
  used_at: string;
  size: number;
  files: number;
}
export interface SandboxState {
  ok: boolean;
  kind: string;
  why?: string;
  system: string;
  hosted: boolean;
  registries: string[];
  settings: {
    enabled: boolean;
    registries: boolean;
    hosts: string[];
    limits: { seconds: number; memoryMb: number; processes: number; cpu: number; diskMb: number };
  };
}
/** A file joined to an answer: each new version is another one, the old one stays with its message. */
export interface MadeFile {
  id: string;
  name: string;
  size: number;
  version: number;
  /** Changed by the user since. */
  edited?: boolean;
  /** Made on the way, and not named in the answer. */
  draft?: boolean;
  /** Next to nothing in it. */
  thin?: boolean;
}
export interface FileChart {
  kind: 'bar' | 'line' | 'pie';
  title: string;
  series: { name: string; labels: string[]; values: (number | null)[] }[];
}
export interface FileSheet {
  name: string;
  rows: (string | number)[][];
  cut: boolean;
  formulas: number;
  /** "row,column" → the formula as the user writes it. */
  f?: Record<string, string>;
  /** "row,column" → the number with its currency and its decimals. */
  shown?: Record<string, string>;
  charts?: FileChart[];
}
/** What differs between two versions of a table (server/files/compare.mjs). */
export interface TableChange {
  kind: 'cell' | 'row+' | 'row-' | 'column+' | 'column-' | 'sheet+' | 'sheet-';
  sheet: string;
  where: string;
  row?: string;
  column?: string;
  before?: string | number;
  after?: string | number;
  /** Its formula gave something else: nobody wrote it. */
  computed?: boolean;
  values?: (string | number)[];
}
export interface TableChanges {
  changes: TableChange[];
  more: number;
  cut: boolean;
}
/** `edit`: the format it is saved in when it is changed here; nothing: it cannot be changed. */
export type FilePreviewData = { edit?: string } & (
  | { kind: 'table'; sheets: FileSheet[]; macros: boolean }
  | { kind: 'text'; text: string; cut: boolean }
  | { kind: 'words'; text: string }
  | { kind: 'html'; html: string }
  | { kind: 'slides'; slides: string[][]; deck?: { width: number; height: number; slides: { ground: string; ink: string; shapes: DeckShape[] }[] } }
  | { kind: 'list'; files: { name: string; size: number }[]; cut: boolean; open?: boolean }
  | { kind: 'image' | 'pdf' | 'sound' | 'film' }
  | { kind: 'unknown'; why?: string; seems?: string; passages?: string }
);
/** What the window needs to change a Word file or a presentation (server/files/words.mjs). */
export interface DocRun {
  t: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
}
export interface DocBlock {
  n: number;
  kind: 'title' | 'item' | 'text' | 'table';
  level?: number;
  depth?: number;
  align?: 'left' | 'center' | 'right' | 'justify';
  runs?: DocRun[];
  pictures?: { picture?: string; alt?: string; note?: string }[];
  rows?: DocBlock[][][];
}
export type FileModel =
  | { kind: 'document'; blocks: DocBlock[] }
  | { kind: 'deck'; slides: { boxes: { n: number; text: string; title?: boolean; cell?: boolean }[]; notes?: string }[] };
export type FileOp = { op: string } & Record<string, unknown>;

export interface FileOrigin {
  kind: string;
  id: string;
  title: string;
  project_id: string;
  project?: string;
  agent_id: string;
  agent: string;
  message_id: string;
  conversation_id?: string;
  hidden?: boolean;
}
/** A file of the Library: made by an answer, kept, or joined by the user (server/storage/library.mjs). */
export interface LibraryFile {
  id: string;
  name: string;
  size: number;
  family: 'table' | 'pdf' | 'document' | 'slides' | 'image' | 'media' | 'archive' | 'code' | 'other';
  from: 'kept' | 'made' | 'joined';
  version: number;
  author: string;
  model: string;
  by_user: boolean;
  created_at: string;
  origin: FileOrigin | null;
  snippet?: string;
}
export interface FileVersion {
  id: string;
  name: string;
  size: number;
  version: number;
  author: string;
  model: string;
  by_user: boolean;
  created_at: string;
}
export interface FileAbout extends LibraryFile {
  versions: FileVersion[];
  /** Formats it can be exported to. */
  targets: string[];
  journal: { at: string; action: string; who: string }[];
}
