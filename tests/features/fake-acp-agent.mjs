// An official program, faked: it speaks ACP v1 line by line, keeps its sign-in in a file, and does what the question says.
// `node fake-acp-agent.mjs <folder of its state> [login status]`
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const home = process.argv[2];
const file = (n) => path.join(home, n);
const signed = () => fs.existsSync(file('signed'));
if (process.argv[3] === 'login') {
  const how = signed() ? fs.readFileSync(file('signed'), 'utf-8') : '';
  console.log(how ? `Logged in using ${how} (quelqu.un@exemple.fr)` : 'Not logged in');
  process.exit(how ? 0 : 1);
}
fs.writeFileSync(file('env.json'), JSON.stringify(process.env));
const log = (o) => fs.appendFileSync(file('log.jsonl'), `${JSON.stringify(o)}\n`);
const send = (o) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`);
const sessions = fs.existsSync(file('sessions.json')) ? JSON.parse(fs.readFileSync(file('sessions.json'), 'utf-8')) : {};
const keep = () => fs.writeFileSync(file('sessions.json'), JSON.stringify(sessions));
const options = (s) => [
  { id: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue: s.mode, options: ['read-only', 'workspace-write', 'full'].map((value) => ({ value, name: value })) },
  { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: s.model, options: [{ value: 'grand', name: 'Grand' }, { value: 'petit', name: 'Petit' }] },
  { id: 'effort', name: 'Effort', category: 'thought_level', type: 'select', currentValue: s.effort, options: ['low', 'high'].map((value) => ({ value, name: value })) },
];
let asked = 0;
const replies = new Map();
const cancelled = new Set();
const steered = new Map();
const mcp = new Map();
const update = (sessionId, u) => send({ method: 'session/update', params: { sessionId, update: u } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function prompt(id, { sessionId, prompt: parts }) {
  const s = sessions[sessionId];
  const text = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
  const images = parts.filter((p) => p.type === 'image');
  const q = text.replace(/^<contexte>[\s\S]*?<\/contexte>\n\n/, '');
  s.turns.push(text);
  keep();
  const done = (more = {}) => send({ id, result: { stopReason: 'end_turn', usage: { inputTokens: 900, cachedReadTokens: 400, outputTokens: 30, totalTokens: 1330 }, ...more } });
  const say = (t) => update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } });
  if (/joint/i.test(q)) {
    const at = /(?:tes outils|your tools)[^:]*: (.+?)\]/.exec(text)?.[1];
    say(`${images.length} image ${images[0]?.mimeType} ${images[0]?.data.length}, fichier : ${at ? fs.readFileSync(at, 'utf-8') : ''}`);
    return done();
  }
  if (/quota/.test(q)) return send({ id, error: { code: -32603, message: 'You have hit your usage limit.', data: { codexErrorInfo: 'usageLimitExceeded' } } });
  if (/expire/.test(q)) return send({ id, error: { code: -32000, message: 'Authentication required' } });
  if (/longtemps/.test(q)) {
    say('Je commence');
    steered.set(sessionId, []);
    while (!cancelled.has(sessionId)) {
      await wait(20);
      const more = steered.get(sessionId).shift();
      if (!more) continue;
      steered.delete(sessionId);
      update(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'pause', title: 'Regarder', kind: 'think', status: 'completed' });
      say(`Vu : ${more}`);
      return done();
    }
    cancelled.delete(sessionId);
    return done({ stopReason: 'cancelled' });
  }
  if (q.startsWith('outil ')) {
    const [, name, args] = /^outil (\S+) (.+)$/.exec(q);
    const toolCall = { toolCallId: `o${++asked}`, title: `mcp__openlab__${name}`, kind: 'other', rawInput: JSON.parse(args), _meta: { claudeCode: { toolName: `mcp__openlab__${name}` } } };
    update(sessionId, { sessionUpdate: 'tool_call', status: 'pending', ...toolCall });
    const rid = `r${asked}`;
    const answer = await new Promise((r) => (replies.set(rid, r), send({ id: rid, method: 'session/request_permission', params: { sessionId, toolCall, options: [{ optionId: 'oui', name: 'Allow', kind: 'allow_once' }, { optionId: 'non', name: 'Reject', kind: 'reject_once' }] } })));
    if (answer.outcome?.optionId !== 'oui') return say('Refusé.'), done();
    const url = mcp.get(sessionId);
    const ask = async (method, params) => JSON.parse((await (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).text()).split('\n').filter((l) => l && !l.startsWith(':')).at(-1).replace(/^data: /, '')).result;
    log({ tools: (await ask('tools/list')).tools.map((t) => t.name), url });
    const out = await ask('tools/call', { name, arguments: JSON.parse(args) });
    update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: out.isError ? 'failed' : 'completed', content: out.content.map((content) => ({ type: 'content', content })) });
    say(`${out.isError ? 'Erreur' : 'Fait'} : ${out.content[0].text}`);
    return done();
  }
  if (/plante/.test(q)) process.exit(3);
  update(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Je regarde.\n' } });
  const act = async (toolCall, does) => {
    update(sessionId, { sessionUpdate: 'tool_call', status: 'pending', ...toolCall });
    const rid = `r${++asked}`;
    const answer = await new Promise((r) => (replies.set(rid, r), send({ id: rid, method: 'session/request_permission', params: { sessionId, toolCall, options: [{ optionId: 'oui', name: 'Allow', kind: 'allow_once' }, { optionId: 'toujours', name: 'Always', kind: 'allow_always' }, { optionId: 'non', name: 'Reject', kind: 'reject_once' }] } })));
    const ok = ['oui', 'toujours'].includes(answer.outcome?.optionId);
    log({ asked: toolCall.title, answer });
    const more = ok ? does() : {};
    update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: ok ? 'completed' : 'failed', ...more });
    return ok;
  };
  if (/écris (\S+)/.test(q)) {
    const target = path.resolve(s.cwd, /écris (\S+)/.exec(q)[1]);
    const ok = await act({ toolCallId: `t${asked}`, title: `Edit ${target}`, kind: 'edit', locations: [{ path: target }] }, () => (fs.writeFileSync(target, 'bonjour\n'), { content: [{ type: 'diff', path: target, oldText: null, newText: 'bonjour\n' }] }));
    say(ok ? 'Fichier écrit.' : 'Je n’ai pas pu écrire.');
  } else if (/cherche (.+)/.test(q)) {
    const query = /cherche (.+)/.exec(q)[1];
    const ok = await act({ toolCallId: `t${asked}`, title: `Search "${query}"`, kind: 'fetch', rawInput: { query } }, () => ({ content: [{ type: 'content', content: { type: 'text', text: 'Trams (https://tbm.exemple/trams)\nPlan (https://ville.exemple/plan)' } }] }));
    say(ok ? 'Trouvé.' : 'Recherche refusée.');
  } else if (/lis (\S+)/.test(q)) {
    const target = path.resolve(s.cwd, /lis (\S+)/.exec(q)[1]);
    const ok = await act({ toolCallId: `t${asked}`, title: `Read ${target}`, kind: 'read', locations: [{ path: target }] }, () => ({ content: [{ type: 'content', content: { type: 'text', text: 'lu' } }] }));
    say(ok ? 'Lu.' : 'Lecture refusée.');
  } else if (/lance (.+)/.test(q)) {
    const command = /lance (.+)/.exec(q)[1];
    const ok = await act({ toolCallId: `t${asked}`, title: command, kind: 'execute', rawInput: { command } }, () => ({ rawOutput: { stdout: 'fait\n', exit_code: 0 } }));
    say(ok ? 'Commande lancée.' : 'Commande refusée.');
  } else say(`Réponse ${s.turns.length} de ${s.model}, effort ${s.effort}, mode ${s.mode}.`);
  done();
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method) log({ method: m.method, params: m.params });
  if (!m.method) return replies.get(m.id)?.(m.result || {});
  const p = m.params || {};
  const ok = (result) => {
    if (/^session\/(new|resume)$/.test(m.method) && p.mcpServers?.[0]) mcp.set(result.sessionId || p.sessionId, p.mcpServers[0].url);
    send({ id: m.id, result });
  };
  if (m.method === 'initialize') return ok({ protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: true }, mcpCapabilities: { http: true }, sessionCapabilities: { resume: {}, close: {} } }, _meta: { steering: { supported: !fs.existsSync(file('sourd')) } }, authMethods: [{ id: 'api-key', name: 'API Key' }, { id: 'navigateur', name: 'Abonnement' }] });
  if (m.method === 'authenticate') {
    if (fs.existsSync(file('refuse'))) return send({ id: m.id, error: { code: -32603, message: 'Login cancelled' } });
    fs.writeFileSync(file('signed'), 'ChatGPT');
    return ok({});
  }
  if (!signed()) return send({ id: m.id, error: { code: -32000, message: 'Authentication required' } });
  if (m.method === 'session/new') {
    const sessionId = `s${Object.keys(sessions).length + 1}`;
    sessions[sessionId] = { cwd: p.cwd, model: 'grand', effort: 'low', mode: 'workspace-write', turns: [] };
    keep();
    return ok({ sessionId, configOptions: options(sessions[sessionId]) });
  }
  const s = sessions[p.sessionId];
  if (m.method === 'session/resume') return s ? ok({ configOptions: options(s) }) : send({ id: m.id, error: { code: -32602, message: 'unknown session' } });
  if (m.method === 'session/set_config_option') {
    s[p.configId] = p.value;
    keep();
    return ok({ configOptions: options(s) });
  }
  if (m.method === 'session/close') return ok({});
  if (m.method === '_session/steering') {
    const list = steered.get(p.sessionId);
    list?.push(p.prompt[0].text);
    return ok({ outcome: list ? 'injected' : 'promptRequired' });
  }
  if (m.method === 'session/prompt') return void prompt(m.id, p);
  if (m.method === 'session/cancel') return cancelled.add(p.sessionId);
  if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
});
process.stdin.on('end', () => process.exit(0));
