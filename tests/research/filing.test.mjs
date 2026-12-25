// Everything of a study in one project: created at the launch when the user asks for it, moved in one go, and what
// stays when the study is deleted.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leaving, proposedName } from '../../src/components/studies/Filing.tsx';
import { markOf, projectOfStudy } from '../../server/research/filing.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of open.splice(0)) await close();
});

const PAGE = { title: 'Jardins', text: `${'Présentation. '.repeat(20)}La ville compte 42 jardins partagés. ${'Suite. '.repeat(20)}` };
const search = async () => ({ results: [{ title: 'Jardins', url: 'https://ville.exemple/jardins', snippet: 'Jardins partagés' }] });
const QUESTION = 'Combien de jardins partagés compte la ville ?';

async function boot() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel((r) =>
    /recherches web courtes/.test(r.messages.at(-1).content) ? 'jardins partagés ville' : 'La ville compte 42 jardins [S1].'
  );
  const srv = await startWithModel(model, { researchOptions: { search, read: async () => PAGE } });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const { api } = srv;
  const sql = srv.db.db;
  const launch = (p = {}) => api('POST', '/api/research', { question: QUESTION, level: 'quick', team: [{ role: 'researcher' }, { role: 'writer' }], ...p });
  const get = async (id) => (await api('GET', `/api/research/${id}`)).study;
  const study = async (p) => {
    const out = await launch(p);
    if (out.error) throw new Error(out.error);
    await until(async () => (await get(out.study.id)).status === 'done', 'done', 20_000);
    return get(out.study.id);
  };
  const project = async (name) => (await api('POST', '/api/projects', { name })).project.id;
  const files = async (id) => (await api('GET', `/api/files?project=${id}`)).files;
  const inside = async (id) => (await api('GET', `/api/projects/${id}`)).artifacts.map((a) => a.id).sort();
  const move = (id, project_id) => api('POST', `/api/research/${id}/project`, { project_id });
  /** What a later work of the study makes: it only says which study it comes from. */
  const prototype = (id, title = 'Prototype') => srv.db.upsertArtifact({ message_id: markOf(id), title, type: 'html', content: `<p>${title}</p>` });
  /** One of the files of the study, kept by the user. */
  const keep = async (s, projectId, name = 'rapport.docx') =>
    (await api('POST', `/api/files/${srv.research.made.last(markOf(s.id)).find((f) => f.name === name).id}/keep`, { projectId })).file;
  const documents = (id) => sql.prepare('SELECT id, filename FROM project_documents WHERE project_id = ?').all(id);
  return { srv, api, sql, launch, get, study, project, files, inside, move, prototype, keep, documents };
}

describe('at the launch', () => {
  it('a new project holds the study, its report, its files and what comes later, each of them once', async () => {
    const { srv, api, study, files, inside, prototype } = await boot();
    const told = vi.spyOn(srv.research, 'onProject');
    const s = await study({ new_project: '  Jardins de la ville ' });
    // Once at the launch, for the sidebar, then when the report is there.
    expect(told.mock.calls).toEqual([[s.project_id], [s.project_id]]);
    const { projects } = await api('GET', '/api/projects');
    expect(projects.map((p) => p.name)).toEqual(['Jardins de la ville']);
    expect(s.project_id).toBe(projects[0].id);
    expect(await inside(s.project_id)).toEqual([s.artifact_id]);
    const later = prototype(s.id);
    expect(await inside(s.project_id)).toEqual([s.artifact_id, later.id].sort());
    const names = (await files(s.project_id)).map((f) => f.name);
    expect(names).toContain('rapport.docx');
    expect(new Set(names).size).toBe(names.length);
    // The report made again is a new version of the same one.
    srv.research._finish(s.id, 'done');
    expect(await inside(s.project_id)).toEqual([s.artifact_id, later.id].sort());
    expect((await api('GET', '/api/artifacts')).artifacts.every((a) => a.study_id === s.id && a.study_title === s.title)).toBe(true);
    expect((await api('GET', `/api/projects/${s.project_id}`)).journal.map((l) => l.event)).toContain('team_study_added');
  });

  it('no project is made without being asked for, nor when the study is not launched', async () => {
    const { srv, api, launch, study } = await boot();
    expect((await study()).project_id).toBe('');
    await launch({ start: false, new_project: 'Brouillon' });
    expect((await launch({ question: 'court', new_project: 'Trop court' })).error).toBeTruthy();
    expect((await launch({ documents: [{ name: 'vide.txt', content: ' ' }], new_project: 'Document vide' })).error).toBeTruthy();
    // Nobody can work: the study is not launched.
    vi.spyOn(srv.research, 'defaultModel').mockReturnValue('');
    expect((await launch({ new_project: 'Sans modèle' })).status_code).toBe(409);
    expect((await api('GET', '/api/projects')).projects).toEqual([]);
  });

  it('a project that cannot be created does not lose the study, and the journal says it', async () => {
    const { srv, api, study } = await boot();
    vi.spyOn(srv.db, 'saveProject').mockImplementation(() => {
      throw new Error('disk full');
    });
    const s = await study({ new_project: 'Jardins' });
    expect(s).toMatchObject({ status: 'done', project_id: '' });
    expect(s.events.find((e) => e.kind === 'error').body).toMatch(/« Jardins » n’a pas pu être créé/);
    expect(s.events.map((e) => e.body).join()).not.toContain('disk full');
    vi.restoreAllMocks();
    expect((await api('GET', '/api/projects')).projects).toEqual([]);
  });
});

