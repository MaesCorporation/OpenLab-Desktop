// Projects: nothing is lost when a chat or a project goes, documents are cited, and a project travels in one file.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalDB, MIGRATIONS, SCHEMA_VERSION } from '../../server/db.mjs';
import { fakeModel, pairDevice, startWithModel, systemOf, until } from '../proactive/helpers.mjs';
import { appHeaders, rawRequest, tempDir } from '../security/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

const PAGE = '```html title="Page de garde"\n<main><h1>Première étude, essai</h1></main>\n```';

async function start(reply = () => 'ok') {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { onNotification: () => {}, proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30 } });
  open.push(() => srv.stop(), () => model.close());
  const { api } = srv;
  const project = async (p = {}) => (await api('POST', '/api/projects', { name: 'Première étude', ...p })).project;
  const ask = async (content, projectId, more = {}) => {
    await api('POST', '/api/chat/send', { content, model: 'fake:m', projectId, ...more });
    return srv.db.listConversations()[0];
  };
  const artifacts = async () => (await api('GET', '/api/artifacts')).artifacts;
  return { srv, api, model, project, ask, artifacts, detail: (id) => api('GET', `/api/projects/${id}`) };
}
const events = (d) => d.journal.map((l) => l.event);

describe('artifacts outlive their chat', () => {
  it('stays in its project, with all its versions, when the chat is deleted', async () => {
    const t = await start(() => PAGE);
    const p = await t.project();
    const conv = await t.ask('Fais une page', p.id);
    const [a] = await t.artifacts();
    expect(a).toMatchObject({ title: 'Page de garde', project_id: p.id, conversation_id: conv.id });
    await t.api('POST', '/api/artifacts', { id: a.id, content: '<main><h1>Deuxième version</h1></main>' });
    await t.api('DELETE', `/api/conversations/${conv.id}`);
    const [left] = await t.artifacts();
    expect(left).toMatchObject({ id: a.id, project_id: p.id, conversation_id: '', origin_title: conv.title, current_version: 2 });
    expect(left.versions.map((v) => v.content.includes('Deuxième'))).toEqual([false, true]);
    expect((await t.detail(p.id)).artifacts.map((x) => x.id)).toEqual([a.id]);
    // It can still be changed, and only the user erases it.
    await t.api('POST', '/api/artifacts', { id: a.id, content: '<main><h1>Troisième version</h1></main>' });
    expect((await t.artifacts())[0].current_version).toBe(3);
    expect((await t.api('DELETE', `/api/artifacts/${a.id}`)).artifacts).toEqual([]);
    expect(events(await t.detail(p.id))).toEqual(['artifact_deleted', 'artifact_updated', 'conversation_deleted', 'artifact_updated', 'artifact_added', 'conversation_added', 'created']);
  });

  it('without a project, it is kept among all the artifacts', async () => {
    const t = await start(() => PAGE);
    const conv = await t.ask('Fais une page', null);
    await t.api('DELETE', `/api/conversations/${conv.id}`);
    expect(await t.artifacts()).toMatchObject([{ project_id: null, conversation_id: '', origin_title: 'Fais une page' }]);
  });

  it('a database of version 20 keeps every artifact and every version', () => {
    const dir = tempDir();
    const old = new LocalDB(dir, { migrations: MIGRATIONS.filter((m) => m.version <= 20) });
    old.db.exec(`INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p', 'P', '2026-01-01', '2026-01-01');
      INSERT INTO conversations (id, title, project_id, created_at, updated_at) VALUES ('c', 'Dans P', 'p', '2026-01-01', '2026-01-01'), ('d', 'Projet effacé', 'gone', '2026-01-01', '2026-01-01');
      INSERT INTO artifacts (id, conversation_id, title, type, current_version, created_at, updated_at) VALUES ('a', 'c', 'A', 'html', 2, '2026-01-01', '2026-01-02'), ('b', 'd', 'B', 'svg', 1, '2026-01-01', '2026-01-01');
      INSERT INTO artifact_versions (id, artifact_id, version, content, created_at) VALUES ('a1', 'a', 1, 'un', '2026-01-01'), ('a2', 'a', 2, 'deux', '2026-01-02'), ('b1', 'b', 1, 'trois', '2026-01-01')`);
    old.close();
    const db = new LocalDB(dir);
    expect(db.getSchemaVersion()).toBe(SCHEMA_VERSION);
    expect(db.getArtifact('a')).toMatchObject({ project_id: 'p', current_version: 2, versions: [{ content: 'un' }, { content: 'deux' }] });
    expect(db.getArtifact('b')).toMatchObject({ project_id: null, versions: [{ content: 'trois' }] });
    db.deleteConversation('c');
    expect(db.getArtifact('a').versions).toHaveLength(2);
    db.deleteArtifact('a');
    expect(db.db.prepare("SELECT COUNT(*) AS n FROM artifact_versions WHERE artifact_id = 'a'").get().n).toBe(0);
    db.close();
  });
});

