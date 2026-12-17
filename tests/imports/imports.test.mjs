// Moving in from ChatGPT and Claude: shown first, never twice, and taken away as a whole when asked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { readConversation, readMemories } from '../../server/imports/formats.mjs';
import { objectsOf, ZipFile } from '../../server/imports/zip.mjs';
import { pairDevice, startWithModel, fakeModel, systemOf } from '../proactive/helpers.mjs';
import { appHeaders, rawRequest, tempDir } from '../security/helpers.mjs';
import { chatgpt, claude, cut, damage, more, recipes, trip, zipOf } from './fixtures.mjs';

let t;
beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(() => 'ok');
  const srv = await startWithModel(model);
  const { api } = srv;
  const read = async (bytes, headers = appHeaders) => {
    const res = await fetch(`${srv.base}/api/imports/read`, { method: 'POST', headers: { ...headers, 'X-Filename': encodeURIComponent('export été.zip') }, body: bytes });
    return { ...(await res.json()), status_code: res.status };
  };
  const all = (p, more = {}) => ({ token: p.token, conversations: p.conversations.map((c) => c.id), projects: p.projects.map(({ key, name }) => ({ key, name })), groups: {}, memories: [], branches: false, files: true, ...more });
  t = { srv, api, model, read, all, boot: () => api('GET', '/api/bootstrap'), chat: async (id) => (await api('GET', `/api/conversations/${id}`)).conversation, left: () => (fs.existsSync(path.join(srv.dataDir, 'imports')) ? fs.readdirSync(path.join(srv.dataDir, 'imports')) : []) };
});
afterEach(async () => {
  await t.srv.stop();
  await t.model.close();
  vi.restoreAllMocks();
});

describe('ChatGPT', () => {
  it('shows what the export holds, and writes nothing', async () => {
    const before = await t.boot();
    const p = await t.read(await chatgpt());
    expect(p).toMatchObject({ source: 'chatgpt', filename: 'export été.zip', files: { present: 2, absent: 1 }, memories: [] });
    expect(p.conversations).toMatchObject([
      { id: 'conv-recettes', title: 'Recette de gâteau', messages: 4, files: 3, branches: 1, group: 'g-p-cuisine01', state: 'new' },
      { id: 'conv-voyage', messages: 2, branches: 0, group: '', state: 'new' },
    ]);
    expect(p.projects).toMatchObject([{ key: 'g-p-cuisine01', name: 'Projet ChatGPT 1', named: false, conversations: 1 }]);
    expect(p.skipped.map((s) => s.what)).toEqual(['1 discussion(s)', '1 étape(s) d’outils', '1 pièce(s) jointe(s)']);
    const after = await t.boot();
    expect([after.conversations, after.projects]).toEqual([before.conversations, before.projects]);
    expect(JSON.stringify(p)).not.toContain('personne@exemple.fr');
  });

  it('brings in the branch that was shown, its files, and the project under the name given', async () => {
    const p = await t.read(await chatgpt());
    const { counts } = await t.api('POST', '/api/imports', t.all(p, { projects: [{ key: 'g-p-cuisine01', name: 'Cuisine' }] }));
    expect(counts).toEqual({ conversations: 2, updated: 0, messages: 6, projects: 1, documents: 0, files: 2, memories: 0 });
    const c = await t.chat('import-conv-recettes');
    expect(c.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Un gâteau sans œufs ?'],
      ['assistant', 'Prenez de la compote.'],
      ['user', 'Comme sur la photo ?'],
      ['assistant', 'Oui, tout à fait.'],
    ]);
    expect(c.messages[1].model).toBe('gpt-demo');
    expect(c.messages[2].attachments).toMatchObject([
      { name: 'gateau.png', type: 'image/png', dataUrl: expect.stringMatching(/^data:image\/png;base64,/) },
      { name: 'absent.pdf' },
      { name: 'courses.txt', textContent: 'compote, farine, sucre' },
    ]);
    expect(c.imported).toMatchObject({ source: 'chatgpt' });
    expect(c.updated_at).toBe(new Date(1767273800_000).toISOString());
    const { projects } = await t.boot();
    expect(projects[0].name).toBe('Cuisine');
    const d = await t.api('GET', `/api/projects/${projects[0].id}`);
    expect(d.conversations.map((x) => x.id)).toEqual(['import-conv-recettes']);
    expect(d.journal[0]).toMatchObject({ event: 'conversations_imported', subject: 'ChatGPT', detail: '1' });
    expect((await t.api('GET', '/api/search?q=compote')).results.length).toBeGreaterThan(0);
    expect(t.left()).toEqual([]); // the file is not kept
  });

  it('keeps the other branches when asked, as chats of their own', async () => {
    const p = await t.read(await chatgpt());
    await t.api('POST', '/api/imports', t.all(p, { branches: true }));
    const other = (await t.boot()).conversations.find((c) => c.title.includes('autre version 1'));
    expect((await t.chat(other.id)).messages.map((m) => m.content)).toEqual(['Un gâteau sans œufs ?', 'Première version, abandonnée.']);
  });

  it('a newer export only adds what is new, and what the user wrote here stays', async () => {
    await t.api('POST', '/api/imports', t.all(await t.read(await chatgpt())));
    const same = await t.read(await chatgpt());
    expect(same.conversations.map((c) => c.state)).toEqual(['same', 'same']);
    expect((await t.api('POST', '/api/imports', t.all(same))).counts).toMatchObject({ conversations: 0, updated: 0, messages: 0, projects: 0 });
    await t.api('POST', '/api/chat/send', { conversationId: 'import-conv-voyage', content: 'Et en juin ?', model: 'fake:m' });

    const next = await t.read(await chatgpt([recipes(more), trip]));
    expect(next.conversations[0]).toMatchObject({ id: 'conv-recettes', state: 'updated', added: 2 });
    expect((await t.api('POST', '/api/imports', t.all(next))).counts).toMatchObject({ conversations: 0, updated: 1, messages: 2, projects: 0 });
    expect((await t.chat('import-conv-recettes')).messages.map((m) => m.content).slice(-2)).toEqual(['Combien de temps au four ?', 'Quarante minutes.']);
    expect((await t.chat('import-conv-voyage')).messages).toHaveLength(4);
    expect((await t.boot()).projects).toHaveLength(1);

    // The last import alone can be taken away: the chat goes back to what it was.
    const [last, first] = (await t.api('GET', '/api/imports')).imports;
    await t.api('DELETE', `/api/imports/${last.id}`);
    expect((await t.chat('import-conv-recettes')).messages).toHaveLength(4);
    await t.api('DELETE', `/api/imports/${first.id}`);
    expect((await t.boot()).conversations).toEqual([]);
  });

  it('does not bring back by itself a chat the user deleted', async () => {
    await t.api('POST', '/api/imports', t.all(await t.read(await chatgpt())));
    await t.api('DELETE', '/api/conversations/import-conv-voyage');
    const p = await t.read(await chatgpt());
    expect(p.conversations.find((c) => c.id === 'conv-voyage').state).toBe('erased');
    await t.api('POST', '/api/imports', t.all(p, { conversations: ['conv-voyage'] })); // only because it was ticked
    expect((await t.chat('import-conv-voyage')).messages).toHaveLength(2);
  });
});

