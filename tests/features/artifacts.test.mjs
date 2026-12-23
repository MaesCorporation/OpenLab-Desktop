// Artifact extraction and versioning (the model can update an existing artifact).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { extractArtifactsFromMarkdown, planArtifactWrites, artifactInstructions, onlyAsks } from '../../server/artifact/extract.mjs';
import { startTestServer, rawRequest, appHeaders } from '../security/helpers.mjs';

describe('extraction', () => {
  it('reads type, title and id from the fence', () => {
    const md = 'Texte\n```html title="Ma page" id="abcd1234-ef"\n<div>' + 'x'.repeat(50) + '</div>\n```\n';
    expect(extractArtifactsFromMarkdown(md)).toEqual([
      { title: 'Ma page', type: 'html', language: 'html', content: '<div>' + 'x'.repeat(50) + '</div>', ref: 'abcd1234-ef' },
    ]);
  });
  it('keeps an apostrophe inside a double-quoted title', () => {
    const md = '```html title="Le Fournil d\'Azur"\n<div>' + 'x'.repeat(50) + '</div>\n```';
    expect(extractArtifactsFromMarkdown(md)[0].title).toBe("Le Fournil d'Azur");
  });
  it('maps tsx/jsx/react to React, keeps short mermaid and svg, ignores short snippets', () => {
    const md = [
      '```tsx title="A"\n' + 'export default function A(){return <div/>}'.padEnd(60, ' ') + '\n```',
      '```mermaid\ngraph TD; A-->B\n```',
      '```svg\n<svg viewBox="0 0 1 1"/>\n```',
      '```html\n<b>x</b>\n```',
      '```svg\npas un svg\n```',
    ].join('\n');
    expect(extractArtifactsFromMarkdown(md).map((a) => a.type)).toEqual(['react', 'mermaid', 'svg']);
  });
  it('plans updates: by id, then by title+type, never across types', () => {
    const existing = [
      { id: 'id-aaaa-1111', title: 'Page', type: 'html' },
      { id: 'id-bbbb-2222', title: 'Graphe', type: 'mermaid' },
    ];
    const plan = planArtifactWrites(
      [
        { title: 'Autre titre', type: 'html', ref: 'id-aaaa-1111', content: 'x' },
        { title: 'Graphe', type: 'mermaid', ref: null, content: 'y' },
        { title: 'Graphe', type: 'html', ref: null, content: 'z' },
        { title: 'Neuf', type: 'svg', ref: 'id-inconnu-999', content: 'w' },
      ],
      existing
    );
    expect(plan.map((p) => p.target)).toEqual(['id-aaaa-1111', 'id-bbbb-2222', null, null]);
  });
  it('a question about joined files is not an order for a page', () => {
    const joined = [{ id: 'a', name: 'facture.jpg' }];
    for (const q of ['Quel est le numéro de la facture ?', 'What does the other photo show?', 'Résume ce document']) expect(onlyAsks(q, joined)).toBe(true);
    for (const q of ['Fais une page web avec ces photos', 'Dessine un logo', 'Make a dashboard of this file', 'Un schéma de cette vidéo']) expect(onlyAsks(q, joined)).toBe(false);
    expect(onlyAsks('Quel est le numéro de la facture ?', [])).toBe(false);
  });
  it('tells the model how to update, listing this conversation’s artifacts', () => {
    const txt = artifactInstructions([{ id: 'id-aaaa-1111', title: 'Page', type: 'html', current_version: 2 }]);
    expect(txt).toContain('id="id-aaaa-1111"');
    expect(txt).toContain('v2');
  });
});

describe('versioning through the chat API', () => {
  let srv;
  let llm;
  const replies = [];
  beforeAll(async () => {
    llm = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        const text = replies.shift() || 'ok';
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 5 } })}\n\n`);
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise((r) => llm.listen(0, '127.0.0.1', r));
    srv = await startTestServer();
    await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/providers',
      headers: appHeaders,
      body: { id: 'custom', name: 'Mock', type: 'openai-compat', base_url: `http://127.0.0.1:${llm.address().port}/v1`, enabled: true, config: { kind: 'local' } },
    });
  });
  afterAll(async () => {
    await srv?.stop();
    await new Promise((r) => llm.close(r));
  });

  async function send(conversationId, content) {
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: appHeaders, body: { conversationId, content, model: 'custom:m' } });
    const events = r.body
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5)));
    return events;
  }

  it('same title → new version; id → new version; foreign id → never overwrites another conversation', async () => {
    const page = (n) => '```html title="Tableau"\n<div>version ' + n + ' ' + 'x'.repeat(40) + '</div>\n```';
    replies.push(page(1));
    let ev = await send(null, 'crée un tableau');
    const conv = ev.find((e) => e.type === 'init').conversationId;
    const art = ev.find((e) => e.type === 'done').artifacts[0];
    expect(art.current_version).toBe(1);

    replies.push(page(2));
    ev = await send(conv, 'change le texte');
    expect(ev.find((e) => e.type === 'done').artifacts[0]).toMatchObject({ id: art.id, current_version: 2 });

    replies.push('```html title="Nouveau nom" id="' + art.id + '"\n<div>version 3 ' + 'y'.repeat(40) + '</div>\n```');
    ev = await send(conv, 'renomme');
    expect(ev.find((e) => e.type === 'done').artifacts[0]).toMatchObject({ id: art.id, current_version: 3, title: 'Nouveau nom' });

    // The system prompt listed the artifact and its id.
    // Another conversation referencing that id creates its own artifact instead.
    replies.push('```html title="Intrus" id="' + art.id + '"\n<div>pirate ' + 'z'.repeat(40) + '</div>\n```');
    ev = await send(null, 'autre conversation');
    const other = ev.find((e) => e.type === 'done').artifacts[0];
    expect(other.id).not.toBe(art.id);

    const all = (await rawRequest(srv.base, { path: '/api/artifacts', headers: appHeaders })).json.artifacts;
    const original = all.find((a) => a.id === art.id);
    expect(original.versions.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(original.versions[2].content).toContain('version 3');
  });
});
