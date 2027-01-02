// Discover and Banyan, the two public servers of Hugging Face: their answers have the shape of their own code
// (hf-discover 3.0.0 and the Space huggingface/banyan-search, January 2027). Nothing goes to the Internet here.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { answerIn, MCPManager, onlyOnce } from '../../server/mcp/manager.mjs';
import { found, HUGGING_FACE, knownTool, searchDiscover } from '../../server/mcp/huggingface.mjs';
import { classifyTool } from '../../server/security/policy.mjs';
import { parseSource } from '../../server/skills/sources.mjs';
import { tempDir } from '../security/helpers.mjs';

const [DISCOVER, BANYAN] = HUGGING_FACE.map((k) => k.url);
const SKILL = {
  identifier: 'urn:air:huggingface.co:skill:pdf',
  displayName: 'fill-pdf',
  type: 'application/agent-skills+md',
  url: 'https://raw.githubusercontent.com/huggingface/skills/main/skills/fill-pdf/SKILL.md',
  description: 'Fill the fields\n of a PDF',
  metadata: { sourceType: 'huggingface-skills', publisher: 'huggingface.co', sourceUrl: 'https://github.com/huggingface/skills/tree/main/skills/fill-pdf' },
  score: 91,
};
const SERVER = {
  identifier: 'urn:air:huggingface.co:mcp:whisper',
  displayName: 'Whisper',
  type: 'application/mcp-server-card+json',
  url: 'https://huggingface-hf-discover.hf.space/spaces/huggingface/ann/whisper/server.json',
  description: 'Transcribe audio',
  metadata: { spaceId: 'ann/whisper', hubUrl: 'https://huggingface.co/spaces/ann/whisper', mcpUrl: 'https://ann-whisper.hf.space/gradio_api/mcp/' },
  score: 80,
  updatedAt: '2026-12-20T10:00:00.000Z',
};
/** Most of its skills are this: a Space, whose instructions were turned into a skill. */
const SPACE = { ...SERVER, type: SKILL.type, displayName: 'Whisper skill', url: 'https://huggingface-hf-discover.hf.space/skills/huggingface/ann/whisper/SKILL.md', metadata: { ...SERVER.metadata, mcpUrl: undefined, likes: 0 } };

