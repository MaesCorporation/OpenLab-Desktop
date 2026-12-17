// Phase 10: the memory lives in Markdown files the user can read, edit, move and take away.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { LocalDB } from '../../server/db.mjs';
import { MemoryStore } from '../../server/proactive/memory.mjs';
import { dayOf, readable, Workspace } from '../../server/workspace/workspace.mjs';
import { goalEntry, parseEntries, visible } from '../../server/workspace/markdown.mjs';
import { listBackups } from '../../server/storage/backups.mjs';
import { tempDir } from '../security/helpers.mjs';
import { fakeModel, pairDevice, startWithModel, systemOf, until } from './helpers.mjs';
import { rawRequest } from '../security/helpers.mjs';

const SECRET = 'sk-abcdefghijklmnopqrstuvwxyz0123';
let db;
let ws;
let memory;
const open = [];
/** Saved by hand, and noticed even within the same millisecond. */
const edit = (file, change) => {
  const p = path.join(ws.root, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const text = fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : '';
  fs.writeFileSync(p, typeof change === 'function' ? change(text) : change);
  const t = new Date(Date.now() + Math.random() * 100_000);
  fs.utimesSync(p, t, t);
};
const read = (file) => fs.readFileSync(path.join(ws.root, file), 'utf-8');
const contents = () =>
  memory
    .memories()
    .map((m) => m.content)
    .sort();
function connect(dir) {
  db = new LocalDB(dir);
  ws = new Workspace({ db, secrets: () => ['known-secret-value'] });
  memory = new MemoryStore({ db, secrets: () => ['known-secret-value'], workspace: ws });
}

beforeEach(() => connect(tempDir()));
afterEach(async () => {
  try {
    db.close();
  } catch {
    // closed by the test
  }
  for (const close of open.splice(0)) await close();
});

describe('migration', () => {
  it('writes the files from the database after a copy, and goes back without losing anything', () => {
    const plain = new MemoryStore({ db });
    plain.remember({ content: 'Préfère les réponses courtes', kind: 'preference' });
    const g = plain.saveGoal({ title: 'Ouvrir la boutique', description: 'Première vente\nAvant Noël', priority: 2 });
    plain.saveItem({ title: 'Relancer', goal_id: g.id });
    ws.init();
    expect(listBackups(db.dataDir).some((b) => b.reason === 'pre-markdown')).toBe(true);
    expect(read('MEMORY.md')).toMatch(/^- Préfère les réponses courtes <!-- mem:\w{8} kind:preference/m);
    expect(read('GOALS.md')).toMatch(/^- \[ \] Ouvrir la boutique <!-- goal:.*-->\n {2}Première vente\n {2}Avant Noël$/m);
    expect(['USER.md', 'HEARTBEAT.md'].every((f) => fs.existsSync(path.join(ws.root, f)))).toBe(true);

    edit('MEMORY.md', (t) => `${t}- Ajouté à la main\n`);
    ws.disable();
    expect(
      new MemoryStore({ db })
        .memories()
        .map((m) => m.content)
        .sort()
    ).toEqual(['Ajouté à la main', 'Préfère les réponses courtes']);
    expect(memory.goals()[0]).toMatchObject({ title: 'Ouvrir la boutique', description: 'Première vente\nAvant Noël', priority: 2 });
    memory.remember({ content: 'Pendant la pause des fichiers' });
    expect(read('MEMORY.md')).not.toContain('Pendant la pause');
    ws.enable();
    expect(read('MEMORY.md')).toContain('Pendant la pause');
    expect(contents()).toHaveLength(3);
    expect(memory.items()[0].goal_title).toBe('Ouvrir la boutique');
  });

  it('a second start changes nothing, however many times the files are looked at', () => {
    ws.init();
    memory.remember({ content: 'un fait' });
    memory.saveGoal({ title: 'un but' });
    const before = read('MEMORY.md');
    const goals = read('GOALS.md');
    for (let i = 0; i < 4; i++) ws.sync();
    expect(read('MEMORY.md')).toBe(before);
    expect(read('GOALS.md')).toBe(goals);
    expect(before.match(/un fait/g)).toHaveLength(1);
    ws.init();
    ws.sync({ force: true });
    expect(read('MEMORY.md')).toBe(before);
    expect(contents()).toEqual(['un fait']);
  });
});

describe('edited by hand', () => {
  beforeEach(() => ws.init());

  it('adds, corrects and deletes, and leaves the rest of the file alone', () => {
    const a = memory.remember({ content: 'Le client est Dupont' });
    memory.remember({ content: 'À oublier' });
    edit(
      'MEMORY.md',
      (t) =>
        `${t.replace('Dupont', 'Martin').replace(/^.*À oublier.*\n/m, '')}\n## Travail\n\nJe travaille le matin\n* Deux écrans\n\n\`\`\`\npas une mémoire\n\`\`\`\n`
    );
    expect(contents()).toEqual(['Deux écrans', 'Je travaille le matin', 'Le client est Martin']);
    expect(memory.memories().find((m) => m.id === a.id).content).toBe('Le client est Martin');
    expect(JSON.stringify(db.db.prepare('SELECT * FROM memories').all())).not.toContain('À oublier');
    const text = read('MEMORY.md');
    expect(text).toContain('## Travail');
    expect(text).toContain('pas une mémoire');
    expect(text.indexOf('Martin')).toBeLessThan(text.indexOf('## Travail'));
  });

  it('a ticked goal is reached, an unticked one starts again', () => {
    const g = memory.saveGoal({ title: 'Écrire le livre' });
    edit('GOALS.md', (t) => t.replace('- [ ] Écrire', '- [x] Écrire'));
    expect(memory.goals()[0]).toMatchObject({ id: g.id, status: 'completed' });
    edit('GOALS.md', (t) => t.replace('- [x] Écrire', '- [ ] Écrire'));
    expect(memory.goals()[0]).toMatchObject({ id: g.id, status: 'active', completed_at: null });
    edit('GOALS.md', (t) => `${t}- Nouveau but\n  sa description\n`);
    expect(memory.goals().find((x) => x.title === 'Nouveau but').description).toBe('sa description');
    memory.saveGoal({ id: g.id, status: 'paused' });
    expect(goalEntry(parseEntries(read('GOALS.md'), 'goal').entries[0]).status).toBe('paused');
  });

  it('a change on each side at the same time loses nothing', () => {
    const a = memory.remember({ content: 'version de départ' });
    memory.remember({ content: 'autre' });
    // OpenLab stopped between the database and the file.
    db.db.prepare('UPDATE memories SET content = ? WHERE id = ?').run('version d’OpenLab', a.id);
    db.db
      .prepare("INSERT INTO memories (id, kind, content, status, created_at, updated_at) VALUES ('11111111-0000', 'fact', 'ajout d’OpenLab', 'active', ?, ?)")
      .run(new Date().toISOString(), new Date().toISOString());
    edit('MEMORY.md', (t) => `${t.replace('version de départ', 'version du fichier')}- ajout du fichier\n`);
    expect(contents()).toEqual(['ajout du fichier', 'ajout d’OpenLab', 'autre', 'version du fichier']);
    expect(memory.memories({ proposed: true })).toMatchObject([{ content: 'version d’OpenLab', source_type: 'conflict' }]);
    for (const line of contents()) expect(read('MEMORY.md')).toContain(line);
  });

  it('a file saved while it is being merged is merged again, not overwritten', () => {
    memory.remember({ content: 'un' });
    const real = ws.readText.bind(ws);
    let n = 0;
    ws.readText = (f) => {
      const text = real(f);
      if (f === 'MEMORY.md' && ++n === 1) edit('MEMORY.md', (t) => `${t}- arrivé au dernier moment\n`);
      return text;
    };
    db.db.prepare('UPDATE memories SET content = ?').run('un, corrigé');
    ws.sync();
    ws.readText = real;
    ws.sync();
    expect(contents()).toEqual(['arrivé au dernier moment', 'un, corrigé']);
    expect(read('MEMORY.md')).toContain('arrivé au dernier moment');
  });

  it('a deleted or emptied file, or a missing folder, forgets nothing', () => {
    memory.remember({ content: 'précieux' });
    fs.rmSync(path.join(ws.root, 'MEMORY.md'));
    expect(contents()).toEqual(['précieux']);
    expect(read('MEMORY.md')).toContain('précieux');
    edit('MEMORY.md', '');
    expect(contents()).toEqual(['précieux']);
    const away = `${ws.root}-away`;
    fs.renameSync(ws.root, away);
    expect(ws.status().missing).toBe(true);
    memory.remember({ content: 'pendant l’absence' });
    expect(fs.existsSync(ws.root)).toBe(false);
    fs.renameSync(away, ws.root);
    expect(contents()).toEqual(['pendant l’absence', 'précieux']);
    expect(read('MEMORY.md')).toContain('pendant l’absence');
  });

  it('a secret typed in a file is neither indexed, nor sent, nor searchable', () => {
    edit('MEMORY.md', (t) => `${t}- la clé est ${SECRET}\n- un fait normal\n`);
    edit('USER.md', (t) => `${t}Mon mot de passe est known-secret-value\n`);
    expect(contents()).toEqual(['un fait normal']);
    expect(read('MEMORY.md')).toContain(SECRET); // it is the user's file
    expect(
      ws
        .status()
        .files.filter((f) => f.problem)
        .map((f) => f.path)
    ).toEqual(['MEMORY.md', 'USER.md']);
    const said = memory.context({ query: 'clé', cloud: false }).text;
    expect(said).not.toContain(SECRET);
    expect(said).not.toContain('known-secret-value');
    const all = JSON.stringify([
      db.db.prepare('SELECT * FROM workspace_files').all(),
      db.db.prepare('SELECT * FROM workspace_fts').all(),
      db.db.prepare('SELECT * FROM memories').all(),
    ]);
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain('known-secret-value');
    edit('MEMORY.md', (t) => t.replace(/^.*la clé.*\n/m, ''));
    contents();
    expect(ws.status().files.find((f) => f.path === 'MEMORY.md').problem).toBe('');
  });
});

describe('editor', () => {
  beforeEach(() => ws.init());

  it('refuses to save over a version it has not seen, and gives both', () => {
    const f = ws.open('USER.md');
    edit('USER.md', 'Écrit ailleurs\n');
    let err;
    try {
      ws.save('USER.md', 'Écrit ici\n', f.hash);
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ status: 409, data: { conflict: true, current: 'Écrit ailleurs\n' } });
    expect(read('USER.md')).toBe('Écrit ailleurs\n');
    expect(ws.save('USER.md', 'Écrit ici\n', err.data.hash).content).toBe('Écrit ici\n');
  });
  it('a line removed in the editor is forgotten', () => {
    memory.remember({ content: 'garder' });
    memory.remember({ content: 'retirer' });
    const f = ws.open('MEMORY.md');
    ws.save('MEMORY.md', f.content.replace(/^.*retirer.*\n/m, ''), f.hash);
    expect(contents()).toEqual(['garder']);
  });
  it('refuses secrets, and every path that is not a Markdown file of the folder', () => {
    const { hash } = ws.open('USER.md');
    expect(() => ws.save('USER.md', `clé ${SECRET}`, hash)).toThrow(/clé|key/);
    expect(read('USER.md')).not.toContain(SECRET);
    for (const p of ['../x.md', '/etc/x.md', 'C:/x.md', 'a/../../x.md', 'x.txt', '.git/x.md', '', 'a\\..\\..\\x.md', 'x.md\0.txt'])
      expect(() => ws.open(p), p).toThrow();
    const outside = path.join(tempDir(), 'secret.md');
    fs.writeFileSync(outside, 'dehors');
    try {
      fs.symlinkSync(path.dirname(outside), path.join(ws.root, 'lien'), 'junction');
    } catch {
      return; // links not allowed here
    }
    expect(() => ws.open('lien/secret.md')).toThrow();
    expect(ws.status().files.some((f) => f.path.startsWith('lien'))).toBe(false);
  });
});

