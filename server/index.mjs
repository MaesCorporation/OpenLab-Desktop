import {
  loadCustomization,
  writeCustomization,
  listRestorePoints,
  restoreRestorePoint,
  exportProfile,
  importProfile,
  watchCustomization,
  parseAiProposal,
  AI_CUSTOMIZE_SYSTEM,
} from './customization/store.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';

import { LocalDB } from './db.mjs';
import { money } from './ai/money.mjs';
import { discoverModels, detectLocalProviders, reasoningLookup } from './ai/catalog.mjs';
import { chosenLevel, levelOf } from './ai/reasoning.mjs';
import { createSpecialistRoutes } from './agents/specialists.mjs';
import { readPage } from './web/pages.mjs';
import { PricingService } from './ai/pricing.mjs';
import { AIRouter, isLocalProvider, parseModelId } from './ai/router.mjs';
import { LocalEngine } from './engine/engine.mjs';
import { MCPManager } from './mcp/manager.mjs';
import { ConnectorRegistry } from './connectors/registry.mjs';
import { SearchLog } from './connectors/searchlog.mjs';
import { BrowserTools } from './browser/tools.mjs';
import { FILE_TOOL, insideName, Sandbox, SANDBOX_TOOL } from './sandbox/sandbox.mjs';
import { createSandboxRoutes } from './sandbox/routes.mjs';
import { boxInputs } from './sandbox/inputs.mjs';
import { KeptFiles } from './storage/kept.mjs';
import { Library } from './storage/library.mjs';
import { MadeFiles } from './storage/made.mjs';
import { makeFile } from './files/write.mjs';
import { limitsOf, refusedSize, wrongSizes } from './files/size.mjs';
import { wantedFiles } from './files/wanted.mjs';
import { BrowserLogins } from './browser/logins.mjs';
import { engineName } from './connectors/websearch.mjs';
import { FREE_SEARCHES, SEARCH_TOOL } from './ai/toolguard.mjs';
import { SkillsManager } from './skills/manager.mjs';
import { SkillText } from './skills/text.mjs';
import { LocalRAGStore } from './rag/vectorStore.mjs';
import { parseNaturalSchedule, previewSchedule, systemTimezone, upcoming } from './scheduler/cron.mjs';
import { setServerLang, tr } from './i18n.mjs';
import { searchMcp, searchSkills } from './catalog.mjs';
import { searchDiscover } from './mcp/huggingface.mjs';
import { instructionsForLang, ownInstructions } from './builtin-labels.mjs';
import { extractDocumentText } from './rag/extract.mjs';
import { Originals } from './storage/originals.mjs';
import { cleanAttachments, withChanges } from './ai/attachments.mjs';
import { onlyAsks } from './artifact/extract.mjs';
import { convertMedia, framesOf } from './media/convert.mjs';
import { LOOK_TOOL, MediaReader } from './media/look.mjs';
import { CodeTools, codeTools } from './code/tools.mjs';
import { GitHub, githubTools } from './code/github.mjs';
import { briefOf, namedFiles } from './code/brief.mjs';
import { kindText } from './code/kinds.mjs';
import { cleanFolder, folderIn, freshFolder, refusedFolder } from './code/folders.mjs';
import { Previews } from './code/preview.mjs';
import { createCodeRoutes } from './code/routes.mjs';
import { Sessions } from './code/session.mjs';
import { Outputs } from './harness/output.mjs';
import { TerminalSessions } from './code/terminal.mjs';
import { Tailscale } from './remote/tailscale.mjs';
import { PluginStore, PluginBridge, pluginFrameCsp, pluginFrameHtml } from './plugins/store.mjs';
import { authenticate, AuthFailureLimiter, PairingCodes, randomToken, readSessionToken, sha256, WS_PROTOCOL } from './security/auth.mjs';
import { classifyTool } from './security/policy.mjs';
import { ApprovalStore } from './proactive/approvals.mjs';
import { AccountManager } from './security/account.mjs';
import { listenOnFreePort } from './security/ports.mjs';
import { isPrivateHostUrl } from './security/netguard.mjs';
import { scrubPaths } from './security/scrub.mjs';
import { SecretBox } from './security/secretbox.mjs';
import { APP, env } from './config.mjs';
import { artifactFrameCsp, artifactFrameHtml } from './artifact/frame.mjs';
import { ContextBuilder } from './proactive/context.mjs';
import { DELEGATE_TOOL, delegateTool } from './proactive/delegate.mjs';
import { Builder } from './agents/builder.mjs';
import { AgentRegistry } from './agents/registry.mjs';
import { callOptions, missingSources } from './agents/options.mjs';
import { GROUP_TOOLS } from './proactive/context.mjs';
import { Workspace } from './workspace/workspace.mjs';
import { MEMORY_TOOLS, MemoryStore } from './proactive/memory.mjs';
import { createProactive } from './proactive/index.mjs';
import { ApiTokens, createApiRoutes } from './api/api.mjs';
import { createImportRoutes, Imports } from './imports/imports.mjs';
import { createProjectRoutes, Projects } from './projects/projects.mjs';
import { ProjectPackages } from './projects/package.mjs';
import { nodePath } from './sandbox/platform.mjs';
import { keepOldStudies } from './storage/old-studies.mjs';
import { Waits } from './ai/waits.mjs';
import { carriesSecret } from './security/auto.mjs';
import { isSubscription, Subscriptions } from './subscriptions/service.mjs';
import { answerMessage, attachedNames, isLocalModel, saveArtifacts, searchOf } from './proactive/agent.mjs';
import { Freedom } from './agents/freedom.mjs';
import { Favicons } from './connectors/favicons.mjs';
import { cleanLimits } from './security/auto.mjs';
import { howToWork, modelFacts } from './models/facts.mjs';
import { Turns } from './harness/turns.mjs';
import { Trace } from './ai/trace.mjs';
import { addUsage, emptyUsage } from './ai/usage.mjs';
import { today } from './proactive/context.mjs';
import { verifiedAnswer } from './verify/answer.mjs';
import { verdict } from './verify/session.mjs';
import { completeFiles } from './files/complete.mjs';
import { glimpse, joinedNote, rightTables, withoutGuesses, withoutTotal } from './files/total.mjs';
import { Hands, SEND_TOOL, WRITE_TOOL } from './agents/hands.mjs';
import { capability, isLocalOnly, proactivity, toolBlockedReason } from './proactive/policy.mjs';
import { listBackups, scheduleRestore, createBackup, rotateBackups } from './storage/backups.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const VENDOR_DIR = path.resolve(__dirname, '../vendor');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
};

/** Routes a paired device (phone, other browser) may not call: only the desktop app can. */
const APP_ONLY_ROUTES = [
  /^\/api\/customization/,
  /^\/api\/remote\//,
  /^\/api\/devices/,
  /^\/api\/providers$/,
  /^\/api\/mcp/,
  /^\/api\/connectors\//,
  /^\/api\/skills/,
  /^\/api\/code\/(tree|file|terminal|folder|session)/,
  /^\/api\/plugins/,
  /^\/api\/local-models/,
  /^\/api\/import$/,
  /^\/api\/settings\/(remote|browser|toolPermissions|codeWorkspace|backups|modelPrices|pricing|budget|privacy|capabilities|proactivity)$/,
  /^\/api\/backups/,
  /^\/api\/browser\//,
  /^\/api\/auth\/(setup|skip-setup|disable|reset-forgotten|change-password|recovery-code|settings)$/,
];

function getLocalIPs() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) ips.push(iface.address);
    }
  }
  return ips.length ? ips : ['127.0.0.1'];
}

export const MAX_BODY_BYTES = 25 * 1024 * 1024;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Settings keys a client may write; anything else is refused. */
const SETTINGS_KEYS = new Set([
  'profile',
  'appearance',
  'assistant',
  'capabilities',
  'notifications',
  'privacy',
  'proactivity',
  'wellness',
  'remote',
  'codeWorkspace',
  'toolPermissions',
  'backups',
  'modelPrices',
  'pricing',
  'budget',
  'usageDisplay',
  'rag',
  'onboarding',
  'shortcuts',
  'browser',
]);

/**
 * Minimal schema check for request bodies: `spec` maps field → 'string' |
 * 'string?' | 'object' | 'object?' | 'array?' | 'boolean?'. Required strings
 * must be non-empty. Throws a 400 instead of letting bad input reach SQLite.
 */
function requireFields(body, spec) {
  for (const [key, rule] of Object.entries(spec)) {
    const optional = rule.endsWith('?');
    const type = optional ? rule.slice(0, -1) : rule;
    const v = body[key];
    if (v === undefined || v === null) {
      if (optional) continue;
      throw httpError(400, `Champ « ${key} » manquant.`);
    }
    const ok = type === 'array' ? Array.isArray(v) : type === 'object' ? typeof v === 'object' && !Array.isArray(v) : typeof v === type;
    if (!ok) throw httpError(400, `Champ « ${key} » invalide.`);
    if (type === 'string' && !optional && !v.trim()) throw httpError(400, `Champ « ${key} » vide.`);
  }
}

/** The bytes as they came: a signature covers them exactly. */
async function readRawBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > limit) throw httpError(413, tr('Requête trop volumineuse.', 'Request too large.'));
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** What a conversation is called and uses: words. The database would take `true` for a title, and keep "1". */
function onlyTexts(body) {
  for (const k of ['id', 'title', 'mode', 'model', 'provider', 'reasoning_effort', 'execution_mode', 'icon_type', 'agent_id'])
    if (typeof body[k] !== 'string' && (k === 'title' ? body[k] !== undefined : body[k] != null)) throw httpError(400, tr(`Valeur invalide : ${k}.`, `Invalid value: ${k}.`));
  if (body.project_id && typeof body.project_id !== 'string') throw httpError(400, tr('Valeur invalide : project_id.', 'Invalid value: project_id.'));
}

/**
 * Reads a JSON object body. Stops buffering as soon as the size limit is hit
 * (the old version kept accumulating after rejecting: memory DoS), and only
 * accepts a JSON object so handlers can destructure safely.
 */
function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        reject(httpError(413, tr('Requête trop volumineuse.', 'Request too large.')));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      const text = Buffer.concat(chunks).toString('utf-8');
      if (!text) return resolve({});
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return reject(httpError(400, 'Corps JSON invalide.'));
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return reject(httpError(400, tr('Le corps doit être un objet JSON.', 'The body must be a JSON object.')));
      }
      resolve(parsed);
    });
    req.on('error', (e) => {
      if (!failed) reject(e);
    });
  });
}

// No CORS headers on purpose: the UI is always served from this same origin
// (packaged app, remote web UI) or through the Vite dev proxy. Without
// `Access-Control-Allow-Origin`, other web pages can neither read responses
// nor pass the preflight needed for JSON requests.
function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

/**
 * CSP of the app UI (production build served by this server). No inline or
 * remote scripts; inline styles are needed by React `style` props. Artifacts
 * run in /artifact-frame, which has its own, stricter policy.
 */
export const RENDERER_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:", // joined videos, read in the window
  "font-src 'self' data:",
  "connect-src 'self'",
  // The page of a session of code, on a port of this computer: another origin, in a closed frame.
  "frame-src 'self' http://127.0.0.1:* http://localhost:*",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Settings sent to clients never include secrets. */
function publicSettings(all) {
  const { telegram: _chat, telegramOffset: _offset, heartbeatState: _state, searchQuota: _quota, ...rest } = all;
  // Who is linked to a messaging application is only shown on its own screen.
  const copy = Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith('channel.')));
  if (copy.remote) {
    const { token, ...rest } = copy.remote;
    copy.remote = rest;
  }
  return copy;
}

function deviceTypeFromUA(ua = '') {
  if (/mobile|android|iphone|ipad/i.test(ua)) return 'mobile';
  return 'browser';
}

/**
 * Resolve a URL path to a file inside `root`, or null. Decodes once, rejects
 * NUL bytes and anything that escapes `root` after resolution.
 */
