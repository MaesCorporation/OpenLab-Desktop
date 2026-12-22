// The files of OpenLab in one place: changed into new versions, found by their words, told to the model, opened from an archive.
import crypto from 'node:crypto';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { writeXlsx } from '../../server/files/write.mjs';
import { fakeModel, startWithModel } from '../proactive/helpers.mjs';
import { appHeaders } from '../security/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const start = async (reply = () => 'Bien reçu.') => {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model);
  open.push(
    () => srv.close(),
    () => model.close()
  );
  return { ...srv, model };
};
/** A file sent with a message, its bytes kept, as the window does. */
const send = async (srv, content, files, conversationId) => {
  const attachments = [];
  for (const [name, data, textContent] of files) {
    const id = crypto.randomUUID();
    await fetch(`${srv.base}/api/attachments/original/${id}`, {
      method: 'POST',
      headers: { ...appHeaders, 'content-type': 'application/octet-stream' },
      body: data,
    });
    attachments.push({ id, name, type: '', size: data.length, stored: true, ...(textContent ? { textContent } : {}) });
  }
  await srv.api('POST', '/api/chat/send', { content, model: 'fake:m', attachments, ...(conversationId ? { conversationId } : {}) });
  const conv = srv.db.getConversation(srv.db.listConversations(1)[0].id);
  return { conv, ids: attachments.map((a) => a.id) };
};
const read = async (srv, id, query = '') => Buffer.from(await (await fetch(`${srv.base}/api/files/${id}${query}`, { headers: appHeaders })).arrayBuffer());
const sales = () => writeXlsx([{ name: 'Ventes', rows: [['Mois', 'Montant'], ['Mars', 10], ['Avril', 20], ['Total', { formula: 'SUM(B2:B3)' }]] }]); // prettier-ignore

