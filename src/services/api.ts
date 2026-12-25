import { tx } from '../i18n';
import type {
  Attachment,
  OutlinePart,
  ResearchAdvice, ResearchQuestion,
  ResearchBaseBrief,
  ResearchBases,
  ResearchCatalog,
  ResearchExtras,
  ResearchDifference,
  ResearchFact,
  FilePreviewData,
  FileAbout,
  FileModel,
  FileOp,
  LibraryFile,
  ResearchDraftMember,
  SandboxBox,
  SandboxRun,
  SandboxState,
  ResearchRole,
  ResearchSpecialist,
  ResearchSharedRecipe,
  ResearchRecipe,
  SourceLibraryView,
  RecipeDraft,
  ResearchStudy,
  ResearchSummary,
  Agent,
  AgentComparison,
  AgentFiles,
  AgentKnobs,
  AgentReplay,
  AgentTracking,
  AnswerTrace,
  DiffLine,
  AgentEvaluation,
  AgentStoredDraft,
  AgentTrial,
  AgentVersion,
  CatalogMcp,
  CatalogSkill,
  AgentDecision,
  AgentDetail,
  FreedomJournal,
  AgentHealth,
  AgentRun,
  AgentRunStep,
  AppSettings,
  Artifact,
  ChannelsData,
  GrantRequest,
  ImportChoice,
  ImportPreview,
  ImportRecord,
  InboxItem,
  LocalModelsState,
  MemoryData,
  Project,
  ProjectDetail,
  ProjectDocument,
  ProjectPreview,
  SearchesData,
  SkillChoice,
  SkillFile,
  SkillLogEntry,
  SkillPreviewData,
  SkillSource,
  SkillText,
  SourcesData,
  SpecialistCase,
  SpecialistRef,
  ResearchJudges,
  SpecialistTrial,
  Study,
  TelegramStatus,
  ToolApproval,
  ToolGrant,
  WorkspaceFile,
  WorkspaceStatus,
  UpcomingRun,
  TableChanges,
  CodeChange,
  CodeInfo,
  CodeSession,
} from '../types';
// REST + WebSocket client. The UI is always served from the backend's own origin
// (packaged app, remote web UI) or through the Vite dev proxy, so every call is
// same-origin and relative.
//
// Credentials, in order of preference:
//   1. Desktop window: per-launch secret obtained from the preload bridge.
//   2. Standalone dev server: secret passed once in the URL fragment (#app=…).
//   3. Paired device (phone, other browser): personal token from pairing.

export interface AccountStatus {
  enabled: boolean;
  setupDecided: boolean;
  username: string;
  email: string;
  autoLockMinutes: number;
  unlocked: boolean;
  vaultOpen: boolean;
  /** Not asked again on this computer, until the delay is over. */
  stayOpen: boolean;
  lockOnSleep: boolean;
  /** Fingerprint, face or PIN instead of the password. */
  systemUnlock: boolean;
  /** What this computer can do. */
  canStay: boolean;
  canCheck: boolean;
  canResume: boolean;
}
export interface LockEntry {
  at: string;
  event: 'created' | 'unlocked' | 'locked' | 'refused' | 'confirmed' | 'settings' | 'password' | 'recovery';
  by: string;
}

/** Shown when the server wants to know who is there before a sensitive action. Answers false when the user gives up. */
let confirmIdentity: (() => Promise<boolean>) | null = null;
export const onConfirmIdentity = (fn: typeof confirmIdentity) => {
  confirmIdentity = fn;
};

const DEVICE_TOKEN_KEY = 'openlab_device_token';
const DEV_SECRET_KEY = 'openlab_dev_app_secret';

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

/** Thrown when a local account exists and no session is open (HTTP 423). */
export class LockedError extends Error {
  constructor(message = tx('OpenLab est verrouillé.', 'OpenLab is locked.')) {
    super(message);
    this.name = 'LockedError';
  }
}

const SESSION_KEY = 'openlab_session';
let lockListener: (() => void) | null = null;

/** Called whenever the backend answers 423 (session expired or locked elsewhere). */
export function onLocked(fn: () => void) {
  lockListener = fn;
}

export function getSessionToken(): string {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function setSessionToken(token: string | null) {
  try {
    if (token) window.sessionStorage.setItem(SESSION_KEY, token);
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // storage unavailable: session lives until reload
  }
}

type Credentials = { kind: 'app'; secret: string } | { kind: 'device'; token: string } | { kind: 'none' };

let cachedAppSecret: string | null = null;

function safeStorageGet(store: Storage | undefined, key: string): string {
  try {
    return store?.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeStorageSet(store: Storage | undefined, key: string, value: string | null) {
  try {
    if (value === null) store?.removeItem(key);
    else store?.setItem(key, value);
  } catch {
    // storage unavailable (private mode): credentials only live in memory
  }
}

export function getCredentials(): Credentials {
  if (typeof window === 'undefined') return { kind: 'none' };
  const bridge = (window as any).electronAPI;
  if (bridge?.getAppSecret) {
    if (cachedAppSecret === null) cachedAppSecret = bridge.getAppSecret() || '';
    if (cachedAppSecret) return { kind: 'app', secret: cachedAppSecret };
  }
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const fromHash = hash.get('app');
  if (fromHash) {
    safeStorageSet(window.sessionStorage, DEV_SECRET_KEY, fromHash);
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  const devSecret = safeStorageGet(window.sessionStorage, DEV_SECRET_KEY);
  if (devSecret) return { kind: 'app', secret: devSecret };
  const token = safeStorageGet(window.localStorage, DEVICE_TOKEN_KEY);
  if (token) return { kind: 'device', token };
  return { kind: 'none' };
}

export function hasCredentials(): boolean {
  return getCredentials().kind !== 'none';
}

export function clearDeviceToken() {
  safeStorageSet(window.localStorage, DEVICE_TOKEN_KEY, null);
}

/** Reads a text/event-stream body and calls onEvent for each `data:` JSON line. */
async function readSSE(body: ReadableStream<Uint8Array>, onEvent: (ev: any) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      try {
        onEvent(JSON.parse(line.slice(5).trim()));
      } catch {
        // ignore malformed event
      }
    }
  }
}

function authHeaders(): Record<string, string> {
  const c = getCredentials();
  const session = getSessionToken();
  const h: Record<string, string> = session ? { 'X-OpenLab-Session': session } : {};
  if (c.kind === 'app') h['X-OpenLab-App'] = c.secret;
  if (c.kind === 'device') h.Authorization = `Bearer ${c.token}`;
  return h;
}

/** WebSocket credentials travel as a subprotocol (browsers cannot set WS headers; URLs must not carry secrets). */
function wsProtocols(): string[] {
  const c = getCredentials();
  const protocols = ['openlab.v1'];
  if (c.kind === 'app') protocols.push(`openlab.auth.${c.secret}`);
  if (c.kind === 'device') protocols.push(`openlab.auth.${c.token}`);
  const session = getSessionToken();
  if (session) protocols.push(`openlab.session.${session}`);
  return protocols;
}

export type TokenMap = Record<string, string>;
export interface CustomTheme {
  dark: TokenMap;
  light: TokenMap;
  all: TokenMap;
}
export interface ExtensionInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  tokens: CustomTheme;
  css: string;
  prompts: { id: string; title: string; text: string }[];
}
export interface Customization {
  safeMode: boolean;
  apiVersion: number;
  slots: string[];
  theme: CustomTheme;
  layout: { hidden: string[]; disabledExtensions: string[] };
  userCss: string;
  extensions: ExtensionInfo[];
  errors: { source: string; message: string }[];
}

/** One step of an agent in OpenLab's browser. */
export interface BrowserLogEntry {
  id: number;
  at: string;
  agent_id: string;
  conversation_id: string;
  run_id: string;
  tool: string;
  tab: number;
  url: string;
  target: string;
  outcome: string;
  consent: string;
  detail: string;
  shot: string;
}
export interface BrowserSettings {
  enabled: boolean;
  blockedSites: string[];
  maxActions: number;
  keepProofs: boolean;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...authHeaders(),
    ...(options.headers as Record<string, string> | undefined),
  };
  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (res.status === 401 && !path.startsWith('/api/auth/')) throw new AuthError(err.error || tx('Non autorisé', 'Unauthorized'));
    if (res.status === 423) {
      setSessionToken(null);
      lockListener?.();
      throw new LockedError(err.error);
    }
    if (res.status === 403 && err.code === 'confirm' && confirmIdentity && (await confirmIdentity())) return request<T>(path, options);
    // `data`: what the server says besides the sentence, two versions of a file for instance.
    throw Object.assign(new Error(err.error || `HTTP ${res.status}`), { data: err });
  }
  return res.json();
}

