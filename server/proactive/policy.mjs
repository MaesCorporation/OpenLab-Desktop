// Rules applied by the backend to every run, with or without a user in front of the screen:
// capabilities, local-only mode, pause, and what must never be written or sent in clear.
import { searxngAllowedLocally, searxngTrust } from '../connectors/websearch.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';
import { tr } from '../i18n.mjs';

export const capability = (db, key) => (db.getSetting('capabilities', {}) || {})[key] !== false;
export const isLocalOnly = (db) => (db.getSetting('privacy', {}) || {}).localOnlyMode === true;

const PROACTIVITY_DEFAULTS = {
  paused: false,
  tasksPaused: false,
  maxParallel: 2,
  /** How long a run waits for the user's consent. */
  approvalHours: 24,
  /** What a paired device may allow: 'all', 'read' or 'none'. Lasting permissions stay on the computer. */
  deviceApprovals: 'all',
  notify: {
    quiet: { enabled: false, from: '22:00', to: '08:00' },
    /** An urgent message still goes through during the quiet hours. */
    urgentBypass: true,
    maxPerHour: 10,
    maxPerDay: 40,
    /** Hour of the summary of what was not worth an interruption. */
    digestHour: 18,
    minPriority: { desktop: 'normal', telegram: 'normal' },
  },
  /** Most the agent may spend in a day, all runs together (USD). 0: no limit of its own. */
  dailyCapUsd: 0,
  /** Finished runs, requests and read messages are deleted after this long. */
  retentionDays: 90,
  /**
   * 'manual': the model of the task, of the project, or the default one. 'local' / 'cloud': always that one.
   * 'hybrid': local for sorting and project data, online for the rest. A model chosen for a task always wins.
   */
  routing: { mode: 'manual', localModel: '', cloudModel: '', fallback: false },
  /** Helpers started by a run: reading only, one level deep. */
  delegation: { enabled: false, maxPerRun: 3, maxCostUsd: 0.1, timeoutMs: 120_000 },
  /** Looks at what changed. Off until the user turns it on, then only observes. */
  heartbeat: {
    enabled: false,
    intervalMinutes: 30,
    from: '08:00',
    to: '21:00',
    model: '',
    /** 'observe': proposals only. 'act': may start runs, which still ask before acting. */
    mode: 'observe',
    maxActions: 2,
    maxCostPerRunUsd: 0.05,
    maxCostPerDayUsd: 0.25,
  },
  /** Sites a run that knows the user's data may read without asking. */
  egressHosts: [],
};

export const proactivity = (db) => {
  const saved = db.getSetting('proactivity', {}) || {};
  const notify = { ...PROACTIVITY_DEFAULTS.notify, ...(saved.notify || {}) };
  notify.minPriority = { ...PROACTIVITY_DEFAULTS.notify.minPriority, ...(notify.minPriority || {}) };
  const merged = Object.fromEntries(['heartbeat', 'routing', 'delegation'].map((k) => [k, { ...PROACTIVITY_DEFAULTS[k], ...(saved[k] || {}) }]));
  return { ...PROACTIVITY_DEFAULTS, ...saved, ...merged, notify };
};

const httpError = (status, message) => Object.assign(new Error(message), { status });
const offline = (what) => tr(`Mode local uniquement : ${what}.`, `Local-only mode: ${what}.`);

/** Throws when the model would leave this computer (or the local network) in local-only mode. */
export function assertModelAllowed(db, provider, modelId, isLocal) {
  if (!isLocalOnly(db)) return;
  // Ollama also relays models that run on its own servers: their names end in "cloud".
  const relayed = provider.type === 'ollama' && /[:-]cloud$/i.test(modelId);
  if (!isLocal || relayed || (provider.base_url && !isPrivateHostUrl(provider.base_url)))
    throw httpError(403, offline(tr(`le modèle ${modelId} est en ligne`, `the model ${modelId} is online`)));
}

/**
 * Why a tool may not run right now (capability off, connector permission, local-only mode), or ''.
 * @param {object} ctx
 * @param {(id:string) => object|null} ctx.connector  raw connector row
 * @param {(tool:string) => object|null} ctx.mcpServer server behind an MCP tool
 */
