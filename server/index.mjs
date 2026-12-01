import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';

import { LocalDB } from './db.mjs';
import { discoverModels } from './ai/catalog.mjs';
import { AIRouter } from './ai/router.mjs';
import { MCPManager } from './mcp/manager.mjs';
import { ConnectorRegistry } from './connectors/registry.mjs';
import { SkillsManager } from './skills/manager.mjs';
import { LocalRAGStore } from './rag/vectorStore.mjs';
import { CronScheduler } from './scheduler/cron.mjs';
import { buildFileTree, getCodeModeTools, executeCodeModeTool } from './code/workspace.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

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

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 25_000_000) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Remote-Token',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

function extractArtifactsFromMarkdown(text) {
  const artifacts = [];
  const regex = /```(html|tsx|jsx|svg|mermaid|react)\b([^\n]*)\n([\s\S]*?)```/gi;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const lang = match[1].toLowerCase();
    const meta = (match[2] || '').trim();
    const code = match[3].trim();
    if (code.length < 40 && lang !== 'mermaid' && lang !== 'svg') continue;
    const type = lang === 'mermaid' ? 'mermaid' : lang === 'svg' ? 'svg' : lang === 'tsx' || lang === 'jsx' || lang === 'react' ? 'react' : 'html';
    const titleMatch = meta.match(/title=["']([^"']+)["']/);
    artifacts.push({
      title: titleMatch ? titleMatch[1] : `Artéfact ${type.toUpperCase()}`,
      type,
      language: lang === 'react' ? 'tsx' : lang,
      content: code,
    });
  }
  return artifacts;
}

