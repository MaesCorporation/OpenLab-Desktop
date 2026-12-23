// The sessions of the Code mode: each keeps its folder, its changes and its commands; nothing is written without the
// user, never over something newer, and what was written can be taken back.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodeSessions, fileDiff } from '../../server/code/sessions.mjs';
import { gitState } from '../../server/code/git.mjs';
import { LocalDB } from '../../server/db.mjs';
import { appHeaders, tempDir } from '../security/helpers.mjs';
import { fakeModel, startWithModel, systemOf, toolCall, toolsOf } from '../proactive/helpers.mjs';

describe('what a session changed', () => {
  let db, code, dir, id, told;
  const at = (name) => path.join(dir, name);
  const propose = (args, conversationId = id) => code.execute('code_propose_edit', args, { conversationId });
  beforeEach(() => {
    db = new LocalDB(tempDir());
    dir = tempDir();
    told = [];
    code = new CodeSessions({ db, broadcast: (m) => told.push(m), secrets: () => ['sk-very-secret-value'] });
    id = db.createConversation({ title: 'Menu', mode: 'code', folder: dir }).id;
    fs.writeFileSync(at('menu.js'), 'const a = 1;\nconst b = 2;\n');
  });
  afterEach(() => db.close?.());

  it('writes nothing before the user accepts, then writes, then takes it back', () => {
    const r = propose({ relativePath: 'menu.js', find: 'b = 2', replace: 'b = 3', summary: 'b' });
    expect(r).toMatchObject({ status: 'pending_approval', added: 1, removed: 1 });
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toContain('b = 2');
    expect(told).toEqual([{ type: 'code_session', id }]);
    expect(code.approve(r.diffId).status).toBe('approved');
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toBe('const a = 1;\nconst b = 3;\n');
    expect(() => code.approve(r.diffId)).toThrow(/déjà réglée/);
    expect(code.undo(r.diffId).status).toBe('undone');
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toBe('const a = 1;\nconst b = 2;\n');
  });

  it('removes a file it had created, and leaves a refused one alone', () => {
    const r = propose({ relativePath: 'src/new.js', newContent: 'x' });
    expect(code.session(id).changes[0]).toMatchObject({ path: 'src/new.js', created: true, status: 'pending' });
    code.approve(r.diffId);
    expect(fs.existsSync(at('src/new.js'))).toBe(true);
    code.undo(r.diffId);
    expect(fs.existsSync(at('src/new.js'))).toBe(false);
    const no = propose({ relativePath: 'other.js', newContent: 'x' });
    code.reject(no.diffId);
    expect(fs.existsSync(at('other.js'))).toBe(false);
    expect(() => code.undo(no.diffId)).toThrow(/appliquée/);
  });

  it('never writes over something newer', () => {
    const r = propose({ relativePath: 'menu.js', newContent: 'agent' });
    fs.writeFileSync(at('menu.js'), 'mine');
    expect(() => code.approve(r.diffId)).toThrow(/a changé depuis/);
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toBe('mine');
    const again = propose({ relativePath: 'menu.js', newContent: 'agent' });
    code.approve(again.diffId);
    fs.writeFileSync(at('menu.js'), 'mine again');
    expect(() => code.undo(again.diffId)).toThrow(/plus récente/);
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toBe('mine again');
  });

  it('does not write over a file made meanwhile where a new one was proposed', () => {
    const r = propose({ relativePath: 'new.js', newContent: 'agent' });
    fs.writeFileSync(at('new.js'), 'mine');
    expect(() => code.approve(r.diffId)).toThrow(/a changé depuis/);
    expect(fs.readFileSync(at('new.js'), 'utf-8')).toBe('mine');
  });

  it('keeps one waiting change per file, the second on top of the first', () => {
    propose({ relativePath: 'menu.js', find: 'a = 1', replace: 'a = 9' });
    expect(code.execute('code_read_file', { relativePath: 'menu.js' }, { conversationId: id })).toContain('a = 9');
    const r = propose({ relativePath: 'menu.js', find: 'b = 2', replace: 'b = 8' });
    expect(code.session(id).changes.map((c) => c.status)).toEqual(['replaced', 'pending']);
    code.approve(r.diffId);
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toBe('const a = 9;\nconst b = 8;\n');
  });

  it('keeps the line endings of the file, and refuses what is not clear', () => {
    fs.writeFileSync(at('win.txt'), 'one\r\ntwo\r\n');
    code.approve(propose({ relativePath: 'win.txt', newContent: 'one\nthree\n' }).diffId);
    expect(fs.readFileSync(at('win.txt'), 'utf-8')).toBe('one\r\nthree\r\n');
    expect(() => propose({ relativePath: 'menu.js', find: 'const', replace: 'let' })).toThrow(/plusieurs fois/);
    expect(() => propose({ relativePath: 'menu.js', find: 'nowhere', replace: '' })).toThrow(/pas dans le fichier/);
    expect(() => propose({ relativePath: '../out.js', newContent: 'x' })).toThrow(/hors du dossier/);
    fs.writeFileSync(at('photo.png'), Buffer.from([1, 0, 2]));
    expect(() => propose({ relativePath: 'photo.png', newContent: 'x' })).toThrow(/pas un fichier de texte/);
  });

  it('lists the files and finds words in them', () => {
    fs.mkdirSync(at('src'));
    fs.writeFileSync(at('src/nav.js'), 'export const menu = 1;');
    const run = (args) => code.execute('code_list_files', args, { conversationId: id });
    expect(run({}).files.sort()).toEqual(['menu.js', 'src/nav.js']);
    expect(run({ query: 'menu' }).found).toEqual(
      expect.arrayContaining([{ file: 'menu.js' }, { file: 'src/nav.js', line: 1, text: 'export const menu = 1;' }])
    );
  });

  it('works in the folder of the session, whatever folder is open', () => {
    const other = tempDir();
    db.setSetting('codeWorkspace', { activeFolder: other });
    code.approve(propose({ relativePath: 'here.txt', newContent: 'x' }).diffId);
    expect(fs.existsSync(at('here.txt'))).toBe(true);
    expect(fs.existsSync(path.join(other, 'here.txt'))).toBe(false);
    fs.rmSync(dir, { recursive: true });
    expect(() => propose({ relativePath: 'here.txt', newContent: 'y' })).toThrow(/n’existe plus/);
    expect(code.session(id)).toMatchObject({ folder: dir, exists: false });
  });

  it('remembers the commands without the known secrets, and tells the agent where the session stands', () => {
    code.ran(id, { kind: 'tests', command: 'npm test', code: 1, output: '\u001b[31mkey sk-very-secret-value\u001b[0m 2 failed', ms: 1200 });
    const [run] = code.session(id).runs;
    expect(run).toMatchObject({ kind: 'tests', author: 'you', code: 1 });
    expect(run.output).not.toMatch(/secret/);
    expect(run.output).not.toContain('\u001b');
    code.approve(propose({ relativePath: 'menu.js', newContent: 'x' }).diffId);
    expect(code.brief(id)).toMatch(/menu\.js : appliquée[\s\S]*npm test \(code de sortie 1\)/);
    db.deleteConversation(id);
    expect(db.db.prepare('SELECT (SELECT COUNT(*) FROM code_changes) + (SELECT COUNT(*) FROM code_runs) AS n').get().n).toBe(0);
  });

  it('keeps nothing of a temporary conversation in the database', () => {
    db.setSetting('codeWorkspace', { activeFolder: dir });
    const r = propose({ relativePath: 'menu.js', newContent: 'x' }, 'temporary-1');
    expect(code.session('temporary-1').changes).toHaveLength(1);
    expect(db.db.prepare('SELECT COUNT(*) AS n FROM code_changes').get().n).toBe(0);
    code.approve(r.diffId);
    code.undo(r.diffId);
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toContain('b = 2');
  });

  it('saves what the user writes, and that can be undone too', () => {
    const was = fs.readFileSync(at('menu.js'), 'utf-8');
    const c = code.save({ conversationId: id, file: at('menu.js'), content: 'mine\n', was });
    expect(c).toMatchObject({ author: 'you', status: 'approved' });
    expect(() => code.save({ conversationId: id, file: at('menu.js'), content: 'late', was })).toThrow(/a changé pendant/);
    code.undo(c.id);
    expect(fs.readFileSync(at('menu.js'), 'utf-8')).toBe(was);
  });
});