async function blob(path: string): Promise<Blob> {
  const res = await fetch(path, { headers: authHeaders() });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `HTTP ${res.status}`);
  return res.blob();
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });

// What the user has just chosen wins over a state that was asked for before: on a slow computer the welcome came back
// after “Later”, as the state read at the start arrived after the click.
let clock = 0;
const chosen = new Map<string, { value: unknown; until: number }>();
export async function readState() {
  const from = ++clock;
  const data = await request<any>('/api/bootstrap');
  for (const [key, s] of chosen) if (s.until > from && data.settings) data.settings[key] = s.value;
  return data;
}
export async function saveSetting(key: string, value: unknown) {
  const mine = { value, until: Infinity };
  chosen.set(key, mine);
  try {
    return await request<{ ok: boolean; remoteInfo?: any }>('/api/settings/' + key, { method: 'POST', body: JSON.stringify({ value }) });
  } catch (e) {
    if (chosen.get(key) === mine) chosen.delete(key);
    throw e;
  } finally {
    mine.until = ++clock;
  }
}

export const api = {
  /** Exchange a 6-digit pairing code for a personal device token (remote devices only). */
  async pair(code: string, deviceName: string): Promise<void> {
    const res = await fetch('/api/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, deviceName }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) throw new Error(data.error || `HTTP ${res.status}`);
    safeStorageSet(window.localStorage, DEVICE_TOKEN_KEY, data.token);
  },

  // Local account (app lock)
  async authStatus(): Promise<AccountStatus> {
    const s = await request<AccountStatus>('/api/auth/status');
    if (!s.enabled || s.unlocked || !s.canResume || getCredentials().kind !== 'app') return s;
    try {
      setSessionToken((await post<{ sessionToken: string }>('/api/auth/resume', {})).sessionToken);
      return await request<AccountStatus>('/api/auth/status');
    } catch {
      return s; // the password, then
    }
  },
  async unlockWithSystem() {
    setSessionToken((await post<{ sessionToken: string }>('/api/auth/system', {})).sessionToken);
  },
  confirmIdentity: (p: { password?: string; system?: boolean }) => post<{ ok: boolean }>('/api/auth/confirm', p),
  lockJournal: () => request<{ entries: LockEntry[] }>('/api/auth/journal'),
  async setupAccount(data: { username: string; email?: string; password: string }) {
    const r = await request<{ recoveryCode: string; sessionToken: string }>('/api/auth/setup', { method: 'POST', body: JSON.stringify(data) });
    setSessionToken(r.sessionToken);
    return r;
  },
  skipAccountSetup: () => request<AccountStatus>('/api/auth/skip-setup', { method: 'POST' }),
  async login(identifier: string, password: string, stay?: { stay: boolean; autoLockMinutes?: number }) {
    const r = await request<{ sessionToken: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password, ...stay }) });
    setSessionToken(r.sessionToken);
  },
  async recoverAccount(identifier: string, recoveryCode: string, newPassword: string) {
    const r = await request<{ sessionToken: string; recoveryCode: string }>('/api/auth/recover', {
      method: 'POST',
      body: JSON.stringify({ identifier, recoveryCode, newPassword }),
    });
    setSessionToken(r.sessionToken);
    return r.recoveryCode;
  },
  resetForgottenAccount: () => request<AccountStatus>('/api/auth/reset-forgotten', { method: 'POST', body: JSON.stringify({ confirm: 'RÉINITIALISER' }) }),
  async lockNow() {
    await request('/api/auth/lock', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
  },
  changePassword: (currentPassword: string, newPassword: string) =>
    request('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  newRecoveryCode: (password: string) => request<{ recoveryCode: string }>('/api/auth/recovery-code', { method: 'POST', body: JSON.stringify({ password }) }),
  setLock: (p: { autoLockMinutes?: number; stayOpen?: boolean; lockOnSleep?: boolean; systemUnlock?: boolean }) => post<AccountStatus>('/api/auth/settings', p),
  disableAccount: (password: string) => request('/api/auth/disable', { method: 'POST', body: JSON.stringify({ password }) }),

  bootstrap: readState,
  getCustomization: () => request<Customization>('/api/customization'),
  saveCustomization: (patch: { theme?: CustomTheme | null; layout?: Customization['layout'] | null; userCss?: string | null; reason?: string }) =>
    request<Customization & { restorePoint: string }>('/api/customization', { method: 'POST', body: JSON.stringify(patch) }),
  listRestorePoints: () => request<{ restorePoints: { name: string; files: string[] }[] }>('/api/customization/restore-points'),
  restoreCustomization: (name: string) => request<Customization>('/api/customization/restore', { method: 'POST', body: JSON.stringify({ name }) }),
  exportProfile: () => request<any>('/api/customization/profile'),
  importProfile: (profile: unknown) => request<Customization>('/api/customization/profile', { method: 'POST', body: JSON.stringify(profile) }),
  aiCustomize: (prompt: string, model?: string) =>
    request<{ proposal: { theme: CustomTheme; userCss?: string; rejected: string[]; summary: string }; current: CustomTheme; model: string }>(
      '/api/customization/ai',
      {
        method: 'POST',
        body: JSON.stringify({ prompt, model }),
      }
    ),
  getModels: () => request<{ models: any[]; providers: any[]; defaults?: { any: string; local: string; cloud: string } }>('/api/models'),
  saveOriginal: (id: string, file: Blob, signal?: AbortSignal) =>
    request<{ ok: boolean }>(`/api/attachments/original/${id}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' }, signal }),
  original: async (id: string): Promise<Blob | null> => {
    const res = await fetch(`/api/attachments/original/${id}`, { headers: authHeaders() });
    return res.ok ? res.blob() : null;
  },
  attachmentText: (body: { filename: string; mimeType: string; dataBase64: string }) =>
    request<{ text: string; pages: number | null; note: string; scanned?: boolean }>('/api/attachments/text', { method: 'POST', body: JSON.stringify(body) }),
  convertMedia: (id: string, name: string, signal?: AbortSignal) =>
    request<{ id: string; name: string }>('/api/attachments/convert', { method: 'POST', body: JSON.stringify({ id, name }), signal }),
  /** A photo, a video or a scanned document as text, by a model that sees. */
  describeMedia: (attachment: Attachment, model: string, signal?: AbortSignal) =>
    request<{ text: string; model: string }>('/api/attachments/describe', { method: 'POST', body: JSON.stringify({ attachment, model }), signal }),
  transcribeReady: () => request<{ ready: boolean }>('/api/transcribe'),
  transcribe: (wav: string, signal?: AbortSignal) => request<{ text: string }>('/api/transcribe', { method: 'POST', body: JSON.stringify({ wav }), signal }),
  localModels: (refresh = false) => request<LocalModelsState>(`/api/local-models${refresh ? '?refresh=1' : ''}`),
  searchLocalModels: (q: string) =>
    request<{ results: { repo: string; downloads: number; license: string }[] }>(`/api/local-models/search?q=${encodeURIComponent(q)}`),
  localModelFiles: (repo: string) =>
    request<{ files: { name: string; repo: string; file: string; size: number }[] }>(`/api/local-models/files?repo=${encodeURIComponent(repo)}`),
  localModelAction: (action: 'download' | 'cancel' | 'delete', body: { id: string } | { repo: string; file: string }) =>
    request<LocalModelsState>(`/api/local-models/${action}`, { method: 'POST', body: JSON.stringify(body) }),
  listTools: () => request<{ tools: any[] }>('/api/tools'),
  detectLocalProviders: () =>
    request<{ local: { id: string; name: string; type: string; base_url: string; enabled: boolean; online: boolean; models: string[]; details: { id: string; sizeBytes: number; tools: boolean | null; vision: boolean | null; fit: import('../types').ModelFit | null }[] }[] }>(
      '/api/providers/detect'
    ),
  saveSetting,
  /** `api_key` is only sent when the user typed a new one ('' removes it). */
  saveProvider: (provider: any) => {
    const { api_key_masked, has_key, ...rest } = provider;
    return request<{ providers: any[] }>('/api/providers', { method: 'POST', body: JSON.stringify(rest) });
  },

  listConversations: () => request<{ conversations: any[] }>('/api/conversations'),
  getConversation: (id: string) => request<{ conversation: any }>(`/api/conversations/${id}`),
  createConversation: (data: any) => request<{ conversation: any }>('/api/conversations', { method: 'POST', body: JSON.stringify(data) }),
  updateConversation: (id: string, patch: any) => request<{ conversation: any }>(`/api/conversations/${id}`, { method: 'POST', body: JSON.stringify(patch) }),
  deleteConversation: (id: string) => request(`/api/conversations/${id}`, { method: 'DELETE' }),
  searchMessages: (q: string) => request<{ results: any[]; files?: { path: string; snippet: string }[] }>(`/api/search?q=${encodeURIComponent(q)}`),

  listArtifacts: () => request<{ artifacts: any[] }>('/api/artifacts'),
  saveArtifact: (art: any) => request<{ artifact: any }>('/api/artifacts', { method: 'POST', body: JSON.stringify(art) }),

  saveProject: (proj: any) => request<{ project: any; projects: any[] }>('/api/projects', { method: 'POST', body: JSON.stringify(proj) }),
  deleteArtifact: (id: string) => request<{ artifacts: any[] }>(`/api/artifacts/${id}`, { method: 'DELETE' }),
  listProjects: () => request<{ projects: Project[] }>('/api/projects'),
  project: (id: string) => request<ProjectDetail>(`/api/projects/${id}`),
  attachToProject: (id: string, what: { kind: 'conversation' | 'artifact' | 'agent'; ref: string; on?: boolean }) => post<ProjectDetail>(`/api/projects/${id}/attach`, what),
  saveNote: (id: string, note: { id?: string; title: string; content: string; audio_id?: string }) => post<ProjectDetail>(`/api/projects/${id}/notes`, note),
  addDecision: (id: string, text: string) => post<ProjectDetail>(`/api/projects/${id}/decisions`, { text }),
  addProjectArtifact: (id: string, art: { title: string; type: string; content: string }) => post<{ artifact: Artifact }>(`/api/projects/${id}/artifacts`, art),
  document: (id: string) => request<{ document: ProjectDocument & { content: string } }>(`/api/documents/${id}`),
  shareDocument: (id: string, in_context: boolean) => post<ProjectDetail>(`/api/documents/${id}`, { in_context }),
  exportProject: (id: string) => request<{ filename: string; data: unknown }>(`/api/projects/${id}/export`),
  previewProject: (file: string) => post<ProjectPreview>('/api/projects/preview', { file }),
  importProject: (p: { token: string; name: string; parts: string[] }) => post<{ id: string; projects: Project[] }>('/api/projects/import', p),
  /** The file goes to the backend of this computer, and nowhere else. */
  readExport: async (file: File): Promise<ImportPreview> => {
    const res = await fetch('/api/imports/read', { method: 'POST', headers: { ...authHeaders(), 'X-Filename': encodeURIComponent(file.name) }, body: file });
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },
  forgetExport: (token: string) => request(`/api/imports/read/${token}`, { method: 'DELETE' }),
  runImport: (p: ImportChoice) => post<{ id: string; counts: ImportRecord['counts'] }>('/api/imports', p),
  imports: () => request<{ imports: ImportRecord[] }>('/api/imports'),
  undoImport: (id: string) => request<{ imports: ImportRecord[] }>(`/api/imports/${id}`, { method: 'DELETE' }),
  apiTokens: () => request<{ tokens: any[]; journal: any[]; url: string }>('/api/api-tokens'),
  createApiToken: (t: { name: string; scopes: string[]; days: number }) => post<{ token: string; item: any }>('/api/api-tokens', t),
  revokeApiToken: (id: string) => request<{ tokens: any[] }>(`/api/api-tokens/${id}`, { method: 'DELETE' }),
  prepareMcp: () => post<{ file: string; url: string }>('/api/api-tokens/mcp', {}),
  study: (id: string) => request<{ study: Study }>(`/api/studies/${id}`),
  saveStudy: (projectId: string, s: Partial<Study>) => post<{ study: Study }>(s.id ? `/api/studies/${s.id}` : `/api/projects/${projectId}/studies`, s),
  studyAction: (id: string, action: 'start' | 'stop' | 'duplicate') => post<{ study: Study }>(`/api/studies/${id}/${action}`, {}),
  rateAnswer: (id: string, result: string, rating: string) => post<{ study: Study }>(`/api/studies/${id}/rate`, { result, rating }),
  studyReport: (id: string) => request<{ filename: string; markdown: string; data: unknown }>(`/api/studies/${id}/report`),
  deleteStudy: (id: string) => request<{ ok: boolean }>(`/api/studies/${id}`, { method: 'DELETE' }),
  deleteProject: (id: string) => request<{ projects: any[] }>(`/api/projects/${id}`, { method: 'DELETE' }),
  uploadProjectDoc: (projectId: string, doc: any) =>
    request<{ projects: any[] }>(`/api/projects/${projectId}/documents`, { method: 'POST', body: JSON.stringify(doc) }),
  deleteProjectDoc: (docId: string) => request<{ projects: any[] }>(`/api/documents/${docId}`, { method: 'DELETE' }),
  searchProjectKnowledge: (projectId: string, q: string) =>
    request<{ results: Array<{ filename: string; score: number; content: string }> }>(`/api/projects/${projectId}/search?q=${encodeURIComponent(q)}`),

  catalogSkills: (ask: { q: string; sort: string; cursor?: string; source?: string }) => request<{ items: CatalogSkill[]; next: string }>(`/api/catalog/skills?${new URLSearchParams({ q: ask.q, sort: ask.sort, cursor: ask.cursor || '', source: ask.source || '' })}`),
  translate: (text: string) => post<{ text: string }>('/api/catalog/translate', { text }),
  catalogMcp: (ask: { q: string; sort: string; cursor?: string }) => request<{ items: CatalogMcp[]; next: string }>(`/api/catalog/mcp?${new URLSearchParams({ q: ask.q, sort: ask.sort, cursor: ask.cursor || '' })}`),
  saveMCP: (srv: any) => request<{ servers: any[] }>('/api/mcp', { method: 'POST', body: JSON.stringify(srv) }),
  deleteMCP: (id: string) => request<{ servers: any[] }>(`/api/mcp/${id}`, { method: 'DELETE' }),
  startMCP: (id: string) => request<{ servers: any[] }>(`/api/mcp/${id}/start`, { method: 'POST' }),
  setMcpBox: (id: string, patch: object) => post<{ servers: any[] }>(`/api/mcp/${id}/box`, patch),
  stopMCP: (id: string) => request<{ servers: any[] }>(`/api/mcp/${id}/stop`, { method: 'POST' }),
  importMCP: (json: any) => request<{ servers: any[] }>('/api/mcp/import', { method: 'POST', body: JSON.stringify(json) }),

  updateConnector: (id: string, patch: any) => request<{ connectors: any[] }>(`/api/connectors/${id}`, { method: 'POST', body: JSON.stringify(patch) }),
  /** Shows OpenLab's browser, to watch it or take over. false: no window (a server, or a test). */
  showBrowser: (tab = 0) => request<{ shown: boolean }>('/api/browser/show', { method: 'POST', body: JSON.stringify({ tab }) }),
  browserLog: () => request<{ entries: BrowserLogEntry[]; available: boolean; settings: BrowserSettings }>('/api/browser/log'),
  eraseBrowserLog: () => request<{ entries: BrowserLogEntry[] }>('/api/browser/log', { method: 'DELETE' }),
  browserLogins: () => request<{ logins: { host: string; username: string }[] }>('/api/browser/logins'),
  saveBrowserLogin: (site: string, username: string, password: string) =>
    request<{ logins: { host: string; username: string }[] }>('/api/browser/logins', { method: 'POST', body: JSON.stringify({ site, username, password }) }),
  removeBrowserLogin: (site: string) => request<{ logins: { host: string; username: string }[] }>(`/api/browser/logins?site=${encodeURIComponent(site)}`, { method: 'DELETE' }),
  clearBrowserProfile: () => request<{ cleared: boolean }>('/api/browser/clear', { method: 'POST' }),
  browserShot: async (path: string): Promise<Blob | null> => {
    const res = await fetch(path, { headers: authHeaders() });
    return res.ok ? res.blob() : null;
  },
  browserExport: async (): Promise<Blob | null> => {
    const res = await fetch('/api/browser/log?format=json', { headers: authHeaders() });
    return res.ok ? res.blob() : null;
  },
  testConnector: (id: string) => request<{ ok: boolean; message: string; results?: number; latencyMs?: number; connectors: any[] }>(`/api/connectors/${id}/test`, { method: 'POST' }),

  saveSkill: (skill: any) => request<{ skills: any[] }>('/api/skills', { method: 'POST', body: JSON.stringify(skill) }),
  deleteSkill: (id: string) => request<{ skills: any[]; kept?: string }>(`/api/skills/${id}`, { method: 'DELETE' }),
  /** Reads a skill without installing anything. */
  previewSkill: (source: SkillSource) => request<SkillPreviewData | { choices: SkillChoice[] }>('/api/skills/preview', { method: 'POST', body: JSON.stringify({ source }) }),
  /** Installs exactly what the preview showed. */
  installSkill: (token: string) => request<{ id: string; skills: any[] }>('/api/skills/install', { method: 'POST', body: JSON.stringify({ token }) }),
  checkSkill: (id: string) => request<SkillPreviewData>(`/api/skills/${id}/check`, { method: 'POST', body: '{}' }),
  setSkill: (id: string, p: { env?: Record<string, string>; everywhere?: boolean; enabled?: boolean }) => request<{ skills: any[] }>(`/api/skills/${id}/settings`, { method: 'POST', body: JSON.stringify(p) }),
  giveSkill: (id: string, agents: string[]) => request<{ skills: any[] }>(`/api/skills/${id}/agents`, { method: 'POST', body: JSON.stringify({ agents }) }),
  openSkillFolder: (id: string) => post<{ ok: boolean }>(`/api/skills/${id}/folder`, {}),
  skillText: (id: string) => request<SkillText>(`/api/skills/${id}/markdown`),
  skillTextVersion: (id: string, n: number) => request<{ n: number; at: string; content: string; lines: DiffLine[] | null }>(`/api/skills/${id}/markdown?n=${n}`),
  /** A skill of the user's own is changed; another one comes back as a preview, to be read and installed as a copy. */
  saveSkillText: (id: string, text: string) => post<{ id?: string; skills?: any[]; preview?: SkillPreviewData }>(`/api/skills/${id}/markdown`, { text }),
  skillContent: (id: string) => request<{ files: SkillFile[] }>(`/api/skills/${id}/content`),
  skillLog: () => request<{ entries: SkillLogEntry[] }>('/api/proactive/skills'),

  saveTask: (task: any) => request<{ tasks: any[] }>('/api/tasks', { method: 'POST', body: JSON.stringify(task) }),
  deleteTask: (id: string) => request<{ tasks: any[] }>(`/api/tasks/${id}`, { method: 'DELETE' }),
  runTaskNow: (id: string) => request<{ ok: boolean; error?: string; tasks: any[] }>(`/api/tasks/${id}/run`, { method: 'POST' }),
  setPaused: (patch: { paused?: boolean; tasksPaused?: boolean }) =>
    request<{ proactivity: AppSettings['proactivity'] }>('/api/proactive/pause', { method: 'POST', body: JSON.stringify(patch) }),
  previewSchedule: (schedule: string, timezone?: string) =>
    request<{ ok: boolean; cron: string; label: string; timezone: string; nextRuns?: string[]; error?: string }>('/api/tasks/preview', {
      method: 'POST',
      body: JSON.stringify({ schedule, timezone }),
    }),
  upcomingTasks: () => request<{ days: UpcomingRun[] }>('/api/tasks/upcoming'),
  listTaskRuns: (id: string) => request<{ runs: AgentRun[] }>(`/api/tasks/${id}/runs`),
  agentHealth: () => request<AgentHealth>('/api/proactive/health'),
  listRuns: (limit = 50) => request<{ runs: AgentRun[]; counts: Record<string, number> }>(`/api/proactive/runs?limit=${limit}`),
  getRun: (id: string) => request<{ run: AgentRun; steps: AgentRunStep[] }>(`/api/proactive/runs/${id}`),
  cancelRun: (id: string) => request<{ ok: boolean }>(`/api/proactive/runs/${id}/cancel`, { method: 'POST' }),

  getUsage: (period: 'day' | '7d' | '30d' | 'month' | 'all' = '30d') => request<any>(`/api/usage?period=${period}`),

  // Remote control
  createPairingCode: () => request<{ code: string; expiresAt: string; urls: string[] }>('/api/remote/pairing', { method: 'POST' }),
  tailscaleStatus: () => request<{ installed: boolean; running: boolean; host: string; error: string; serving: string }>('/api/remote/tailscale'),
  listDevices: () => request<{ devices: any[] }>('/api/devices'),
  revokeDevice: (id: string) => request<{ devices: any[] }>(`/api/devices/${id}/revoke`, { method: 'POST' }),
  revokeAllDevices: () => request<{ devices: any[] }>('/api/devices/revoke-all', { method: 'POST' }),
  toggleTunnel: (action: 'start' | 'stop', provider = 'cloudflare') =>
    request<{ tunnelUrl: string; note?: string }>('/api/remote/tunnel', {
      method: 'POST',
      body: JSON.stringify({ action, provider }),
    }),

  // Backups (desktop only)
  listBackups: () => request<{ backups: any[] }>('/api/backups'),
  createBackup: () => request<{ backups: any[] }>('/api/backups', { method: 'POST' }),
  restoreBackup: (name: string) =>
    request<{ scheduled: string; restartRequired: boolean }>('/api/backups/restore', { method: 'POST', body: JSON.stringify({ name }) }),

  // Tool approvals
  listApprovals: () => request<{ approvals: any[] }>('/api/tools/approvals'),
  inbox: () => request<{ notifications: InboxItem[]; unread: number }>('/api/proactive/inbox'),
  markInbox: (ids: string[] | 'all', status: 'read' | 'dismissed', useless = false) =>
    request<{ notifications: InboxItem[]; unread: number }>('/api/proactive/inbox', { method: 'POST', body: JSON.stringify({ ids, status, useless }) }),
  startProposal: (id: string, index: number) => request<{ run: AgentRun }>(`/api/proactive/inbox/${id}/run`, { method: 'POST', body: JSON.stringify({ index }) }),
  memory: () => request<MemoryData>('/api/proactive/memory'),
  exportMemory: () => request<object>('/api/proactive/memory/export'),
  changeMemory: (path: string, body: object = {}) => request<MemoryData>(`/api/proactive/memory/${path}`, { method: 'POST', body: JSON.stringify(body) }),
  deleteMemory: (path: string) => request<MemoryData>(`/api/proactive/memory/${path}`, { method: 'DELETE' }),
  sources: () => request<SourcesData>('/api/proactive/sources'),
  changeSource: (path: string, body: object = {}) => request<SourcesData>(`/api/proactive/sources${path}`, { method: 'POST', body: JSON.stringify(body) }),
  deleteSource: (id: string) => request<SourcesData>(`/api/proactive/sources/${id}`, { method: 'DELETE' }),
  judgeMessage: (id: string, kind: 'useful' | 'useless' | 'less') =>
    request<{ text: string; notifications: InboxItem[]; unread: number }>(`/api/proactive/inbox/${id}/feedback`, { method: 'POST', body: JSON.stringify({ kind }) }),

  // Agents
  agents: () => request<{ agents: Agent[] }>('/api/proactive/agents'),
  agent: (id: string) => request<AgentDetail>(`/api/proactive/agents/${id}`),
  saveAgent: (agent: object) => request<AgentDetail>('/api/proactive/agents', { method: 'POST', body: JSON.stringify(agent) }),
  /** An agent from one sentence. Nothing is created. */
  describeAgent: (body: { text: string; file?: { name: string; text: string } | null; model?: string; ask?: boolean; answers?: Record<string, string> | null }) =>
    post<{ by?: 'model' | 'mixed' | 'rules'; agent?: any; questions?: { id: string; text: string; choices: string[] }[] }>('/api/proactive/agents/describe', body),
  previewAgent: (spec: object) => post<{ text: string }>('/api/proactive/agents/preview', spec),
  testAgent: (body: { key: string; spec: object; prompt?: string }) => post<AgentTrial>('/api/proactive/agents/test', body),
  stopTrial: (key: string) => post<{ ok: boolean }>('/api/proactive/agents/stop', { key }),
  freedomJournal: (kind: 'agent' | 'study', id: string) => request<FreedomJournal>(`${kind === 'agent' ? '/api/proactive/agents' : '/api/research'}/${id}/journal`),
  takeBack: (kind: 'agent' | 'study', id: string) => post<object>(`${kind === 'agent' ? '/api/proactive/agents' : '/api/research'}/${id}/take-back`, {}),
  agentDrafts: () => request<{ drafts: AgentStoredDraft[] }>('/api/proactive/agents/drafts'),
  saveAgentDraft: (id: string, spec: object) => post<{ id: string; drafts: AgentStoredDraft[] }>('/api/proactive/agents/drafts', { id, spec }),
  removeAgentDraft: (id: string) => post<{ drafts: AgentStoredDraft[] }>('/api/proactive/agents/drafts', { remove: id }),
  importAgent: (content: string) => post<{ id: string; drafts: AgentStoredDraft[] }>('/api/proactive/agents/import', { content }),
  exportAgent: (id: string) => request<{ filename: string; content: string }>(`/api/proactive/agents/${id}/export`),
  agentBuilder: (id: string) => request<{ versions: AgentVersion[]; evaluation: AgentEvaluation | null }>(`/api/proactive/agents/${id}/builder`),
  /** `key`: one of its files only. */
  rollbackAgent: (id: string, n: number, key = '') => post<AgentDetail>(`/api/proactive/agents/${id}/rollback`, { n, key }),
  agentFiles: (spec: object, texts: Record<string, string>, versions: Record<string, string> | null) => post<AgentFiles>('/api/proactive/agents/files', { spec, texts, versions }),
  /** The fields a text stands for: nothing is saved. */
  readAgentFile: (spec: object, key: string, text: string) => post<{ spec: Partial<Agent>; problems: string[] }>('/api/proactive/agents/files', { spec, key, text }),
  /** What texts from elsewhere would change. Nothing is taken yet. */
  lookAtFiles: (items: { before: string; text: string }[]) => post<{ items: { lines: DiffLine[] | null; both: string; secret: boolean }[] }>('/api/proactive/agents/look', { items }),
  agentArchive: (spec: object, texts: Record<string, string>, memories: string) => post<{ name: string; dataBase64: string }>('/api/proactive/agents/archive', { spec, texts, memories }),
  settleAgentFile: (id: string, key: string, keep: 'mine' | 'theirs') => post<AgentDetail>(`/api/proactive/agents/${id}/settle`, { key, keep }),
  agentKnobs: (spec: object) => post<AgentKnobs>('/api/proactive/agents/knobs', { spec }),
  compareAgent: (id: string, from: number, to: number) => post<AgentComparison>(`/api/proactive/agents/${id}/compare`, { from, to }),
  agentTracking: (id: string) => request<AgentTracking>(`/api/proactive/agents/${id}/tracking`),
  agentReport: (id: string) => request<{ name: string; content: string }>(`/api/proactive/agents/${id}/report`),
  agentMemoryFile: (id: string) => request<{ name: string; content: string; left: number }>(`/api/proactive/agents/${id}/memory-file`),
  replayRun: (id: string, run: string) => post<AgentReplay>(`/api/proactive/agents/${id}/replay`, { run }),
  runAgain: (id: string, run: string) => post<object>(`/api/proactive/agents/${id}/again`, { run }),
  haltAgent: (id: string) => post<AgentDetail & { stopped: number }>(`/api/proactive/agents/${id}/halt`, {}),
  freezeAgent: (id: string, cases: object[]) => post<{ evaluation: AgentEvaluation }>(`/api/proactive/agents/${id}/freeze`, { cases }),
  evaluateAgent: (id: string) => post<{ evaluation: AgentEvaluation }>(`/api/proactive/agents/${id}/evaluate`, {}),
  changeAgent: (id: string, action: 'pause' | 'resume' | 'archive' | 'restore' | 'duplicate') => request<AgentDetail>(`/api/proactive/agents/${id}/${action}`, { method: 'POST', body: '{}' }),
  openAgent: (id: string) => request<{ conversation_id: string }>(`/api/proactive/agents/${id}/open`, { method: 'POST', body: '{}' }),
  searches: () => request<SearchesData>('/api/proactive/searches'),
  purgeSearches: () => request<SearchesData>('/api/proactive/searches/purge', { method: 'POST', body: '{}' }),
  decisions: (limit = 50) => request<{ decisions: AgentDecision[] }>(`/api/proactive/decisions?limit=${limit}`),
  readConversation: (id: string) => request(`/api/conversations/${id}/read`, { method: 'POST', body: '{}' }),

  // Markdown files of the memory
  workspace: () => request<WorkspaceStatus>('/api/proactive/workspace'),
  openFile: (path: string) => request<WorkspaceFile>(`/api/proactive/workspace/file?path=${encodeURIComponent(path)}`),
  /** Not an error when the file changed meanwhile: the caller shows both versions. */
  async saveFile(path: string, content: string, hash: string): Promise<WorkspaceFile | { conflict: true; current: string; hash: string }> {
    const res = await fetch('/api/proactive/workspace/file', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ path, content, hash }) });
    const json = await res.json().catch(() => ({}));
    if (res.ok || json.conflict) return json;
    throw new Error(json.error || `HTTP ${res.status}`);
  },
  fileHistory: (path: string) => request<{ versions: { n: number; at: string; author: string }[] }>(`/api/proactive/workspace/history?path=${encodeURIComponent(path)}`),
  /** `lines`: what changed since. */
  fileVersion: (path: string, n: number) => request<{ n: number; at: string; content: string; lines: DiffLine[] | null }>(`/api/proactive/workspace/version?path=${encodeURIComponent(path)}&n=${n}`),
  openFileFolder: (path: string) => post<{ ok: boolean }>('/api/proactive/workspace/open-folder', { path }),
  changeWorkspace: (action: 'move' | 'enable' | 'disable' | 'rebuild' | 'open-folder', body: object = {}) =>
    request<WorkspaceStatus>(`/api/proactive/workspace/${action}`, { method: 'POST', body: JSON.stringify(body) }),
  exportWorkspace: () => request<{ name: string; dataBase64: string }>('/api/proactive/workspace/export'),
  importWorkspace: (dataBase64: string) =>
    request<WorkspaceStatus & { report: { added: string[]; merged: string[]; aside: string[]; refused: string[] } }>('/api/proactive/workspace/import', { method: 'POST', body: JSON.stringify({ dataBase64 }) }),

  // Studies led by a team
  listResearch: () => request<{ studies: ResearchSummary[] }>('/api/research'),
  getResearch: (id: string) => request<{ study: ResearchStudy }>(`/api/research/${id}`),
  researchRoles: () => request<ResearchCatalog>('/api/research/roles'),
  createResearch: (body: object) => post<{ study: ResearchStudy }>('/api/research', body),
  changeResearch: (id: string, action: 'start' | 'continue' | 'extend' | 'check' | 'retry' | 'pause' | 'stop' | 'relaunch' | 'say' | 'member' | 'keep' | 'model' | 'freedom' | 'project' | 'document' | 'settle' | 'sheet' | 'tried' | 'application' | 'result' | 'point' | 'fact' | 'update' | 'keep-old', body: object = {}) => post<{ study: ResearchStudy }>(`/api/research/${id}/${action}`, body),
  deleteResearch: (id: string) => request<{ ok: boolean }>(`/api/research/${id}`, { method: 'DELETE' }),
  researchReport: (id: string) => request<{ markdown: string; html: string }>(`/api/research/${id}/report`),
  researchFacts: (id: string) => request<{ facts: ResearchFact[] }>(`/api/research/${id}/facts`),
  researchDifference: (id: string) => request<{ difference: ResearchDifference }>(`/api/research/${id}/update`),
  researchPage: (id: string) => request<{ page: { title: string; kind: Artifact['type']; content: string; version: number } }>(`/api/research/${id}/page`),
  sourceLibrary: () => request<SourceLibraryView>('/api/research/library'),
  searchLibrary: (body: { q: string; offer?: boolean; meaning?: boolean; feed?: boolean }) => post<SourceLibraryView>('/api/research/library', body),
  saveLibraryItem: (id: number, body: { q?: string; collection?: string; tags?: string; kept?: boolean; shared?: boolean }) =>
    post<SourceLibraryView>(`/api/research/library/${id}`, body),
  removeLibraryItem: (id: number) => request<SourceLibraryView>(`/api/research/library/${id}`, { method: 'DELETE' }),
  proposeRecipe: (question: string) => post<{ wanted: { recipe: string; recipes: string[]; sure: boolean; all?: string[] } | null }>('/api/research/recipe', { question }),
  proposeOutline: (body: { question: string; documents: string[]; model: string }) => post<{ parts: OutlinePart[]; by: 'model' | 'plain' }>('/api/research/outline', body),
  researchTrace: (id: string, event: number) => request<{ trace: AnswerTrace }>(`/api/research/${id}/trace/${event}`),
  researchFile: (id: string, name: string) => request<{ name: string; content: string }>(`/api/research/${id}/files/${encodeURIComponent(name)}`),
  myRecipes: () => request<{ recipes: (ResearchSharedRecipe & { id: string })[]; shown: ResearchRecipe[]; sources?: { id: string; name: string }[] }>('/api/research/recipes'),
  saveRecipe: (recipe: ResearchSharedRecipe & { id?: string }) => post<{ id: string }>(`/api/research/recipes${recipe.id ? `/${recipe.id}` : ''}`, recipe),
  duplicateRecipe: (id: string) => post<{ id: string }>(`/api/research/recipes/${id}/duplicate`, {}),
  deleteRecipe: (id: string) => request<{ recipes: unknown[] }>(`/api/research/recipes/${id}`, { method: 'DELETE' }),
  exportRecipe: (id: string) => request<{ file: { name: string; content: string } }>(`/api/research/recipes/${id}/export`),
  importRecipe: (content: string) => post<RecipeDraft>('/api/research/recipes/import', { content }),
  describeRecipe: (text: string, model: string) => post<RecipeDraft>('/api/research/recipes/describe', { text, model }),
  recipeFromStudy: (study: string) => post<RecipeDraft>('/api/research/recipes/from-study', { study }),
  describeSpecialist: (text: string, model: string, document?: object) => post<{ specialist: ResearchDraftMember }>('/api/research/specialist', { text, model, document }),
  adviseTeam: (body: { question: string; documents: string[]; model: string; asked?: string[]; gives?: string }) => post<ResearchAdvice>('/api/research/advice', body),
  askMoreResearch: (body: { question: string; model: string; answered: { q: string; a: string }[] }) => post<{ questions: ResearchQuestion[] }>('/api/research/advice/more', body),
  researchExtras: (body: { question: string; team: { key: string; role: string; words?: string[] }[]; online: boolean }) => post<ResearchExtras>('/api/research/advice/extras', body),
  testOfferedServer: (id: string) => post<{ answer: 'key' | 'answers' | 'silent'; tools: number }>('/api/research/advice/test', { id }),
  saveSpecialist: (card: { id?: string; name: string; mission: string; cases: SpecialistCase[] }) => post<{ specialists: ResearchSpecialist[]; id: string }>(`/api/research/specialists${card.id ? `/${card.id}` : ''}`, card),
  duplicateSpecialist: (id: string) => post<{ specialists: ResearchSpecialist[]; id: string }>(`/api/research/specialists/${id}/duplicate`, {}),
  deleteSpecialist: (id: string) => request<{ specialists: ResearchSpecialist[] }>(`/api/research/specialists/${id}`, { method: 'DELETE' }),
  exportSpecialist: (id: string) => request<{ file: { name: string; content: string } }>(`/api/research/specialists/${id}/export`),
  importSpecialist: (content: string) => post<{ card: Omit<ResearchRole, 'role'>; cases: SpecialistCase[]; found: SpecialistRef[]; ignored: string[] }>('/api/research/specialists/import', { content }),
  findSpecialistRefs: (card: object) => post<{ found: SpecialistRef[]; error: string }>('/api/research/specialists/sources', card),
  trySpecialist: (body: object) => post<{ trial: SpecialistTrial }>('/api/research/specialists/trial', body),
  researchJudges: () => request<ResearchJudges>('/api/research/judges'),
  chooseJudge: (model: string) => post<ResearchJudges>('/api/research/judges', { model }),
  testJudge: (model: string, key: string) => post<ResearchJudges>('/api/research/judges/test', { model, key }),
  stopJudgeTest: (key: string) => post<{ ok: boolean }>('/api/research/judges/stop', { key }),
  stopSpecialistTrial: (key: string) => post<{ ok: boolean }>('/api/research/specialists/stop', { key }),
  saveResearchTeam: (name: string, team: ResearchDraftMember[]) => post<{ teams: ResearchCatalog['teams'] }>('/api/research/teams', { name, team }),
  // Where the studies search, besides the web
  researchBases: () => request<ResearchBases>('/api/research/sources'),
  saveResearchBase: (id: string, body: { enabled?: boolean; key?: string; options?: Record<string, string> }) => post<ResearchBases>(`/api/research/sources/${id}`, body),
  testResearchBase: (id: string) => post<ResearchBases & { ok: boolean; message: string }>(`/api/research/sources/${id}/test`, {}),
  addResearchBase: (body: { kind: string; address: string; name?: string; words?: string }) => post<ResearchBases>('/api/research/sources', body),
  removeResearchBase: (id: string) => request<ResearchBases>(`/api/research/sources/${id}`, { method: 'DELETE' }),
  chooseResearchBases: (question: string, team: { sources?: string[] }[]) =>
    post<{ proposed: ResearchBaseBrief[]; others: ResearchBaseBrief[]; localOnly: boolean }>('/api/research/sources/choice', { question, team }),
  deleteResearchTeam: (id: string) => request<{ teams: ResearchCatalog['teams'] }>(`/api/research/teams/${id}`, { method: 'DELETE' }),
  // Closed boxes for programs, and the files kept from them
  sandbox: () => request<SandboxState>('/api/sandbox'),
  checkSandbox: () => post<SandboxState>('/api/sandbox/check', {}),
  saveSandbox: (settings: SandboxState['settings']) => post<SandboxState>('/api/sandbox/settings', settings),
  sandboxRuns: (owner = '') => request<{ runs: SandboxRun[] }>(`/api/sandbox/runs?owner=${encodeURIComponent(owner)}`),
  sandboxRun: (id: string) => request<{ run: SandboxRun }>(`/api/sandbox/runs/${id}`),
  sandboxStop: (id: string) => post<{ ok: boolean }>(`/api/sandbox/runs/${id}/stop`, {}),
  sandboxAgain: (id: string, agreed: boolean) => post<{ run?: SandboxRun; ask?: string }>(`/api/sandbox/runs/${id}/again`, { agreed }),
  sandboxFile: (id: string, name: string) => blob(`/api/sandbox/runs/${id}/file?name=${encodeURIComponent(name)}`),
  keepSandboxFile: (id: string, name: string, projectId: string) => post<{ file: { id: string }; read: boolean }>(`/api/sandbox/runs/${id}/keep`, { name, projectId }),
  sandboxBoxes: () => request<{ boxes: SandboxBox[] }>('/api/sandbox/boxes'),
  emptySandbox: (id: string) => request<{ boxes: SandboxBox[] }>(`/api/sandbox/boxes/${id}`, { method: 'DELETE' }),
  files: (query: Record<string, string> = {}) => request<{ files: LibraryFile[] }>(`/api/files?${new URLSearchParams(Object.entries(query).filter(([, v]) => v))}`),
  file: (id: string, use = '') => blob(`/api/files/${id}${use && `?use=${use}`}`),
  fileEntry: (id: string, name: string) => blob(`/api/files/${id}/entry?name=${encodeURIComponent(name)}`),
  filePreview: (id: string, entry = '') => request<{ preview: FilePreviewData }>(`/api/files/${id}/preview${entry && `?entry=${encodeURIComponent(entry)}`}`),
  fileAbout: (id: string) => request<{ file: FileAbout }>(`/api/files/${id}/about`),
  fileModel: (id: string) => request<{ model: FileModel | null }>(`/api/files/${id}/model`),
  fileDiff: (id: string, from: string) => request<{ table: TableChanges | null; lines: { t: '+' | '-' | ' ' | '…'; text: string }[] | null }>(`/api/files/${id}/diff?from=${from}`),
  tryFile: (id: string, ops: FileOp[]) => post<{ name: string; preview: FilePreviewData; model: FileModel | null }>(`/api/files/${id}/try`, { ops }),
  editFile: (id: string, ops: FileOp[]) => post<{ file: LibraryFile }>(`/api/files/${id}/edit`, { ops }),
  restoreFile: (id: string) => post<{ file: LibraryFile }>(`/api/files/${id}/restore`, {}),
  exportFile: (id: string, to: string, sheet = 0) => blob(`/api/files/${id}/export?to=${to}&sheet=${sheet}`),
  unpackFile: (id: string) => post<{ folder: string; files: number; left: string[] }>(`/api/files/${id}/unpack`, {}),
  runFile: (id: string) => post<{ runId: string; status: string; message: string }>(`/api/files/${id}/run`, {}),
  keepFile: (id: string, projectId: string) => post<{ file: { id: string }; read: boolean }>(`/api/files/${id}/keep`, { projectId }),
  deleteFile: (id: string) => request<{ files: LibraryFile[] }>(`/api/files/${id}`, { method: 'DELETE' }),
  // Messaging applications
  channels: () => request<ChannelsData>('/api/proactive/channels'),
  addChannelBot: (kind: string, agentId: string) => request<ChannelsData>('/api/proactive/channels/bot', { method: 'POST', body: JSON.stringify({ kind, agentId }) }),
  changeChannel: (id: string, action: '' | 'setup' | 'code' | 'forget' | 'remove', body: object = {}) =>
    request<ChannelsData>(`/api/proactive/channels/${id}${action && `/${action}`}`, { method: 'POST', body: JSON.stringify(body) }),
  changeSession: (body: { id: string; allowed?: boolean; agent_id?: string; members?: 'owner' | 'all'; remove?: boolean }) =>
    request<ChannelsData>('/api/proactive/channels/session', { method: 'POST', body: JSON.stringify(body) }),

  telegram: () => request<TelegramStatus>('/api/proactive/telegram'),
  changeTelegram: (action: '' | 'token' | 'link' | 'forget', body: object = {}) =>
    request<TelegramStatus>(`/api/proactive/telegram${action && `/${action}`}`, { method: 'POST', body: JSON.stringify(body) }),
  grants: () => request<{ grants: ToolGrant[]; history: ToolApproval[] }>('/api/proactive/grants'),
  changeGrant: (action: 'revoke' | 'convert' | 'revoke-all', id?: string) =>
    request<{ grants: ToolGrant[]; history: ToolApproval[] }>(`/api/proactive/grants/${action}`, { method: 'POST', body: JSON.stringify({ id }) }),
  resolveApproval: (id: string, decision: 'allow' | 'deny', grant?: GrantRequest) =>
    request<{ ok: boolean }>(`/api/tools/approvals/${id}`, { method: 'POST', body: JSON.stringify({ decision, grant }) }),

  codeInfo: () => request<CodeInfo>('/api/code/info'),
  getCodeTree: (folder?: string) => request<{ folder: string; tree: any[] }>(`/api/code/tree${folder ? `?folder=${encodeURIComponent(folder)}` : ''}`),
  readCodeFile: (path: string) => request<{ path: string; content: string; whole: boolean }>(`/api/code/file?path=${encodeURIComponent(path)}`),
  saveCodeFile: (body: { path: string; content: string; was: string; sessionId: string }) => post<{ change: CodeChange | null }>('/api/code/file', body),
  codeSession: (id: string) => request<CodeSession>(`/api/code/session/${id}`),
  settleChange: (id: string, act: 'approve' | 'reject' | 'undo') => post<{ change: CodeChange }>(`/api/code/diff/${id}/${act}`, {}),

  // Plugins (API v2)
  listPlugins: () => request<{ plugins: any[]; safeMode: boolean }>('/api/plugins'),
  /** Writes a first plugin in a new folder of the one chosen. */
  createPlugin: (path: string, name: string) => post<{ path: string }>('/api/plugins/create', { path, name }),
  previewPlugin: (source: { type: 'github'; repo: string } | { type: 'folder'; path: string }) =>
    request<any>('/api/plugins/preview', { method: 'POST', body: JSON.stringify({ source }) }),
  installPlugin: (token: string) => request<{ plugin: any; plugins: any[] }>('/api/plugins/install', { method: 'POST', body: JSON.stringify({ token }) }),
  setPluginEnabled: (id: string, enabled: boolean) =>
    request<{ plugins: any[] }>(`/api/plugins/${encodeURIComponent(id)}/${enabled ? 'enable' : 'disable'}`, { method: 'POST' }),
  removePlugin: (id: string) => request<{ plugins: any[] }>(`/api/plugins/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  pluginCallResult: (callId: string, body: { ok: boolean; result?: unknown; error?: string }) =>
    request<{ ok: boolean }>(`/api/plugins/calls/${encodeURIComponent(callId)}`, { method: 'POST', body: JSON.stringify(body) }),
  pluginStorage: (id: string) => request<{ data: unknown }>(`/api/plugins/${encodeURIComponent(id)}/storage`),
  setPluginStorage: (id: string, data: unknown) =>
    request<{ ok: boolean }>(`/api/plugins/${encodeURIComponent(id)}/storage`, { method: 'POST', body: JSON.stringify({ data }) }),

  getTerminal: (session = '') => request<{ cwd: string }>(`/api/code/terminal?session=${encodeURIComponent(session)}`),
  killTerminal: (id: string) => request<{ ok: boolean }>('/api/code/terminal/kill', { method: 'POST', body: JSON.stringify({ id }) }),
  /** Runs a user command in the Code workspace; output arrives as events. */
  async streamTerminal(body: { command: string; sessionId: string; tests: boolean }, onEvent: (ev: any) => void, signal?: AbortSignal): Promise<void> {
    const res = await fetch('/api/code/terminal/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`Terminal : HTTP ${res.status}`);
    await readSSE(res.body, onEvent);
  },

  async streamChat(payload: any, onEvent: (ev: any) => void, signal?: AbortSignal): Promise<void> {
    const res = await fetch('/api/chat/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
      signal,
    });
    if (res.status === 401) throw new AuthError(tx('Non autorisé', 'Unauthorized'));
    if (res.status === 423) {
      setSessionToken(null);
      lockListener?.();
      throw new LockedError();
    }
    if (!res.ok || !res.body) throw new Error(tx(`Erreur streaming HTTP ${res.status}`, `Streaming error HTTP ${res.status}`));
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        try {
          onEvent(JSON.parse(line.slice(5).trim()));
        } catch {
          // ignore malformed event
        }
      }
    }
  },

  connectWebSocket(onMessage: (data: any) => void): WebSocket {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`, wsProtocols());
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(e.data));
      } catch {
        // ignore
      }
    };
    return ws;
  },
};
