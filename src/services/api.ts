// Unified REST + WebSocket Client (works seamlessly in Electron, Local Web, Mobile LAN & Tunnel)

function getBaseUrl(): string {
  if (typeof window === 'undefined') return 'http://127.0.0.1:3847';
  const { protocol, hostname, port } = window.location;
  // In Vite dev mode (5173), point to local backend 3847
  if (port === '5173') {
    return `${protocol}//${hostname}:3847`;
  }
  return '';
}

function getRemoteToken(): string {
  if (typeof window === 'undefined') return '';
  const urlToken = new URLSearchParams(window.location.search).get('token');
  if (urlToken) {
    localStorage.setItem('claude_remote_token', urlToken);
    return urlToken;
  }
  return localStorage.getItem('claude_remote_token') || '';
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getRemoteToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers['X-Remote-Token'] = token;

  const res = await fetch(`${getBaseUrl()}${path}`, { ...options, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  getBaseUrl,
  bootstrap: () => request<any>('/api/bootstrap'),
  getModels: () => request<{ models: any[] }>('/api/models'),
  saveSetting: (key: string, value: unknown) =>
    request('/api/settings/' + key, { method: 'POST', body: JSON.stringify({ value }) }),
  saveProvider: (provider: any) =>
    request<{ providers: any[] }>('/api/providers', { method: 'POST', body: JSON.stringify(provider) }),

  listConversations: () => request<{ conversations: any[] }>('/api/conversations'),
  getConversation: (id: string) => request<{ conversation: any }>(`/api/conversations/${id}`),
  createConversation: (data: any) =>
    request<{ conversation: any }>('/api/conversations', { method: 'POST', body: JSON.stringify(data) }),
  updateConversation: (id: string, patch: any) =>
    request<{ conversation: any }>(`/api/conversations/${id}`, { method: 'POST', body: JSON.stringify(patch) }),
  deleteConversation: (id: string) =>
    request(`/api/conversations/${id}`, { method: 'DELETE' }),
  searchMessages: (q: string) => request<{ results: any[] }>(`/api/search?q=${encodeURIComponent(q)}`),

  listArtifacts: () => request<{ artifacts: any[] }>('/api/artifacts'),
  saveArtifact: (art: any) =>
    request<{ artifact: any }>('/api/artifacts', { method: 'POST', body: JSON.stringify(art) }),

  saveProject: (proj: any) =>
    request<{ project: any; projects: any[] }>('/api/projects', { method: 'POST', body: JSON.stringify(proj) }),
  deleteProject: (id: string) =>
    request<{ projects: any[] }>(`/api/projects/${id}`, { method: 'DELETE' }),
  uploadProjectDoc: (projectId: string, doc: any) =>
    request<{ projects: any[] }>(`/api/projects/${projectId}/documents`, { method: 'POST', body: JSON.stringify(doc) }),
  deleteProjectDoc: (docId: string) =>
    request<{ projects: any[] }>(`/api/documents/${docId}`, { method: 'DELETE' }),

  saveMCP: (srv: any) => request<{ servers: any[] }>('/api/mcp', { method: 'POST', body: JSON.stringify(srv) }),
  deleteMCP: (id: string) => request<{ servers: any[] }>(`/api/mcp/${id}`, { method: 'DELETE' }),
  startMCP: (id: string) => request<{ servers: any[] }>(`/api/mcp/${id}/start`, { method: 'POST' }),
  stopMCP: (id: string) => request<{ servers: any[] }>(`/api/mcp/${id}/stop`, { method: 'POST' }),
  importMCP: (json: any) => request<{ servers: any[] }>('/api/mcp/import', { method: 'POST', body: JSON.stringify(json) }),

  updateConnector: (id: string, patch: any) =>
    request<{ connectors: any[] }>(`/api/connectors/${id}`, { method: 'POST', body: JSON.stringify(patch) }),
  testConnector: (id: string) =>
    request<{ ok: boolean; message: string; connectors: any[] }>(`/api/connectors/${id}/test`, { method: 'POST' }),

  saveSkill: (skill: any) => request<{ skills: any[] }>('/api/skills', { method: 'POST', body: JSON.stringify(skill) }),
  importSkillMd: (markdown: string) =>
    request<{ skills: any[] }>('/api/skills/import', { method: 'POST', body: JSON.stringify({ markdown }) }),
  deleteSkill: (id: string) => request<{ skills: any[] }>(`/api/skills/${id}`, { method: 'DELETE' }),

  saveTask: (task: any) => request<{ tasks: any[] }>('/api/tasks', { method: 'POST', body: JSON.stringify(task) }),
  deleteTask: (id: string) => request<{ tasks: any[] }>(`/api/tasks/${id}`, { method: 'DELETE' }),
  runTaskNow: (id: string) => request<{ ok: boolean; tasks: any[] }>(`/api/tasks/${id}/run`, { method: 'POST' }),

  getUsage: () => request<any>('/api/usage'),
  revokeSession: (id: string) => request<{ sessions: any[] }>(`/api/sessions/${id}/revoke`, { method: 'POST' }),
  toggleTunnel: (action: 'start' | 'stop', provider = 'cloudflare') =>
    request<{ tunnelUrl: string; note?: string }>('/api/remote/tunnel', {
      method: 'POST',
      body: JSON.stringify({ action, provider }),
    }),

  getCodeTree: (folder?: string) =>
    request<{ folder: string; tree: any[] }>(`/api/code/tree${folder ? `?folder=${encodeURIComponent(folder)}` : ''}`),
  readCodeFile: (path: string) =>
    request<{ path: string; content: string }>(`/api/code/file?path=${encodeURIComponent(path)}`),
  approveDiff: (id: string) => request(`/api/code/diff/${id}/approve`, { method: 'POST' }),
  rejectDiff: (id: string) => request(`/api/code/diff/${id}/reject`, { method: 'POST' }),

  async streamChat(
    payload: any,
    onEvent: (ev: any) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const token = getRemoteToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['X-Remote-Token'] = token;

    const res = await fetch(`${getBaseUrl()}/api/chat/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`Erreur streaming HTTP ${res.status}`);
    }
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
          // ignore
        }
      }
    }
  },

  connectWebSocket(onMessage: (data: any) => void): WebSocket {
    const base = getBaseUrl() || window.location.origin;
    const wsUrl = base.replace(/^http/, 'ws') + '/ws';
    const ws = new WebSocket(wsUrl);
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