describe('the files of OpenLab', () => {
  it('a joined workbook is opened, changed into a new version, and the model is told', async () => {
    const srv = await start();
    const { conv, ids } = await send(srv, 'Voici', [['ventes.xlsx', await sales(), '| Mois | Montant |']]);
    const [id] = ids;
    expect((await srv.api('GET', `/api/files/${id}/preview`)).preview.sheets[0].f).toEqual({ '3,1': '=SOMME(B2:B3)' });
    // A try writes nothing.
    const ops = [{ op: 'cell', sheet: 0, r: 1, c: 1, v: '100' }];
    expect((await srv.api('POST', `/api/files/${id}/try`, { ops })).preview.sheets[0].rows[3][1]).toBe(120);
    expect((await srv.api('GET', `/api/files/${id}/about`)).file.versions).toHaveLength(1);
    const { file } = await srv.api('POST', `/api/files/${id}/edit`, { ops });
    expect(file).toMatchObject({ name: 'ventes.xlsx', version: 2, by_user: true, origin: { kind: 'chat', id: conv.id } });
    // The original is as it was; the message shows the changed copy.
    expect((await srv.api('GET', `/api/files/${id}/preview`)).preview.sheets[0].rows[3][1]).toBe(30);
    expect(srv.db.getConversation(conv.id).messages[0].meta.files).toEqual([{ id: file.id, name: 'ventes.xlsx', size: file.size, version: 2, edited: true }]);
    const about = (await srv.api('GET', `/api/files/${file.id}/about`)).file;
    expect(about.versions.map((v) => [v.version, v.by_user])).toEqual([[1, true], [2, true]]); // prettier-ignore
    expect(about.journal[0].action).toBe('changed');
    // One line in the Library: the last version.
    expect((await srv.api('GET', '/api/files')).files.map((f) => [f.name, f.version])).toEqual([['ventes.xlsx', 2]]);
    await send(srv, 'Et maintenant ?', [], conv.id);
    const asked = srv.model.seen.at(-1).messages.at(-1).content;
    expect(asked).toContain('ventes.xlsx (version 2)');
    expect(asked).toContain('| Total | 120 |');
    // Told once: the next question does not say it again.
    await send(srv, 'Merci', [], conv.id);
    expect(srv.model.seen.at(-1).messages.at(-1).content).not.toContain('version 2');
    // The first version comes back, as a third one.
    expect((await srv.api('POST', `/api/files/${id}/restore`)).file.version).toBe(3);
    expect((await srv.api('POST', `/api/files/${id}/restore`)).file.version).toBe(3);
  });

  it('finds a file by its words, by its kind and by its origin', async () => {
    const srv = await start();
    await send(srv, 'Voici', [
      ['ventes.xlsx', await sales(), 'x'],
      ['lettre.txt', Buffer.from('Le vélo d’Élodie est réparé.'), 'x'],
    ]);
    const list = async (q) => (await srv.api('GET', `/api/files?${new URLSearchParams(q)}`)).files;
    expect((await list({ q: 'elodie vélo' })).map((f) => f.name)).toEqual(['lettre.txt']);
    expect((await list({ q: 'elodie' }))[0].snippet).toContain('Élodie');
    expect((await list({ q: 'avril' })).map((f) => f.name)).toEqual(['ventes.xlsx']);
    expect((await list({ family: 'table' })).map((f) => f.name)).toEqual(['ventes.xlsx']);
    expect(await list({ origin: 'study' })).toEqual([]);
    expect(await list({ q: 'introuvable' })).toEqual([]);
  });

  it('exports, keeps in a project, and the document of the project follows its file', async () => {
    const srv = await start();
    const { ids } = await send(srv, 'Voici', [['ventes.xlsx', await sales(), 'x']]);
    expect((await read(srv, ids[0], '/export?to=csv')).toString()).toContain('Total;30');
    expect((await read(srv, ids[0], '/export?to=pdf')).subarray(0, 5).toString()).toBe('%PDF-');
    const { project } = await srv.api('POST', '/api/projects', { name: 'Vélos' });
    const { file } = await srv.api('POST', `/api/files/${ids[0]}/keep`, { projectId: project.id });
    const docs = async () => (await srv.api('GET', '/api/projects')).projects[0].documents;
    expect(await docs()).toMatchObject([{ filename: 'ventes.xlsx', file_id: file.id }]);
    const changed = (await srv.api('POST', `/api/files/${file.id}/edit`, { ops: [{ op: 'cell', sheet: 0, r: 1, c: 0, v: 'Septembre' }] })).file;
    expect(await docs()).toMatchObject([{ filename: 'ventes.xlsx', file_id: changed.id }]);
    expect(srv.db.db.prepare('SELECT content FROM project_documents').get().content).toContain('Septembre');
    expect((await srv.api('GET', `/api/files?project=${project.id}`)).files).toHaveLength(1);
  });

  it('keeps the file of a document added to a project, and takes it away with it', async () => {
    const srv = await start();
    const { project } = await srv.api('POST', '/api/projects', { name: 'Vélos' });
    const { document } = await srv.api('POST', `/api/projects/${project.id}/documents`, {
      filename: 'ventes.xlsx',
      dataBase64: (await sales()).toString('base64'),
    });
    const [f] = (await srv.api('GET', '/api/files')).files;
    expect(f).toMatchObject({ name: 'ventes.xlsx', origin: { kind: 'project', project: 'Vélos' } });
    await srv.api('DELETE', `/api/documents/${document.id}`);
    expect((await srv.api('GET', '/api/files')).files).toEqual([]);
  });

  it('opens one file of an archive, and refuses what is not in it', async () => {
    const srv = await start();
    const zip = new JSZip().file('dossier/notes.txt', 'Bonjour').file('t.csv', 'a;b\n1;2');
    const { ids } = await send(srv, 'Voici', [['tout.zip', await zip.generateAsync({ type: 'nodebuffer' }), 'x']]);
    expect((await srv.api('GET', `/api/files/${ids[0]}/preview`)).preview).toMatchObject({
      kind: 'list',
      open: true,
      files: [{ name: 'dossier/notes.txt', size: 7 }, { name: 't.csv' }],
    });
    expect((await srv.api('GET', `/api/files/${ids[0]}/preview?entry=t.csv`)).preview.sheets[0].rows).toEqual([['a', 'b'], ['1', '2']]); // prettier-ignore
    expect((await read(srv, ids[0], '/entry?name=dossier/notes.txt')).toString()).toBe('Bonjour');
    expect((await fetch(`${srv.base}/api/files/${ids[0]}/entry?name=../secret`, { headers: appHeaders })).status).toBe(404);
  });

  it('deletes a file with its versions; the message no longer shows it', async () => {
    const srv = await start();
    const { conv, ids } = await send(srv, 'Voici', [['n.txt', Buffer.from('un'), 'un']]);
    const { file } = await srv.api('POST', `/api/files/${ids[0]}/edit`, { ops: [{ op: 'text', text: 'deux' }] });
    expect((await srv.api('DELETE', `/api/files/${file.id}`)).files).toEqual([]);
    expect(srv.db.getConversation(conv.id).messages[0].meta.files).toEqual([]);
    for (const id of [file.id, ids[0]]) expect((await fetch(`${srv.base}/api/files/${id}`, { headers: appHeaders })).status).toBe(404);
  });

  it('a joined file kept in a project is one line of the Library, another of the same size stays', async () => {
    const srv = await start();
    const { projects } = await srv.api('POST', '/api/projects', { name: 'Atelier' });
    const { ids } = await send(srv, 'Voici', [
      ['un.txt', Buffer.from('abc'), 'abc'],
      ['deux.txt', Buffer.from('xyz'), 'xyz'],
    ]);
    await srv.api('POST', `/api/files/${ids[0]}/keep`, { projectId: projects[0].id });
    const { files } = await srv.api('GET', '/api/files');
    expect(files.map((f) => [f.name, f.from]).sort()).toEqual([
      ['deux.txt', 'joined'],
      ['un.txt', 'kept'],
    ]);
  });

  it('two versions of a table are compared cell by cell; a line put in the middle is one line, not all those below', async () => {
    const srv = await start();
    const { ids } = await send(srv, 'Voici', [['prix.csv', Buffer.from('Produit;Prix\nPain;1\nTarte;14\n'), 'x']]);
    const { file } = await srv.api('POST', `/api/files/${ids[0]}/edit`, { ops: [{ op: 'cell', sheet: 0, r: 2, c: 1, v: '15' }] });
    expect(await srv.api('GET', `/api/files/${file.id}/diff?from=${ids[0]}`)).toMatchObject({
      table: { changes: [{ kind: 'cell', where: 'B3', row: 'Tarte', column: 'Prix', before: '14', after: '15' }], more: 0, cut: false },
      lines: null,
    });
    const long = ['Produit;Prix', ...Array.from({ length: 30 }, (_, i) => `Produit ${i};${i}`)];
    const { ids: big } = await send(srv, 'Voici', [['long.csv', Buffer.from(long.join('\n')), 'x']]);
    const { file: next } = await srv.api('POST', `/api/files/${big[0]}/edit`, { ops: [{ op: 'addRow', sheet: 0, at: 1 }] });
    const { table } = await srv.api('GET', `/api/files/${next.id}/diff?from=${big[0]}`);
    expect(table.changes).toEqual([{ kind: 'row+', sheet: '', where: '2', values: [] }]);
  });

  it('gives its text, what changed between two versions, and runs a program only in the box', async () => {
    const srv = await start();
    const { ids } = await send(srv, 'Voici', [
      ['calcul.py', Buffer.from('print(1)\nprint(2)\n'), 'print(1)'],
      ['notes.md', Buffer.from('# Titre'), '# Titre'],
    ]);
    const { file } = await srv.api('POST', `/api/files/${ids[0]}/edit`, { ops: [{ op: 'text', text: 'print(1)\nprint(3)\n' }] });
    expect((await srv.api('GET', `/api/files/${file.id}/text`)).text).toContain('print(3)');
    const { lines } = await srv.api('GET', `/api/files/${file.id}/diff?from=${ids[0]}`);
    expect(lines.filter((l) => l.t !== ' ').map((l) => l.t + l.text)).toEqual(['-print(2)', '+print(3)']);
    expect(await srv.api('POST', `/api/files/${ids[1]}/run`)).toMatchObject({ status_code: 415 });
    // No box on this computer: refused, never run without it.
    srv.db.setSetting('sandbox', { enabled: false });
    const out = await srv.api('POST', `/api/files/${file.id}/run`);
    expect(out.runId || '').toBe('');
    expect(out.message || out.error).toMatch(/sable|sandbox/i);
  });

  it('a project keeps a picture or a scan as a file, and says that the models find nothing in it', async () => {
    const srv = await start();
    const { projects } = await srv.api('POST', '/api/projects', { name: 'Maison' });
    const { id } = projects.find((p) => p.name === 'Maison');
    const add = (filename, data) =>
      srv.api('POST', `/api/projects/${id}/documents`, { filename, mimeType: '', dataBase64: Buffer.from(data).toString('base64') });
    expect(await add('plan.png', [137, 80, 78, 71, 13, 10, 26, 10, 0, 0])).toMatchObject({ status_code: 200, document: null, why: expect.any(String) });
    expect((await add('ventes.xlsx', await sales())).document.chars).toBeGreaterThan(0);
    const { files } = await srv.api('GET', `/api/files?project=${id}`);
    expect(files.map((f) => f.name).sort()).toEqual(['plan.png', 'ventes.xlsx']);
  });

  it('says of a file that no model reads that a program can open it', async () => {
    const srv = await start();
    await send(srv, 'Regarde', [['gros.bin', Buffer.from([0, 1, 2])]]);
    expect(srv.model.seen.at(-1).messages.at(-1).content).toContain('entrees/gros.bin');
  });
});
