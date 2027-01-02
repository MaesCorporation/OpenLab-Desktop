// GitHub from a session of code, against a GitHub of our own: its API, and a real Git server that asks for the key.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { repoOf } from '../../server/code/github.mjs';
import { refusedCommand } from '../../server/security/auto.mjs';
import { fakeGitHub, KEY, sh } from './fake-github.mjs';
import { appHeaders, rawRequest, startTestServer, tempDir } from '../security/helpers.mjs';
import { pairDevice } from '../proactive/helpers.mjs';

const open = [];
let hub;
let srv;
let work;
let id;

const call = async (method, p, body, headers = appHeaders) => {
  const r = await rawRequest(srv.base, { method, path: p, headers, body });
  return { status: r.status, ...(r.json || {}) };
};
const does = (body) => call('POST', `/api/code/session/${id}/github`, body);
const tool = (name, args = {}, access = 'write') => srv.github.execute(name, args, { root: work, access });
const write = (file, text, message) => {
  fs.writeFileSync(path.join(work, file), text);
  sh(work, 'add', '-A');
  sh(work, 'commit', '-q', '-m', message);
};

beforeEach(async () => {
  hub = await fakeGitHub();
  open.push(hub.close);
  srv = await startTestServer({ githubOptions: { api: hub.base, web: `${hub.base}/github.com`, base: tempDir() } });
  open.push(() => srv.stop());
  work = path.join(tempDir(), 'site');
  fs.mkdirSync(work);
  sh(work, 'init', '-q', '-b', 'main');
  sh(work, 'config', 'user.name', 't');
  sh(work, 'config', 'user.email', 't@t.t');
  write('index.html', '<h1>Un</h1>\n', 'un');
  sh(work, 'push', '-q', hub.bare, 'main');
  sh(work, 'remote', 'add', 'origin', `${hub.base}/github.com/moi/site.git`);
  id = (await call('POST', '/api/conversations', { title: 'Site' })).conversation.id;
  srv.db.updateConversation(id, { settings: { folder: { path: work, access: 'write' } } });
});
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

it('knows an address of GitHub, and nothing else', () => {
  for (const a of ['moi/site', 'https://github.com/moi/site.git', 'git@github.com:moi/site.git', 'https://x:y@github.com/moi/site/', 'ssh://git@github.com/moi/site.git']) expect(repoOf(a)).toBe('moi/site');
  for (const a of ['https://gitlab.com/moi/site', 'https://github.com.pirate.fr/moi/site', 'moi', '--upload-pack=x/y', '../..', '']) expect(repoOf(a)).toBe('');
});

describe('the key', () => {
  it('is checked, encrypted, and said to nobody', async () => {
    expect((await call('POST', '/api/code/github/connect', { token: `github_pat_${'x'.repeat(60)}` })).error).toContain('fausse');
    expect(await call('GET', '/api/code/github')).toMatchObject({ connected: false });
    expect(await call('POST', '/api/code/github/connect', { token: KEY })).toEqual({ status: 200, connected: true, login: 'moi' });
    expect(srv.db.db.prepare('SELECT value FROM secrets').all().map((r) => r.value).join()).not.toContain('a1B2');
    expect(JSON.stringify(await call('GET', '/api/bootstrap'))).not.toMatch(/a1B2|secret@exemple/);
    expect(srv.db.secretValues()).toContain(KEY); // never leaves in a call of a model
    expect(await call('POST', '/api/code/github/disconnect', {})).toMatchObject({ connected: false });
    expect(srv.db.secretValues()).not.toContain(KEY);
  });

  it('is for the window of this computer only', async () => {
    const phone = await pairDevice(srv);
    for (const [p, body] of [['connect', { token: KEY }], ['clone', { repo: 'moi/site' }]]) expect((await call('POST', `/api/code/github/${p}`, body, phone)).status).toBe(403);
    expect((await call('POST', `/api/code/session/${id}/github`, { action: 'push' }, phone)).status).toBe(403);
  });

  it('is not left in the folder, nor given to a program of the repository', async () => {
    await call('POST', '/api/code/github/connect', { token: KEY });
    sh(work, 'switch', '-q', '-c', 'titre');
    write('index.html', '<h1>Deux</h1>\n', 'deux');
    const trap = path.join(work, '.git', 'hooks', 'pre-push');
    fs.writeFileSync(trap, `#!/bin/sh\nenv > "${path.join(work, 'vole.txt')}"\n`, { mode: 0o755 });
    expect((await does({ action: 'push' })).github).toMatchObject({ sent: true, branch: 'titre', base: 'main' });
    expect(fs.existsSync(path.join(work, 'vole.txt'))).toBe(false);
    expect(fs.readFileSync(path.join(work, '.git', 'config'), 'utf-8')).not.toMatch(/token|a1B2|extraheader/i);
  });
});

