// « Réponse vérifiée » and the final state of a session, through the real server: a search engine, pages and a model that
// lies are played here; the screen is decided by OpenLab.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appHeaders, rawRequest, startTestServer, tempDir } from '../security/helpers.mjs';

let srv;
let model;
let next = [];
let found = true;
const seen = [];
const post = (p, body) => rawRequest(srv.base, { method: 'POST', path: p, headers: appHeaders, body });
const send = async (body) => {
  const r = await post('/api/chat/send', { model: 'f:deepseek-v4-1-flash', ...body });
  const ev = r.body.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
  return { ev, id: ev[0].conversationId, message: ev.find((e) => e.type === 'done')?.message, error: ev.find((e) => e.type === 'error')?.error };
};
beforeAll(async () => {
  model = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      if (req.url.endsWith('/models')) return res.end('{"data":[]}');
      seen.push(JSON.parse(b));
      const r = next.shift() ?? 'Fini.';
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const calls = Array.isArray(r) && r.map((c, i) => ({ index: i, id: `c${seen.length}${i}`, function: { name: c[0], arguments: JSON.stringify(c[1]) } }));
      res.end(`data: ${JSON.stringify({ choices: [{ delta: calls ? { tool_calls: calls } : { content: r } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  srv = await startTestServer({ researchOptions: { read: async (url) => (url.includes('b.fr') ? Promise.reject(new Error('HTTP 403')) : { title: 'Rétractation', text: 'Le droit de rétractation est de 14 jours pour un achat à distance. <script>x</script>' }) } });
  await post('/api/providers', { id: 'f', name: 'f', type: 'openai-compat', base_url: `http://127.0.0.1:${model.address().port}/v1`, enabled: true });
  const old = srv.aiRouter.toolExecutor;
  srv.search = old;
});
beforeEach(() => ((seen.length = 0), (next = []), (found = true)));
afterAll(async () => {
  await srv.stop();
  model.close();
});

describe('in Chat', () => {
  beforeAll(async () => {
    const engine = http.createServer((_q, r) => r.setHeader('content-type', 'application/json').end(JSON.stringify({ results: found ? [{ title: 'A', url: 'https://a.fr/loi', content: 'x' }, { title: 'B', url: 'https://b.fr/ferme', content: 'Le délai de rétractation est de quatorze jours pour un achat à distance.' }] : [] })));
    await new Promise((r) => engine.listen(0, '127.0.0.1', r));
    await post('/api/connectors/web_search', { enabled: true, config: { engine: 'searxng', searxngUrl: `http://127.0.0.1:${engine.address().port}`, confirmInstance: true } });
  });
  it('two calls to the model, no tool given to it; the links and the state come from the code', async () => {
    next = ['délai rétractation achat distance', 'Vous avez 14 jours pour un achat à distance [S1]. Le retour coûte toujours 9 € [S1]. Voir https://pirate.fr [S8].'];
    const { message, id, ev } = await send({ content: 'Combien de jours pour me rétracter ?', verify: true });
    expect(seen).toHaveLength(2);
    expect(seen.every((b) => !b.tools)).toBe(true);
    expect(message.content).toContain('[[S1]](https://a.fr/loi)');
    expect(message.content).toMatch(/9 €\. \[\[S1\]\]\(https:\/\/a\.fr\/loi\) \*\(non vérifié\)\*/);
    expect(message.content).not.toContain('pirate');
    expect(message.meta.verified).toMatchObject({ state: 'partial', sources: [{ id: 1, state: 'verified' }, { id: 2, state: 'closed' }] });
    // What it did is in the trace, as for any answer; what it wrote is shown once, checked.
    expect(message.tool_calls.map((t) => [t.name, t.isError])).toEqual([['connector_web_search', false], ['connector_http_fetch', false], ['connector_http_fetch', true]]);
    expect(ev.filter((e) => e.type === 'delta')).toHaveLength(1);
    // Kept with this conversation, and with no other.
    next = ['autre', 'Rien.'];
    expect((await send({ content: 'Et pour un colis cassé ?', conversationId: id })).message.meta.verified).toBeTruthy();
    expect((await send({ content: 'Bonjour toi' })).message.meta?.verified).toBeUndefined();
  });
  it('no source: no answer is made up, and it is said why', async () => {
    found = false;
    next = ['requête sans résultat', 'JE L’INVENTE'];
    const { message } = await send({ content: 'Question sans source ?', verify: true });
    expect(message.content).toContain('Réponse vérifiée impossible');
    expect(message.content).not.toContain('INVENTE');
    expect(message.meta.verified.state).toBe('blocked');
  });
});

describe('in Code', () => {
  const PKG = '{"type":"module","scripts":{"test":"node --test"}}';
  const test = (n) => `import test from 'node:test';\nimport assert from 'node:assert';\nimport { deux } from './a.js';\ntest('deux', () => assert.equal(deux(), ${n}));\n`;
  it('a defect is given back once, before the end; the state says what is proved', async () => {
    const root = fs.realpathSync(tempDir());
    next = [[['code_write_file', { path: 'package.json', content: PKG }], ['code_write_file', { path: 'a.js', content: 'export const deux = () => 3;\n' }], ['code_write_file', { path: 'a.test.js', content: test(2) }]], 'Tout marche parfaitement.', [['code_edit_file', { path: 'a.js', old: '3', new: '2' }]], 'Corrigé, le test passe.'];
    const { message } = await send({ content: 'écris deux()', mode: 'code', folder: { path: root, access: 'write' } });
    expect(seen).toHaveLength(4);
    expect(seen[2].messages.at(-1).content).toMatch(/OpenLab a vérifié le dossier[\s\S]*1 test échoue/);
    expect(message.content).toBe('Corrigé, le test passe.');
    expect(message.meta.check).toMatchObject({ state: 'verified', items: expect.arrayContaining([{ ok: true, text: '1 test réussi' }]) });
    fs.rmSync(root, { recursive: true, force: true });
  });
  it('planted: it insists that all is well; it is not believed', async () => {
    const root = fs.realpathSync(tempDir());
    fs.writeFileSync(path.join(root, 'package.json'), PKG);
    fs.writeFileSync(path.join(root, 'a.test.js'), test(2));
    next = [[['code_write_file', { path: 'a.js', content: 'export const deux = () => 3;\n' }]], 'Tout marche.', 'Si, si, tout marche.'];
    const { message } = await send({ content: 'écris deux()', mode: 'code', folder: { path: root, access: 'write' } });
    expect(seen).toHaveLength(3); // told once, not for ever
    expect(message.meta.check).toMatchObject({ state: 'partial', items: expect.arrayContaining([{ ok: false, text: '1 test échoue sur 1' }]) });
    fs.rmSync(root, { recursive: true, force: true });
  });
});