export function startServer({ port = Number(process.env.CLAUDE_PORT || 3847), dataDir } = {}) {
  const db = new LocalDB(dataDir);
  const wsClients = new Map(); // ws -> { sessionId, deviceName, ip }
  const pendingDiffs = new Map();
  let tunnelProc = null;
  let activeTunnelUrl = '';

  const broadcast = (payload) => {
    const msg = JSON.stringify(payload);
    for (const [ws] of wsClients) {
      if (ws.readyState === 1) ws.send(msg);
    }
  };

  const mcpManager = new MCPManager(db, () => broadcast({ type: 'mcp_updated', servers: mcpManager.listServers() }));
  const connectors = new ConnectorRegistry(db);
  const skills = new SkillsManager(db);
  const rag = new LocalRAGStore(db);

  // Unified Tool Orchestrator (MCP + Connectors + Skills + Code Mode)
  const executeUnifiedTool = async (name, args) => {
    if (name.startsWith('mcp__')) return mcpManager.callTool(name, args);
    if (name.startsWith('connector_')) return connectors.executeTool(name, args);
    if (name.startsWith('skill_exec_')) return skills.executeSkillTool(name, args);
    if (name.startsWith('code_')) {
      const codeCfg = db.getSetting('codeWorkspace', {});
      return executeCodeModeTool(name, args, codeCfg.activeFolder, pendingDiffs, broadcast);
    }
    throw new Error(`Outil inconnu: ${name}`);
  };

  const aiRouter = new AIRouter(db, executeUnifiedTool);

  const cronScheduler = new CronScheduler(db, async (task) => {
    const conv = db.createConversation({
      title: `[Tâche] ${task.name}`,
      project_id: task.project_id,
      model: task.model || db.getSetting('assistant', {}).defaultModel,
      icon_type: 'task',
    });
    db.addMessage({ conversation_id: conv.id, role: 'user', content: task.prompt });
    const res = await aiRouter.streamChat({
      conversationId: conv.id,
      messages: [{ role: 'user', content: task.prompt }],
      systemPrompt: db.getSetting('assistant', {}).globalInstructions || '',
      fullModelId: conv.model,
      onEvent: () => {},
    });
    db.addMessage({
      conversation_id: conv.id,
      role: 'assistant',
      content: res.text,
      model: res.model,
      provider: res.provider,
      tokens_in: res.tokensIn,
      tokens_out: res.tokensOut,
      cost_usd: res.costUsd,
    });
    broadcast({ type: 'task_executed', taskId: task.id, conversationId: conv.id });
    return res.text;
  });

  mcpManager.init();
  cronScheduler.start();

  const isAuthorized = (req, urlObj) => {
    const remote = db.getSetting('remote', {});
    const ip = req.socket.remoteAddress || '';
    const isLocal = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    if (isLocal) return true;
    if (!remote.enabled) return false;
    const token = req.headers['x-remote-token'] || urlObj.searchParams.get('token');
    return token && token === remote.token;
  };

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      return sendJson(res, 200, { ok: true });
    }

    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    try {
      // API Routes
      if (pathname.startsWith('/api/')) {
        if (!isAuthorized(req, urlObj)) {
          return sendJson(res, 401, { error: 'Accès distant non autorisé. Vérifiez votre jeton Remote Control.' });
        }

        if (pathname === '/api/bootstrap' && req.method === 'GET') {
          const remoteCfg = db.getSetting('remote', {});
          return sendJson(res, 200, {
            settings: db.getAllSettings(),
            providers: db.listProviders(),
            conversations: db.listConversations(100),
            projects: db.listProjects(),
            artifacts: db.listArtifacts(),
            mcpServers: mcpManager.listServers(),
            connectors: connectors.listConnectors(),
            skills: skills.listSkills(),
            tasks: cronScheduler.listTasks(),
            sessions: db.listSessions(),
            usage: db.getUsageStats(),
            remoteInfo: {
              ips: getLocalIPs(),
              port,
              token: remoteCfg.token,
              tunnelUrl: activeTunnelUrl,
            },
          });
        }

        if (pathname === '/api/models' && req.method === 'GET') {
          const models = await discoverModels(db.listProviders());
          return sendJson(res, 200, { models });
        }

        if (pathname.startsWith('/api/settings/') && req.method === 'POST') {
          const key = pathname.replace('/api/settings/', '');
          const body = await readJsonBody(req);
          db.setSetting(key, body.value);
          broadcast({ type: 'settings_updated', key, value: body.value });
          return sendJson(res, 200, { ok: true });
        }

        if (pathname === '/api/providers' && req.method === 'POST') {
          const body = await readJsonBody(req);
          db.upsertProvider(body);
          return sendJson(res, 200, { providers: db.listProviders() });
        }

        if (pathname === '/api/conversations' && req.method === 'GET') {
          return sendJson(res, 200, { conversations: db.listConversations(150) });
        }

        if (pathname === '/api/conversations' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const conv = db.createConversation(body);
          broadcast({ type: 'conversations_updated' });
          return sendJson(res, 200, { conversation: conv });
        }

        if (pathname.match(/^\/api\/conversations\/[^/]+$/) && req.method === 'GET') {
          const id = pathname.split('/')[3];
          const conv = db.getConversation(id);
          if (!conv) return sendJson(res, 404, { error: 'Conversation introuvable' });
          return sendJson(res, 200, { conversation: conv });
        }

        if (pathname.match(/^\/api\/conversations\/[^/]+$/) && req.method === 'POST') {
          const id = pathname.split('/')[3];
          const body = await readJsonBody(req);
          const conv = db.updateConversation(id, body);
          broadcast({ type: 'conversations_updated' });
          return sendJson(res, 200, { conversation: conv });
        }

        if (pathname.match(/^\/api\/conversations\/[^/]+$/) && req.method === 'DELETE') {
          const id = pathname.split('/')[3];
          db.deleteConversation(id);
          broadcast({ type: 'conversations_updated' });
          return sendJson(res, 200, { ok: true });
        }

        if (pathname === '/api/search' && req.method === 'GET') {
          const q = urlObj.searchParams.get('q') || '';
          return sendJson(res, 200, { results: db.searchMessages(q) });
        }

        if (pathname === '/api/chat/send' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const { conversationId, content, model, reasoningEffort, executionMode, projectId, mode, explicitSkillIds = [], attachments = [] } = body;

          let conv = conversationId ? db.getConversation(conversationId) : null;
          if (!conv) {
            conv = db.createConversation({
              title: content.slice(0, 48) || 'Nouvelle discussion',
              project_id: projectId || null,
              mode: mode || 'chat',
              model: model || db.getSetting('assistant', {}).defaultModel,
              reasoning_effort: reasoningEffort || 'Moyen',
              execution_mode: executionMode || 'Auto',
              icon_type: projectId ? 'project' : 'chat',
            });
          } else if (conv.messages.length === 0) {
            db.updateConversation(conv.id, { title: content.slice(0, 48) });
          }

          const userMsg = db.addMessage({
            conversation_id: conv.id,
            role: 'user',
            content,
            attachments,
          });
          broadcast({ type: 'message_added', conversationId: conv.id, message: userMsg });

          // Build system prompt: Global + Project Preset + Local RAG + Matched Skills
          const assistantCfg = db.getSetting('assistant', {});
          const parts = [assistantCfg.globalInstructions || ''];

          if (conv.project_id) {
            const proj = db.listProjects().find((p) => p.id === conv.project_id);
            if (proj) {
              if (proj.system_prompt) parts.push(`\n[Projet "${proj.name}" - Instructions]\n${proj.system_prompt}`);
              const ragHits = rag.queryProject(proj.id, content, 4);
              if (ragHits.length > 0) {
                parts.push(
                  `\n[Base de connaissances locale du projet - Extraits pertinents]\n` +
                    ragHits.map((h) => `--- ${h.filename} (score ${h.score.toFixed(2)}) ---\n${h.content}`).join('\n\n')
                );
              }
            }
          }

          const matchedSkills = skills.matchSkillsForPrompt(content, explicitSkillIds);
          for (const sk of matchedSkills) {
            parts.push(`\n[Skill Activé: ${sk.name}]\n${sk.instructions}`);
          }

          if (mode === 'code') {
            const codeCfg = db.getSetting('codeWorkspace', {});
            parts.push(`\n[Mode Code Actif] Dossier de travail: ${codeCfg.activeFolder || 'Non défini'}. Utilise code_read_file et code_propose_edit pour inspecter et modifier les fichiers.`);
          }

          // Gather unified tools
          const tools = [
            ...mcpManager.getAllActiveTools(),
            ...connectors.getActiveTools(),
            ...skills.getActiveTools(),
            ...(mode === 'code' ? getCodeModeTools() : []),
          ];

          // Prepare attachment text context
          let userPromptWithAttachments = content;
          if (attachments.length > 0) {
            const textAtts = attachments.filter((a) => a.textContent).map((a) => `\n[Fichier joint: ${a.name}]\n${a.textContent}`);
            if (textAtts.length) userPromptWithAttachments += '\n' + textAtts.join('\n');
          }

          const history = [...conv.messages.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: userPromptWithAttachments }];

          // Stream via SSE
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
            'Access-Control-Allow-Origin': '*',
          });

          const sendSSE = (ev) => {
            res.write(`data: ${JSON.stringify(ev)}\n\n`);
            broadcast({ type: 'chat_stream', conversationId: conv.id, event: ev });
          };

          sendSSE({ type: 'init', conversationId: conv.id, matchedSkills: matchedSkills.map((s) => s.name) });

          const controller = new AbortController();
          req.on('close', () => controller.abort());

          try {
            const result = await aiRouter.streamChat({
              conversationId: conv.id,
              messages: history,
              systemPrompt: parts.filter(Boolean).join('\n'),
              fullModelId: model || conv.model || assistantCfg.defaultModel,
              temperature: assistantCfg.temperature ?? 0.7,
              maxTokens: assistantCfg.maxTokens ?? 4096,
              reasoningEffort: reasoningEffort || conv.reasoning_effort || 'Moyen',
              tools,
              onEvent: sendSSE,
              abortSignal: controller.signal,
            });

            const assistantMsg = db.addMessage({
              conversation_id: conv.id,
              role: 'assistant',
              content: result.text,
              model: result.model,
              provider: result.provider,
              tokens_in: result.tokensIn,
              tokens_out: result.tokensOut,
              cost_usd: result.costUsd,
              tool_calls: result.toolCalls,
            });

            // Auto-extract & index Artifacts
            const extracted = extractArtifactsFromMarkdown(result.text);
            const savedArtifacts = [];
            for (const art of extracted) {
              const saved = db.upsertArtifact({
                conversation_id: conv.id,
                message_id: assistantMsg.id,
                ...art,
              });
              savedArtifacts.push(saved);
            }

            sendSSE({ type: 'done', message: assistantMsg, artifacts: savedArtifacts });
            broadcast({ type: 'conversations_updated' });
          } catch (err) {
            sendSSE({ type: 'error', error: err.message || String(err) });
          }
          res.end();
          return;
        }

        // Artifacts
        if (pathname === '/api/artifacts' && req.method === 'GET') {
          return sendJson(res, 200, { artifacts: db.listArtifacts() });
        }
        if (pathname === '/api/artifacts' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const art = db.upsertArtifact(body);
          return sendJson(res, 200, { artifact: art });
        }

        // Projects & Local RAG
        if (pathname === '/api/projects' && req.method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, { project: db.saveProject(body), projects: db.listProjects() });
        }
        if (pathname.match(/^\/api\/projects\/[^/]+$/) && req.method === 'DELETE') {
          db.deleteProject(pathname.split('/')[3]);
          return sendJson(res, 200, { projects: db.listProjects() });
        }
        if (pathname.match(/^\/api\/projects\/[^/]+\/documents$/) && req.method === 'POST') {
          const projectId = pathname.split('/')[3];
          const body = await readJsonBody(req);
          const doc = rag.ingestDocument({ projectId, ...body });
          return sendJson(res, 200, { document: doc, projects: db.listProjects() });
        }
        if (pathname.match(/^\/api\/documents\/[^/]+$/) && req.method === 'DELETE') {
          rag.deleteDocument(pathname.split('/')[3]);
          return sendJson(res, 200, { projects: db.listProjects() });
        }

        // MCP
        if (pathname === '/api/mcp' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const serverCfg = mcpManager.saveServer(body);
          return sendJson(res, 200, { server: serverCfg, servers: mcpManager.listServers() });
        }
        if (pathname.match(/^\/api\/mcp\/[^/]+$/) && req.method === 'DELETE') {
          mcpManager.deleteServer(pathname.split('/')[3]);
          return sendJson(res, 200, { servers: mcpManager.listServers() });
        }
        if (pathname.match(/^\/api\/mcp\/[^/]+\/start$/) && req.method === 'POST') {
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
          return sendJson(res, 200, { connectors: connectors.listConnectors() });
        }
        if (pathname.match(/^\/api\/connectors\/[^/]+\/test$/) && req.method === 'POST') {
          const result = await connectors.testConnector(pathname.split('/')[3]);
          return sendJson(res, 200, { ...result, connectors: connectors.listConnectors() });
        }

        // Skills
        if (pathname === '/api/skills' && req.method === 'POST') {
          const body = await readJsonBody(req);
          skills.saveSkill(body);
          return sendJson(res, 200, { skills: skills.listSkills() });
        }
        if (pathname === '/api/skills/import' && req.method === 'POST') {
          const body = await readJsonBody(req);
          skills.importSkillMd(body.markdown, body.folderPath || '');
          return sendJson(res, 200, { skills: skills.listSkills() });
        }
        if (pathname.match(/^\/api\/skills\/[^/]+$/) && req.method === 'DELETE') {
          skills.deleteSkill(pathname.split('/')[3]);
          return sendJson(res, 200, { skills: skills.listSkills() });
        }

        // Scheduled Tasks
        if (pathname === '/api/tasks' && req.method === 'POST') {
          const body = await readJsonBody(req);
          cronScheduler.saveTask(body);
          return sendJson(res, 200, { tasks: cronScheduler.listTasks() });
        }
        if (pathname.match(/^\/api\/tasks\/[^/]+$/) && req.method === 'DELETE') {
          cronScheduler.deleteTask(pathname.split('/')[3]);
          return sendJson(res, 200, { tasks: cronScheduler.listTasks() });
        }
        if (pathname.match(/^\/api\/tasks\/[^/]+\/run$/) && req.method === 'POST') {
          const result = await cronScheduler.runTaskNow(pathname.split('/')[3]);
          return sendJson(res, 200, { ...result, tasks: cronScheduler.listTasks() });
        }

        // Usage
        if (pathname === '/api/usage' && req.method === 'GET') {
          return sendJson(res, 200, db.getUsageStats());
        }

        // Sessions & Tunnel
        if (pathname.match(/^\/api\/sessions\/[^/]+\/revoke$/) && req.method === 'POST') {
          const sid = pathname.split('/')[3];
          db.revokeSession(sid);
          for (const [ws, info] of wsClients) {
            if (info.sessionId === sid) {
              ws.send(JSON.stringify({ type: 'session_revoked' }));
              ws.close();
            }
          }
          broadcast({ type: 'sessions_updated', sessions: db.listSessions() });
          return sendJson(res, 200, { sessions: db.listSessions() });
        }

        if (pathname === '/api/remote/tunnel' && req.method === 'POST') {
          const body = await readJsonBody(req);
          if (body.action === 'stop') {
            if (tunnelProc) tunnelProc.kill();
            tunnelProc = null;
            activeTunnelUrl = '';
            return sendJson(res, 200, { tunnelUrl: '' });
          }
          if (body.provider === 'cloudflare') {
            if (tunnelProc) tunnelProc.kill();
            tunnelProc = spawn('cloudflared', ['tunnel', '--url', `http://localhost:${port}`], { shell: process.platform === 'win32' });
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
            return sendJson(res, 200, { tunnelUrl: url, note: url ? 'Tunnel actif' : 'Installez cloudflared pour activer le tunnel Cloudflare.' });
          }
          return sendJson(res, 200, { tunnelUrl: activeTunnelUrl });
        }

        // Code Mode Workspace
        if (pathname === '/api/code/tree' && req.method === 'GET') {
          const folder = urlObj.searchParams.get('folder') || db.getSetting('codeWorkspace', {}).activeFolder;
          return sendJson(res, 200, { folder, tree: buildFileTree(folder) });
        }
        if (pathname === '/api/code/file' && req.method === 'GET') {
          const filePath = urlObj.searchParams.get('path');
          if (!filePath || !fs.existsSync(filePath)) return sendJson(res, 404, { error: 'Fichier introuvable' });
          return sendJson(res, 200, { path: filePath, content: fs.readFileSync(filePath, 'utf-8').slice(0, 100000) });
        }
        if (pathname.match(/^\/api\/code\/diff\/[^/]+\/approve$/) && req.method === 'POST') {
          const id = pathname.split('/')[4];
          const prop = pendingDiffs.get(id);
          if (!prop) return sendJson(res, 404, { error: 'Diff introuvable' });
          fs.mkdirSync(path.dirname(prop.fullPath), { recursive: true });
          fs.writeFileSync(prop.fullPath, prop.newContent, 'utf-8');
          prop.status = 'approved';
          broadcast({ type: 'code_diff_resolved', id, status: 'approved' });
          return sendJson(res, 200, { ok: true });
        }
        if (pathname.match(/^\/api\/code\/diff\/[^/]+\/reject$/) && req.method === 'POST') {
          const id = pathname.split('/')[4];
          const prop = pendingDiffs.get(id);
          if (prop) prop.status = 'rejected';
          broadcast({ type: 'code_diff_resolved', id, status: 'rejected' });
          return sendJson(res, 200, { ok: true });
        }

        return sendJson(res, 404, { error: 'Route API introuvable' });
      }

      // Static Frontend Serving (for Web & Mobile Remote Control)
      let filePath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h3>Build frontend manquant. Exécutez <code>npm run build</code> ou utilisez Vite sur :5173.</h3>');
      }
    } catch (err) {
      console.error('[Server Error]', err);
      sendJson(res, 500, { error: err.message || 'Erreur interne serveur' });
    }
  });

  // WebSocket Server for Real-time Sync & Remote Sessions
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress || '127.0.0.1';
    const ua = req.headers['user-agent'] || 'Unknown';
    const isMobile = /mobile|android|iphone|ipad/i.test(ua);
    const isElectron = /electron/i.test(ua);
    const deviceType = isElectron ? 'desktop' : isMobile ? 'mobile' : 'browser';
    const deviceName = isElectron ? `Desktop (${os.hostname()})` : isMobile ? 'Smartphone (Mobile)' : 'Navigateur Web';

    const sessionId = db.registerSession({
      device_name: deviceName,
      device_type: deviceType,
      ip_address: ip,
      user_agent: ua.slice(0, 120),
      token: crypto.randomBytes(8).toString('hex'),
    });

    wsClients.set(ws, { sessionId, deviceName, ip });
    broadcast({ type: 'sessions_updated', sessions: db.listSessions() });

    ws.on('close', () => {
      wsClients.delete(ws);
    });
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`[OpenLab Backend] Listening on http://0.0.0.0:${port}`);
  });

  return { server, db, mcpManager, cronScheduler };
}

// Allow standalone execution: `node server/index.mjs`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}