describe('Claude', () => {
  it('makes the projects again, with instructions, documents and chats, and proposes the memories', async () => {
    const p = await t.read(await claude());
    expect(p).toMatchObject({
      source: 'claude',
      projects: [{ name: 'Cours de maths', named: true, instructions: 'Réponds comme un professeur.', documents: [{ name: 'programme.md' }], conversations: 1 }],
      memories: ['Enseigne les mathématiques en sixième.', 'Préfère des réponses courtes.'],
      files: { present: 1, absent: 1 },
    });
    const { counts } = await t.api('POST', '/api/imports', t.all(p, { memories: [1] }));
    expect(counts).toMatchObject({ conversations: 2, projects: 1, documents: 1, files: 1, memories: 1 });
    const [project] = (await t.boot()).projects;
    expect(project).toMatchObject({ name: 'Cours de maths', description: 'Classe de sixième', system_prompt: 'Réponds comme un professeur.', documents: [{ filename: 'programme.md' }] });
    const c = await t.chat('import-11111111-aaaa-4aaa-8aaa-111111111111');
    expect(c.project_id).toBe(project.id);
    expect(c.messages[0].attachments).toMatchObject([{ name: 'notes.txt', textContent: 'Chapitre un : les fractions.' }, { name: 'schema.png' }]);
    expect(c.messages[1].content).toBe('Il parle des fractions.');

    // A memory waits for a yes: no model reads it before.
    const memory = await t.api('GET', '/api/proactive/memory');
    expect(memory.proposed).toMatchObject([{ content: 'Préfère des réponses courtes.', source_type: 'import' }]);
    await t.api('POST', '/api/chat/send', { content: 'Quelles réponses courtes préfères-tu ?', model: 'fake:m' });
    expect(systemOf(t.model.seen.at(-1))).not.toContain('Préfère des réponses courtes.');
  });

  it('is taken away as a whole, and says so in the history', async () => {
    const { id } = await t.api('POST', '/api/imports', t.all(await t.read(await claude()), { memories: [0, 1] }));
    const kept = (await t.api('POST', '/api/projects', { name: 'À moi' })).project;
    const { imports } = await t.api('DELETE', `/api/imports/${id}`);
    expect(imports[0]).toMatchObject({ id, undone_at: expect.stringMatching(/^20/) });
    const b = await t.boot();
    expect([b.conversations, b.projects.map((p) => p.id), b.memoryProposed]).toEqual([[], [kept.id], 0]);
    expect(t.srv.db.db.prepare('SELECT COUNT(*) AS n FROM project_documents').get().n).toBe(0);
    expect((await t.api('DELETE', `/api/imports/${id}`)).status_code).toBe(404);
    expect((await t.read(await claude())).conversations.every((c) => c.state === 'new')).toBe(true);
  });

  it('puts the chats where the user said', async () => {
    const p = await t.read(await claude());
    const other = p.conversations.find((c) => !c.group).id;
    await t.api('POST', '/api/imports', t.all(p, { projects: [...p.projects.map(({ key, name }) => ({ key, name })), { key: 'own-2', name: 'Divers' }], groups: { [other]: 'own-2' } }));
    const { projects, conversations } = await t.boot();
    expect(conversations.find((c) => c.id === `import-${other}`).project_id).toBe(projects.find((x) => x.name === 'Divers').id);
  });
});

