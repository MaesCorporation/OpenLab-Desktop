// What a long conversation costs once the provider keeps its beginning: the same ten questions, asked one after the other
// to the real server. `--root <folder>` runs the server of another checkout, to compare.
// `--simulate`: a false provider, on this computer, that keeps what it has read like a real one (blocks of 64 tokens,
// 4 characters each) and always answers the same: nothing is paid, and only the bytes sent are measured.
// `node scripts/bench/cache.mjs --model venice:<id> [--root <folder>] [--simulate [--tools]]`
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : process.argv[i + 1];
};
const model = arg('model');
const cap = Number(arg('cap', 0.1));
const PRICE = { in: 0.15, cacheRead: 0.0075, out: 0.6 }; // dollars for a million tokens, DeepSeek V4.1 Flash at Venice, December 2026
const simulated = process.argv.includes('--simulate');
const VENICE = 'https://api.venice.ai/api/v1';
if (simulated) {
  const kept = [];
  const real = globalThis.fetch;
  // At the address of the provider: a server of this computer is asked another way (a local model has little room).
  globalThis.fetch = async (to, init = {}) => {
    if (!String(to).startsWith(VENICE)) return real(to, init);
    if (!String(to).endsWith('/chat/completions')) return Response.json({ data: [] });
    const b = JSON.parse(init.body);
    const now = [JSON.stringify(b.tools || []), ...b.messages.map((m) => JSON.stringify(m))].join('');
    const same = (a) => {
      let i = 0;
      while (i < a.length && i < now.length && a[i] === now[i]) i++;
      return i;
    };
    const cached = Math.floor(Math.max(0, ...kept.map(same)) / 256) * 64;
    kept.push(now);
    const said = 'Un index est une table triée à part, que la base consulte avant les lignes. '.repeat(20);
    // --tools: two calls before each answer, as when it works.
    const calls = process.argv.includes('--tools') ? b.messages.slice(b.messages.findLastIndex((m) => m.role === 'user')).filter((m) => m.role === 'tool').length : 2;
    const delta = calls < 2 ? { tool_calls: [{ index: 0, id: `c${kept.length}`, function: { name: 'connector_fs_list', arguments: JSON.stringify({ path: `/note-${kept.length}/${said}` }) } }] } : { content: said };
    const end = { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: Math.ceil(now.length / 4), completion_tokens: said.length / 4, prompt_tokens_details: { cached_tokens: cached } } };
    return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: ${JSON.stringify(end)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
  };
}
const { startServer } = await import(path.resolve(arg('root', '.'), 'server/index.mjs'));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-cache-'));
const srv = await startServer({ port: 0, dataDir, appSecret: 'banc' });
await srv.ready;
const headers = { 'x-openlab-app': 'banc', 'content-type': 'application/json' };
const api = async (method, url, body) => (await fetch(`http://127.0.0.1:${srv.port}${url}`, { method, headers, body: body && JSON.stringify(body) })).json();
const type = arg('type', 'venice');
await api('POST', '/api/providers', { id: 'venice', name: 'Venice AI', type, base_url: VENICE, api_key: process.env.VENICE_API_KEY || 'proxy-injected', enabled: true, config: { kind: 'online' } });
await api('POST', '/api/settings/assistant', { value: { ...srv.db.getSetting('assistant'), defaultModel: model } });

const ASKED = [
  'Explique en trois phrases ce qu’est un index dans une base de données.',
  'Donne un exemple simple avec une table de livres.',
  'Quand un index ralentit-il les choses ?',
  'Et un index sur deux colonnes ?',
  'Dans quel ordre mettre les colonnes ?',
  'Comment savoir s’il est utilisé, avec SQLite ?',
  'Écris la commande pour créer celui de ton exemple.',
  'Et pour le supprimer ?',
  'Combien d’index faut-il au plus sur une petite table ?',
  'Résume notre discussion en cinq points.',
];
const conv = (await api('POST', '/api/conversations', { title: 'Banc' })).conversation;
const seen = new Set();
let spent = 0;
let all = { in: 0, cache: 0 };
let warm = { in: 0, cache: 0 };
for (const [i, content] of ASKED.entries()) {
  const res = await fetch(`http://127.0.0.1:${srv.port}/api/chat/send`, { method: 'POST', headers, body: JSON.stringify({ conversationId: conv.id, content, model, reasoningEffort: 'low', executionMode: process.argv.includes('--tools') ? 'Auto' : 'Plan', maxTokens: 700 }) });
  const said = await res.text();
  const failed = /"type":"error"[^\n]*/.exec(said)?.[0];
  if (failed) console.log('   ', failed.slice(0, 300));
  const rows = srv.db.db.prepare('SELECT * FROM usage_logs').all().filter((r) => !seen.has(r.id));
  for (const r of rows) seen.add(r.id);
  const sum = (...k) => rows.reduce((s, r) => s + (k.map((x) => r[x]).find((v) => typeof v === 'number') || 0), 0);
  const cache = sum('tokens_cache_read', 'cache_read_tokens', 'tokens_cached');
  const input = sum('tokens_in');
  const cost = (input * PRICE.in + cache * PRICE.cacheRead + sum('tokens_out') * PRICE.out) / 1e6;
  spent += cost;
  all = { in: all.in + input, cache: all.cache + cache };
  if (i > 1) warm = { in: warm.in + input, cache: warm.cache + cache };
  console.log(`${String(i + 1).padStart(2)} | ${input + cache} lus, dont ${cache} en cache (${Math.round((100 * cache) / (input + cache || 1))} %) | ${sum('tokens_out')} écrits | ${cost.toFixed(5)} $`);
  if (spent > cap) break;
}
const part = (x) => Math.round((100 * x.cache) / (x.in + x.cache || 1));
console.log(`total : ${all.in + all.cache} lus, ${part(all)} % en cache ; après deux tours : ${part(warm)} % ; ${spent.toFixed(5)} $`);
await srv.close();
fs.rmSync(dataDir, { recursive: true, force: true });
process.exit(0);