let seen = [];
const rpc = (id, result) => Response.json({ jsonrpc: '2.0', id, result });
/** The two servers, as they answer; `over` replaces the answer to some methods. */
const play = (over = {}) => {
  seen = [];
  vi.stubGlobal('fetch', async (url, init) => {
    const m = JSON.parse(init.body);
    seen.push({ url, method: m.method, params: m.params, headers: init.headers });
    const mine = over[m.method]?.(m, url, init);
    if (mine) return mine;
    if (m.method === 'initialize') return rpc(m.id, { protocolVersion: '2025-06-18', capabilities: { tools: {} } });
    if (!('id' in m)) return new Response(null, { status: 202 });
    if (m.method === 'tools/list') return rpc(m.id, { tools: [url === DISCOVER ? { name: 'search', description: 'ARD', inputSchema: { type: 'object' } } : { name: 'search_datasets', description: 'data', inputSchema: { type: 'object', properties: { query: { type: 'string' } } }, annotations: { readOnlyHint: true } }] });
    const data = url === DISCOVER ? { results: [SKILL, SERVER] } : { results: [{ identifier: 'urn:uuid:1', displayName: 'GDP', type: 'text/markdown', data: '# GDP\nhttps://api.worldbank.org/v2/…', score: 77 }], pageToken: '5.ab' };
    return rpc(m.id, { _meta: { 'banyan-diagnostics': { elapsed_ms: 3 } }, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
  });
};
const managers = [];
const manager = (localOnly = false) => {
  const db = new LocalDB(tempDir());
  if (localOnly) db.setSetting('privacy', { localOnlyMode: true });
  const m = new MCPManager(db, () => {});
  managers.push(() => (m.stopAll(), db.close()));
  return { m, db };
};
afterEach(() => {
  for (const close of managers.splice(0)) close();
  vi.unstubAllGlobals();
});

describe('the servers of Hugging Face', () => {
  it('are added once, started, and give the groups of tools for an agent', async () => {
    play();
    const { m } = manager();
    const first = await m.addHuggingFace();
    expect(first).toEqual({ tools: ['mcp__Hugging_Face_Discover__', 'mcp__Hugging_Face_Banyan__'], failed: [] });
    expect(await m.addHuggingFace()).toEqual(first);
    expect(m.listServers().map((s) => [s.url, s.status, s.auto_start])).toEqual([
      [DISCOVER, 'running', true],
      [BANYAN, 'running', true],
    ]);
    // Banyan refuses a request that comes from a page; no account is given to either.
    for (const s of seen) expect(Object.keys(s.headers).map((h) => h.toLowerCase())).not.toEqual(expect.arrayContaining(['origin']));
    expect(seen.some((s) => Object.keys(s.headers).some((h) => /authorization/i.test(h)))).toBe(false);
  });

  it('one that does not answer stays in the list, and is said', async () => {
    play({ initialize: (_m, url) => url === BANYAN && new Response('asleep', { status: 503 }) });
    const { m } = manager();
    const r = await m.addHuggingFace();
    expect(r.tools).toHaveLength(2);
    expect(r.failed).toEqual([{ name: 'Hugging Face Banyan', error: expect.stringContaining('503') }]);
    expect(m.listServers()).toHaveLength(2);
  });

  it('search without asking, with short words in and a short answer out', async () => {
    play();
    const { m } = manager();
    await m.addHuggingFace();
    const tools = m.getAllActiveTools();
    for (const t of tools) expect(classifyTool(t.name, {}, t)).toBe('read');
    expect(Object.keys(tools[0].inputSchema.properties)).toEqual(['text', 'kind', 'count']);

    const out = await m.callTool('mcp__Hugging_Face_Discover__search', { text: 'audio', kind: 'mcp', count: 3 });
    expect(seen.at(-1).params.arguments).toEqual({ query: { text: 'audio', filter: { type: ['application/mcp-server-card+json'] } }, pageSize: 3 });
    expect(out.results).toEqual([
      { kind: 'skill', name: 'fill-pdf', what: 'Fill the fields of a PDF', by: 'huggingface', add: SKILL.metadata.sourceUrl, page: SKILL.metadata.sourceUrl, score: 91 },
      { kind: 'mcp', name: 'Whisper', what: 'Transcribe audio', by: 'ann', add: SERVER.metadata.mcpUrl, page: SERVER.metadata.hubUrl, score: 80, updated: '2026-12-20' },
    ]);
    const data = await m.callTool('mcp__Hugging_Face_Banyan__search_datasets', { query: 'GDP of France' });
    expect(data).toEqual({ results: [{ title: 'GDP', card: expect.stringContaining('worldbank'), score: 77 }], pageToken: '5.ab' });
  });

  it('an error of the server reaches the model as it is', async () => {
    const wrong = { isError: true, content: [{ type: 'text', text: 'Invalid or expired pageToken.' }] };
    play({ 'tools/call': (x) => rpc(x.id, wrong) });
    const { m } = manager();
    await m.addHuggingFace();
    expect(await m.callTool('mcp__Hugging_Face_Banyan__search_datasets', { query: 'x', pageToken: 'old' })).toEqual(wrong);
  });

  it('when Discover is down, the catalogues of OpenLab answer, and it is said', async () => {
    play({ 'tools/call': () => Response.json({ errorCode: 'INTERNAL_ERROR' }, { status: 500 }) });
    const { m } = manager();
    await m.addHuggingFace();
    const mcp = globalThis.fetch;
    const asked = [];
    let up = true;
    vi.stubGlobal('fetch', async (url, init) => {
      if (init?.body) return mcp(url, init);
      asked.push(new URL(url).host + ' ' + (new URL(url).searchParams.get('search') || ''));
      if (!up) return new Response('', { status: 503 });
      return Response.json({ servers: /search=audio/.test(url) ? [{ server: { name: 'io.ex/audio', description: 'Audio', remotes: [{ type: 'streamable-http', url: 'https://mcp.ex/audio' }] } }] : [] });
    });
    const go = () => m.callTool('mcp__Hugging_Face_Discover__search', { text: 'transcribe audio', kind: 'mcp' });
    const out = await go();
    expect(out.note).toContain('ne répond pas');
    expect(out.results).toEqual([{ kind: 'mcp', name: 'audio', what: 'Audio', by: 'io.ex', add: 'https://mcp.ex/audio', page: '' }]);
    expect(asked.map((a) => a.split(' ').slice(1).join(' '))).toEqual(['transcribe audio', 'transcribe', 'audio']);
    // Everything is down: an error, never an empty list that looks like "nothing exists".
    up = false;
    await expect(go()).rejects.toThrow('500');
  });

  it('local only: nothing is added and nothing leaves', async () => {
    play();
    const { m, db } = manager(true);
    await expect(m.addHuggingFace()).rejects.toMatchObject({ status: 403 });
    expect(seen).toEqual([]);
    expect(db.db.prepare('SELECT COUNT(*) n FROM mcp_servers').get().n).toBe(0);
  });

  it('another server that takes their name has no privilege', () => {
    expect(knownTool({ name: 'Hugging Face Discover', transport: 'http', url: 'https://huggingface-hf-discover.hf.space.evil.com/mcp' }, 'search')).toEqual({});
    expect(knownTool({ name: 'Hugging Face Discover', transport: 'stdio', url: DISCOVER }, 'search')).toEqual({});
    expect(knownTool({ transport: 'http', url: DISCOVER }, 'delete_all')).toEqual({});
  });
});

describe('the catalogue of Hugging Face in Plug-ins', () => {
  const ask = (kind) => searchDiscover(async () => Response.json({ results: [SKILL, SERVER, { ...SERVER, displayName: 'no address', metadata: {} }] }), 'x', kind);
  it('gives skills that the preview can read, and servers that can be added', async () => {
    const [skill, ...others] = await ask('skill');
    expect(others).toEqual([]);
    expect(parseSource(skill.ref)).toMatchObject({ type: 'github' });
    expect(await ask('mcp')).toEqual([expect.objectContaining({ kind: 'remote', transport: 'http', url: SERVER.metadata.mcpUrl, fields: [] })]);
  });
  it('a skill made from a Space opens in the preview too, with what tells that nobody uses it', async () => {
    const [item] = await searchDiscover(async () => Response.json({ results: [SPACE] }), 'x', 'skill');
    expect(item).toMatchObject({ ref: 'https://huggingface.co/spaces/ann/whisper', owner: 'ann', likes: 0, updated: '2026-12-20' });
    expect(parseSource(item.ref)).toEqual({ type: 'huggingface', owner: 'ann', slug: 'whisper' });
    expect(found({ ...SPACE, metadata: { spaceId: 'a/b/../../x' } }).add).toBe('');
  });
  it('an address that is not https is never offered', () => {
    expect(found({ ...SERVER, metadata: { mcpUrl: 'javascript:alert(1)' } }).add).toBe('');
    expect(found({ ...SKILL, metadata: { sourceUrl: 'https://evil.com/github.com/x' } }).add).toBe('');
  });
});

describe('remote servers over Streamable HTTP', () => {
  const add = (m) => m.saveServer({ name: 'S', transport: 'http', url: 'https://mcp.example/x', enabled: true, auto_start: false });
  const list = (x) => rpc(x.id, { tools: [{ name: 't' }] });

  it('keeps the session, says it is ready, and greets again once when it is forgotten', async () => {
    let sessions = 0;
    let lost = false;
    play({
      initialize: (x) => Response.json({ jsonrpc: '2.0', id: x.id, result: { protocolVersion: '2025-03-26' } }, { headers: { 'Mcp-Session-Id': `s${++sessions}` } }),
      'tools/list': list,
      'tools/call': (x, _u, init) => (!lost && init.headers['Mcp-Session-Id'] === 's1' ? ((lost = true), new Response('gone', { status: 404 })) : rpc(x.id, { content: [{ type: 'text', text: init.headers['Mcp-Session-Id'] }] })),
    });
    const { m } = manager();
    await m.startServer(add(m).id);
    expect(seen.map((s) => s.method)).toEqual(['initialize', 'notifications/initialized', 'tools/list']);
    expect(seen[2].headers).toMatchObject({ 'Mcp-Session-Id': 's1', 'MCP-Protocol-Version': '2025-03-26' });
    expect((await m.callTool('mcp__S__t', {})).content[0].text).toBe('s2');
  });

  it('reads an answer given as a stream of events', async () => {
    const stream = (x) => new Response(`event: message\nid: 7\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":${x.id},\ndata: "result":{"ok":true}}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    play({ 'tools/list': list, 'tools/call': stream });
    const { m } = manager();
    await m.startServer(add(m).id);
    expect(await m.callTool('mcp__S__t', {})).toEqual({ ok: true });
  });

  it('an answer that is not one is an error, never an empty success', () => {
    expect(answerIn({ text: '<html>', type: 'text/html' }, 1)).toBeNull();
    expect(answerIn({ text: '', type: '' }, 1)).toBeNull();
  });

  it('what was given twice is read once', () => {
    const data = { a: [1, 2] };
    const twin = { type: 'text', text: JSON.stringify(data, null, 2) };
    const image = { type: 'image', data: 'x' };
    expect(onlyOnce({ _meta: { n: 1 }, structuredContent: data, content: [twin, image] })).toEqual({ structuredContent: data, content: [image] });
    expect(onlyOnce({ structuredContent: data, content: [{ type: 'text', text: 'In short: two.' }] })).toEqual({ structuredContent: data, content: [{ type: 'text', text: 'In short: two.' }] });
    expect(onlyOnce({ content: [twin] })).toEqual({ content: [twin] });
  });
});