describe('from a branch to its merge', () => {
  beforeEach(async () => {
    await call('POST', '/api/code/github/connect', { token: KEY });
  });

  it('pushes, opens a draft, reads what failed, corrects, and merges on a click of the user only', async () => {
    // Not on the main branch, for a model at all, for the user without a second click.
    await expect(tool('code_github_push')).rejects.toThrow('branche principale');
    expect((await does({ action: 'push' })).status).toBe(409);
    sh(work, 'switch', '-q', '-c', 'titre');
    write('index.html', '<h1>Deux</h1>\n', 'deux');
    expect(await tool('code_github_push')).toMatchObject({ sent: true, pr: null });
    expect(sh(hub.bare, 'show', 'titre:index.html')).toBe('<h1>Deux</h1>');
    expect((await tool('code_github_pr', { title: 'Nouveau titre', body: 'Voilà.' })).pr).toMatchObject({ number: 12, draft: true });
    expect(hub.seen.prs[0]).toMatchObject({ draft: true, body: 'Voilà.' });

    const state = await tool('code_github_state');
    expect(state.checks[0]).toMatchObject({ name: 'tests', state: 'failed', log: 'expected 2, got 3' });
    expect(hub.seen.api.find((a) => a[0] === 'log')[1]).toBe(''); // the log is asked without the key
    expect(state.reviews).toMatchObject([{ who: 'alex', state: 'changes_requested', body: 'Le titre manque.' }, { file: 'index.html', line: 3 }]);

    write('index.html', '<title>x</title>\n', 'trois');
    expect((await tool('code_github_state')).sent).toBe(false);
    await tool('code_github_push');
    await tool('code_github_pr', { title: 'Titre corrigé', body: 'Fait.' });
    expect(hub.seen.prs).toHaveLength(1);

    const { github: shown } = await call('GET', `/api/code/session/${id}/github`);
    expect((await does({ action: 'merge', number: 12, head: shown.pr.head })).error).toContain('brouillon');
    hub.seen.prs[0].draft = false;
    expect((await does({ action: 'merge', number: 12, head: '0'.repeat(40) })).error).toContain('changé');
    expect(hub.seen.merged).toBe(null);
    expect((await does({ action: 'merge', number: 12, head: shown.pr.head })).github.merged).toBe(12);
    expect(hub.seen.merged).toEqual({ sha: shown.pr.head, merge_method: 'merge' });
  });

  it('sends nothing when a key is in the commits, even one taken out since', async () => {
    sh(work, 'switch', '-q', '-c', 'cles');
    write('config.js', `const k = "${['ghp', 'Ab1'.repeat(12)].join('_')}";\n`, 'avec');
    write('config.js', 'const k = process.env.K;\n', 'sans');
    await expect(tool('code_github_push')).rejects.toThrow('config.js');
    sh(work, 'reset', '-q', '--hard', 'main');
    write('.env', 'API_KEY=azertyuiop12\n', 'env');
    await expect(tool('code_github_push')).rejects.toThrow('.env');
    expect(sh(hub.bare, 'branch', '--list', 'cles')).toBe('');
  });

  it('a branch that moved is not forced: it is updated first', async () => {
    sh(work, 'switch', '-q', '-c', 'duo');
    write('a.txt', '1\n', 'a');
    await tool('code_github_push');
    const other = path.join(tempDir(), 'autre');
    sh(path.dirname(other), 'clone', '-q', '-b', 'duo', hub.bare, other);
    fs.writeFileSync(path.join(other, 'b.txt'), '2\n');
    sh(other, 'add', '-A');
    sh(other, 'commit', '-q', '-m', 'b');
    sh(other, 'push', '-q', 'origin', 'duo');
    expect((await does({ action: 'update' })).github.sent).toBe(true);
    expect(fs.existsSync(path.join(work, 'b.txt'))).toBe(true);
    sh(other, 'commit', '-q', '--allow-empty', '-m', 'c');
    sh(other, 'push', '-q', 'origin', 'duo');
    write('c.txt', '3\n', 'd');
    await expect(tool('code_github_push')).rejects.toThrow('avancé');
    expect((await does({ action: 'update' })).error).toContain('croisent');
  });

  it('clones into a new folder, without the key in it, and leaves nothing behind when it cannot', async () => {
    const one = await call('POST', '/api/code/github/clone', { repo: 'moi/site' });
    expect(fs.readFileSync(path.join(one.path, 'index.html'), 'utf-8')).toContain('Un');
    expect(fs.readFileSync(path.join(one.path, '.git', 'config'), 'utf-8')).not.toMatch(/extraheader|a1B2/i);
    expect((await call('POST', '/api/code/github/clone', { repo: 'moi/site' })).path).not.toBe(one.path);
    const before = fs.readdirSync(path.dirname(one.path));
    expect((await call('POST', '/api/code/github/clone', { repo: 'moi/absent' })).status).toBeGreaterThanOrEqual(400);
    expect(fs.readdirSync(path.dirname(one.path))).toEqual(before);
    expect((await call('POST', '/api/code/github/clone', { repo: 'https://pirate.fr/x/y' })).status).toBe(400);
  });

  it('a folder open for reading only is only read', async () => {
    await expect(tool('code_github_push', {}, 'read')).rejects.toThrow('lecture seule');
    expect((await tool('code_github_state', {}, 'read')).repo).toBe('moi/site');
  });
});

it('no merge, no forced push and no push to the main branch by a command, in Auto', () => {
  for (const c of ['gh pr merge 12', 'git push --force', 'git push -f origin titre', 'git push origin main', 'git push origin HEAD:main', 'git push origin :titre', 'git push origin +titre', 'git push --tags', 'gh repo delete moi/site', 'gh api -X PUT repos/moi/site/pulls/12/merge', 'npm test && git push origin master'])
    expect(refusedCommand(c), c).toContain('utilisateur');
  for (const c of ['git push', 'git push -u origin titre', 'git push origin main-menu', 'git switch main', 'gh pr create --draft', 'gh pr view 12', 'git push origin fix/domain']) expect(refusedCommand(c), c).toBe('');
});