describe('what a project gathers', () => {
  it('chats, agents and artifacts come in and go out, without a copy and without a loss', async () => {
    const t = await start(() => PAGE);
    const p = await t.project({ goal: 'Comparer trois modèles', color: 'blue' });
    expect(p).toMatchObject({ goal: 'Comparer trois modèles', status: 'active', color: 'blue' });
    const conv = await t.ask('Fais une page', null);
    const { agent } = await t.api('POST', '/api/proactive/agents', { name: 'Veilleur', model: 'fake:m' });
    const at = t.srv.db.getConversation(conv.id).updated_at;
    await t.api('POST', `/api/projects/${p.id}/attach`, { kind: 'conversation', ref: conv.id });
    const d = await t.api('POST', `/api/projects/${p.id}/attach`, { kind: 'agent', ref: agent.id });
    expect(d.conversations).toMatchObject([{ id: conv.id }]);
    expect(d.artifacts).toHaveLength(1); // it followed its chat
    expect(t.srv.db.getConversation(conv.id)).toMatchObject({ updated_at: at, messages: [{}, {}] });
    const boot = await t.api('GET', '/api/bootstrap');
    expect(boot.agents.find((a) => a.id === agent.id).project_ids).toEqual([p.id]);
    expect(boot.conversations.some((c) => c.agent_id === agent.id)).toBe(true); // still among the recent chats
    expect((await t.api('POST', `/api/projects/${p.id}/attach`, { kind: 'conversation', ref: agent.conversation_id })).status_code).toBe(400);

    await t.api('POST', `/api/projects/${p.id}/decisions`, { text: 'On garde le modèle local.' });
    expect((await t.detail(p.id)).journal[0]).toMatchObject({ event: 'decision', detail: 'On garde le modèle local.' });

    await t.api('DELETE', `/api/projects/${p.id}`);
    const after = await t.api('GET', '/api/bootstrap');
    expect(after.projects).toEqual([]);
    expect(after.conversations.find((c) => c.id === conv.id)).toMatchObject({ project_id: null });
    expect(after.artifacts).toMatchObject([{ project_id: null }]);
    expect(after.agents.find((a) => a.id === agent.id).project_ids).toEqual([]);
  });

  it('keeps the fields that are not given, and refuses what does not exist', async () => {
    const t = await start();
    const p = await t.project({ system_prompt: 'Réponds en vers.', goal: 'G' });
    const { project } = await t.api('POST', '/api/projects', { id: p.id, name: 'Autre nom', status: 'done' });
    expect(project).toMatchObject({ name: 'Autre nom', status: 'done', system_prompt: 'Réponds en vers.', goal: 'G' });
    expect((await t.api('POST', '/api/projects', { id: p.id, name: 'x', color: 'url(http://x)' })).status_code).toBe(400);
    const conv = await t.ask('Bonjour', null);
    expect((await t.api('POST', `/api/conversations/${conv.id}`, { project_id: 'rien' })).status_code).toBe(404);
    expect((await t.detail('rien')).status_code).toBe(404);
  });
});