describe('files that are not what they should be', () => {
  it('says in plain words that an archive is damaged, or is something else', async () => {
    const whole = await chatgpt();
    expect(await t.read(cut(whole))).toMatchObject({ status_code: 422, error: expect.stringContaining('abîmée ou incomplète') });
    expect(await t.read(await zipOf({ 'photo.txt': 'x' }))).toMatchObject({ status_code: 422, error: expect.stringContaining('Aucune discussion trouvée') });
    expect(await t.read(Buffer.from('bonjour'))).toMatchObject({ status_code: 422 });
    expect(t.left()).toEqual([]);
  });

  it('keeps what can be read when a part is damaged', async () => {
    const p = await t.read(damage(await chatgpt(), 'conversations-001.json'));
    expect(p.conversations.map((c) => c.id)).toEqual(['conv-recettes']);
    expect(p.skipped[0]).toMatchObject({ what: 'conversations-001.json', why: expect.stringContaining('abîmé') });
    expect((await t.read(await claude({ memories: '{"cassé' }))).skipped).toContainEqual({ what: 'memories.json', why: 'illisible' });
    // A conversations.json cut in the middle, without its archive.
    const text = JSON.stringify([trip, recipes()]);
    expect((await t.read(Buffer.from(text.slice(0, text.length - 300)))).conversations.map((c) => c.id)).toEqual(['conv-voyage']);
  });

  it('reads objects across any cut, and tolerates missing fields', async () => {
    const text = Buffer.from(JSON.stringify([{ a: '} " \\ é {' }, { b: [{ c: 1 }] }]));
    const bytes = (function* () {
      for (const b of text) yield Buffer.from([b]);
    })();
    const out = [];
    for await (const x of objectsOf(bytes)) out.push(x.value);
    expect(out).toEqual([{ a: '} " \\ é {' }, { b: [{ c: 1 }] }]);
    for (const c of [null, {}, { mapping: {} }, { mapping: { a: null }, id: 'x' }, { uuid: 'x', chat_messages: [null, {}] }, { uuid: 'x', chat_messages: [{ sender: 'human', content: [null, { type: 'text' }] }] }]) expect(readConversation(c)).toBe(null);
    // A loop in the tree does not hang.
    expect(readConversation({ id: 'l', current_node: 'a', mapping: { a: { parent: 'b', children: ['b'], message: { author: { role: 'user' }, content: { content_type: 'text', parts: ['x'] } } }, b: { parent: 'a', children: ['a'] } } }).messages).toHaveLength(1);
    expect(readMemories({ x: { uuid: 'abcdefghijkl', text: 'Aime le vélo en ville.' } })).toEqual(['Aime le vélo en ville.']);
  });

  it('stops a file that unpacks to more than it may', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'b.zip');
    fs.writeFileSync(file, await zipOf({ 'x.json': ' '.repeat(5_000_000) }));
    const zip = ZipFile.open(file);
    await expect(zip.bytes(zip.entries[0], 1_000_000)).rejects.toMatchObject({ tooLarge: true });
    expect((await zip.bytes(zip.entries[0], 6_000_000)).length).toBe(5_000_000);
    zip.close();
  });

  it('is for the computer only', async () => {
    const phone = await pairDevice(t.srv);
    expect((await rawRequest(t.srv.base, { method: 'GET', path: '/api/imports', headers: phone })).status).toBe(403);
    expect((await t.read(await claude(), { authorization: phone.authorization })).status_code).toBe(403);
  });
});