export function toolBlockedReason(db, name, args, { connector, mcpServer }) {
  const off = (what) => tr(`${what} : désactivé dans Paramètres › Capacités.`, `${what}: turned off in Settings › Capabilities.`);
  const local = isLocalOnly(db);
  if (name.startsWith('mcp__')) {
    if (!capability(db, 'mcpEnabled')) return off('MCP');
    const server = mcpServer(name);
    if (local && server && server.transport !== 'stdio' && !isPrivateHostUrl(server.url)) return offline(tr('ce serveur MCP est en ligne', 'this MCP server is online'));
  }
  if (name.startsWith('code_') && !capability(db, 'codeExecutionEnabled')) return off(tr('Mode Code', 'Code mode'));
  if (name === 'connector_web_search') {
    if (!capability(db, 'webSearchEnabled')) return off(tr('Recherche web', 'Web search'));
    const cfg = connector('web_search')?.config || {};
    if (local && !(cfg.engine === 'searxng' && searxngAllowedLocally(cfg)))
      return offline(
        cfg.engine === 'searxng' && searxngTrust(cfg) === 'unconfirmed'
          ? tr('confirmez que cette adresse SearXNG est bien votre instance, dans Plug-ins › Connecteurs › Recherche web', 'confirm that this SearXNG address is your own instance, in Plug-ins › Connectors › Web search')
          : tr('la recherche web est bloquée. Seule une instance SearXNG sur cet ordinateur ou sur votre réseau reste possible', 'web search is blocked. Only a SearXNG instance on this computer or your network is possible')
      );
  }
  // OpenLab's browser goes to the Internet by nature: in local-only mode it is not used, and that is said.
  if (name.startsWith('browser_')) {
    if (local) return offline(tr('le navigateur d’OpenLab va sur Internet', 'OpenLab’s browser goes to the Internet'));
    if ((db.getSetting('browser', {}) || {}).enabled === false) return tr('Le navigateur d’OpenLab est désactivé dans Paramètres › Navigateur.', 'OpenLab’s browser is turned off in Settings › Browser.');
  }
  if (name === 'connector_http_fetch') {
    if (local && args?.url && !isPrivateHostUrl(args.url)) return offline(tr('cette adresse est en ligne', 'this address is online'));
    const write = String(args?.method || 'GET').toUpperCase() !== 'GET';
    if (connector('http_rest')?.permissions?.[write ? 'write' : 'read'] === false)
      return tr('Ce type de requête est désactivé pour le connecteur HTTP.', 'This kind of request is turned off for the HTTP connector.');
  }
  const [id, need] = { connector_fs_read: ['filesystem', 'read'], connector_fs_list: ['filesystem', 'read'], connector_fs_write: ['filesystem', 'write'], connector_shell_exec: ['shell', 'write'], connector_sqlite_query: ['sqlite_inspector', 'read'] }[name] || [];
  if (id && connector(id)?.permissions?.[need] === false) return tr('Permission désactivée pour ce connecteur.', 'Permission turned off for this connector.');
  return '';
}

/**
 * Reading can also send: an address can carry a document away. A run that holds the user's own
 * data asks before reading a site that is not on the list. Web search goes to the engine the
 * user chose and is not concerned.
 * @returns {string} the host to ask about, or ''
 */
export function egressHost(db, name, args, mcpServer) {
  // A program that can reach a host can also send there what it read.
  if (name === 'sandbox_run') return args?._box?.reach?.[0] || '';
  const url = name === 'connector_http_fetch' ? args?.url : name.startsWith('mcp__') ? mcpServer(name)?.url : '';
  if (!url || isPrivateHostUrl(url)) return '';
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
  const allowed = (proactivity(db).egressHosts || []).some((h) => host === h || host.endsWith(`.${h}`));
  return allowed ? '' : host;
}

/** Tools whose result is the user's own data. */
export const readsPrivateData = (name) => /^(connector_(fs_|sqlite_|shell_)|mcp__|skill_exec_|memory_|note_|goal_|tracked_item_|follow_up_)/.test(name);

// --- Secrets never appear in logs, steps, notifications or API answers --------------------

const SECRET_KEY = /(pass(word|wd|phrase)?|secret|token|api[-_]?key|authori[sz]ation|cookie|credential|private[-_]?key|access[-_]?key|signature)$/i;
const SECRET_VALUE = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}/g,
  /\b(ghp|gho|ghu|ghs|ghr|github_pat|glpat|hf|xox[abprs]|npm|tvly|BSA)[-_][A-Za-z0-9_-]{10,}/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\b\d{8,10}:[A-Za-z0-9_-]{30,}/g, // Telegram bot token
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];
export const HIDDEN = '••••';

/** Does this text hold a secret, known or by its form? Stricter than `redactText`: for a file that is about to be given away. */
export const holdsSecret = (text, known = []) => {
  const t = String(text ?? '');
  return (
    known.some((k) => k && k.length >= 6 && t.includes(k)) ||
    SECRET_VALUE.some((re) => t.search(re) >= 0) ||
    /(?:password|passwd|secret|token|api[-_]?key)["']?\s*[=:]\s*["'](?=[^"']*\d)(?=[^"']*[A-Za-z])[^\s"']{14,}["']/i.test(t) ||
    /^[A-Z_]*(?:PASSWORD|SECRET|TOKEN|API_?KEY)[A-Z_]*\s*=\s*\S+/m.test(t)
  );
};

/** Text with anything that looks like a secret, and the known secrets, replaced. */
export function redactText(text, known = []) {
  let out = String(text ?? '');
  for (const k of known) if (k && k.length >= 6) out = out.split(k).join(HIDDEN);
  for (const re of SECRET_VALUE) out = out.replace(re, HIDDEN);
  return out
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${HIDDEN}`)
    .replace(/([?&][^=&\s]*(?:key|token|secret|password|signature|auth)[^=&\s]*=)[^&\s"']+/gi, `$1${HIDDEN}`)
    .replace(/((?:--?|\b)[\w-]*(?:password|passwd|secret|token|api[-_]?key)["']?\s*[=:]\s*["']?)[^\s"',}&]+/gi, `$1${HIDDEN}`)
    .replace(/(\/\/[^/\s:@]+:)[^/\s@]+@/g, `$1${HIDDEN}@`);
}

/** Same for a JSON value: secret-looking keys lose their value whatever it looks like. */
export function redact(value, known = [], depth = 0) {
  if (typeof value === 'string') return redactText(value, known);
  if (!value || typeof value !== 'object') return value;
  if (depth > 8) return '…';
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => redact(v, known, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) && v ? HIDDEN : redact(v, known, depth + 1)]));
}