describe('reading', () => {
  it('comments are taken out whole, and a long row of # does not block anything', () => {
    expect(visible('a<!-- x -->b')).toBe('ab');
    expect(visible('a<!<!-- x -->-- y -->b')).toBe('ab');
    expect(visible('a<!-- jamais fermé')).toBe('a<!-- jamais fermé');
    const t = Date.now();
    expect(readable(`${'#'.repeat(50_000)}!\nsuite`)).toContain('suite');
    expect(readable('# Titre\n\n## Autre\n')).toBe('');
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe('moving, searching, exporting', () => {
  beforeEach(() => ws.init());

  it('moves everything, and refuses a folder that holds something else', () => {
    memory.remember({ content: 'à déplacer' });
    ws.note('une note');
    const from = ws.root;
    const busy = tempDir();
    fs.writeFileSync(path.join(busy, 'photo.jpg'), 'x');
    expect(() => ws.move(busy)).toThrow(/vide|empty/);
    expect(() => ws.move(path.join(from, 'dedans'))).toThrow();
    const to = path.join(tempDir(), 'Mes notes');
    ws.move(to);
    expect(fs.existsSync(from)).toBe(false);
    expect(read('MEMORY.md')).toContain('à déplacer');
    expect(read(`memory/${dayOf()}.md`)).toMatch(/- \d\d:\d\d · une note\n$/);
    expect(contents()).toEqual(['à déplacer']);
  });

  it('a folder moved by hand is found again; another one is merged, not obeyed as deletions', () => {
    memory.remember({ content: 'le mien' });
    const away = path.join(tempDir(), 'ailleurs');
    fs.cpSync(ws.root, away, { recursive: true });
    fs.rmSync(ws.root, { recursive: true });
    fs.writeFileSync(path.join(away, 'MEMORY.md'), `${fs.readFileSync(path.join(away, 'MEMORY.md'), 'utf-8')}- ajouté là-bas\n`);
    ws.move(away);
    expect(contents()).toEqual(['ajouté là-bas', 'le mien']);

    const other = path.join(tempDir(), 'autre');
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, 'MEMORY.md'), '# Autre\n\n- venu d’un autre ordinateur\n');
    ws.move(other);
    expect(contents()).toEqual(['ajouté là-bas', 'le mien', 'venu d’un autre ordinateur']);
  });

  it('finds words in the files, also after the index is built again', () => {
    edit('USER.md', 'Je suis apiculteur à Nantes\n');
    ws.sync();
    expect(ws.search('apicul')[0]).toMatchObject({ path: 'USER.md' });
    db.db.prepare('DELETE FROM workspace_fts').run();
    db.db.prepare('DELETE FROM workspace_files').run();
    expect(ws.search('apicul')).toEqual([]);
    ws.rebuild();
    expect(ws.search('apicul')[0].snippet).toContain('apiculteur');
    expect(ws.search('"; DROP')).toEqual([]);
  });

  it('exports an archive, and imports one without replacing anything', async () => {
    memory.remember({ content: 'commun' });
    edit('USER.md', 'profil A\n');
    const zip = await ws.export();
    db.close();

    connect(tempDir());
    ws.init();
    memory.remember({ content: 'commun' });
    memory.remember({ content: 'seulement ici' });
    edit('USER.md', 'profil B\n');
    const { default: JSZip } = await import('jszip');
    const more = await JSZip.loadAsync(zip);
    more.file('MEMORY.md', `${await more.file('MEMORY.md').async('string')}- seulement là-bas\n`);
    more.file('agents/x/SOUL.md', 'calme');
    more.file('.cache/dehors.md', 'non');
    more.file('script.sh', 'non');
    more.file('memory/2026-01-01.md', `clé ${SECRET}`);
    const report = await ws.import(await more.generateAsync({ type: 'nodebuffer' }));
    expect(contents()).toEqual(['commun', 'seulement ici', 'seulement là-bas']);
    expect(read('USER.md')).toBe('profil B\n');
    expect(report.aside).toEqual([`USER.import-${dayOf()}.md`]);
    expect(report.added).toEqual(['agents/x/SOUL.md']);
    expect(report.refused).toEqual(expect.arrayContaining(['script.sh', 'memory/2026-01-01.md']));
    expect(report.refused).toContain('.cache/dehors.md');
    await expect(ws.import(Buffer.from('pas une archive'))).rejects.toThrow();
  });
});

describe('through the app', () => {
  it('what the user writes in USER.md changes the next answer, and paired devices cannot reach the files', async () => {
    const model = await fakeModel(() => 'ok');
    open.push(model.close);
    const srv = await startWithModel(model);
    open.push(srv.stop);
    const status = await srv.api('GET', '/api/proactive/workspace');
    expect(status).toMatchObject({ enabled: true, missing: false });
    const ask = async () => {
      const n = model.seen.length;
      await srv.api('POST', '/api/chat/send', { content: 'bonjour' });
      await until(() => model.seen.length > n, 'answer');
      return systemOf(model.seen.at(-1));
    };
    expect(await ask()).not.toContain('apiculteur');
    fs.writeFileSync(path.join(status.path, 'USER.md'), '# Profil\n\n<!-- note cachée -->\nJe suis apiculteur.\n');
    const said = await ask();
    expect(said).toContain('Je suis apiculteur.');
    expect(said).not.toContain('note cachée');

    const file = await srv.api('GET', '/api/proactive/workspace/file?path=USER.md');
    fs.writeFileSync(path.join(status.path, 'USER.md'), 'autre version\n');
    const conflict = await srv.api('POST', '/api/proactive/workspace/file', { path: 'USER.md', content: 'x', hash: file.hash });
    expect(conflict).toMatchObject({ status_code: 409, conflict: true, current: 'autre version\n' });
    const phone = await pairDevice(srv);
    for (const p of ['', '/file?path=USER.md', '/export'])
      expect((await rawRequest(srv.base, { path: `/api/proactive/workspace${p}`, headers: phone })).status).toBe(403);
  });
});