describe('another project', () => {
  it('takes every result of the study, and nothing of another one', async () => {
    const { sql, api, study, project, files, inside, move, prototype, keep, documents } = await boot();
    const [a, b] = [await project('Départ'), await project('Arrivée')];
    const [s, other] = [await study({ project_id: a }), await study({ project_id: a })];
    const made = [s, other].map((x) => prototype(x.id));
    const kept = [await keep(s, a), await keep(other, a, 'rapport.pdf')];
    // A document of the user with the name of a file of the study: it was there first, it is not a result.
    sql
      .prepare(
        "INSERT INTO project_documents (id, project_id, filename, content, created_at) VALUES ('mine', ?, 'rapport.docx', 'À moi', '2020-01-01T00:00:00.000Z')"
      )
      .run(a);
    expect(documents(a)).toHaveLength(3);

    expect((await move(s.id, b)).study.project_id).toBe(b);
    expect(await inside(b)).toEqual([s.artifact_id, made[0].id].sort());
    expect(await inside(a)).toEqual([other.artifact_id, made[1].id].sort());
    expect((await files(b)).every((f) => f.origin.id === s.id)).toBe(true);
    expect((await files(b)).map((f) => f.id)).toContain(kept[0].id);
    expect((await files(a)).every((f) => f.origin.id === other.id)).toBe(true);
    expect(documents(b).map((d) => d.filename)).toEqual(['rapport.docx']);
    expect(
      documents(a)
        .map((d) => d.filename)
        .sort()
    ).toEqual(['rapport.docx', 'rapport.pdf']);
    expect(documents(a).map((d) => d.id)).toContain('mine');
    // What the models search moved with the document.
    const [doc] = documents(b);
    const places = sql.prepare('SELECT DISTINCT project_id FROM project_chunks WHERE document_id = ?').all(doc.id);
    expect(places.map((c) => c.project_id)).toEqual([b]);
    // And what is made from now on goes to the new one.
    expect(prototype(s.id, 'Présentation').project_id).toBe(b);
    const said = async (id) => (await api('GET', `/api/projects/${id}`)).journal.map((l) => l.event);
    expect(await said(a)).toContain('team_study_removed');
    expect(await said(b)).toContain('team_study_added');
  });

  it('moves all or nothing', async () => {
    const { srv, sql, study, project, inside, move, keep, documents, get } = await boot();
    const [a, b] = [await project('Départ'), await project('Arrivée')];
    const s = await study({ project_id: a });
    const file = await keep(s, a);
    vi.spyOn(srv.db, 'logProject').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect((await move(s.id, b)).error).toBeTruthy();
    expect((await get(s.id)).project_id).toBe(a);
    expect(await inside(a)).toEqual([s.artifact_id]);
    expect(await inside(b)).toEqual([]);
    expect(sql.prepare('SELECT project_id FROM kept_files WHERE id = ?').get(file.id).project_id).toBe(a);
    expect(documents(a)).toHaveLength(1);
  });

  it('a result the user put elsewhere stays there; a file already kept in the new project is not doubled', async () => {
    const { srv, study, project, files, inside, move, prototype, keep, documents } = await boot();
    const [a, b, c] = [await project('Départ'), await project('Arrivée'), await project('Ailleurs')];
    const s = await study({ project_id: a });
    const away = prototype(s.id);
    srv.db.db.prepare('UPDATE artifacts SET project_id = ? WHERE id = ?').run(c, away.id);
    await keep(s, a);
    await keep(s, b);
    await move(s.id, b);
    expect(await inside(c)).toEqual([away.id]);
    expect((await files(b)).filter((f) => f.name === 'rapport.docx')).toHaveLength(1);
    expect(documents(b)).toHaveLength(1);
    expect(documents(a)).toEqual([]);
    expect(await files(a)).toEqual([]);
  });

  it('out of every project: the results stay in the Library, and the choice about its documents is kept when it moves', async () => {
    const { study, project, files, inside, move, keep, documents, api, srv } = await boot();
    const [a, b] = [await project('Départ'), await project('Arrivée')];
    const s = await study({ project_id: a, use: { project: false } });
    const file = await keep(s, a);
    expect((await move(s.id, b)).study.use.project).toBe(false);
    await move(s.id, '');
    for (const id of [a, b]) {
      expect(await inside(id)).toEqual([]);
      expect(await files(id)).toEqual([]);
      expect(documents(id)).toEqual([]);
    }
    expect((await api('GET', '/api/files')).files.map((f) => f.id)).toContain(file.id);
    expect(srv.db.getArtifact(s.artifact_id).project_id).toBeNull();
    expect((await move(s.id, 'inconnu')).status_code).toBe(404);
  });

  it('a study made before results said where they come from moves too; a deleted project leaves it free', async () => {
    const { srv, api, sql, study, project, inside, move, get } = await boot();
    const [a, b] = [await project('Départ'), await project('Arrivée')];
    const s = await study({ project_id: a });
    sql.prepare("UPDATE artifacts SET message_id = '' WHERE id = ?").run(s.artifact_id);
    await move(s.id, b);
    expect(await inside(b)).toEqual([s.artifact_id]);
    await api('DELETE', `/api/projects/${b}`);
    expect((await get(s.id)).project_id).toBe('');
    expect(projectOfStudy(srv.db.db, s.id)).toBe('');
    expect((await api('POST', `/api/research/${s.id}/relaunch`)).error).toBeUndefined();
  });
});

