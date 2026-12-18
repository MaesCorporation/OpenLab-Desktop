#!/usr/bin/env node
// OpenLab as an MCP server, for Claude Code and the other tools that speak MCP (stdio).
// It only calls the API of OpenLab with a token: it can do what the token allows, and nothing else.
//
//   OPENLAB_URL=http://127.0.0.1:<port>  OPENLAB_TOKEN=olk_…  node openlab-mcp.mjs
//
// No dependency: Node.js 18 or later.
const URL_ = process.env.OPENLAB_URL || 'http://127.0.0.1:3847';
const TOKEN = process.env.OPENLAB_TOKEN || '';
const VERSION = '1.0.0';

const call = async (method, path, body) => {
  const res = await fetch(`${URL_}/api/v1/${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const str = (description) => ({ type: 'string', description });

const TOOLS = {
  list_agents: {
    description: 'Les agents de l’utilisateur dans OpenLab : nom, mission, état.',
    input: {},
    run: () => call('GET', 'agents'),
  },
  list_projects: {
    description: 'Les projets de l’utilisateur dans OpenLab.',
    input: {},
    run: () => call('GET', 'projects'),
  },
  ask_agent: {
    description: 'Envoie un message à un agent d’OpenLab et attend sa réponse (jusqu’à 2 minutes). Ce que l’agent ferait avec un effet demande l’accord de l’utilisateur dans OpenLab.',
    input: { agent: str('Nom ou identifiant de l’agent'), text: str('Le message') },
    required: ['agent', 'text'],
    run: async ({ agent, text }) => {
      const sent = await call('POST', `agents/${encodeURIComponent(agent)}/messages`, { text });
      for (let i = 0; i < 120 && sent.run; i++) {
        const { run } = await call('GET', `runs/${sent.run}`);
        if (['succeeded', 'failed', 'cancelled', 'interrupted'].includes(run.status)) return run.status === 'succeeded' ? { answer: run.answer } : { status: run.status, error: run.error };
        if (run.status === 'waiting_approval') return { status: 'waiting_approval', note: 'L’agent attend l’accord de l’utilisateur dans OpenLab. Relisez ses messages plus tard avec agent_messages.' };
        await sleep(1000);
      }
      return { status: 'running', note: 'Pas encore de réponse. Relisez avec agent_messages.' };
    },
  },
  agent_messages: {
    description: 'Les derniers messages de la conversation avec un agent, y compris ses relances.',
    input: { agent: str('Nom ou identifiant de l’agent'), since: str('Date ISO 8601 : seulement les messages après') },
    required: ['agent'],
    run: ({ agent, since = '' }) => call('GET', `agents/${encodeURIComponent(agent)}/messages?since=${encodeURIComponent(since)}`),
  },
  create_task: {
    description: 'Crée une tâche planifiée pour un agent, avec une phrase comme « tous les lundis à 9h ».',
    input: { agent: str('Nom ou identifiant de l’agent'), prompt: str('Ce que l’agent doit faire'), schedule: str('Quand'), name: str('Nom court') },
    required: ['agent', 'prompt', 'schedule'],
    run: (a) => call('POST', 'tasks', a),
  },
  ask_user: {
    description: 'Demande l’accord de l’utilisateur dans OpenLab (et sur son téléphone s’il l’a relié). Renvoie un identifiant à relire avec approval_status.',
    input: { title: str('La question, courte'), details: str('Le détail') },
    required: ['title'],
    run: (a) => call('POST', 'approvals', a),
  },
  approval_status: {
    description: 'Réponse de l’utilisateur à une demande : pending, allowed, denied ou expired.',
    input: { id: str('Identifiant donné par ask_user') },
    required: ['id'],
    run: ({ id }) => call('GET', `approvals/${encodeURIComponent(id)}`),
  },
  activity: {
    description: 'Les dernières exécutions des agents et le coût du mois.',
    input: {},
    run: () => call('GET', 'activity'),
  },
  search_memory: {
    description: 'Cherche dans la mémoire de l’utilisateur (sans ce qu’il a marqué sensible).',
    input: { query: str('Ce qu’on cherche') },
    required: ['query'],
    run: ({ query }) => call('GET', `memory?q=${encodeURIComponent(query)}`),
  },
  search_documents: {
    description: 'Cherche dans les documents d’un projet OpenLab.',
    input: { project: str('Identifiant du projet (list_projects)'), query: str('Ce qu’on cherche') },
    required: ['project', 'query'],
    run: ({ project, query }) => call('GET', `projects/${encodeURIComponent(project)}/search?q=${encodeURIComponent(query)}`),
  },
};

const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
async function handle(m) {
  if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'openlab', version: VERSION } } });
  if (m.method === 'ping') return send({ id: m.id, result: {} });
  if (m.method === 'tools/list')
    return send({ id: m.id, result: { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: { type: 'object', properties: t.input, required: t.required || [] } })) } });
  if (m.method === 'tools/call') {
    const tool = TOOLS[m.params?.name];
    if (!tool) return send({ id: m.id, error: { code: -32602, message: `Unknown tool ${m.params?.name}` } });
    try {
      const out = await tool.run(m.params.arguments || {});
      return send({ id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] } });
    } catch (err) {
      return send({ id: m.id, result: { isError: true, content: [{ type: 'text', text: String(err.message || err) }] } });
    }
  }
  if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: `Unknown method ${m.method}` } });
}

if (!TOKEN.startsWith('olk_')) {
  process.stderr.write('OPENLAB_TOKEN manquant : créez un jeton dans OpenLab, Paramètres › API et MCP.\n');
  process.exit(1);
}
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
    const line = buffer.slice(0, i).trim();
    buffer = buffer.slice(i + 1);
    if (!line) continue;
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      send({ id: null, error: { code: -32700, message: 'Parse error' } });
      continue;
    }
    handle(m).catch((err) => m.id !== undefined && send({ id: m.id, error: { code: -32603, message: String(err.message || err) } }));
  }
});