it('compares a long file changed in one place', () => {
  const long = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
  const d = fileDiff(long.join('\n'), long.with(2500, 'other').join('\n'));
  expect(d).toMatchObject({ added: 1, removed: 1 });
  expect(d.lines.map((l) => l.t).join('')).toBe('…  -+  …');
});

it('says the last commit and what is not committed', async () => {
  const dir = tempDir();
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...a], { cwd: dir });
  expect(await gitState(dir)).toEqual({ changed: 0, commit: null });
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  expect(await gitState(dir)).toEqual({ changed: 1, commit: null });
  git('add', '.');
  git('commit', '-q', '-m', 'First step');
  expect(await gitState(dir)).toMatchObject({ changed: 0, commit: { subject: 'First step' } });
});

it('goes through a real conversation: the folder is kept, the change waits for the user', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'before');
  const model = await fakeModel((_r, n) => (n === 1 ? toolCall('code_propose_edit', { relativePath: 'a.txt', newContent: 'after' }) : 'Proposed.'));
  const srv = await startWithModel(model);
  const { api } = srv;
  try {
    await api('POST', '/api/settings/codeWorkspace', { value: { activeFolder: dir } });
    const send = (body) =>
      fetch(`${srv.base}/api/chat/send`, {
        method: 'POST',
        headers: { ...appHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'fake:m', ...body }),
      }).then((r) => r.text());
    await send({ content: 'Change a.txt', mode: 'code' });
    expect(toolsOf(model.seen[0])).toEqual(expect.arrayContaining(['code_list_files', 'code_read_file', 'code_propose_edit']));
    expect(systemOf(model.seen[0])).toContain(dir);
    const [conv] = (await api('GET', '/api/conversations')).conversations;
    expect(conv).toMatchObject({ mode: 'code', folder: dir, archived: false });
    await api('POST', '/api/settings/codeWorkspace', { value: { activeFolder: tempDir() } });
    const { changes } = await api('GET', `/api/code/session/${conv.id}`);
    expect(changes).toMatchObject([{ path: 'a.txt', status: 'pending' }]);
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf-8')).toBe('before');
    await api('POST', `/api/code/diff/${changes[0].id}/approve`);
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf-8')).toBe('after');
    await api('POST', `/api/conversations/${conv.id}`, { archived: true });
    const [kept] = (await api('GET', '/api/conversations')).conversations;
    expect(kept).toMatchObject({ archived: true, folder: dir, updated_at: conv.updated_at });
  } finally {
    await srv.close();
  }
}, 30000);