describe('deleting the study', () => {
  it('says what goes and what stays, then leaves the kept results in the project', async () => {
    const { srv, api, study, project, files, inside, prototype, keep, get } = await boot();
    const a = await project('Départ');
    const done = await study({ project_id: a });
    const proto = prototype(done.id);
    const file = await keep(done, '');
    const s = await get(done.id);
    expect(s.results.artifacts.map((x) => x.title).sort()).toEqual([s.title, 'Prototype'].sort());
    expect(s.results.kept).toEqual(['rapport.docx']);
    expect(s.results.lost).toEqual(['rapport.pdf']);
    const said = leaving(s);
    expect(said).toMatch(/Effacés[^.]*son journal[^.]*rapport\.pdf/);
    expect(said).toMatch(/Restent[^]*Prototype[^]*rapport\.docx/);

    await api('DELETE', `/api/research/${s.id}`);
    expect(await inside(a)).toEqual([s.artifact_id, proto.id].sort());
    expect((await files(a)).map((f) => f.id)).toEqual([file.id]);
    expect(srv.db.getArtifact(proto.id)).toMatchObject({ origin_title: s.title, message_id: markOf(s.id) });
    expect((await api('GET', '/api/artifacts')).artifacts.every((x) => x.study_id === null)).toBe(true);
    expect((await api('GET', `/api/projects/${a}`)).journal[0]).toMatchObject({ event: 'team_study_deleted', subject: s.title });
  });
});

it('a name is proposed from the question', () => {
  expect(proposedName('Combien de jardins partagés compte la ville ? Et où ?')).toBe('Combien de jardins partagés compte la ville');
  expect(proposedName(`${'mot '.repeat(60)}fin`).length).toBeLessThanOrEqual(61);
  expect(proposedName('   ')).toBe('');
});