export function resolveStaticPath(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const target = path.resolve(root, '.' + path.posix.normalize('/' + decoded.replace(/\\/g, '/')));
  const rel = path.relative(root, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return target;
}

/**
 * @param {object} opts
 * @param {number} [opts.port]            preferred port (default 3847)
 * @param {boolean} [opts.allowPortFallback] use a random free port if the preferred one is busy
 * @param {string} [opts.dataDir]
 * @param {string} [opts.appSecret]       secret shared with the desktop window (generated if absent)
 * @param {string} [opts.dataKeyHex]      AES key protected by Electron safeStorage
 * @param {'os'|'weak'} [opts.keyProtection]
 * @returns {Promise<{port:number, appSecret:string, close:()=>Promise<void>, db:LocalDB}>}
 */
/** Why a search gave nothing, in its own words; '' when it gave something. */
const searchOutcomeText = (output) => {
  try {
    const o = JSON.parse(output);
    return o.results?.length ? '' : o.said || o.message || o.error || '';
  } catch {
    return '';
  }
};

export async function startServer({
  port = Number(env('PORT') || APP.defaultPort),
  allowPortFallback = false,
  dataDir,
  appSecret = '',
  dataKeyHex = '',
  keyProtection = 'file',
  allowedDevOrigins = [],
  startupNotices = [],
  safeMode = false,
  /** Tests only: replaces fetch for plugin downloads from GitHub. */
  pluginFetch = null,
  /** Tests only: replaces the network of the web search engines. */
  searchFetch = null,
  /** Tests only: replaces the downloads of skills. */
  skillFetch = null,
  tailscaleRunner = null,
  tailscaleExists = null,
  /** Tests only: replaces the downloads and the program of the built-in engine. */
  engineOptions = {},
  /** Tests only: shorter delays. */
  proactiveOptions = {},
  /** Tests only: replaces the pages read by « Réponse vérifiée ». */
  verifyOptions = {},
  /** Tests only: a GitHub of their own. */
  githubOptions = {},
  /** Tests only: other programs in place of those of the subscriptions. */
  subscriptionOptions = {},
  /** Tests: how long a tool works before the user is told. */
  waitOptions = {},
  sandboxOptions = {},
  /** Tells the desktop shell whether the agent is paused. */
  onProactiveState = () => {},
  /** Shows a system notification, even with the window closed. */
  onNotification = null,
  /** Opens a folder in the file manager (Electron). */
  onOpenFolder = null,
  /** Tells the desktop shell the address of a preview, before the window shows it: every other one is refused there. */
  onPreview = null,
  /** Told when a model starts to work, and when none does any more: the computer must not fall asleep meanwhile. */
  onBusy = null,
  /** OpenLab's browser, in the desktop app: `ask(op, args)`. null on a server, or without Electron. */
  browser = null,
  /**
   * On a server (server/host.mjs): `{ publicHost, listenHost }`. Reached through a proxy with HTTPS, every
   * client is a paired device that logs in; scripts and the terminal are off.
   */
  hosted = null,
  verifyUser = null,
} = {}) {
  const secretBox = dataKeyHex ? SecretBox.fromHex(dataKeyHex, keyProtection) : null;
  const db = new LocalDB(dataDir, secretBox ? { secretBox } : {});
  setServerLang(db.getSetting('appearance', {})?.language);
  const keyStorage = db.secretBox.protection; // 'os' | 'weak' | 'file'
  if (!appSecret) appSecret = randomToken(32);
  const pairing = new PairingCodes();
  const authFailures = new AuthFailureLimiter();
  const wsClients = new Map(); // ws -> { kind: 'app'|'device', deviceId?, ip }
  const terminal = new TerminalSessions();
  let tunnelProc = null;
  // Tailscale: encrypted access from the user's own devices (see server/remote/tailscale.mjs).
  const tailscale = new Tailscale({ ...(tailscaleRunner ? { run: tailscaleRunner } : {}), ...(tailscaleExists ? { exists: tailscaleExists } : {}) });
  let tailscaleServe = { url: '', host: '', target: '', error: '', enableUrl: '' };
  let activeTunnelUrl = '';
  let boundPort = port;
  const remoteServers = []; // extra listeners on LAN addresses while remote control is on

  /** `forDevice` gives paired devices their own version of the message (null: nothing). */
  const broadcast = (payload, forDevice = null) => {
    const msg = JSON.stringify(payload);
    const deviceMsg = forDevice ? JSON.stringify(forDevice(payload)) : msg;
    for (const [ws, info] of wsClients) {
      const text = info.kind === 'app' ? msg : deviceMsg;
      if (ws.readyState === 1 && text !== 'null') ws.send(text);
    }
  };

  // Videos joined to a chat, next to the database.
  const originals = new Originals(db.dataDir);
  // Files the user kept from a box: listed in the Library.
  const kept = new KeptFiles({ db, originals, onChange: () => broadcast({ type: 'files_updated' }) });
  // Those an answer made: joined to its message, with their versions.
  const made = new MadeFiles({ db, originals, sandbox: null });
  made.sweep();
  const originalUsed = (id) =>
    kept.has(id) ||
    made.has(id) ||
    Boolean(db.db.prepare('SELECT 1 FROM messages WHERE instr(attachments_json, ?) > 0 LIMIT 1').get(`"id":"${id}"`) || db.db.prepare('SELECT 1 FROM project_documents WHERE audio_id = ?').get(id));
  try {
    originals.sweep(originalUsed);
  } catch (err) {
    console.warn('[OpenLab Backend] Nettoyage des vidéos impossible :', err.message);
  }

  const account = new AccountManager(db, { verifyUser: hosted ? null : verifyUser });
  account.wake();

  /** Close the sockets of sessions that were locked or expired. */
  const closeSessionSockets = (tokens) => {
    if (!tokens.length) return;
    const set = new Set(tokens);
    for (const [ws, info] of wsClients) {
      if (info.session && set.has(info.session)) {
        try {
          ws.send(JSON.stringify({ type: 'locked' }));
          ws.close();
        } catch {
          // ignore
        }
      }
    }
  };
  const sessionSweep = setInterval(() => closeSessionSockets(account.sweep()), 30_000);
  sessionSweep.unref?.();

  /** Who can reach OpenLab, how it locks, what replaces its data. */
  const NEEDS_CONFIRM = new Set(['/api/auth/settings', '/api/settings/remote', '/api/remote/pairing', '/api/remote/tunnel', '/api/backups/restore']);
  const systemLocked = () => closeSessionSockets(account.systemLocked());

  /** Routes reachable while OpenLab is locked (still need the app secret or a device token). */
  const UNLOCKED_ROUTES = new Set([
    '/api/auth/status',
    '/api/auth/login',
    '/api/auth/resume',
    '/api/auth/system',
    '/api/auth/recover',
    '/api/auth/setup',
    '/api/auth/skip-setup',
    '/api/auth/reset-forgotten',
  ]);
  const remoteEnabled = () => Boolean(hosted) || Boolean(db.getSetting('remote', {})?.enabled);
  // Local network without Tailscale (plain HTTP, not encrypted). Settings saved before
  // this option existed have no `lan` key: they keep the local network as before.
  const lanEnabled = () => !hosted && remoteEnabled() && db.getSetting('remote', {})?.lan !== false;
  /** One-off messages for the desktop UI (data import, recovery…). */
  // Notices carrying an English text (from the Electron main process) follow the app language when sent.
  const localized = (n) => {
    if (!n.en) return n;
    const { message: fr, en, ...rest } = n;
    return {
      ...rest,
      get message() {
        return tr(fr, en);
      },
    };
  };
  const notices = [...startupNotices.map(localized), ...db.notices];
  try {
    db.maybeDailyBackup();
  } catch (err) {
    notices.push(
      localized({
        id: 'backup-failed',
        level: 'warning',
        message: `Sauvegarde quotidienne impossible : ${err.message}`,
        en: `Daily backup failed: ${err.message}`,
      })
    );
  }
  const backupTimer = setInterval(() => {
    try {
      db.maybeDailyBackup();
    } catch (err) {
      console.warn('[OpenLab Backend] Sauvegarde quotidienne impossible :', err.message);
    }
  }, 6 * 3600_000);
  backupTimer.unref?.();
  if (db.adoptedLegacyFile)
    notices.push(
      localized({
        id: 'db-renamed',
        level: 'info',
        message: `Base renommée : ${db.adoptedLegacyFile} → ${APP.databaseFile}.`,
        en: `Database renamed: ${db.adoptedLegacyFile} → ${APP.databaseFile}.`,
      })
    );

  // DNS-rebinding / cross-site guard: the Host header must name one of our own
  // listeners, and a browser Origin (when sent) must be that same origin, or the
  // Vite dev server in development.
  const allowedHosts = () => {
    const hosts = new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
    if (lanEnabled()) for (const ipAddr of getLocalIPs()) hosts.add(`${ipAddr}:${boundPort}`);
    if (remoteEnabled() && tailscaleServe.host) hosts.add(tailscaleServe.host);
    if (hosted?.publicHost) for (const h of [hosted.publicHost, `${hosted.publicHost}:443`]) hosts.add(h);
    if (activeTunnelUrl) {
      try {
        hosts.add(new URL(activeTunnelUrl).host);
      } catch {
        // ignore
      }
    }
    return hosts;
  };
  const checkOrigin = (req) => {
    const host = String(req.headers.host || '').toLowerCase();
    if (!allowedHosts().has(host)) return 'Hôte non autorisé.';
    const origin = req.headers.origin;
    if (origin === undefined) return null; // non-browser client or same-origin GET
    if (origin === `http://${host}` || origin === `https://${host}`) return null;
    if (allowedDevOrigins.includes(origin)) return null;
    return 'Origine non autorisée.';
  };

  // A paired device sees which servers exist, not how they are started nor what they print.
  const mcpForDevice = (servers) => servers.map((m) => ({ ...m, command: '', args: [], env: {}, url: '', headers: {}, logs: [], box: null }));
  const mcpManager = new MCPManager(db, () =>
    broadcast({ type: 'mcp_updated', servers: mcpManager.listServers() }, (p) => ({ ...p, servers: mcpForDevice(p.servers) }))
  );
  const connectorsChanged = () => broadcast({ type: 'connectors_updated', connectors: connectors.listConnectors() });
  const searchLog = new SearchLog({ db, secrets: () => secretValues(), onChange: () => broadcast({ type: 'searches_updated' }) });
  const connectors = new ConnectorRegistry(db, {
    fetchImpl: searchFetch,
    browser,
    searchLog,
    onChange: connectorsChanged,
    onQuota: ({ engine, used, limit }) => {
      const level = used >= limit ? 100 : used >= limit * 0.8 ? 80 : 0;
      if (!level) return;
      const name = engineName(engine);
      proactive.notifications.notify({
        kind: 'budget',
        priority: level >= 100 ? 'high' : 'normal',
        title: level >= 100 ? tr(`Quota de recherche ${name} atteint`, `${name} search quota reached`) : tr(`Quota de recherche ${name} presque atteint`, `${name} search quota almost reached`),
        body: tr(`${used} recherches utilisées sur ${limit} ce mois-ci.`, `${used} searches used out of ${limit} this month.`),
        dedupeKey: `search-quota:${engine}:${new Date().toISOString().slice(0, 7)}:${level}`,
        cooldownMs: 31 * 24 * 3600_000,
      });
    },
  });
  // OpenLab's browser, driven by the agents (server/browser/tools.mjs). Only in the desktop app.
  const browserTools = new BrowserTools({ db, browser, agentOf: (conversationId) => agents.ofConversation(conversationId), dataDir: db.dataDir, ownPages: (id) => code.running(id).map((j) => j.url).filter(Boolean).map((u) => new URL(u).host) });
  connectors.browserTools = browserTools;
  const browserLogins = new BrowserLogins(db);
  // Programs the models write, in closed boxes (server/sandbox). Tried for real on this system before the first one.
  const sandbox = new Sandbox({ db, hosted, broadcast, secrets: () => secretValues(), localOnly: () => isLocalOnly(db), inputs: (where) => [...made.written(where.owner), ...boxInputs({ db, originals }, where)], ...sandboxOptions });
  connectors.sandbox = sandbox;
  mcpManager.sandbox = sandbox;
  made.sandbox = sandbox;
  if (hosted) sandbox.check().then((r) => r.ok || console.warn('[OpenLab Backend] Bac à sable indisponible, aucun programme ne sera exécuté :', r.why));
  sandbox.sweep().catch((err) => console.warn('[OpenLab Backend] Nettoyage des boîtes impossible :', err.message));
  // The browser window asks for a login the user saved, when the user clicks to fill it in: for that site only.
  if (browser) browser.serve = async (op, args) => (op === 'login' ? browserLogins.forHost(args?.host) : null);
  const skillsChanged = () => broadcast({ type: 'skills_updated', skills: skills.listSkills() });
  const skills = new SkillsManager(db, { ...(skillFetch ? { fetchImpl: skillFetch } : {}), secrets: () => secretValues(), revoke: (tool) => approvals.revokeTool(tool), onChange: () => broadcast({ type: 'skill_log_updated' }) });
  skills.packages.sandbox = sandbox;
  const skillText = new SkillText({ db, skills, secrets: () => secretValues() });
  const rag = new LocalRAGStore(db);
  // Plugins (API v2): code runs in sandboxed frames of the desktop window, never here.
  const plugins = new PluginStore(db.dataDir, { safeMode, ...(pluginFetch ? { fetchImpl: pluginFetch } : {}) });
  const pluginBridge = new PluginBridge((payload) => {
    const msg = JSON.stringify(payload);
    let reached = 0;
    for (const [ws, info] of wsClients) {
      if (info.kind === 'app' && ws.readyState === 1) {
        ws.send(msg);
        reached++;
      }
    }
    return reached;
  });

  // Unified Tool Orchestrator (MCP + Connectors + Skills + Code Mode)
  /** On a server, a program runs in a box or not at all; a command or the code of the machine, never. */
  const offServer = (name) =>
    hosted && (name.startsWith('connector_shell') || name.startsWith('code_') || (name.startsWith('skill_exec_') && !sandbox.state?.ok))
      ? tr('désactivé sur un serveur, faute de bac à sable', 'turned off on a server, without a sandbox')
      : '';
  const blockedReason = (name, args = {}) =>
    offServer(name) ||
    toolBlockedReason(db, name, args, { connector: (id) => connectors._getConfig(id), mcpServer: (tool) => mcpManager.serverOfTool(tool) }) || (name.startsWith('skill_exec_') ? skills.packages.blockedReason(name) : '');
  /** The files of a tool: kept for the answer, and told to the model, which would otherwise make them up. */
  const noting = (owner, author) => {
    const files = [];
    return {
      known: (f) => files.push(f),
      add: (f) => {
        made.note(owner, { ...f, author });
        files.push(f);
      },
      told: async ({ cloud }) => {
        const out = [];
        for (const f of files.slice(0, 10)) {
          const data = f.data || (await fs.promises.readFile(f.file).catch(() => null));
          if (data) out.push(await glimpse({ name: f.name, data }, { whole: !cloud }));
        }
        return out.length ? { joined_files: out, note: joinedNote() } : {};
      },
    };
  };
  const favicons = new Favicons(db.dataDir);
  const sessions = new Sessions(db.dataDir);
  const previews = new Previews({ get: () => db.getSetting('previewPorts', {}) || {}, set: (v) => db.setSetting('previewPorts', v) });
  /** Folders asked for, and the answer each conversation waits for. */
  const folderAsks = new Map();
  const code = new CodeTools({ outputs: new Outputs(db.dataDir) });
  const github = new GitHub({ db, localOnly: () => isLocalOnly(db), ...githubOptions });
  const waits = new Waits({
    tell: (conversationId, calls) => broadcast({ type: 'tool_waits', conversationId, calls }, () => null),
    alive: (name) => mcpManager.alive(name),
    ...waitOptions,
  });
  /** In a conversation, the user can let go of one tool that takes too long for them. A run has its own limits. */
  const executeUnifiedTool = (name, args, opts = {}) =>
    opts.conversationId && !opts.run && name !== DELEGATE_TOOL ? waits.run({ conversationId: opts.conversationId, name, signal: opts.signal }, (signal) => doTool(name, args, { ...opts, signal })) : doTool(name, args, opts);
  const doTool = async (name, args, opts) => {
    const agent = opts.run?.agent || (opts.run?.agentId ? agents.raw(opts.run.agentId) : agents.ofConversation(opts.conversationId));
    const reason = blockedReason(name, args) || agents.blockedReason(agent, name, args);
    if (reason && name === SEARCH_TOOL) {
      searchLog.add({ agentId: agent?.id, conversationId: opts.conversationId, runId: opts.run?.runId, engine: connectors._webSearchConfig().engine, query: args.query, status: 'blocked', detail: reason });
      throw Object.assign(new Error(reason), { toolOutput: { status: 'error', code: 'blocked', query: args.query, said: reason, message: `${reason} ${tr('Dis-le à l’utilisateur, et n’invente rien.', 'Tell the user, and invent nothing.')}` } });
    }
    if (reason) throw Object.assign(new Error(reason), { code: 'blocked' });
    // Others than the user are there: whatever the model was offered, nothing private is read.
    if (opts.run?.audience === 'group' && !GROUP_TOOLS.has(name)) throw new Error(tr('Outil indisponible dans un groupe.', 'Tool unavailable in a group.'));
    if (name.startsWith('mcp__')) {
      const owner = Sandbox.owner({ conversationId: opts.conversationId, run: opts.run });
      const by = mcpManager.serverOfTool(name)?.name || 'MCP';
      const files = noting(owner, by);
      const result = await mcpManager.callTool(name, args, files.add, { signal: opts.signal });
      made.noteResult(owner, result, by).forEach(files.known);
      return { ...result, ...(await files.told(opts)) };
    }
    if (name.startsWith('plugin__')) {
      const [, pluginId, tool] = name.split('__');
      if (!plugins.enabled().some((x) => x.id === pluginId && x.manifest.tools.some((t) => t.name === tool)))
        throw new Error(tr(`Outil de plugin indisponible : ${name}`, `Plugin tool unavailable: ${name}`));
      return pluginBridge.call(pluginId, tool, args, { signal: opts.signal });
    }
    if (name === LOOK_TOOL) {
      // A specialist works in the conversation of the one that asked it.
      const id = opts.conversationId || /^chat:(.+)$/.exec(opts.run?.box || '')?.[1] || '';
      return media.look({ messages: db.getConversation(id)?.messages || [], args, model: opts.model, signal: opts.signal, conversationId: id });
    }
    if (name === DELEGATE_TOOL && opts.run?.delegate) return opts.run.delegate(args, opts);
    // Asked in its conversation: the specialists of an agent work there too.
    if (name === DELEGATE_TOOL && agent?.helpers?.some((h) => h.on))
      return proactive.delegate({ id: `chat:${opts.conversationId}`, agent_id: agent.id, agent, model: opts.model, project_id: opts.projectId || null }, args, opts);
    if (MEMORY_TOOLS.has(name)) return memory.executeTool(name, args, { ...opts, agentId: agent?.id || '', agentName: agent?.name || '', shared: agent?.shared_memory ?? true, projectId: agent?.project_ids[0] || null });
    if (name === SEND_TOOL || name === WRITE_TOOL) return contextBuilder.hands.execute(name, args, { conversationId: opts.conversationId, run: opts.run });
    if (name.startsWith('connector_')) return connectors.executeTool(name, args, { ...opts, agentId: agent?.id || '', runId: opts.run?.runId || '' });
    if (name.startsWith('browser_'))
      return browserTools.execute(name, args, {
        conversationId: opts.conversationId,
        run: opts.run ? { ...opts.run, agentId: agent?.id || '' } : agent ? { agentId: agent.id } : null,
      });
    if (name === FILE_TOOL) {
      const file = insideName(String(args.name || '').split(/[\\/]/).pop().replace(/[:*?"<>|]/g, ' ').trim());
      if (!file) throw new Error(tr('Donne un nom au fichier, avec sa fin : ventes.xlsx.', 'Give the file a name, with its ending: sales.xlsx.'));
      const owner = Sandbox.owner({ conversationId: opts.conversationId, run: opts.run });
      const wanted = opts.wanted || [];
      const { data, about, thin } = await makeFile(file, args.content, limitsOf(wanted, file));
      const wrong = wanted.some((f) => f.count) && (await refusedSize({ wanted, name: file, is: about.pages || about.slides, content: args.content, files: await made.sofar(owner, opts.since || new Date().toISOString()) }));
      if (wrong) throw new Error(wrong);
      made.note(owner, { name: file, data, thin, author: opts.run?.author || agent?.name || '', model: opts.model || '' });
      return { file, size: data.length, ...about, note: tr('Fichier créé et joint à ta réponse. Donne seulement son nom, sans lien.', 'File made and joined to your answer. Only give its name, no link.') };
    }
    if (name === SANDBOX_TOOL)
      return sandbox.run(args, {
        conversationId: opts.conversationId,
        run: opts.run,
        agentId: agent?.id || '',
        author: opts.run?.author || agent?.name || '',
        model: opts.model || '',
        signal: opts.signal,
      });
    if (name === 'skill_read') return skills.packages.read(args);
    if (name.startsWith('skill_exec_')) {
      const files = noting(Sandbox.owner({ conversationId: opts.conversationId, run: opts.run }), String(args.skill || agent?.name || 'Skill'));
      const result = await skills.executeSkillTool(name, args, { ...opts, agentId: agent?.id || '', runId: opts.run?.runId || '', onFile: files.add });
      return { ...result, ...(await files.told(opts)) };
    }
    if (name.startsWith('code_')) {
      const { folder } = settingsOf(opts.conversationId);
      if (name.startsWith('code_github_')) return github.execute(name, args, { root: folder?.path, access: folder?.access });
      return code.execute(name, args, { root: folder?.path, access: folder?.access, owner: opts.conversationId, signal: opts.signal, onOutput: opts.onOutput });
    }
    throw new Error(`Outil inconnu: ${name}`);
  };

  /** Values that must never be written in clear: journal, notifications, requests for consent. */
  const secretValues = () => [...db.listProviders().map((p) => p.api_key), ...mcpManager.secretValues(), ...connectors.searchKeys(), ...db.secretValues(), ...browserLogins.secretValues()].filter(Boolean);
  const approvals = new ApprovalStore({ db, broadcast, secrets: secretValues });

  /** Searches the guard answered by itself: written down like the others, as not sent. */
  const onGuarded = ({ name, args, kind, conversationId, run }) => {
    if (name !== SEARCH_TOOL) return;
    const agentId = run?.agentId || agents.ofConversation(conversationId)?.id || '';
    searchLog.add({ agentId, conversationId, runId: run?.runId || '', engine: connectors._webSearchConfig().engine, query: args.query, status: kind });
  };

  const prepareArgs = async (name, args, { conversationId, run }) => {
    if (name === SANDBOX_TOOL) return sandbox.prepare(args, { conversationId, run });
    if (name === SEND_TOOL || name === WRITE_TOOL) return contextBuilder.hands.prepare(name, args);
    if (name.startsWith('browser_')) return browserTools.prepare(name, args);
    if (!name.startsWith('skill_exec_')) return args;
    const { _risk, _box, ...asked } = args; // never from the model
    const trial = run?.box?.startsWith('trial:') ? run.box.slice('trial:'.length) : '';
    const ready = skills.packages.prepare(name, asked, { agentId: run?.agentId || agents.ofConversation(conversationId)?.id || '', trial });
    return { ...ready, ...(await sandbox.around(ready.skill)) };
  };

  const pricing = new PricingService(db);
  const localEngine = new LocalEngine(db.dataDir, { ...engineOptions, onChange: (what) => broadcast({ type: 'local_models_updated', ...what }) });
  const aiRouter = new AIRouter(db, executeUnifiedTool, approvals, { localEngine, secrets: () => secretValues(), reasoningOf: reasoningLookup(pricing), paramsOf: (m) => pricing.cache.byId.get(m)?.params || null, resolvePrice: (p, m) => pricing.resolve(p, m), resolveMaxOutput: (p, m) => pricing.maxOutput(p, m), onGuarded, prepareArgs });

  let working = 0;
  const awake = (work) => async (...p) => {
    if (!working++) onBusy?.(true);
    try {
      return await work(...p);
    } finally {
      if (!--working) onBusy?.(false);
    }
  };
  aiRouter.streamChat = awake(aiRouter.streamChat.bind(aiRouter));

  const media = new MediaReader({
    router: aiRouter,
    listModels: async (only) => [...localEngine.models(), ...(await discoverModels(only ? db.listProviders().filter((p) => p.id === only) : db.listProviders(), pricing, { localOnly: isLocalOnly(db) })).models],
    framesOf: (p) => framesOf({ sandbox, originals, ...p }),
  });

  /** After each response: push fresh totals to every client and raise budget alerts (80 % / 100 %). */
  const afterUsage = () => {
    proactive?.tracking.alerts();
    const stats = db.getUsageStats({ period: '30d' });
    broadcast({ type: 'usage_updated', usage: stats });
    const budget = db.getSetting('budget', {}) || {};
    const cap = Number(budget.monthlyCapUsd);
    if (!(cap > 0)) return;
    const spent = stats.month.cost_usd;
    const monthKey = new Date().toISOString().slice(0, 7);
    const level = spent >= cap ? 100 : spent >= cap * 0.8 ? 80 : 0;
    const alerted = budget.alerted?.month === monthKey ? budget.alerted.level : 0;
    if (level > alerted) {
      db.setSetting('budget', { ...budget, alerted: { month: monthKey, level } });
      broadcast({ type: 'budget_alert', level, spentUsd: spent, capUsd: cap });
      proactive.notifications.notify({
        kind: 'budget',
        priority: level >= 100 ? 'high' : 'normal',
        title: level >= 100 ? tr('Budget mensuel atteint', 'Monthly budget reached') : tr('80 % du budget mensuel consommé', '80% of the monthly budget used'),
        body: `${money(db, spent)} / ${money(db, cap)}`,
        dedupeKey: `budget:${monthKey}:${level}`,
      });
    }
  };

  const memoryChanged = () => broadcast({ type: 'memory_updated', proposed: memory?.pendingCount() ?? 0 });
  const workspace = new Workspace({ db, secrets: secretValues, onChange: memoryChanged, onNotice: (n) => notices.push(localized(n)) });
  workspace.openFolder = onOpenFolder ? (dir) => (onOpenFolder(dir), true) : null;
  const memory = new MemoryStore({ db, secrets: secretValues, onChange: memoryChanged, workspace });
  try {
    workspace.init();
  } catch (err) {
    // The database alone is enough to work: said, not fatal.
    notices.push(localized({ id: 'workspace-error', level: 'warning', message: `Fichiers de mémoire inaccessibles : ${err.message}`, en: `Memory files not available: ${err.message}` }));
  }
  const agents = new AgentRegistry({ db, workspace, secrets: secretValues, onChange: () => (broadcast({ type: 'agents_updated' }), broadcast({ type: 'conversations_updated' })) });
  agents.adoptFiles();
  agents.isLocal = (model) => isLocalModel(db, model);
  agents.onSaid = (conversationId, message) => {
    broadcast({ type: 'agent_message', conversationId, message });
    broadcast({ type: 'conversations_updated' });
  };
  const contextBuilder = new ContextBuilder({ db, rag, skills, mcp: mcpManager, connectors, plugins, blocked: blockedReason, memory, agents });
  const proactive = createProactive({
    db,
    made,
    media,
    router: aiRouter,
    context: contextBuilder,
    broadcast,
    afterUsage,
    secrets: secretValues,
    approvals,
    memory,
    workspace,
    agents,
    listModels: async () =>
      Promise.all(
        [...localEngine.models(), ...(await discoverModels(db.listProviders(), pricing, { localOnly: isLocalOnly(db) })).models].map(async (m) =>
          m.isLocal && !m.fit ? { ...m, fit: await localEngine.fit(m.sizeBytes) } : m
        )
      ),
    connector: (id) => connectors._getConfig(id),
    mcpServer: (tool) => mcpManager.serverOfTool(tool),
    onState: onProactiveState,
    onNotification,
    hasWindow: () => [...wsClients.values()].some((i) => i.kind === 'app'),
    locked: () => account.isEnabled() && account.sessions.size === 0,
    searchLog,
    skillJournal: (n) => skills.journal(n),
    options: proactiveOptions,
  });
  const cronScheduler = proactive.scheduler;
  proactive.gateway.transcribe = { ready: () => capability(db, 'voiceEnabled') && localEngine.voiceReady(), run: (wav) => localEngine.transcribe(wav) };
  // A paid search follows the same limits as a paid model: those of the runs, and the month.
  connectors.overBudget = (amount, { agentId, run }) => (run ? proactive.models.overBudget(amount, agents.raw(agentId)) : proactive.models.overMonth(amount));

  const freedom = new Freedom({ db, agent: (id) => agents.raw(id), secrets: secretValues, onChange: (kind, id) => broadcast({ type: 'freedom_used', kind, id }, () => null) });
  // What a model could not finish is made from what it already worked out, in the box of the same answer.
  aiRouter.completeFiles = async ({ owed, text, programs, since, conversationId, run, model }) => {
    const owner = Sandbox.owner({ conversationId, run });
    const out = await completeFiles({ owed, text, programs, files: await made.sofar(owner, since) });
    for (const f of out) made.note(owner, { name: f.name, data: f.data, author: run?.author || 'OpenLab', model });
    return out;
  };
  aiRouter.mendTables = async ({ names, since, conversationId, run, model }) => {
    const owner = Sandbox.owner({ conversationId, run });
    const files = await rightTables((await made.sofar(owner, since)).filter((f) => !names.includes(f.name)));
    const out = files.length ? await completeFiles({ owed: names.map((name) => ({ name, ext: name.split('.').at(-1).toLowerCase() })), text: '', files }) : [];
    for (const f of out) made.note(owner, { name: f.name, data: f.data, author: run?.author || 'OpenLab', model });
    return out;
  };
  aiRouter.withoutTotal = async ({ asked, text, since, conversationId, run }) =>
    withoutTotal({ asked, text, files: await made.sofar(Sandbox.owner({ conversationId, run }), since) });
  aiRouter.wrongSizes = async ({ wanted, since, conversationId, run }) => wrongSizes({ wanted, files: await made.sofar(Sandbox.owner({ conversationId, run }), since) });
  aiRouter.withoutGuesses = async ({ text, texts, since, conversationId, run }) =>
    withoutGuesses({ text, texts, files: await made.sofar(Sandbox.owner({ conversationId, run }), since) });
  aiRouter.freedom = ({ name, args, toolClass, conversationId, run, quiet }) =>
    freedom.judge({ agent: run?.agent || (run?.agentId ? agents.raw(run.agentId) : agents.ofConversation(conversationId)), name, args, toolClass, conversationId, runId: run?.runId, others: run?.others, quiet });
  const turns = new Turns({ db, hide: (text) => secretValues().reduce((t, s) => (s.length >= 16 ? t.split(s).join('••••') : t), text) });
  turns.interrupted();
  const factsOf = modelFacts({ db, pricing, engine: localEngine });
  /** What a model can read, when its provider says it. */
  const contextOf = async (model) => {
    const { providerId, modelId } = parseModelId(model);
    const p = db.listProviders().find((x) => x.id === providerId);
    return p ? pricing.reference(p, modelId)?.context || null : null;
  };
  /** One question in the conversation: read, read and write, or no. Without an answer, no. */
  const askFolder = ({ conversationId, path: folder, why = '', send, gone }) =>
    new Promise((resolve) => {
      const id = crypto.randomUUID();
      const end = (given) => {
        clearTimeout(timer);
        if (!folderAsks.delete(id)) return;
        send({ type: 'folder_answer', id, folder: given });
        resolve(given);
      };
      const timer = setTimeout(() => end(null), 10 * 60_000);
      folderAsks.set(id, end);
      gone?.on('close', () => end(null));
      send({ type: 'folder_request', id, conversationId, path: folder, name: path.basename(folder), why });
    });
  /** What one conversation may use, while it is being answered: a temporary one is nowhere else. */
  const inUse = new Map();
  /** The answers being given, and how to add a message to one: conversation -> { add, drop }. */
  const underway = new Map();
  const settingsOf = (id) => inUse.get(id) || db.getConversation(id)?.settings || {};
  aiRouter.auto = (c) => {
    // An agent goes by the freedom its user gave it, on its own screen.
    if (agents.ofConversation(c.conversationId)) return undefined;
    const { limits, folder, remote } = settingsOf(c.conversationId);
    if (remote) return undefined;
    return freedom.chat({ ...c, limits, folder: folder?.path || '' });
  };
  /** Looked at once for the same work: the tests are not run twice when nothing changed since. */
  const inspected = new Map();
  const inspect = async ({ conversationId, root, tools, ending = '', executionMode, signal }) => {
    const key = `${ending}:${tools.length}:${tools.at(-1)?.id}`;
    const old = inspected.get(conversationId);
    if (old?.key === key) return old.value;
    const { files } = await sessions.changes(conversationId).catch(() => ({ files: [] }));
    const value = await verdict({ root, files, tools, ending, runTests: executionMode === 'Auto', signal });
    inspected.set(conversationId, { key, value });
    return value;
  };
  aiRouter.inspect = async (c) => {
    const { folder } = settingsOf(c.conversationId);
    return folder?.path && fs.existsSync(folder.path) ? (await inspect({ ...c, root: folder.path }))?.defects || [] : [];
  };
  aiRouter.folderSecrets = (id) => {
    const { folder } = settingsOf(id);
    return folder?.path ? code.secrets(folder.path) : [];
  };
  proactive.journal = (kind, id) => freedom.journal(kind, id);
  // What a box was allowed under that freedom is asked again too.
  proactive.onTakenBack = () => sandbox.agreed.clear();
  const hands = new Hands({
    gateway: () => proactive.gateway,
    boxFile: (where, name) => sandbox.file(sandbox.box(Sandbox.owner(where)), name),
    assertFolder: (target) => connectors._assertFsAllowed(target),
    folders: () => (connectors._getConfig('filesystem')?.enabled ? connectors._getConfig('filesystem').config?.allowedPaths || [] : []),
  });
  contextBuilder.hands = hands;
  proactive.setBuilder(new Builder({ db, router: aiRouter, context: contextBuilder, agents, secrets: secretValues, isLocal: (id) => isLocalModel(db, id), mcpServer: (tool) => mcpManager.serverOfTool(tool), afterUsage, afterTrial: (id) => skills.packages.endTrial(id), auto: proactive.models.auto }));

  const projectChanged = (projectId) => broadcast({ type: 'projects_updated', projectId });
  if (!safeMode) keepOldStudies(db);
  const projects = new Projects({ db, rag, agents, originals, secrets: secretValues, onChange: projectChanged });
  const projectRoutes = createProjectRoutes({ projects, packages: new ProjectPackages({ db, rag, agents, secrets: secretValues, onChange: projectChanged }) });

  const library = new Library({
    db,
    kept,
    made,
    originals,
    sandbox,
    // The screens that show this file read it again.
    onChange: (ids) => broadcast({ type: 'files_updated', ids }),
    // The document of a project has the words of its file.
    reindex: async ({ name, old, projectId }, text) => {
      const doc = db.db.prepare('SELECT id FROM project_documents WHERE project_id = ? AND filename IN (?, ?) ORDER BY updated_at DESC LIMIT 1').get(projectId, old, name);
      if (text.trim()) await rag.ingestDocument({ projectId, filename: name, content: text, ...(doc ? { replace: doc.id } : {}) });
      projectChanged(projectId);
    },
  });
  library.sweep();
  /** The folder of this conversation, or the usual one. */
  const terminalFolder = (id) => (id && db.getConversation(id)?.settings?.folder?.path) || db.getSetting('codeWorkspace', {})?.activeFolder || '';
  const subscriptions = new Subscriptions({
    db,
    dataDir: db.dataDir,
    node: nodePath(),
    localOnly: () => isLocalOnly(db),
    secrets: secretValues,
    authorize: (p) => aiRouter.authorize(p),
    fileOf: (id) => (originals.has(id) ? originals._path(id) : ''),
    onChange: () => broadcast({ type: 'subscriptions_updated' }, () => null),
    ...subscriptionOptions,
  });
  subscriptions.ask = awake(subscriptions.ask.bind(subscriptions));
  const codeRoutes = createCodeRoutes({ db, code, sessions, previews, github, asks: folderAsks, dataDir: db.dataDir, onPreview });
  const specialistRoutes = createSpecialistRoutes({ router: aiRouter, defaultModel: () => agents.defaultFor({ locality: 'any' }), afterUsage });
  const sandboxRoutes = createSandboxRoutes({
    sandbox,
    kept,
    library,
    db,
    readText: async (file, filename) => (await extractDocumentText({ filename, data: fs.readFileSync(file) })).text,
    ingest: async (doc) => {
      await rag.ingestDocument({ mimeType: 'text/plain', ...doc });
      projectChanged(doc.projectId);
    },
    desktopOnly: (caller) => {
      if (caller.kind !== 'app') throw httpError(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
    },
  });

  const imports = new Imports({
    db,
    rag,
    memory,
    onProgress: (p) => broadcast({ type: 'import_progress', ...p }),
    onChange: () => {
      broadcast({ type: 'conversations_updated' });
      projectChanged('');
      memoryChanged();
    },
  });
  const importRoutes = createImportRoutes(imports);

  // A page of OpenLab's browser wants to download a file: nothing is saved before the user agrees, in OpenLab.
  // Agreed to, it goes in the browser's own folder, and is never opened.
  const downloads = new Map();
  browser?.on?.((event) => {
    const host = (() => {
      try {
        return new URL(event.url).hostname;
      } catch {
        return '';
      }
    })();
    if (event.type === 'download') {
      const mb = Number(event.size) > 0 ? ` (${(Number(event.size) / 1e6).toFixed(1)} Mo)` : '';
      const program = /\.(exe|msi|bat|cmd|ps1|vbs|js|jar|scr|com|dmg|pkg|app|sh|apk|appimage|deb|rpm)$/i.test(String(event.filename));
      const row = approvals.ask({
        runId: 'browser:download',
        callKey: crypto.randomUUID(),
        tool: 'browser_download',
        args: { url: String(event.url).slice(0, 2000), filename: String(event.filename).slice(0, 200), size: Number(event.size) || 0 },
        toolClass: 'write',
        reason: tr(
          `Le navigateur d’OpenLab veut télécharger « ${event.filename} »${mb} depuis ${host}. Il sera rangé dans le dossier de téléchargements du navigateur, et jamais ouvert par OpenLab.${program ? ' C’est un programme : ne l’ouvrez que si vous lui faites confiance.' : ''}`,
          `OpenLab’s browser wants to download “${event.filename}”${mb} from ${host}. It will be put in the browser’s download folder, and never opened by OpenLab.${program ? ' It is a program: only open it if you trust it.' : ''}`
        ),
      });
      if (row.approvalId) downloads.set(row.approvalId, event);
      browserTools._log({ tool: 'browser_download', url: event.url, target: event.filename, outcome: 'asked' });
    }
    if (event.type === 'downloaded') browserTools._log({ tool: 'browser_download', url: event.url, target: event.path, outcome: event.state === 'completed' ? 'ok' : 'error', consent: 'accordé', detail: `${Number(event.size) || 0} octets` });
  });
  const decided = approvals.onDecided;
  approvals.onDecided = (row) => {
    // An act in a page that the user refused: written in the browser's journal too.
    if (String(row.tool_name).startsWith('browser_') && row.tool_name !== 'browser_download' && row.status !== 'approved')
      browserTools._log({
        tool: row.tool_name,
        conversationId: row.conversation_id || '',
        runId: row.run_id || '',
        target: (() => {
          try {
            return JSON.parse(row.args_json_redacted || '{}')?._risk?.what || '';
          } catch {
            return '';
          }
        })(),
        outcome: 'refused',
        consent: row.status === 'expired' ? 'sans réponse' : 'refusé',
      });
    const d = downloads.get(row.id);
    if (!d) return decided(row);
    downloads.delete(row.id);
    if (row.status === 'approved') browser.ask('download', { url: d.url }).catch((err) => browserTools._log({ tool: 'browser_download', url: d.url, outcome: 'error', detail: err.message }));
    else browserTools._log({ tool: 'browser_download', url: d.url, target: d.filename, outcome: 'refused' });
  };
  const apiTokens = new ApiTokens({ db, onChange: () => broadcast({ type: 'api_updated' }) });
  const apiRoutes = createApiRoutes({ db, agents, queue: proactive.queue, scheduler: proactive.scheduler, approvals, memory, rag, secrets: secretValues });

  // A missed task is caught up only once the MCP servers have answered (or failed): its tools
  // must not depend on which of the two started first.
  let closed = false;
  const ready = mcpManager
    .init()
    .catch((err) => console.warn('[MCP]', err.message))
    .then(() => {
      if (!closed) proactive.start();
    });

  const remoteInfo = () => ({
    enabled: remoteEnabled(),
    ips: getLocalIPs(),
    port: boundPort,
    listening: remoteEnabled() ? remoteServers.map((r) => r.address) : [],
    lan: lanEnabled(),
    tailscale: {
      wanted: remoteEnabled() && Boolean(db.getSetting('remote', {})?.tailscale),
      url: remoteEnabled() ? tailscaleServe.url : '',
      error: tailscaleServe.error,
      enableUrl: tailscaleServe.enableUrl,
    },
    tunnelUrl: activeTunnelUrl,
    keyStorage,
  });

  const closeDeviceSockets = (deviceId = null) => {
    for (const [ws, info] of wsClients) {
      if (info.kind === 'device' && (!deviceId || info.deviceId === deviceId)) {
        try {
          ws.send(JSON.stringify({ type: 'session_revoked' }));
          ws.close();
        } catch {
          // ignore
        }
      }
    }
  };

  const stopTunnel = () => {
    if (tunnelProc) {
      try {
        tunnelProc.kill();
      } catch {
        // ignore
      }
    }
    tunnelProc = null;
    activeTunnelUrl = '';
  };

  const handler = async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const urlObj = new URL(req.url, 'http://openlab.local');
    const pathname = urlObj.pathname;
    // On a server, behind its own proxy: the address of the visitor is the one the proxy saw.
    const forwarded = hosted && /^(::ffff:)?(10|127|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(req.socket.remoteAddress || '') && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = forwarded || req.socket.remoteAddress || '';

    try {
      // WhatsApp, Teams and Google Chat, when the user set them up. Every message is signed (Meta, Microsoft, Google): nothing else is read.
      // The bot of one agent has its own address: /webhooks/whatsapp@<agent>.
      const hook = /^\/webhooks\/((?:whatsapp|teams|googlechat)(?:@[a-z0-9-]{1,64})?)$/.exec(pathname);
      if (hook && proactive.gateway.adapters.has(hook[1]) && ['GET', 'POST'].includes(req.method)) {
        const raw = req.method === 'POST' ? await readRawBody(req, 1024 * 1024) : Buffer.alloc(0);
        const out = await proactive.gateway.adapters.get(hook[1]).webhook({ method: req.method, query: urlObj.searchParams, raw, signature: String(req.headers['x-hub-signature-256'] || ''), authorization: String(req.headers.authorization || '') });
        const status = out.status === 403 && authFailures.fail(ip) ? 429 : out.status;
        res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
        return res.end(out.body);
      }

      // API Routes
      if (pathname.startsWith('/api/')) {
        const originError = checkOrigin(req);
        if (originError) return sendJson(res, 403, { error: originError });

        // --- Public endpoints (no credentials) ---
        if (pathname === '/api/health' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, app: 'openlab' });
        }

        if (pathname === '/api/pair' && req.method === 'POST') {
          if (!remoteEnabled())
            return sendJson(res, 403, {
              error: tr('Le contrôle à distance est désactivé sur cet ordinateur.', 'Remote control is turned off on this computer.'),
            });
          const body = await readJsonBody(req);
          const outcome = pairing.consume(body.code, ip);
          if (outcome !== 'ok') {
            const messages = {
              invalid: tr('Code invalide.', 'Invalid code.'),
              expired: tr('Code expiré. Générez-en un nouveau sur l’ordinateur.', 'Code expired. Create a new one on the computer.'),
              rate_limited: tr('Trop de tentatives. Réessayez dans quelques minutes.', 'Too many attempts. Try again in a few minutes.'),
            };
            return sendJson(res, outcome === 'rate_limited' ? 429 : 401, { error: messages[outcome] });
          }
          const token = randomToken(32);
          const ua = String(req.headers['user-agent'] || '');
          const device = db.createDevice({
            name: String(body.deviceName || '').trim() || (deviceTypeFromUA(ua) === 'mobile' ? tr('Téléphone', 'Phone') : tr('Navigateur', 'Browser')),
            device_type: deviceTypeFromUA(ua),
            token_hash: sha256(token),
            ip_address: ip,
            user_agent: ua,
          });
          broadcast({ type: 'devices_updated', devices: db.listDevices() });
          return sendJson(res, 200, { token, deviceId: device.id });
        }

        // --- The API for other programs: its own tokens, its own routes, nothing else ---
        if (pathname.startsWith('/api/v1/')) {
          const started = Date.now();
          // Through a tunnel, Tailscale or the local network, the request does not come from this computer.
          const here = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) && [`127.0.0.1:${boundPort}`, `localhost:${boundPort}`].includes(String(req.headers.host)) && !req.headers['x-forwarded-for'] && !req.headers['cf-connecting-ip'];
          let token = null;
          try {
            token = apiTokens.check(req.headers.authorization, { remote: !here });
            if (!token) throw httpError(401, tr('Jeton d’API requis : OpenLab › Paramètres › API et MCP.', 'API token required: OpenLab › Settings › API and MCP.'));
            if (req.headers.origin) throw httpError(403, tr('L’API ne répond pas aux pages web.', 'The API does not answer web pages.'));
            const out = await apiRoutes({ method: req.method, path: pathname.split('/').slice(3).map(decodeURIComponent), query: urlObj.searchParams, body: () => readJsonBody(req), token });
            if (!out) throw httpError(404, tr('Adresse inconnue.', 'Unknown address.'));
            apiTokens.log(token.id, { method: req.method, path: pathname, status: 200, ms: Date.now() - started });
            return sendJson(res, 200, out);
          } catch (err) {
            const status = err.status || 500;
            if (status === 401 && authFailures.fail(ip)) return sendJson(res, 429, { error: tr('Trop de tentatives.', 'Too many attempts.') });
            if (token) apiTokens.log(token.id, { method: req.method, path: pathname, status, ms: Date.now() - started });
            return sendJson(res, status, { error: status === 500 ? tr('Erreur interne.', 'Internal error.') : scrubPaths(err.message, [dataDir]) });
          }
        }

        // --- Everything else requires the app secret or a paired device token ---
        const caller = authenticate(req, urlObj, { appSecret, db, remoteEnabled: remoteEnabled() });
        req.olCaller = caller;
        if (!caller) {
          if (authFailures.fail(ip))
            return sendJson(res, 429, {
              error: tr('Trop de tentatives non autorisées. Réessayez plus tard.', 'Too many unauthorized attempts. Try again later.'),
            });
          return sendJson(res, 401, {
            error: tr(
              'Non autorisé. Appairez cet appareil depuis OpenLab (Paramètres > Contrôle à distance).',
              'Unauthorized. Pair this device from OpenLab (Settings > Remote control).'
            ),
          });
        }
        if (caller.kind === 'device') {
          db.touchDevice(caller.device.id, ip);
          if (APP_ONLY_ROUTES.some((r) => r.test(pathname)) && req.method !== 'GET') {
            return sendJson(res, 403, { error: tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.') });
          }
          if (/^\/api\/(remote|devices|customization|plugins|skills|mcp\/export|code\/(tree|file|terminal|folder|session))/.test(pathname)) {
            return sendJson(res, 403, { error: tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.') });
          }
        }

        // --- Local account (app lock) ---
        const sessionToken = readSessionToken(req);
        // A command run inside the server itself (server/host.mjs pair, backup).
        const fromInside = hosted && caller.kind === 'app' && ['/api/remote/pairing', '/api/backups'].includes(pathname);
        if (hosted && caller.kind === 'device' && !account.isEnabled()) return sendJson(res, 423, { error: tr('Ce serveur n’a pas encore de compte.', 'This server has no account yet.'), locked: true });
        if (account.isEnabled() && !fromInside && !UNLOCKED_ROUTES.has(pathname) && !account.isSessionValid(sessionToken)) {
          return sendJson(res, 423, { error: tr('OpenLab est verrouillé.', 'OpenLab is locked.'), locked: true });
        }

        // Asked again before what matters most, even while OpenLab is unlocked.
        if (account.isEnabled() && !fromInside && req.method === 'POST' && NEEDS_CONFIRM.has(pathname) && !account.isFresh(sessionToken))
          return sendJson(res, 403, { error: tr('Confirmez que c’est vous.', 'Confirm that it is you.'), code: 'confirm' });

        if (pathname === '/api/auth/status' && req.method === 'GET') {
          return sendJson(res, 200, account.status(sessionToken));
        }
        if (pathname === '/api/auth/setup' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { username: 'string', password: 'string', email: 'string?' });
          const out = await account.setup(body);
          broadcast({ type: 'account_updated' });
          return sendJson(res, 200, out);
        }
        if (pathname === '/api/auth/skip-setup' && req.method === 'POST') {
          if (account.isEnabled()) return sendJson(res, 409, { error: tr('Un compte existe déjà.', 'An account already exists.') });
          account.markSetupDecided();
          return sendJson(res, 200, account.status(sessionToken));
        }
        if (pathname === '/api/auth/login' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { identifier: 'string', password: 'string' });
          const out = await account.login(body, { kind: caller.kind, deviceId: caller.device?.id || null });
          proactive.unlocked();
          return sendJson(res, 200, out);
        }
        if (['/api/auth/resume', '/api/auth/system'].includes(pathname) && req.method === 'POST') {
          if (caller.kind !== 'app' || hosted) return sendJson(res, 403, { error: tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.') });
          const out = pathname.endsWith('resume') ? account.resume() : await account.systemUnlock();
          proactive.unlocked();
          return sendJson(res, 200, out);
        }
        if (pathname === '/api/auth/confirm' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { password: 'string?', system: 'boolean?' });
          return sendJson(res, 200, await account.confirm(sessionToken, { password: body.password, system: Boolean(body.system) && caller.kind === 'app' }));
        }
        if (pathname === '/api/auth/journal' && req.method === 'GET') return sendJson(res, 200, { entries: account.journal() });
        if (pathname === '/api/auth/recover' && req.method === 'POST') {
          if (caller.kind !== 'app')
            return sendJson(res, 403, { error: tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.') });
          const body = await readJsonBody(req);
          requireFields(body, { identifier: 'string', recoveryCode: 'string', newPassword: 'string' });
          const out = await account.recover(body);
          closeSessionSockets([...wsClients.values()].map((i) => i.session).filter(Boolean));
          return sendJson(res, 200, out);
        }
        if (pathname === '/api/auth/reset-forgotten' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { confirm: 'string' });
          if (body.confirm !== 'RÉINITIALISER') throw httpError(400, 'Confirmation manquante.');
          account.resetForgotten();
          broadcast({ type: 'account_updated' });
          return sendJson(res, 200, account.status(''));
        }
        if (pathname === '/api/auth/lock' && req.method === 'POST') {
          closeSessionSockets(account.lockAll());
          return sendJson(res, 200, { locked: true });
        }
        if (pathname === '/api/auth/change-password' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { currentPassword: 'string', newPassword: 'string' });
          return sendJson(res, 200, await account.changePassword(body));
        }
        if (pathname === '/api/auth/recovery-code' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { password: 'string' });
          return sendJson(res, 200, await account.regenerateRecoveryCode(body));
        }
        if (pathname === '/api/auth/settings' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { autoLockMinutes: 'number?', stayOpen: 'boolean?', lockOnSleep: 'boolean?', systemUnlock: 'boolean?' });
          account.setLock(body);
          return sendJson(res, 200, account.status(sessionToken));
        }
        if (pathname === '/api/auth/disable' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { password: 'string' });
          const out = await account.disable(body);
          broadcast({ type: 'account_updated' });
          return sendJson(res, 200, out);
        }

        if (pathname === '/api/bootstrap' && req.method === 'GET') {
          return sendJson(res, 200, {
            caller: caller.kind,
            // With the default values: the screens show what is really applied.
            settings: { ...publicSettings(db.getAllSettings()), proactivity: proactivity(db) },
            providers: db.listProvidersPublic(),
            conversations: db.listConversations(1000),
            projects: db.listProjects(),
            artifacts: db.listArtifacts(),
            mcpServers: caller.kind === 'app' ? mcpManager.listServers() : mcpForDevice(mcpManager.listServers()),
            connectors: connectors.listConnectors(),
            skills: skills.listSkills(),
            tasks: cronScheduler.listTasks(),
            devices: caller.kind === 'app' ? db.listDevices() : [],
            usage: db.getUsageStats(),
            agents: agents.list(),
            inboxUnread: proactive.notifications.unreadCount(),
            inboxAttention: proactive.notifications.attentionCount(),
            memoryProposed: memory.pendingCount(),
            pendingApprovals: approvals.list(caller.kind === 'app' ? 'desktop' : 'device'),
            notices: caller.kind === 'app' ? notices : [],
            remoteInfo: remoteInfo(),
            account: account.status(sessionToken),
          });
        }

        // --- Customization layers (theme.json, layout.json, user.css, extensions) ---
        if (pathname === '/api/customization' && req.method === 'GET') {
          return sendJson(res, 200, loadCustomization(db.dataDir, { safeMode }));
        }
        if (pathname === '/api/customization' && req.method === 'POST') {
          if (safeMode) return sendJson(res, 409, { error: tr('Mode sans échec : la personnalisation est désactivée.', 'Safe mode: customization is off.') });
          const body = await readJsonBody(req, 512 * 1024);
          const patch = {};
          for (const k of ['theme', 'layout', 'userCss']) if (k in body) patch[k] = body[k];
          const point = writeCustomization(db.dataDir, patch, typeof body.reason === 'string' ? body.reason : 'change');
          const c = loadCustomization(db.dataDir);
          broadcast({ type: 'customization_updated' });
          return sendJson(res, 200, { ...c, restorePoint: point });
        }
        if (pathname === '/api/customization/restore-points' && req.method === 'GET') {
          return sendJson(res, 200, { restorePoints: listRestorePoints(db.dataDir) });
        }
        if (pathname === '/api/customization/restore' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { name: 'string' });
          restoreRestorePoint(db.dataDir, body.name);
          broadcast({ type: 'customization_updated' });
          return sendJson(res, 200, loadCustomization(db.dataDir, { safeMode }));
        }
        if (pathname === '/api/customization/profile' && req.method === 'GET') {
          return sendJson(res, 200, exportProfile(db.dataDir));
        }
        if (pathname === '/api/customization/profile' && req.method === 'POST') {
          if (safeMode) return sendJson(res, 409, { error: tr('Mode sans échec : la personnalisation est désactivée.', 'Safe mode: customization is off.') });
          const body = await readJsonBody(req, 512 * 1024);
          const point = importProfile(db.dataDir, body);
          broadcast({ type: 'customization_updated' });
          return sendJson(res, 200, { ...loadCustomization(db.dataDir), restorePoint: point });
        }
        if (pathname === '/api/customization/ai' && req.method === 'POST') {
          // Returns a PROPOSAL only; the user previews it and applies it explicitly.
          const body = await readJsonBody(req);
          requireFields(body, { prompt: 'string' });
          const model = typeof body.model === 'string' && body.model ? body.model : db.getSetting('assistant', {}).defaultModel;
          const current = loadCustomization(db.dataDir);
          const result = await aiRouter.streamChat({
            conversationId: '',
            messages: [
              {
                role: 'user',
                content: `Thème actuel (surcharges) : ${JSON.stringify(current.theme)}

Demande : ${body.prompt.slice(0, 2000)}`,
              },
            ],
            systemPrompt: AI_CUSTOMIZE_SYSTEM,
            fullModelId: model,
            temperature: 0.4,
            maxTokens: 8192,
            executionMode: 'Plan',
            tools: [],
            interactive: false,
            source: 'customize',
            onEvent: () => {},
          });
          afterUsage();
          return sendJson(res, 200, { proposal: parseAiProposal(result.text), current: current.theme, model });
        }

        // --- Backups (desktop only) ---
        if (pathname === '/api/backups' && req.method === 'GET') {
          return sendJson(res, 200, { backups: listBackups(db.dataDir).map(({ file, ...b }) => b) });
        }
        if (pathname === '/api/backups' && req.method === 'POST') {
          createBackup(db.db, db.dataDir, 'manual');
          rotateBackups(db.dataDir, { keepDaily: Number(db.getSetting('backups', {})?.keepDaily) || 7 });
          return sendJson(res, 200, { backups: listBackups(db.dataDir).map(({ file, ...b }) => b) });
        }
        if (pathname === '/api/backups/restore' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { name: 'string' });
          const b = scheduleRestore(db.dataDir, body.name);
          return sendJson(res, 200, { scheduled: b.name, restartRequired: true });
        }

        // --- Plugins (API v2) ---
        if (pathname === '/api/plugins' && req.method === 'GET') {
          return sendJson(res, 200, { plugins: plugins.list(), safeMode });
        }
        if (pathname === '/api/plugins/preview' && req.method === 'POST') {
          if (safeMode) throw httpError(409, tr('Mode sans échec : installation de plugins désactivée.', 'Safe mode: plugin install is off.'));
          const body = await readJsonBody(req);
          return sendJson(res, 200, await plugins.preview(body.source));
        }
        if (pathname === '/api/plugins/install' && req.method === 'POST') {
          if (safeMode) throw httpError(409, tr('Mode sans échec : installation de plugins désactivée.', 'Safe mode: plugin install is off.'));
          const body = await readJsonBody(req);
          const plugin = plugins.install(body.token);
          broadcast({ type: 'plugins_updated' });
          return sendJson(res, 200, { plugin, plugins: plugins.list() });
        }
        if (pathname.match(/^\/api\/plugins\/calls\/[^/]+$/) && req.method === 'POST') {
          const body = await readJsonBody(req);
          const ok = pluginBridge.resolve(pathname.split('/')[4], body || {});
          return sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: tr('Appel inconnu ou expiré.', 'Unknown or expired call.') });
        }
        {
          const pm = pathname.match(/^\/api\/plugins\/([a-z0-9-]+)(?:\/(enable|disable|storage))?$/);
          if (pm) {
            const [, pid, action] = pm;
            if (!action && req.method === 'DELETE') {
              plugins.remove(pid);
              broadcast({ type: 'plugins_updated' });
              return sendJson(res, 200, { plugins: plugins.list() });
            }
            if ((action === 'enable' || action === 'disable') && req.method === 'POST') {
              if (safeMode && action === 'enable') throw httpError(409, tr('Mode sans échec : plugins désactivés.', 'Safe mode: plugins are off.'));
              plugins.setEnabled(pid, action === 'enable');
              broadcast({ type: 'plugins_updated' });
              return sendJson(res, 200, { plugins: plugins.list() });
            }
            if (action === 'storage' && req.method === 'GET') return sendJson(res, 200, { data: plugins.getStorage(pid) });
            if (action === 'storage' && req.method === 'POST') {
              const body = await readJsonBody(req);
              plugins.setStorage(pid, body.data);
              return sendJson(res, 200, { ok: true });
            }
          }
        }

        // --- Every tool the model can be offered, with its class and saved permission ---
        if (pathname === '/api/tools' && req.method === 'GET') {
          const perms = db.getSetting('toolPermissions', {}) || {};
          const seen = new Map();
          const add = (t, source, active) => {
            if (!t?.name || seen.has(t.name)) return;
            seen.set(t.name, {
              name: t.name,
              description: String(t.description || '').slice(0, 300),
              source,
              active,
              kind: classifyTool(t.name, {}, t),
              permission: ['always', 'ask', 'deny'].includes(perms[t.name]) ? perms[t.name] : 'default',
            });
          };
          mcpManager.getAllActiveTools().forEach((t) => add(t, 'mcp', true));
          connectors.getActiveTools().forEach((t) => add(t, 'connector', true));
          skills.getActiveTools().forEach((t) => add(t, 'skill', true));
          [...codeTools(), ...githubTools()].forEach((t) => add(t, 'code', true));
          plugins.tools().forEach((t) => add(t, 'plugin', true));
          memory.tools().forEach((t) => add(t, 'memory', true));
          // Permissions saved for tools that are not available right now (server stopped…).
          Object.keys(perms).forEach((name) => add({ name }, name.startsWith('mcp__') ? 'mcp' : name.startsWith('plugin__') ? 'plugin' : 'other', false));
          return sendJson(res, 200, { tools: [...seen.values()] });
        }

        // --- Tool approvals (Demander / Auto with side effects) ---
        if (pathname === '/api/tools/approvals' && req.method === 'GET') {
          return sendJson(res, 200, { approvals: approvals.list(caller.kind === 'app' ? 'desktop' : 'device') });
        }
        if (pathname.match(/^\/api\/tools\/approvals\/[^/]+$/) && req.method === 'POST') {
          const id = pathname.split('/')[4];
          const body = await readJsonBody(req);
          // "always" (older clients) means: the same action, for a month.
          const grant = body.decision === 'always' ? { breadth: 'exact' } : body.grant && typeof body.grant === 'object' ? body.grant : null;
          const decision = ['allow', 'always'].includes(body.decision) ? 'allow' : 'deny';
          const ok = approvals.decide(id, { decision, grant, by: caller.kind === 'app' ? 'desktop' : 'paired_device' });
          return sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: tr('Demande introuvable ou expirée.', 'Request not found or expired.') });
        }

        // --- Remote control: pairing, devices, listeners ---
        if (pathname === '/api/remote/pairing' && req.method === 'POST') {
          if (!remoteEnabled()) return sendJson(res, 400, { error: tr('Activez d’abord le contrôle à distance.', 'Turn on remote control first.') });
          const { code, expiresAt } = pairing.create();
          const urls = [];
          if (tailscaleServe.url) urls.push(`${tailscaleServe.url}/?pair=${code}`);
          if (lanEnabled()) {
            for (const addr of getLocalIPs()) if (addr !== '127.0.0.1') urls.push(`http://${addr}:${boundPort}/?pair=${code}`);
          }
          if (activeTunnelUrl) urls.push(`${activeTunnelUrl}/?pair=${code}`);
          if (hosted?.publicHost) urls.push(`https://${hosted.publicHost}/?pair=${code}`);
          return sendJson(res, 200, { code, expiresAt, urls });
        }
        if (pathname === '/api/devices' && req.method === 'GET') {
          return sendJson(res, 200, { devices: db.listDevices() });
        }
        if (pathname.match(/^\/api\/devices\/[^/]+\/revoke$/) && req.method === 'POST') {
          const id = pathname.split('/')[3];
          db.revokeDevice(id);
          closeDeviceSockets(id);
          broadcast({ type: 'devices_updated', devices: db.listDevices() });
          return sendJson(res, 200, { devices: db.listDevices() });
        }
        if (pathname === '/api/devices/revoke-all' && req.method === 'POST') {
          db.revokeAllDevices();
          closeDeviceSockets();
          broadcast({ type: 'devices_updated', devices: [] });
          return sendJson(res, 200, { devices: [] });
        }

        if (pathname === '/api/providers/detect' && req.method === 'GET') {
          {
          const local = await detectLocalProviders(db.listProviders());
          for (const p of local) for (const m of p.details) m.fit = await localEngine.fit(m.sizeBytes);
          return sendJson(res, 200, { local });
        }
        }

        if (pathname === '/api/models' && req.method === 'GET') {
          const seen = { get: () => db.getSetting('localModelsSeen', {}), set: (v) => db.setSetting('localModelsSeen', v) };
          const { models, providers: providerStatus } = await discoverModels(db.listProviders(), pricing, { localOnly: isLocalOnly(db), seen });
          const builtIn = localEngine.models();
          // Will each local model run well on this computer? Computed here, sent nowhere.
          for (const m of [...builtIn, ...models]) if (m.isLocal) m.fit = await localEngine.fit(m.sizeBytes);
          const engine = localEngine.provider();
          return sendJson(res, 200, {
            models: [...builtIn, ...models],
            providers: [{ id: engine.id, name: engine.name, kind: 'local', status: 'online', error: '', count: builtIn.length, hasKey: false }, ...providerStatus],
            // What "the default one" really is, for the forms that offer it.
            defaults: Object.fromEntries(['any', 'local', 'cloud'].map((locality) => [locality, agents.defaultFor({ locality })])),
          });
        }

        // --- Subscriptions (Claude, ChatGPT, Gemini): from the window of this computer only ---
        const sub = /^\/api\/subscriptions(?:\/([\w-]+)\/(plan|start|cancel|remove))?$/.exec(pathname);
        if (sub) {
          if (caller.kind !== 'app' || hosted) throw httpError(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
          if (!sub[1] && req.method === 'GET') return sendJson(res, 200, { subscriptions: await subscriptions.all({ fresh: urlObj.searchParams.get('fresh') === '1' }) });
          if (sub[2] === 'plan' && req.method === 'GET') return sendJson(res, 200, await subscriptions.plan(sub[1]));
          if (['start', 'cancel', 'remove'].includes(sub[2]) && req.method === 'POST') {
            subscriptions[sub[2]](sub[1]);
            return sendJson(res, 200, { subscriptions: await subscriptions.all() });
          }
        }

        // --- Dictation: the recording is transcribed on this computer and never stored ---
        if (pathname === '/api/transcribe' && req.method === 'GET') return sendJson(res, 200, { ready: localEngine.voiceReady() });
        if (pathname === '/api/transcribe' && req.method === 'POST') {
          if (!capability(db, 'voiceEnabled')) throw httpError(403, tr('La dictée est désactivée dans Paramètres › Capacités.', 'Dictation is turned off in Settings › Capabilities.'));
          const body = await readJsonBody(req);
          requireFields(body, { wav: 'string' });
          const wav = Buffer.from(body.wav, 'base64');
          if (wav.toString('latin1', 0, 4) !== 'RIFF') throw httpError(400, tr('Enregistrement invalide.', 'Invalid recording.'));
          return sendJson(res, 200, { text: await localEngine.transcribe(wav) });
        }

        // --- Built-in engine: models downloaded and run by OpenLab itself ---
        if (pathname === '/api/local-models' && req.method === 'GET') return sendJson(res, 200, await localEngine.state({ refresh: urlObj.searchParams.get('refresh') === '1' }));
        if (pathname === '/api/local-models/search' && req.method === 'GET') return sendJson(res, 200, { results: await localEngine.search(urlObj.searchParams.get('q')) });
        if (pathname === '/api/local-models/files' && req.method === 'GET') return sendJson(res, 200, { files: await localEngine.files(urlObj.searchParams.get('repo')) });
        if (pathname.startsWith('/api/local-models/') && req.method === 'POST') {
          const body = await readJsonBody(req);
          const action = pathname.slice('/api/local-models/'.length);
          if (action === 'download') {
            requireFields(body, body.repo ? { repo: 'string', file: 'string' } : { id: 'string' });
            await localEngine.download(body);
          } else if (action === 'cancel' || action === 'delete') {
            requireFields(body, { id: 'string' });
            await (action === 'cancel' ? localEngine.cancel(body.id) : localEngine.remove(body.id));
          } else throw httpError(404, 'Route API introuvable');
          return sendJson(res, 200, await localEngine.state());
        }

        if (pathname.startsWith('/api/settings/') && req.method === 'POST') {
          const key = pathname.replace('/api/settings/', '');
          if (!SETTINGS_KEYS.has(key)) throw httpError(400, 'Paramètre inconnu.');
          const body = await readJsonBody(req);
          requireFields(body, { value: 'object' });
          let value = body.value;
          if (key === 'remote') {
            const clean = value || {};
            const prev = db.getSetting('remote', {}) || {};
            value = {
              enabled: Boolean(clean.enabled),
              lan: clean.lan !== false,
              tailscale: Boolean(clean.tailscale),
              ...(prev.tailscaleTarget ? { tailscaleTarget: prev.tailscaleTarget } : {}),
            };
          }
          if (key === 'browser') {
            // Only what is known, cleaned: sites as bare domains, a cap between 5 and 200 actions.
            const v = value || {};
            const sites = (Array.isArray(v.blockedSites) ? v.blockedSites : [])
              .map((d) =>
                String(d || '')
                  .trim()
                  .toLowerCase()
                  .replace(/^https?:\/\//, '')
                  .replace(/[/?#].*$/, '')
                  .replace(/^www\./, '')
              )
              .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
            value = {
              enabled: v.enabled !== false,
              blockedSites: [...new Set(sites)].slice(0, 200),
              maxActions: Math.min(200, Math.max(5, Math.round(Number(v.maxActions) || 30))),
              keepProofs: v.keepProofs !== false,
            };
            connectorsChanged();
          }
          db.setSetting(key, value);
          if (key === 'capabilities' || key === 'privacy') {
            connectorsChanged(); // whether the models can search depends on it
            // Takes effect now, not at the next start.
            if (!capability(db, 'mcpEnabled')) mcpManager.stopAll();
            else if (isLocalOnly(db)) for (const s of mcpManager.listServers()) if (s.status === 'running' && s.url && !isPrivateHostUrl(s.url)) mcpManager.stopServer(s.id);
          }
          if (key === 'appearance') {
            setServerLang(value?.language);
            // The stock instructions follow the language; instructions the user wrote are kept.
            const assistantCfg = db.getSetting('assistant', {}) || {};
            const nextInstructions = instructionsForLang(assistantCfg.globalInstructions, value?.language);
            if (nextInstructions !== assistantCfg.globalInstructions) db.setSetting('assistant', { ...assistantCfg, globalInstructions: nextInstructions });
          }
          if (key === 'remote') {
            await applyRemoteListeners();
            await applyTailscale();
            broadcast({ type: 'remote_updated', remoteInfo: remoteInfo() });
          }
          broadcast({ type: 'settings_updated', key, value });
          return sendJson(res, 200, { ok: true, remoteInfo: remoteInfo() });
        }

        if (pathname === '/api/providers' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { id: 'string', name: 'string', type: 'string', base_url: 'string', api_key: 'string?', config: 'object?' });
          // A saved key sent to another address would leave with it.
          const known = db.db.prepare('SELECT api_key, base_url FROM providers WHERE id = ?').get(body.id);
          if (known?.api_key && !body.api_key && known.base_url !== body.base_url && !account.isFresh(sessionToken))
            return sendJson(res, 403, { error: tr('Confirmez que c’est vous.', 'Confirm that it is you.'), code: 'confirm' });
          db.upsertProvider(body);
          return sendJson(res, 200, { providers: db.listProvidersPublic() });
        }

        if (pathname === '/api/conversations' && req.method === 'GET') {
          return sendJson(res, 200, { conversations: db.listConversations(1000) });
        }

        if (pathname === '/api/conversations' && req.method === 'POST') {
          const body = await readJsonBody(req);
          onlyTexts(body);
          const conv = db.createConversation(body);
          broadcast({ type: 'conversations_updated' });
          return sendJson(res, 200, { conversation: conv });
        }

        if (pathname.match(/^\/api\/conversations\/[^/]+$/) && req.method === 'GET') {
          const id = pathname.split('/')[3];
          const conv = db.getConversation(id);
          if (!conv) return sendJson(res, 404, { error: 'Conversation introuvable' });
          return sendJson(res, 200, { conversation: { ...conv, imported: imports.originOf(conv.id) } });
        }

        if (pathname.match(/^\/api\/conversations\/[^/]+\/read$/) && req.method === 'POST') {
          if (db.markConversationRead(pathname.split('/')[3])) broadcast({ type: 'conversations_updated' });
          return sendJson(res, 200, { ok: true });
        }

        if (pathname.match(/^\/api\/conversations\/[^/]+$/) && req.method === 'POST') {
          const id = pathname.split('/')[3];
          const body = await readJsonBody(req);
          onlyTexts(body);
          if (body.project_id && !db.hasProject(body.project_id)) throw httpError(404, tr('Projet introuvable.', 'Project not found.'));
          // What a conversation may use (its folder, its budget) has its own ways in, not this one.
          const { settings: _settings, ...change } = body;
          const conv = db.updateConversation(id, change);
          if (body.project_id !== undefined) projectChanged(body.project_id || '');
          broadcast({ type: 'conversations_updated' });
          return sendJson(res, 200, { conversation: conv });
        }

        if (pathname.match(/^\/api\/conversations\/[^/]+$/) && req.method === 'DELETE') {
          const id = pathname.split('/')[3];
          const files = (db.getConversation(id)?.messages || []).flatMap((m) => m.attachments.map((a) => a.id));
          db.deleteConversation(id);
          code.stop(id);
          subscriptions.forget(id);
          code.outputs.forget(id);
          sessions.forget(id);
          sandbox.destroyOwner(`chat:${id}`).catch(() => {});
          originals.remove(files, originalUsed);
          broadcast({ type: 'conversations_updated' });
          projectChanged('');
          return sendJson(res, 200, { ok: true });
        }

        if (/^\/api\/api-tokens(\/|$)/.test(pathname)) {
          if (caller.kind !== 'app') throw httpError(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
          const id = pathname.split('/')[3];
          if (req.method === 'GET' && !id) return sendJson(res, 200, { tokens: apiTokens.list(), journal: apiTokens.journal(), url: `http://127.0.0.1:${boundPort}` });
          if (req.method === 'POST' && !id) return sendJson(res, 200, apiTokens.create(await readJsonBody(req)));
          if (req.method === 'POST' && id === 'mcp') {
            // Copied next to the data: a path that stays the same, outside the program, that Node.js can read.
            const dir = path.join(db.dataDir, 'mcp');
            fs.mkdirSync(dir, { recursive: true });
            const file = path.join(dir, 'openlab-mcp.mjs');
            fs.copyFileSync(path.join(__dirname, 'api', 'openlab-mcp.mjs'), file);
            return sendJson(res, 200, { file, url: `http://127.0.0.1:${boundPort}` });
          }
          if (req.method === 'DELETE' && id) {
            apiTokens.revoke(id);
            return sendJson(res, 200, { tokens: apiTokens.list() });
          }
        }

        if (/^\/api\/imports(\/|$)/.test(pathname)) {
          if (caller.kind !== 'app') throw httpError(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
          const out = await importRoutes({ method: req.method, path: pathname.split('/').slice(2), req, body: () => readJsonBody(req) });
          if (out) return sendJson(res, 200, out);
        }

        if (pathname === '/api/favicon' && req.method === 'GET') {
          const icon = await favicons.get(urlObj.searchParams.get('host') || '', { offline: isLocalOnly(db) });
          res.writeHead(icon ? 200 : 204, { ...(icon ? { 'Content-Type': icon.type } : {}), 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' });
          return res.end(icon?.data);
        }
        if (pathname === '/api/search' && req.method === 'GET') {
          const q = urlObj.searchParams.get('q') || '';
          return sendJson(res, 200, { results: db.searchMessages(q), files: caller.kind === 'app' ? workspace.search(q, 6) : [] });
        }

        // Original of a joined video, to play it again.
        if (/^\/api\/attachments\/original\/[^/]+$/.test(pathname)) {
          const id = pathname.split('/')[4];
          if (req.method === 'GET') return await originals.send(id, res);
          if (req.method === 'POST') {
            await originals.save(id, req);
            return sendJson(res, 200, { ok: true });
          }
        }

        // Text of a PDF or Word file joined to a message. Nothing is stored here.
        if (pathname === '/api/attachments/text' && req.method === 'POST') {
          const body = await readJsonBody(req, 30 * 1024 * 1024);
          requireFields(body, { filename: 'string', dataBase64: 'string', mimeType: 'string?' });
          // Made of pictures: the window gives its pages to a model that sees.
          const read = await extractDocumentText(body).catch((err) => (err.code === 'scanned' ? { text: '', pages: err.pages, scanned: true } : Promise.reject(err)));
          if (!read.scanned && !read.text.trim()) throw httpError(422, tr('Aucun texte dans ce document.', 'No text in this document.'));
          return sendJson(res, 200, { text: read.text, pages: read.pages || null, note: read.note || '', scanned: Boolean(read.scanned) });
        }
        if (pathname === '/api/attachments/convert' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { id: 'string', name: 'string' });
          const gone = new AbortController();
          res.on('close', () => res.writableEnded || gone.abort());
          const made = await convertMedia({ sandbox, originals, id: body.id, name: path.basename(body.name), signal: gone.signal, onPart: (part) => broadcast({ type: 'media_convert', id: body.id, part }) }).finally(() => originals.remove([body.id], originalUsed));
          return sendJson(res, 200, made);
        }

        if (pathname === '/api/chat/send' && req.method === 'POST') {
          const body = await readJsonBody(req, 60 * 1024 * 1024); // pictures, and those of a temporary chat's past
          const { conversationId, content, model, reasoningEffort, executionMode, projectId, mode, explicitSkillIds = [], replaceFrom, history: past } = body;
          if (typeof content !== 'string') throw httpError(400, tr('Message invalide.', 'Invalid message.'));
          const attachments = cleanAttachments(body.attachments, (id) => originals.has(id));
          // "Keep history" off: new conversations are temporary, whatever the client says.
          const temporary = Boolean(body.temporary) || (!conversationId && (db.getSetting('privacy', {}) || {}).storeHistoryLocally === false);

          let conv = conversationId && !temporary ? db.getConversation(conversationId) : null;
          // Edited or retried message: it and what follows are replaced once the new answer is there.
          const cut = replaceFrom ? (conv?.messages || []).findIndex((m) => m.id === replaceFrom && m.role === 'user') : -1;
          if (replaceFrom && cut < 0) throw httpError(404, tr('Ce message n’existe plus.', 'This message no longer exists.'));
          const replaced = cut < 0 ? [] : conv.messages.splice(cut).map((m) => m.id);
          if (temporary) {
            // Lives in the window only: nothing below writes its messages to the database.
            const messages = (Array.isArray(past) ? past : []).filter((m) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string').map((m) => ({ ...m, attachments: cleanAttachments(m.attachments) }));
            conv = { id: `temporary-${crypto.randomUUID()}`, project_id: projectId || null, messages };
          } else if (!conv) {
            conv = db.createConversation({
              title: (content || attachments[0]?.name || '').slice(0, 48) || 'Nouvelle discussion',
              project_id: projectId || null,
              mode: mode || 'chat',
              model: model || db.getSetting('assistant', {}).defaultModel,
              reasoning_effort: reasoningEffort === undefined ? '' : chosenLevel(reasoningEffort),
              execution_mode: executionMode || 'Auto',
              icon_type: projectId ? 'project' : 'chat',
            });
          } else {
            const change = {};
            // The model chosen here belongs to this conversation, and to no other.
            if (model && !conv.agent_id && model !== conv.model) change.model = model;
            if (reasoningEffort !== undefined && chosenLevel(reasoningEffort) !== conv.reasoning_effort) change.reasoning_effort = chosenLevel(reasoningEffort);
            if (conv.messages.length === 0 && !conv.agent_id) change.title = (content || attachments[0]?.name || '').slice(0, 48);
            if (Object.keys(change).length) db.updateConversation(conv.id, change);
          }

          // Its limits are set by the user, on this computer, and by nobody else.
          const limits = body.limits !== undefined && caller.kind === 'app' ? cleanLimits(body.limits) : conv.settings?.limits;
          // The folder it was given; in Code, the one that is open when it starts. What is said of it is worked out once.
          const owned = caller.kind === 'app' && !hosted;
          const asksCode = mode === 'code' && !conv.agent_id && owned;
          const active = asksCode ? db.getSetting('codeWorkspace', {})?.activeFolder : '';
          let folder = conv.settings?.folder || null;
          // Given with the message by the window: opened, changed, or taken back (null).
          if (body.folder !== undefined && owned) {
            const asked = cleanFolder(body.folder, { dataDir: db.dataDir });
            folder = asked && folder?.path === asked.path && folder.access === asked.access ? folder : asked;
          } else if (!folder && active && fs.existsSync(active)) folder = { path: active, access: 'write' };
          if (folder && !folder.fresh && !fs.existsSync(folder.path)) folder = null;
          // Something new, in Code: a folder of its own, made when the first file is written.
          if (!folder && asksCode && body.folder !== undefined) folder = freshFolder(content);
          if (folder && !folder.brief) folder = { ...folder, brief: briefOf({ root: folder.path, access: folder.access }) };
          // How the model works in it: chosen by what it is, unless the user said otherwise, here or for this model.
          if (typeof body.verify === 'boolean') conv.settings = { ...conv.settings, verify: body.verify };
          if (['', 'strict', 'libre'].includes(body.regime)) conv.settings = { ...conv.settings, regime: body.regime };
          let settings = { ...conv.settings, limits, folder };
          // From a phone or a browser: the folder is only read, and Auto asks as before, on the computer.
          if (!owned && folder) folder = { ...folder, access: 'read', brief: briefOf({ root: folder.path, access: 'read' }) };
          if (!temporary && JSON.stringify(settings) !== JSON.stringify(db.getConversation(conv.id)?.settings || {})) db.updateConversation(conv.id, { settings });

          const agent = conv.agent_id ? agents.raw(conv.agent_id) : null;
          if (agent?.status === 'archived') throw httpError(409, tr('Cet agent est archivé. Restaurez-le pour lui parler.', 'This agent is archived. Restore it to talk to it.'));
          if (!model && !agent?.model && agent?.options.auto) await proactive.models.auto.refresh();
          const chosenModel = model || agent?.model || (agent && agents.defaultFor(agent)) || conv.model || db.getSetting('assistant', {})?.defaultModel;
          agents.assertModel(agent, chosenModel);
          // Their conditions: a person who drives, at this computer. No agent, no other device, and never in the place of a key.
          const bySubscription = isSubscription(chosenModel);
          if (bySubscription && (agent || !owned)) throw httpError(409, tr('Un abonnement sert seulement à vos propres discussions, sur cet ordinateur. Choisissez un autre modèle ici.', 'A subscription only serves your own conversations, on this computer. Choose another model here.'));
          const over = agent && !isLocalModel(db, chosenModel) && proactive.tracking.overMonth(agent);
          if (over) throw httpError(402, tr(`Pas de réponse : ${over}. Un modèle local reste possible.`, `No answer: ${over}. A local model is still possible.`));

          const userMsg = { id: crypto.randomUUID(), conversation_id: conv.id, role: 'user', content, attachments };
          if (!temporary && !replaceFrom) broadcast({ type: 'message_added', conversationId: conv.id, message: db.addMessage(userMsg) });

          // Stream via SSE
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });

          const sendSSE = (ev) => {
            if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`);
            if (!temporary) broadcast({ type: 'chat_stream', conversationId: conv.id, event: ev });
          };

          sendSSE({ type: 'started', conversationId: temporary ? null : conv.id, messageId: userMsg.id });
          // A folder of this computer that the message names, and that is not open: asked here, once, and never guessed.
          const named = owned && !conv.agent_id && !folder && !hosted ? folderIn(content) : '';
          if (named && !refusedFolder(named, { dataDir: db.dataDir })) {
            const given = await askFolder({ conversationId: conv.id, path: named, send: sendSSE, gone: res });
            if (given) {
              folder = { ...given, brief: briefOf({ root: given.path, access: given.access }) };
              settings = { ...settings, folder };
              if (!temporary) db.updateConversation(conv.id, { settings });
            }
          }
          if (folder?.access === 'write') await sessions.start(conv.id, folder.path);


          const assistantCfg = db.getSetting('assistant', {});
          const built = await contextBuilder.build({
            query: content,
            projectId: conv.project_id,
            skillIds: explicitSkillIds,
            mode,
            folder,
            // In a folder, what is made is a file: a block of code in the answer would be there twice.
            artifactsOf: folder?.access === 'write' || temporary || (onlyAsks(content, attachments) && !db.listArtifacts().some((a) => a.conversation_id === conv.id)) ? null : conv.id,
            remember: !temporary,
            cloud: !isLocalModel(db, chosenModel),
            agent,
            extraTools: temporary ? [] : [...(agent?.helpers.some((h) => h.on) ? [delegateTool(agent.helpers.filter((h) => h.on))] : []), ...media.tools([...conv.messages, userMsg])],
            onSkill: (s) => skills.log({ skillId: s.id, name: s.name, event: 'loaded', agentId: agent?.id, conversationId: conv.id }),
          });

          const { systemPrompt, unavailable, searchBlocked, documents, skills: matchedSkills } = built;
          const effectiveMode = ['Auto', 'Demander', 'Plan'].includes(executionMode)
            ? executionMode
            : conv.execution_mode || assistantCfg.executionMode || 'Auto';
          const own = conv.settings?.regime || db.getSetting('assistant', {})?.regimeByModel?.[chosenModel] || '';
          const regime = folder?.access === 'write' && !agent && !bySubscription ? howToWork(await factsOf(chosenModel), own) : null;
          // « Réponse vérifiée »: asked by the user in Chat, for this conversation.
          const verify = Boolean(settings.verify) && !bySubscription && mode !== 'code' && !folder && !agent && !attachments.length && content.trim().length > 3;
          // A large model works as long as it needs: what ends it is the end of the work, Stop or the limits of the user.
          const free = bySubscription || (regime || howToWork(await factsOf(chosenModel), own)).regime !== 'strict';
          const oneByOne = regime?.regime === 'strict' && effectiveMode !== 'Plan';
          // Its instructions are its own, and short: only what is in the folder is added to them.
          const context = !oneByOne ? built : { ...built, stable: ownInstructions(db.getSetting('assistant', {})?.globalInstructions), turn: await namedFiles({ root: folder.path, text: userMsg.content, read: (f) => code.execute('code_read_file', { path: f }, { root: folder.path, access: 'read', owner: conv.id }) }), tools: [] };
          const { stable, turn, tools } = context;

          const lastAnswer = conv.messages.findLast((m) => m.role === 'assistant');
          const changed = lastAnswer && !temporary ? await library.changedSince(conv.id, lastAnswer.created_at) : [];

          if (conv.execution_mode !== effectiveMode) db.updateConversation(conv.id, { execution_mode: effectiveMode });

          sendSSE({ type: 'init', conversationId: temporary ? null : conv.id, messageId: userMsg.id, matchedSkills: matchedSkills.map((s) => s.name), regime: regime && { ...regime, model: chosenModel, known: Boolean(own) }, folder: folder && { path: folder.path, access: folder.access, ...(folder.fresh ? { fresh: true } : {}) } });

          // Stop generating when the client goes away (Stop button, window closed). The
          // request's own 'close' has already fired once its body was read: watch the response.
          const controller = new AbortController();
          res.on('close', () => {
            if (res.writableFinished) return;
            controller.abort();
            // Stop means everything: also what it left running.
            code.stop(conv.id);
          });

          const startedAt = new Date().toISOString();
          // What the user writes meanwhile waits here until the model takes it, between two of its steps. What it did not
          // take is asked by the window once this answer is there.
          const inbox = [];
          const take = (list) =>
            list.map(({ id, content }) => {
              const message = db.addMessage({ id, conversation_id: conv.id, role: 'user', content, attachments: [] });
              sendSSE({ type: 'taken', message });
              broadcast({ type: 'message_added', conversationId: conv.id, message });
              return content;
            });
          if (!temporary && !replaceFrom && !verify)
            underway.set(conv.id, {
              add: async (m) => {
                if (!bySubscription) inbox.push(m);
                else if (await subscriptions.add(conv.id, m)) take([m]);
              },
              drop: (id) => inbox.splice(0, inbox.length, ...inbox.filter((m) => m.id !== id)),
            });
          inUse.set(conv.id, owned ? settings : { ...settings, folder, remote: true });
          try {
            // Photos and videos: all at once when they fit, else one by one, and nothing is lost when it is stopped.
            let lookedUsd = 0;
            const look = async (apart) => {
              const ready = await media.prepare({
                conversationId: temporary ? '' : conv.id,
                messages: [...conv.messages, userMsg],
                model: chosenModel,
                eyes: typeof body.eyes === 'string' ? body.eyes : '',
                apart,
                onEvent: sendSSE,
                signal: controller.signal,
                save: temporary ? undefined : (id, seen) => db.noteSeen(conv.id, id, seen),
              });
              lookedUsd += ready.costUsd;
              const all = withChanges(ready.messages, changed);
              // A model of this computer has little room: it keeps the texts of the conversation only, except in Code.
              if (temporary || (mode !== 'code' && isLocalModel(db, chosenModel))) return all;
              const ids = [...conv.messages, userMsg].map((m) => m.id);
              if (all.length !== ids.length) return all;
              const room = Math.floor(((await contextOf(chosenModel)) || 128_000) * 0.7);
              const { messages, cut } = turns.expand({ messages: all, ids, maxTokens: Math.min(room, mode === 'code' ? 150_000 : 60_000), from: conv.settings?.cut, extra: Math.ceil((stable.length + JSON.stringify(tools).length) / 4) });
              if (cut !== (conv.settings?.cut || '')) db.updateConversation(conv.id, { settings: { cut } });
              return messages;
            };
            let history = bySubscription ? [] : await look(false);
            let shown = false;
            /** The code leads, a model only words (verify/answer.mjs). What it reads and thinks shows in the trace, like the rest. */
            const askVerified = async () => {
              const trace = new Trace({ secrets: secretValues(), onEvent: sendSSE });
              const executed = [];
              const step = async (name, args, run) => {
                const id = `v${executed.length + 1}_${crypto.randomUUID().slice(0, 6)}`;
                const at = { id, name, args, output: '', isError: false, ms: 0 };
                executed.push(at);
                trace.event({ type: 'tool_start', id, name, args });
                const from = Date.now();
                try {
                  return await run((output) => (at.output = JSON.stringify(output)));
                } catch (err) {
                  Object.assign(at, { isError: true, output: JSON.stringify({ error: err.message }) });
                  throw err;
                } finally {
                  at.ms = Date.now() - from;
                  trace.event({ type: 'tool_result', id, name, output: at.output, isError: at.isError, ms: at.ms });
                }
              };
              let last = null;
              let usage = emptyUsage();
              let costUsd = 0;
              let known = true;
              const from = Date.now();
              const out = await verifiedAnswer({
                question: userMsg.content,
                today: today(new Date()),
                signal: controller.signal,
                write: async ({ system, content: said, maxTokens, history: past }) => {
                  trace.round();
                  last = await aiRouter.streamChat({
                    conversationId: conv.id,
                    messages: [...(past ? history.slice(0, -1).slice(-6) : []), { role: 'user', content: said }],
                    systemPrompt: [ownInstructions(assistantCfg.globalInstructions), system].filter(Boolean).join('\n\n'),
                    fullModelId: chosenModel,
                    temperature: 0.2,
                    maxTokens: levelOf(reasoningEffort ?? conv.reasoning_effort) ? 0 : maxTokens * 4,
                    reasoningEffort: levelOf(reasoningEffort ?? conv.reasoning_effort),
                    tools: [],
                    executionMode: 'Plan',
                    interactive: true,
                    source: 'verified',
                    maxCostUsd: limits?.modelUsd ? Math.max(1e-9, limits.modelUsd - db.conversationCostUsd(conv.id)) : 0,
                    onEvent: (ev) => ev.type === 'thinking' && trace.event(ev),
                    abortSignal: controller.signal,
                  });
                  usage = addUsage(usage, last.usage);
                  costUsd += last.cost.costUsd || 0;
                  known &&= last.cost.known;
                  return last.text;
                },
                search: (query) =>
                  step('connector_web_search', { query }, async (keep) => {
                    const r = await executeUnifiedTool('connector_web_search', { query }, { signal: controller.signal, conversationId: conv.id, onCost: (usd) => (costUsd += usd) });
                    keep(r);
                    return r?.results || [];
                  }),
                read: (url) =>
                  step('connector_http_fetch', { url }, async (keep) => {
                    if (isLocalOnly(db)) throw new Error(tr('Mode local uniquement.', 'Local-only mode.'));
                    const page = await (verifyOptions?.read || readPage)(url, { signal: controller.signal });
                    keep({ status: 200, title: page.title, size: page.text.length });
                    return page;
                  }),
              });
              const { markdown, ...verified } = out;
              const why = !out.sources.length && executed.map((t) => searchOutcomeText(t.output)).find(Boolean);
              const text =
                markdown ||
                `**${tr('Réponse vérifiée impossible.', 'No verified answer.')}** ${why || tr('Aucune source n’a pu être trouvée ni lue.', 'No source could be found nor read.')} ${tr('OpenLab ne donne pas de réponse sans source dans ce mode.', 'OpenLab gives no answer without a source in this mode.')}`;
              trace.event({ type: 'delta', content: text });
              return { ...last, text, truncated: false, toolCalls: trace.calls(executed), trace: trace.done(), usage, cost: { costUsd: known ? costUsd : null, known, source: last.cost.source }, latencyMs: Date.now() - from, tokensPerSec: null, rounds: 2, regime: null, sent: '', exchanged: [], verified: { ...verified, queries: undefined } };
            };
            const ask = () => aiRouter.streamChat({
              conversationId: conv.id,
              messages: history,
              systemPrompt: stable,
              turnContext: [turn, kindText(body.kind, oneByOne || folder?.access !== 'write' ? '' : body.content, { free })].filter(Boolean).join('\n\n'),
              fullModelId: chosenModel,
              temperature: assistantCfg.temperature ?? 0.7,
              maxTokens: assistantCfg.maxTokens ?? 0,
              // Those of the agent, when it has its own.
              ...(agent ? callOptions(agent.options) : {}),
              reasoningEffort: levelOf(reasoningEffort ?? conv.reasoning_effort),
              tools,
              executionMode: effectiveMode,
              interactive: true,
              source: mode === 'code' ? 'code' : 'chat',
              onEvent: (ev) => {
                shown = true;
                sendSSE(ev);
              },
              abortSignal: controller.signal,
              // High enough to be no obstacle: the end of the work, the limits of the user and Stop decide, not a count. Lower
              // when each step is paid and no limit of cost was set.
              maxTurns: free ? 1e9 : folder ? (limits?.modelUsd || isLocalProvider(db.listProviders().find((p) => p.id === parseModelId(chosenModel).providerId)) ? 300 : 100) : undefined,
              narrate: Boolean(folder),
              added: () => take(inbox.splice(0)),
              // Several readings asked in one breath start together.
              ...(agent ? {} : { toolLimits: { together: true } }),
              strict: oneByOne ? { folder: folder.path, map: folder.brief.slice(folder.brief.indexOf('\n\n') + 2), native: regime.native } : null,
              maxSearches: agent ? agent.max_searches : free ? FREE_SEARCHES : undefined,
              maxBrowser: free && [0, 30].includes(Number(db.getSetting('browser', {})?.maxActions) || 0) ? 1e9 : 0,
              maxCostUsd: limits?.modelUsd ? Math.max(1e-9, limits.modelUsd - db.conversationCostUsd(conv.id)) : 0,
              unavailable,
              wanted: wantedFiles(userMsg.content, attachedNames([...conv.messages, userMsg])),
              onCheckpoint: temporary ? null : ({ from, working, ...rest }) => turns.save(userMsg.id, conv.id, { state: 'running', sent: working[from - 1]?.content || '', rounds: working.slice(from), snapshot: rest }),
            });
            /** A tool of OpenLab asked by that program: the same rules and the same work as for any other model. */
            const ownTool = async (name, args, signal) => {
              const no = (why) => Object.assign(new Error(why), { toolOutput: { error: why, denied: true } });
              if (carriesSecret(args, secretValues())) throw no(tr('Cet appel contient une clé ou un mot de passe de l’utilisateur.', 'This call holds a key or a password of the user.'));
              const ready = await prepareArgs(name, args, { conversationId: conv.id });
              const auth = await aiRouter.authorize({ callId: `sub:${crypto.randomUUID()}`, name, args: ready, toolDef: tools.find((t) => t.name === name), executionMode: effectiveMode, interactive: true, conversationId: conv.id, abortSignal: signal });
              if (!auth.allowed) throw no(auth.reason);
              return executeUnifiedTool(name, ready, { signal, conversationId: conv.id, model: chosenModel, cloud: true, wanted: wantedFiles(userMsg.content, attachedNames([...conv.messages, userMsg])), since: startedAt });
            };
            // Its own official program, with its own tools: the folder, the mode and the rules stay those of the conversation.
            const askSubscription = () =>
              subscriptions.ask({ model: chosenModel, level: levelOf(reasoningEffort ?? conv.reasoning_effort), mode: effectiveMode, folder, conversationId: conv.id, messages: [...conv.messages, userMsg], stable, turn: [turn, kindText(body.kind, folder?.access === 'write' ? body.content : '', { free })].filter(Boolean).join('\n\n'), onEvent: sendSSE, signal: controller.signal, keep: !temporary, tools, call: ownTool });
            const result = await (bySubscription ? askSubscription() : verify ? askVerified() : ask()).catch(async (err) => {
              if (!err.pictures || shown || controller.signal.aborted) throw err;
              history = await look(true);
              return ask();
            });
            underway.delete(conv.id);
            if (!temporary && !bySubscription) turns.save(userMsg.id, conv.id, { state: controller.signal.aborted ? 'stopped' : 'done', sent: result.sent, rounds: result.exchanged });
            // Already in the usage log: it only joins the cost of this answer.
            if (lookedUsd) result.cost = { ...result.cost, costUsd: (result.cost.costUsd || 0) + lookedUsd };

            if (regime) result.regime = { regime: regime.regime, reason: regime.reason, ...(result.trouble ? { trouble: result.trouble } : {}) };

            // What a session of code really gave: OpenLab looks in the folder itself.
            if (folder?.access === 'write' && !controller.signal.aborted) {
              const check = await inspect({ conversationId: conv.id, root: folder.path, tools: result.toolCalls, ending: result.ending, executionMode: effectiveMode, signal: controller.signal }).catch(() => null);
              if (check) result.check = { state: check.state, items: check.items };
            }

            // Cut by the output limit: say so instead of saving a silent (or empty) answer.
            let content = result.text;
            if (result.truncated) {
              const why =
                (result.usage?.reasoning || 0) > 0
                  ? tr(` dont ${result.usage.reasoning} pour sa réflexion`, `, ${result.usage.reasoning} of them for its reasoning`)
                  : '';
              const userLimit = Number(assistantCfg.maxTokens) > 0;
              const note = userLimit
                ? tr(
                    `Le modèle a atteint votre limite de ${result.maxTokens} tokens de réponse${why}.`,
                    `The model reached your limit of ${result.maxTokens} answer tokens${why}.`
                  )
                : tr(
                    `Le modèle a atteint sa limite maximale de réponse (${result.usage?.output || result.maxTokens} tokens${why}).`,
                    `The model reached its maximum answer length (${result.usage?.output || result.maxTokens} tokens${why}).`
                  );
              const fix = userLimit
                ? tr(
                    'Augmentez ou retirez la limite dans Paramètres › Assistant (« Longueur max. des réponses »), ou choisissez un effort de raisonnement plus faible.',
                    'Raise or remove the limit in Settings › Assistant (“Max response length”), or choose a lower reasoning effort.'
                  )
                : tr(
                    'Demandez une réponse plus courte, choisissez un effort de raisonnement plus faible, ou un modèle à la limite plus haute.',
                    'Ask for a shorter answer, choose a lower reasoning effort, or a model with a higher limit.'
                  );
              content = content.trim()
                ? `${content}\n\n> ⚠️ **${tr('Réponse coupée.', 'Answer cut off.')}** ${note} ${fix}`
                : `⚠️ **${tr('Aucune réponse.', 'No answer.')}** ${note} ${fix}`;
              sendSSE({ type: 'delta', content: content.slice(result.text.length) });
            }
            // Its user wants sources: they are there, or their absence is said.
            const sources = agent?.options.cite ? missingSources(content, { search: searchOf(result, searchBlocked), documents }) : '';
            if (sources) {
              content += sources;
              sendSSE({ type: 'delta', content: sources });
            }
            if (replaceFrom) db.replaceMessages(replaced, userMsg);
            const answerId = crypto.randomUUID();
            const files = await made.collect({ owner: Sandbox.owner({ conversationId: conv.id }), since: startedAt, messageId: answerId, author: agent?.name || '', model: result.model, text: content });
            const proof = bySubscription ? { made: files, known: null } : { made: files, known: attachedNames([...conv.messages, userMsg]), texts: [systemPrompt, ...history.map((m) => m.content), ...(await made.figures(files))] };
            const answer = { ...answerMessage(conv.id, result, content, searchOf(result, searchBlocked), documents, proof), id: answerId };
            if (temporary) {
              sendSSE({ type: 'done', message: { ...answer, created_at: new Date().toISOString() }, artifacts: [] });
              afterUsage();
              return res.end();
            }
            const assistantMsg = db.addMessage(answer);
            db.attachUsageToMessage(result.usageLogId, assistantMsg.id);

            const savedArtifacts = saveArtifacts(db, conv.id, assistantMsg.id, result.text);

            sendSSE({ type: 'done', message: assistantMsg, artifacts: savedArtifacts });
            broadcast({ type: 'conversations_updated' });
            afterUsage();
          } catch (err) {
            const message = err.message || String(err);
            sendSSE({ type: 'error', error: req.olCaller?.kind === 'app' ? message : scrubPaths(message, [dataDir]) });
          } finally {
            underway.delete(conv.id);
            inUse.delete(conv.id);
            inspected.delete(conv.id);
          }
          res.end();
          return;
        }

        // A message while the model works: given to it at its next step. 409: nothing is being answered any more.
        if (pathname === '/api/chat/add' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { conversationId: 'string', id: 'string', content: 'string?' });
          const live = underway.get(body.conversationId);
          // From another device it waits for the end: what works on this computer listens to this computer alone.
          if (!live || req.olCaller?.kind !== 'app') throw httpError(409, tr('La réponse est déjà finie.', 'The answer is already over.'));
          if (!/^[\w-]{8,64}$/.test(body.id)) throw httpError(400, tr('Message invalide.', 'Invalid message.'));
          if (body.content?.trim()) await live.add({ id: body.id, content: body.content.trim().slice(0, 100_000) });
          else live.drop(body.id);
          return sendJson(res, 200, { ok: true });
        }

        // A tool that takes too long for the user: the answer goes on without it.
        if (pathname === '/api/chat/skip' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { conversationId: 'string', id: 'string' });
          if (req.olCaller?.kind !== 'app') throw httpError(403, tr('À faire depuis OpenLab, sur l’ordinateur.', 'To be done in OpenLab, on the computer.'));
          return sendJson(res, 200, { ok: waits.skip(body.conversationId, body.id) });
        }

        // Artifacts
        if (pathname === '/api/artifacts' && req.method === 'GET') {
          return sendJson(res, 200, { artifacts: db.listArtifacts() });
        }
        if (pathname === '/api/artifacts' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { content: 'string', id: 'string?', title: 'string?' });
          if (!body.id || !db.getArtifact(body.id)) {
            requireFields(body, { conversation_id: 'string', title: 'string', type: 'string' });
            if (!['html', 'react', 'svg', 'mermaid'].includes(body.type)) throw httpError(400, 'Type d’artéfact invalide.');
            if (!db.getConversation(body.conversation_id)) throw httpError(404, 'Conversation introuvable.');
          }
          const art = db.upsertArtifact(body);
          return sendJson(res, 200, { artifact: art });
        }

        if (pathname.match(/^\/api\/artifacts\/[^/]+$/) && req.method === 'DELETE') {
          if (!db.deleteArtifact(pathname.split('/')[3])) throw httpError(404, tr('Artéfact introuvable.', 'Artifact not found.'));
          projectChanged('');
          return sendJson(res, 200, { artifacts: db.listArtifacts() });
        }

        if (/^\/api\/(sandbox|files)(\/|$)/.test(pathname)) {
          const out = await sandboxRoutes({
            method: req.method,
            path: pathname.split('/').slice(2).map(decodeURIComponent),
            query: urlObj.searchParams,
            body: () => readJsonBody(req).then((b) => b || {}),
            res,
            caller,
          });
          if (out === true) return;
          return out ? sendJson(res, 200, out) : sendJson(res, 404, { error: tr('Route introuvable.', 'Route not found.') });
        }
        if (pathname === '/api/specialists') {
          const out = await specialistRoutes({ method: req.method, body: () => readJsonBody(req) });
          if (out) return sendJson(res, 200, out);
        }

        // Projects & Local RAG
        if (/^\/api\/(projects|documents)(\/|$)/.test(pathname)) {
          const out = await projectRoutes({
            method: req.method,
            path: pathname.split('/').slice(2).map(decodeURIComponent),
            body: (limit) => readJsonBody(req, limit),
            desktopOnly: () => {
              if (caller.kind !== 'app') throw httpError(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
            },
          });
          if (out) return sendJson(res, 200, out);
        }
        if (pathname === '/api/projects' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, {
            name: 'string',
            id: 'string?',
            description: 'string?',
            goal: 'string?',
            status: 'string?',
            color: 'string?',
            system_prompt: 'string?',
            default_model: 'string?',
            folder_path: 'string?',
          });
          if (body.color && !/^[a-z]{1,12}$/.test(body.color)) throw httpError(400, tr('Couleur inconnue.', 'Unknown colour.'));
          const project = db.saveProject({ ...body, name: body.name.trim().slice(0, 160) });
          projectChanged(project.id);
          return sendJson(res, 200, { project, projects: db.listProjects() });
        }
        if (pathname.match(/^\/api\/projects\/[^/]+$/) && req.method === 'DELETE') {
          const sounds = db.db.prepare("SELECT audio_id FROM project_documents WHERE project_id = ? AND audio_id != ''").all(pathname.split('/')[3]).map((d) => d.audio_id);
          db.deleteProject(pathname.split('/')[3]);
          db.db.prepare("UPDATE kept_files SET project_id = '' WHERE project_id = ?").run(pathname.split('/')[3]);
          originals.remove(sounds, originalUsed);
          broadcast({ type: 'conversations_updated' });
          broadcast({ type: 'agents_updated' });
          projectChanged('');
          return sendJson(res, 200, { projects: db.listProjects() });
        }
        if (pathname.match(/^\/api\/projects\/[^/]+\/documents$/) && req.method === 'POST') {
          const projectId = pathname.split('/')[3];
          // Binary documents (PDF, DOCX) arrive base64-encoded: allow a larger body here.
          const body = await readJsonBody(req, 30 * 1024 * 1024);
          requireFields(body, { filename: 'string', content: 'string?', dataBase64: 'string?', mimeType: 'string?', filePath: 'string?' });
          if (!db.listProjects().some((pr) => pr.id === projectId)) throw httpError(404, 'Projet introuvable.');
          const keep = () => kept.keep(Buffer.from(body.dataBase64, 'base64'), { name: path.basename(body.filename), origin: 'project', originId: projectId, projectId });
          // A picture, a scan, an archive: it stays in the project and opens, but the models find nothing in it, and that is said.
          const { text, kind, pages, why } = await extractDocumentText(body).catch((err) => (body.dataBase64 && err.status < 500 ? { text: '', why: err.message } : Promise.reject(err)));
          if (!text.trim()) {
            if (!body.dataBase64) throw httpError(422, tr('Aucun texte à indexer dans ce document.', 'No text to index in this document.'));
            await keep();
            return sendJson(res, 200, { document: null, why: why || tr('Aucun texte lisible.', 'No readable text.'), projects: db.listProjects() });
          }
          const doc = await rag.ingestDocument({
            projectId,
            filename: body.filename,
            filePath: body.filePath || '',
            mimeType: body.mimeType || kind,
            content: text,
          });
          // The file itself stays too: it opens, changes and downloads like the others.
          if (body.dataBase64) await keep();
          return sendJson(res, 200, { document: { ...doc, kind, pages: pages || null, chars: text.length }, projects: db.listProjects() });
        }
        if (pathname.match(/^\/api\/projects\/[^/]+\/search$/) && req.method === 'GET') {
          if (!capability(db, 'ragEnabled')) throw httpError(403, tr('La base de documents est désactivée dans Paramètres › Capacités.', 'The document base is turned off in Settings › Capabilities.'));
          const projectId = pathname.split('/')[3];
          const q = String(urlObj.searchParams.get('q') || '').slice(0, 500);
          const hits = await rag.queryProject(projectId, q, 8);
          return sendJson(res, 200, { results: hits.map((h) => ({ filename: h.filename, score: h.score, content: h.content })) });
        }
        if (pathname.match(/^\/api\/documents\/[^/]+$/) && req.method === 'DELETE') {
          const { audio_id: sound, file_id: fileId } = db.db.prepare('SELECT audio_id, project_id, filename FROM project_documents WHERE id = ?').all(pathname.split('/')[3]).map((d) => ({ ...d, file_id: db.fileOfDocument(d) }))[0] || {};
          rag.deleteDocument(pathname.split('/')[3]);
          if (fileId) await library.remove(fileId);
          if (sound) originals.remove([sound], originalUsed);
          return sendJson(res, 200, { projects: db.listProjects() });
        }

        // MCP
        // Catalogues: reading public directories. Installing still goes through the skill preview or the MCP settings.
        if (/^\/api\/catalog\/(skills|mcp)$/.test(pathname) && req.method === 'GET') {
          if (hosted) throw httpError(403, tr('Le catalogue est désactivé sur un serveur.', 'The catalogue is turned off on a server.'));
          if (isLocalOnly(db)) throw httpError(403, tr('Mode local uniquement : les catalogues sont en ligne.', 'Local-only mode: the catalogues are online.'));
          const kind = pathname.endsWith('/mcp') ? 'mcp' : 'skill';
          const q = urlObj.searchParams.get('q') || '';
          const from = searchFetch || fetch;
          if (urlObj.searchParams.get('from') === 'huggingface') return sendJson(res, 200, { items: await searchDiscover(from, q, kind) });
          return sendJson(res, 200, { items: await (kind === 'mcp' ? searchMcp(from, q) : searchSkills(from, q)) });
        }
        if (pathname === '/api/mcp/huggingface' && req.method === 'POST') {
          const { tools, failed } = await mcpManager.addHuggingFace();
          return sendJson(res, 200, { servers: mcpManager.listServers(), tools, failed });
        }
        if (pathname === '/api/mcp' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, {
            name: 'string',
            transport: 'string?',
            command: 'string?',
            args: 'array?',
            env: 'object?',
            url: 'string?',
            headers: 'object?',
          });
          const serverCfg = mcpManager.saveServer(body);
          return sendJson(res, 200, { server: serverCfg, servers: mcpManager.listServers() });
        }
        if (pathname.match(/^\/api\/mcp\/[^/]+$/) && req.method === 'DELETE') {
          mcpManager.deleteServer(pathname.split('/')[3]);
          return sendJson(res, 200, { servers: mcpManager.listServers() });
        }
        // What a local server may reach. Letting it out of its box needs `outside: true`, said after a clear warning.
        if (pathname.match(/^\/api\/mcp\/[^/]+\/box$/) && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { hosts: 'array?', folders: 'array?', outside: 'boolean?' });
          mcpManager.setBox(pathname.split('/')[3], body);
          return sendJson(res, 200, { servers: mcpManager.listServers() });
        }
        if (pathname.match(/^\/api\/mcp\/[^/]+\/start$/) && req.method === 'POST') {
          if (!mcpManager.listServers().some((m) => m.id === pathname.split('/')[3])) throw httpError(404, 'Serveur MCP introuvable.');
          await mcpManager.startServer(pathname.split('/')[3]);
          return sendJson(res, 200, { servers: mcpManager.listServers() });
        }
        if (pathname.match(/^\/api\/mcp\/[^/]+\/stop$/) && req.method === 'POST') {
          mcpManager.stopServer(pathname.split('/')[3]);
          return sendJson(res, 200, { servers: mcpManager.listServers() });
        }
        if (pathname === '/api/mcp/import' && req.method === 'POST') {
          const body = await readJsonBody(req);
          mcpManager.importConfigJson(body);
          return sendJson(res, 200, { servers: mcpManager.listServers() });
        }
        if (pathname === '/api/mcp/export' && req.method === 'GET') {
          return sendJson(res, 200, mcpManager.exportConfigFile());
        }

        // Connectors
        if (pathname.match(/^\/api\/connectors\/[^/]+$/) && req.method === 'POST') {
          const body = await readJsonBody(req);
          connectors.updateConnector(pathname.split('/')[3], body);
          connectorsChanged();
          return sendJson(res, 200, { connectors: connectors.listConnectors() });
        }
        // OpenLab's browser, shown on this computer: to watch it, or to take over.
        if (pathname === '/api/browser/show' && req.method === 'POST') {
          const body = await readJsonBody(req).catch(() => ({}));
          return sendJson(res, 200, { shown: browser ? Boolean(await browser.ask('show', { tab: Number(body?.tab) || 0 })) : false });
        }
        // Its journal: every page and action of the agents, with the pictures of the acts the user agreed to.
        if (pathname === '/api/browser/log' && req.method === 'GET') {
          const entries = browserTools.list({ runId: urlObj.searchParams.get('run') || '' });
          if (urlObj.searchParams.get('format') === 'json') {
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Disposition': 'attachment; filename="openlab-journal-navigateur.json"',
              'X-Content-Type-Options': 'nosniff',
            });
            return res.end(
              JSON.stringify({ exportedAt: new Date().toISOString(), entries: entries.map(({ shot, ...e }) => ({ ...e, picture: Boolean(shot) })) }, null, 2)
            );
          }
          return sendJson(res, 200, { entries, available: browserTools.available(), settings: browserTools.settings() });
        }
        if (pathname === '/api/browser/log' && req.method === 'DELETE') {
          browserTools.erase();
          return sendJson(res, 200, { entries: [] });
        }
        const shotMatch = pathname.match(/^\/api\/browser\/log\/(\d+)\/shot$/);
        if (shotMatch && req.method === 'GET') {
          const file = browserTools.shotPath(shotMatch[1]);
          if (!file) return sendJson(res, 404, { error: tr('Capture introuvable.', 'Picture not found.') });
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
          return res.end(fs.readFileSync(file));
        }
        // Logins the user saved for the browser: the site and the user name are shown, the password never.
        if (pathname === '/api/browser/logins' && req.method === 'GET') return sendJson(res, 200, { logins: browserLogins.list() });
        if (pathname === '/api/browser/logins' && req.method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, { logins: browserLogins.save({ site: body.site, username: body.username, password: body.password }) });
        }
        if (pathname === '/api/browser/logins' && req.method === 'DELETE') {
          return sendJson(res, 200, { logins: browserLogins.remove(urlObj.searchParams.get('site') || '') });
        }
        // Everything the browser's profile kept (cookies, sessions, history, cache) is erased in one gesture.
        if (pathname === '/api/browser/clear' && req.method === 'POST') {
          if (!browser) return sendJson(res, 409, { error: tr('Pas de navigateur ici.', 'No browser here.') });
          await browser.ask('clear', {});
          return sendJson(res, 200, { cleared: true });
        }
        if (pathname.match(/^\/api\/connectors\/[^/]+\/test$/) && req.method === 'POST') {
          const result = await connectors.testConnector(pathname.split('/')[3]);
          return sendJson(res, 200, { ...result, connectors: connectors.listConnectors() });
        }

        // Skills that come from elsewhere: shown first, installed only as they were shown.
        if (pathname === '/api/skills/preview' && req.method === 'POST') {
          const { source } = await readJsonBody(req, 30 * 1024 * 1024);
          return sendJson(res, 200, await skills.packages.preview(source));
        }
        if (pathname === '/api/skills/install' && req.method === 'POST') {
          const { id } = skills.packages.install((await readJsonBody(req)).token);
          skillText.installed(id);
          skillsChanged();
          return sendJson(res, 200, { id, skills: skills.listSkills() });
        }
        {
          const m = /^\/api\/skills\/(ext-[a-z0-9-]+)\/(check|settings|agents|content)$/.exec(pathname);
          if (m && m[2] === 'content' && req.method === 'GET') return sendJson(res, 200, skills.packages.content(m[1]));
          if (m && req.method === 'POST') {
            const [, id, action] = m;
            const body = await readJsonBody(req);
            if (action === 'check') return sendJson(res, 200, await skills.packages.check(id));
            if (action === 'settings') {
              requireFields(body, { env: 'object?', enabled: 'boolean?', everywhere: 'boolean?' });
              skills.packages.update(id, body);
            } else if (action === 'agents') {
              requireFields(body, { agents: 'array?' });
              const { name } = skills.packages.need(id);
              const wanted = (body.agents || []).map(String);
              for (const a of agents.list()) {
                const has = a.skill_ids.includes(id);
                if (has === wanted.includes(a.id)) continue;
                agents.save({ id: a.id, skill_ids: has ? a.skill_ids.filter((x) => x !== id) : [...a.skill_ids, id] });
                skills.log({ skillId: id, name, event: has ? 'taken' : 'given', agentId: a.id });
              }
            } else return sendJson(res, 404, { error: 'Route API introuvable' });
            skillsChanged();
            return sendJson(res, 200, { skills: skills.listSkills() });
          }
        }

        // The SKILL.md of any skill: read, compared, changed where it may be, copied where it may not.
        {
          const m = /^\/api\/skills\/([\w-]+)\/markdown$/.exec(pathname);
          if (m && req.method === 'GET') return sendJson(res, 200, urlObj.searchParams.get('n') ? skillText.version(m[1], urlObj.searchParams.get('n')) : skillText.open(m[1]));
          if (m && req.method === 'POST') {
            const out = await skillText.save(m[1], (await readJsonBody(req)).text);
            if (out.id) skillsChanged();
            return sendJson(res, 200, { ...out, ...(out.id ? { skills: skills.listSkills() } : {}) });
          }
          const f = /^\/api\/skills\/([\w-]+)\/folder$/.exec(pathname);
          if (f && req.method === 'POST') {
            onOpenFolder?.(skills.packages.folderOf(f[1]));
            return sendJson(res, 200, { ok: Boolean(onOpenFolder) });
          }
        }

        // Skills
        if (pathname === '/api/skills' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { name: 'string', instructions: 'string?', description: 'string?', triggers: 'array?' });
          skills.saveSkill(body);
          return sendJson(res, 200, { skills: skills.listSkills() });
        }
        if (pathname.match(/^\/api\/skills\/[^/]+$/) && req.method === 'DELETE') {
          const out = skills.deleteSkill(pathname.split('/')[3]);
          skillText.forget(pathname.split('/')[3]);
          if (out) broadcast({ type: 'agents_updated' });
          skillsChanged();
          return sendJson(res, 200, { skills: skills.listSkills(), kept: out?.kept || '' });
        }

        // Scheduled Tasks
        if (pathname === '/api/tasks' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, {
            name: 'string',
            prompt: 'string',
            cron_expr: 'string?',
            model: 'string?',
            project_id: 'string?',
            timezone: 'string?',
            catch_up: 'boolean?',
            notify_policy: 'string?',
            skill_ids: 'array?',
            timeout_ms: 'number?',
            max_attempts: 'number?',
            max_cost_usd: 'number?',
            execution_mode: 'string?',
          });
          cronScheduler.saveTask(body);
          return sendJson(res, 200, { tasks: cronScheduler.listTasks() });
        }
        if (pathname.match(/^\/api\/tasks\/[^/]+$/) && req.method === 'DELETE') {
          cronScheduler.deleteTask(pathname.split('/')[3]);
          return sendJson(res, 200, { tasks: cronScheduler.listTasks() });
        }
        if (pathname === '/api/tasks/preview' && req.method === 'POST') {
          const body = await readJsonBody(req);
          requireFields(body, { schedule: 'string', timezone: 'string?' });
          const natural = parseNaturalSchedule(body.schedule);
          const cron = natural ? natural.cron : body.schedule.trim();
          const tz = body.timezone || systemTimezone();
          const preview = previewSchedule(cron, tz, 5);
          return sendJson(res, 200, { cron, label: natural?.label || '', timezone: tz, ...preview });
        }
        if (pathname === '/api/tasks/upcoming' && req.method === 'GET') {
          return sendJson(res, 200, { days: upcoming(cronScheduler.listTasks()) });
        }
        if (pathname.match(/^\/api\/tasks\/[^/]+\/runs$/) && req.method === 'GET') {
          return sendJson(res, 200, { runs: cronScheduler.listRuns(pathname.split('/')[3]) });
        }
        if (pathname.match(/^\/api\/tasks\/[^/]+\/run$/) && req.method === 'POST') {
          const result = cronScheduler.runTaskNow(pathname.split('/')[3]);
          return sendJson(res, 200, { ...result, tasks: cronScheduler.listTasks() });
        }

        if (pathname.startsWith('/api/proactive/')) {
          const out = await proactive.routes({ method: req.method, path: pathname.slice('/api/proactive'.length), caller, body: (limit) => readJsonBody(req, limit), query: urlObj.searchParams });
          if (out) return sendJson(res, 200, out);
        }

        // Usage
        if (pathname === '/api/usage' && req.method === 'GET') {
          const period = urlObj.searchParams.get('period') || '30d';
          if (!['day', '7d', '30d', 'month', 'all'].includes(period)) throw httpError(400, 'Période invalide.');
          return sendJson(res, 200, db.getUsageStats({ period }));
        }

        // Tailscale status, for the remote control panel (app-only route).
        if (pathname === '/api/remote/tailscale' && req.method === 'GET') {
          return sendJson(res, 200, { ...(await tailscale.status()), serving: tailscaleServe.url });
        }

        // Tunnel (cloudflared): traffic arrives on 127.0.0.1 but still needs a device token.
        if (pathname === '/api/remote/tunnel' && req.method === 'POST') {
          const body = await readJsonBody(req);
          if (body.action === 'stop') {
            stopTunnel();
            broadcast({ type: 'remote_updated', remoteInfo: remoteInfo() });
            return sendJson(res, 200, { tunnelUrl: '' });
          }
          if (!remoteEnabled()) return sendJson(res, 400, { error: tr('Activez d’abord le contrôle à distance.', 'Turn on remote control first.') });
          if (body.provider === 'cloudflare') {
            stopTunnel();
            tunnelProc = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${boundPort}`], { windowsHide: true });
            tunnelProc.on('error', () => {
              tunnelProc = null;
            });
            const urlPromise = new Promise((resolve) => {
              const timer = setTimeout(() => resolve(''), 6000);
              tunnelProc.stderr.on('data', (d) => {
                const m = d.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
                if (m) {
                  clearTimeout(timer);
                  activeTunnelUrl = m[0];
                  resolve(m[0]);
                }
              });
            });
            const url = await urlPromise;
            if (!url) stopTunnel();
            broadcast({ type: 'remote_updated', remoteInfo: remoteInfo() });
            return sendJson(res, 200, {
              tunnelUrl: url,
              note: url
                ? tr(
                    'Tunnel actif : toute personne disposant d’un appareil appairé peut accéder à OpenLab via cette URL.',
                    'Tunnel on: anyone with a paired device can reach OpenLab through this URL.'
                  )
                : tr(
                    'cloudflared est introuvable ou n’a pas répondu. Installez-le (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) puis réessayez.',
                    'cloudflared was not found or did not answer. Install it (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) and try again.'
                  ),
            });
          }
          return sendJson(res, 200, { tunnelUrl: activeTunnelUrl });
        }

        if (pathname.startsWith('/api/code/') && req.method === 'POST' && !capability(db, 'codeExecutionEnabled'))
          throw httpError(403, tr('Le mode Code est désactivé dans Paramètres › Capacités.', 'Code mode is turned off in Settings › Capabilities.'));

        // Code mode terminal (user commands only; app-only route).
        if (hosted && pathname.startsWith('/api/code/terminal')) throw httpError(403, tr('Le terminal est désactivé sur un serveur.', 'The terminal is turned off on a server.'));
        if (pathname === '/api/code/terminal/run' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const workspace = terminalFolder(body.conversationId);
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
          const emit = (ev) => {
            if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`);
          };
          try {
            const run = terminal.run(workspace, body.command, emit);
            req.on('close', () => {
              if (run.id && !res.writableEnded) terminal.kill(run.id);
            });
            await run.done;
          } catch (err) {
            emit({ type: 'err', data: `${err.message}\n` });
            emit({ type: 'exit', code: 1 });
          }
          res.end();
          return;
        }
        if (pathname === '/api/code/terminal/kill' && req.method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, { ok: terminal.kill(String(body.id || '')) });
        }
        if (pathname === '/api/code/terminal' && req.method === 'GET') {
          const workspace = terminalFolder(urlObj.searchParams.get('conversation'));
          return sendJson(res, 200, { cwd: workspace ? terminal.folder(workspace) : '' });
        }

        if (/^\/api\/code\/(folder|session|made|github)(\/|$)/.test(pathname)) {
          const out = await codeRoutes({ method: req.method, path: pathname.split('/').slice(3).map(decodeURIComponent), query: urlObj.searchParams, body: () => readJsonBody(req).then((b) => b || {}), app: caller.kind === 'app' });
          return out ? sendJson(res, 200, out) : sendJson(res, 404, { error: tr('Route introuvable.', 'Route not found.') });
        }

        return sendJson(res, 404, { error: 'Route API introuvable' });
      }

      // Plugin frames: sandboxed, opaque origin; CSP lists only the hosts the plugin declared.
      {
        const fm = pathname.match(/^\/plugin-frame\/([a-z0-9-]+)$/);
        const ff = pathname.match(/^\/plugin-files\/([a-z0-9-]+)\/(.+)$/);
        if (fm || ff) {
          const host = String(req.headers.host || '').toLowerCase();
          if (!allowedHosts().has(host)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            return res.end('Hôte non autorisé.');
          }
          if (fm) {
            const plugin = plugins.enabled().find((x) => x.id === fm[1]);
            if (!plugin) {
              res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
              return res.end('Plugin introuvable ou désactivé.');
            }
            const origin = `http://${host}`;
            // Local-only mode: the plugin keeps working, without its network access.
            const manifest = isLocalOnly(db) ? { ...plugin.manifest, permissions: { ...plugin.manifest.permissions, network: [] } } : plugin.manifest;
            const nonce = crypto.randomBytes(16).toString('base64');
            const view = urlObj.searchParams.get('view') === 'panel' ? 'panel' : 'headless';
            res.writeHead(200, {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Security-Policy': pluginFrameCsp(origin, manifest, nonce),
              'X-Content-Type-Options': 'nosniff',
              'Referrer-Policy': 'no-referrer',
              'Cache-Control': 'no-store',
            });
            return res.end(pluginFrameHtml(origin, plugin.manifest, nonce, view));
          }
          const buf = plugins.readFile(ff[1], decodeURIComponent(ff[2]));
          if (!buf) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            return res.end('Not found');
          }
          const ext = path.extname(ff[2]);
          res.writeHead(200, {
            'Content-Type': ext === '.js' ? 'text/javascript; charset=utf-8' : MIME_TYPES[ext] || 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
          });
          return res.end(buf);
        }
      }

      // Artifact rendering frame (sandboxed iframe, own CSP, no network).
      if (pathname === '/artifact-frame') {
        const host = String(req.headers.host || '').toLowerCase();
        if (!allowedHosts().has(host)) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Hôte non autorisé.');
        }
        let proto = 'http';
        try {
          if (activeTunnelUrl && new URL(activeTunnelUrl).host === host) proto = 'https';
          if (tailscaleServe.host && host === tailscaleServe.host) proto = 'https';
        } catch {
          // ignore
        }
        const origin = `${proto}://${host}`;
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': artifactFrameCsp(origin),
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Cache-Control': 'no-store',
        });
        return res.end(artifactFrameHtml(origin));
      }

      // Vendored libraries for artifacts (public, read-only). Sandboxed artifact
      // iframes have an opaque origin, hence the permissive CORS on this path only.
      if (pathname.startsWith('/vendor/')) {
        const vendorPath = resolveStaticPath(VENDOR_DIR, pathname.slice('/vendor'.length));
        if (!vendorPath || !fs.existsSync(vendorPath) || !fs.statSync(vendorPath).isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Not found');
        }
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[path.extname(vendorPath)] || 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        });
        return fs.createReadStream(vendorPath).pipe(res);
      }

      // Static frontend (desktop window in production, remote web UI)
      let filePath = pathname === '/' ? path.join(DIST_DIR, 'index.html') : resolveStaticPath(DIST_DIR, pathname);
      if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Referrer-Policy': 'no-referrer',
          ...(ext === '.html' ? { 'Content-Security-Policy': RENDERER_CSP, 'Cache-Control': 'no-store' } : {}),
        });
        fs.createReadStream(filePath).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h3>Build frontend manquant. Exécutez <code>npm run build</code> ou utilisez Vite sur :5173.</h3>');
      }
    } catch (err) {
      // Something else than a text where one is expected: the request is wrong, and nothing was written.
      const wrong = err.code === 'ERR_INVALID_ARG_TYPE' || err instanceof URIError || /cannot be bound to SQLite|Unknown named parameter|(?:NOT NULL|UNIQUE) constraint/.test(err.message || '');
      // Said by Node of any address that does not answer: of no help to a person.
      const alone = err.message === 'fetch failed' && !err.status;
      if (alone) err.message = tr('Pas de réponse : vérifiez votre connexion à Internet.', 'No answer: check your Internet connection.');
      const status = Number.isInteger(err.status) ? err.status : wrong ? 400 : alone ? 502 : 500;
      if (wrong) err.message = tr('Demande invalide.', 'Invalid request.');
      // One log line per error: request-controlled text cannot forge extra log lines.
      if (status >= 500) console.error('[Server Error]', String(err?.stack || err).replace(/[\r\n\u2028\u2029]+/g, ' ⏎ '));
      if (!res.headersSent) {
        if (status === 413) res.setHeader('Connection', 'close');
        const message = err.message || 'Erreur interne serveur';
        sendJson(res, status, { error: req.olCaller?.kind === 'app' ? message : scrubPaths(message, [dataDir]), ...(req.olCaller?.kind === 'app' ? err.data : {}) });
      } else {
        res.end();
      }
    }
  };

  // WebSocket: same credentials as the HTTP API, carried in a subprotocol (never in the URL).
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 1_000_000,
    handleProtocols: (protocols) => (protocols.has(WS_PROTOCOL) ? WS_PROTOCOL : false),
  });
  const onUpgrade = (req, socket, head) => {
    const urlObj = new URL(req.url, 'http://openlab.local');
    if (urlObj.pathname !== '/ws') return socket.destroy();
    if (checkOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return socket.destroy();
    }
    const ip = req.socket.remoteAddress || '';
    const caller = authenticate(req, urlObj, { appSecret, db, remoteEnabled: remoteEnabled() });
    if (!caller) {
      const limited = authFailures.fail(ip);
      socket.write(`HTTP/1.1 ${limited ? '429 Too Many Requests' : '401 Unauthorized'}\r\nConnection: close\r\n\r\n`);
      return socket.destroy();
    }
    const session = readSessionToken(req);
    if (account.isEnabled() && !account.isSessionValid(session)) {
      socket.write('HTTP/1.1 423 Locked\r\nConnection: close\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wsClients.set(ws, { kind: caller.kind, deviceId: caller.device?.id, ip, session: account.isEnabled() ? session : null });
      if (caller.kind === 'device') db.touchDevice(caller.device.id, ip);
      ws.on('close', () => wsClients.delete(ws));
      ws.on('error', () => wsClients.delete(ws));
    });
  };

  const makeServer = () => {
    const srv = http.createServer(handler);
    srv.on('upgrade', onUpgrade);
    return srv;
  };

  const listen = (srv, p, host) =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        srv.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        srv.off('error', onError);
        resolve(srv.address().port);
      };
      srv.once('error', onError);
      srv.once('listening', onListening);
      srv.listen(p, host);
    });

  const closeServer = (srv) =>
    new Promise((resolve) => {
      srv.close(() => resolve());
      srv.closeAllConnections?.();
    });

  // Remote control off → only 127.0.0.1. On → also each LAN IPv4 address, same port.
  async function applyRemoteListeners() {
    while (remoteServers.length) {
      const r = remoteServers.pop();
      await closeServer(r.server);
    }
    if (!remoteEnabled()) {
      closeDeviceSockets();
      stopTunnel();
      return;
    }
    if (!lanEnabled()) return;
    for (const addr of getLocalIPs()) {
      if (addr === '127.0.0.1') continue;
      const srv = makeServer();
      try {
        await listen(srv, boundPort, addr);
        remoteServers.push({ server: srv, address: `${addr}:${boundPort}` });
      } catch (err) {
        console.warn(`[OpenLab Backend] Impossible d'écouter sur ${addr}:${boundPort} : ${err.message}`);
      }
    }
  }

  // Serves this backend on the user's tailnet (HTTPS) when asked, stops it otherwise.
  // Only ever touches what OpenLab itself set up (see Tailscale.serve/stop).
  async function applyTailscale() {
    const r = db.getSetting('remote', {}) || {};
    const want = Boolean(r.enabled && r.tailscale);
    if (!want) {
      const target = tailscaleServe.target || r.tailscaleTarget;
      tailscaleServe = { url: '', host: '', target: '', error: '', enableUrl: '' };
      if (target) {
        await tailscale.stop(target).catch(() => {});
        const { tailscaleTarget, ...rest } = db.getSetting('remote', {}) || {};
        if (tailscaleTarget) db.setSetting('remote', rest);
      }
      return;
    }
    const res = await tailscale.serve(boundPort, [r.tailscaleTarget].filter(Boolean)).catch((err) => ({ ok: false, error: err.message }));
    if (res.ok) {
      tailscaleServe = { url: res.url, host: res.host, target: res.target, error: '', enableUrl: '' };
      db.setSetting('remote', { ...(db.getSetting('remote', {}) || {}), tailscaleTarget: res.target });
    } else {
      tailscaleServe = { url: '', host: '', target: '', error: res.error || 'Erreur Tailscale', enableUrl: res.enableUrl || '' };
    }
  }

  let server;
  try {
    if (port) await listen((server = makeServer()), port, hosted?.listenHost || '127.0.0.1');
    else server = await listenOnFreePort(makeServer);
  } catch (err) {
    if (err.code !== 'EADDRINUSE' || !allowPortFallback) throw err;
    server = await listenOnFreePort(makeServer);
  }
  boundPort = server.address().port;
  console.log(`[OpenLab Backend] Listening on http://${server.address().address}:${boundPort}`);
  await applyRemoteListeners();
  // Not awaited: a slow Tailscale CLI must not delay the window.
  applyTailscale()
    .then(() => broadcast({ type: 'remote_updated', remoteInfo: remoteInfo() }))
    .catch(() => {});

  const stopWatch = safeMode ? () => {} : watchCustomization(db.dataDir, () => broadcast({ type: 'customization_updated' }));

  const close = async () => {
    closed = true;
    imports.close();
    subscriptions.close();
    await sandbox.close();
    // First: runs in progress are put back in the queue while everything they use still works.
    await proactive.stop();
    stopWatch();
    terminal.killAll();
    code.stop();
    previews.close();
    await localEngine.close();
    clearInterval(backupTimer);
    clearInterval(sessionSweep);
    stopTunnel();
    // Leave no Tailscale address pointing at a closed port.
    if (tailscaleServe.target) await tailscale.stop(tailscaleServe.target).catch(() => {});
    mcpManager.stopAll();
    for (const r of remoteServers) await closeServer(r.server);
    await closeServer(server);
  };

  return { server, db, github, subscriptions, aiRouter, mcpManager, cronScheduler, proactive, sandbox, ready, port: boundPort, appSecret, account, systemLocked, close };
}