describe('documents', () => {
  it('an answer says which documents were given to the model, and they can be opened', async () => {
    const t = await start();
    const p = await t.project();
    await t.api('POST', `/api/projects/${p.id}/documents`, { filename: 'tarifs.txt', content: 'Le forfait Atelier coûte 42 euros par mois.' });
    const conv = await t.ask('Combien coûte le forfait Atelier ?', p.id);
    expect(systemOf(t.model.seen.at(-1))).toContain('42 euros');
    const [source] = t.srv.db.getConversation(conv.id).messages.at(-1).meta.documents;
    expect(source).toMatchObject({ title: 'tarifs.txt', excerpt: expect.stringContaining('42 euros') });
    expect((await t.api('GET', `/api/documents/${source.id}`)).document.content).toContain('42 euros');
  });

  it('one kept away from the models is never given to them, a note changes in place', async () => {
    const t = await start();
    const p = await t.project();
    const d = await t.api('POST', `/api/projects/${p.id}/notes`, { title: 'Code du portail', content: 'Le code du portail est jonquille.' });
    const [note] = d.project.documents;
    expect(note).toMatchObject({ filename: 'Code du portail', in_context: true });
    await t.api('POST', `/api/projects/${p.id}/notes`, { id: note.id, title: 'Code du portail', content: 'Le code du portail est tournesol.' });
    const conv = await t.ask('Quel est le code du portail ?', p.id);
    expect(systemOf(t.model.seen.at(-1))).toMatch(/tournesol/);
    expect(systemOf(t.model.seen.at(-1))).not.toMatch(/jonquille/);
    await t.api('POST', `/api/documents/${note.id}`, { in_context: false });
    await t.ask('Quel est le code du portail ?', p.id, { conversationId: conv.id });
    expect(systemOf(t.model.seen.at(-1))).not.toMatch(/tournesol/);
    expect(t.srv.db.getConversation(conv.id).messages.at(-1).meta?.documents).toBeUndefined();
  });

  it('an artifact named in a question is read, from another chat of the same project only', async () => {
    const t = await start(() => PAGE);
    const p = await t.project();
    await t.ask('Fais une page', p.id);
    const [a] = await t.artifacts();
    await t.ask('Relis « Page de garde »', p.id);
    expect(systemOf(t.model.seen.at(-1))).toContain('<h1>Première étude, essai</h1>');
    expect(systemOf(t.model.seen.at(-1))).toContain(`id="${a.id}"`);
    await t.ask('Relis « Page de garde » encore', null);
    expect(systemOf(t.model.seen.at(-1))).not.toContain('<h1>Première étude, essai</h1>');
  });
});

describe('a project in one file', () => {
  const fill = async (t) => {
    const p = await t.project({ goal: 'Comparer', system_prompt: 'Réponds court.' });
    await t.api('POST', `/api/projects/${p.id}/documents`, { filename: 'tarifs.txt', content: 'Le forfait Atelier coûte 42 euros par mois.' });
    await t.ask(`Combien coûte le forfait Atelier ? Ma clé est ${['sk', 'ant', 'api03', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-')}`, p.id);
    const { study } = await t.api('POST', `/api/projects/${p.id}/studies`, { title: 'Étude', question: 'Q ?', models: ['fake:m'], cases: [{ prompt: 'Dis ok', check: 'contains', expected: 'Page' }] });
    await t.api('POST', `/api/studies/${study.id}/start`);
    await until(async () => (await t.api('GET', `/api/studies/${study.id}`)).study.status === 'done', 'study');
    return { p, study };
  };

  it('goes out without a secret, and comes back whole after a preview', async () => {
    const t = await start(() => PAGE);
    const { p, study } = await fill(t);
    const { filename, data } = await t.api('GET', `/api/projects/${p.id}/export`);
    expect(filename).toBe('premiere-etude.openlab.json');
    const file = JSON.stringify(data);
    expect(file).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789');
    expect(file).not.toContain(t.srv.dataDir.replaceAll('\\', '\\\\'));

    const before = (await t.api('GET', '/api/bootstrap')).projects.length;
    const shown = await t.api('POST', '/api/projects/preview', { file });
    expect(shown).toMatchObject({ project: { name: 'Première étude', goal: 'Comparer', system_prompt: 'Réponds court.' }, documents: [{ title: 'tarifs.txt' }], conversations: [{ messages: 2 }], artifacts: [{ title: 'Page de garde', versions: 1 }], studies: [{ title: 'Étude', answers: 1, frozen: true }], skipped: [] });
    expect((await t.api('GET', '/api/bootstrap')).projects).toHaveLength(before); // nothing written yet

    const { id } = await t.api('POST', '/api/projects/import', { token: shown.token, name: 'Copie' });
    const copy = await t.detail(id);
    expect(copy.project).toMatchObject({ name: 'Copie', goal: 'Comparer' });
    expect(copy.conversations).toHaveLength(1);
    const message = t.srv.db.getConversation(copy.conversations[0].id).messages.at(-1);
    expect(message.meta.documents[0].id).toBe(copy.project.documents[0].id); // the source opens the new document
    expect(copy.artifacts[0]).toMatchObject({ conversation_id: copy.conversations[0].id, project_id: id });
    const back = (await t.api('GET', `/api/studies/${copy.studies[0].id}`)).study;
    const first = (await t.api('GET', `/api/studies/${study.id}`)).study;
    expect(back.frozen_hash).toBe(first.frozen_hash);
    expect(back.measures[0]).toEqual(first.measures[0]);
    expect((await t.detail(p.id)).conversations).toHaveLength(1); // the first one did not move
    expect((await t.api('POST', '/api/projects/import', { token: shown.token })).status_code).toBe(410);
  });

  it('takes only what was chosen, and explains what it cannot read', async () => {
    const t = await start(() => PAGE);
    const { p } = await fill(t);
    const { data } = await t.api('GET', `/api/projects/${p.id}/export`);
    data.conversations.push({ title: 'Cassée', messages: 'non' });
    data.artifacts.push({ title: 'Programme', type: 'exe', versions: [{ content: 'MZ' }] });
    data.studies[0].definition = data.studies[0].definition.replace('Q ?', 'Autre ?'); // changed after the fact
    const shown = await t.api('POST', '/api/projects/preview', { file: JSON.stringify(data) });
    expect(shown.skipped.map((s) => s.what)).toEqual(['Cassée', 'Programme', 'Étude']);
    const { id } = await t.api('POST', '/api/projects/import', { token: shown.token, parts: ['documents'] });
    const copy = await t.detail(id);
    expect([copy.project.documents.length, copy.conversations.length, copy.artifacts.length, copy.studies.length]).toEqual([1, 0, 0, 0]);
    for (const file of ['{', '[]', '{"format":"autre"}', JSON.stringify({ ...data, version: 99 })]) expect((await t.api('POST', '/api/projects/preview', { file })).status_code).toBe(422);
  });

  it('is for the computer only', async () => {
    const t = await start();
    const p = await t.project();
    const phone = await pairDevice(t.srv);
    expect((await rawRequest(t.srv.base, { method: 'GET', path: `/api/projects/${p.id}/export`, headers: phone })).status).toBe(403);
    expect((await rawRequest(t.srv.base, { method: 'POST', path: '/api/projects/preview', headers: phone, body: { file: '{}' } })).status).toBe(403);
    expect((await rawRequest(t.srv.base, { method: 'GET', path: `/api/projects/${p.id}`, headers: phone })).status).toBe(200);
  });
});

it('a voice note keeps its sound, and the sound goes with the note', async () => {
  const t = await start();
  const p = await t.project();
  const id = '6f1b8a52-3c44-4a0e-9d1e-0c7a5b1f2e33';
  const note = (more) => t.api('POST', `/api/projects/${p.id}/notes`, { title: 'Réunion', content: 'Rappeler lundi.', ...more });
  expect((await note({ audio_id: id })).status_code).toBe(400); // the sound never came
  await fetch(`${t.srv.base}/api/attachments/original/${id}`, { method: 'POST', headers: { ...appHeaders, 'Content-Type': 'application/octet-stream' }, body: Buffer.from('RIFF') });
  const [doc] = (await note({ audio_id: id })).project.documents;
  expect(doc.audio_id).toBe(id);
  await note({ id: doc.id, content: 'Rappeler mardi.' }); // corrected: the sound stays
  expect((await t.detail(p.id)).project.documents[0].audio_id).toBe(id);
  const sound = async () => (await fetch(`${t.srv.base}/api/attachments/original/${id}`, { headers: appHeaders })).status;
  expect(await sound()).toBe(200);
  await t.api('DELETE', `/api/documents/${doc.id}`);
  expect(await sound()).toBe(404);
});
