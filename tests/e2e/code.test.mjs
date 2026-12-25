// The Code mode in the real application: a small project whose test fails, a fix proposed by the agent, applied by the
// user, the tests again, the way back; then the sessions, found again by folder with all they held.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

describe.skipIf(!binary)('the Code mode', () => {
  const app = new Driver();
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-code-')));
  const site = path.join(root, 'boutique');
  const other = path.join(root, 'outils');
  let model;
  const text = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) =>
    until(
      () => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`),
      sel,
      20_000
    );
  const count = (sel) => app.ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  // A conversation has no title of its own.
  const audit = async () => expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings')).join('; ')).toBe('');
  const sum = () => fs.readFileSync(path.join(site, 'src', 'total.mjs'), 'utf-8');
  const send = async (words) => {
    await app.fill('[data-testid=composer] textarea, main textarea, textarea', words);
    await app.ev(
      "(() => { const t = document.querySelector('textarea'); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })); return true; })()"
    );
  };

  beforeAll(async () => {
    fs.mkdirSync(path.join(site, 'src'), { recursive: true });
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(site, 'package.json'), JSON.stringify({ name: 'boutique', type: 'module', scripts: { test: 'node --test' } }));
    fs.writeFileSync(path.join(site, 'src', 'total.mjs'), 'export const total = (a, b) => a - b;\n');
    fs.writeFileSync(
      path.join(site, 'src', 'total.test.mjs'),
      "import test from 'node:test';\nimport assert from 'node:assert';\nimport { total } from './total.mjs';\ntest('adds', () => assert.equal(total(2, 3), 5));\n"
    );
    const git = (...a) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...a], { cwd: site });
    git('init', '-q', '-b', 'panier');
    git('add', '.');
    git('commit', '-q', '-m', 'Premier panier');
    model = await fakeModel((r) => {
      const asked = r.messages.filter((m) => m.role === 'user').at(-1).content;
      const done = r.messages.slice(r.messages.findLastIndex((m) => m.role === 'user')).filter((m) => m.role === 'tool').length;
      if (/échoue/.test(asked)) {
        if (done === 0) return toolCall('code_read_file', { relativePath: 'src/total.mjs' });
        if (done === 1)
          return toolCall('code_propose_edit', {
            relativePath: 'src/total.mjs',
            find: 'a - b',
            replace: 'a + b',
            summary: 'Additionner au lieu de soustraire',
          });
        if (done === 2) return toolCall('code_propose_edit', { relativePath: 'NOTES.md', newContent: 'Le total additionne.\n', summary: 'Une note' });
        return 'Le signe était faux. Je propose de l’inverser, et une note.';
      }
      return 'Bien reçu.';
    });
    await app.start();
    await app.welcome();
    await app.size(1600, 950);
    await app.api('/api/providers', {
      id: 'fake',
      name: 'Modèle de test',
      type: 'openai-compat',
      base_url: model.url,
      enabled: true,
      config: { kind: 'local' },
    });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.api('/api/settings/codeWorkspace', { value: { ...settings.codeWorkspace, activeFolder: site } });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('shows the folder, its branch and its last commit, and runs its tests', async () => {
    await press('[data-testid=mode-code]');
    await until(async () => /panier/.test(await text('[data-testid=code-git]')), 'branch');
    expect(await text('[data-testid=code-header]')).toMatch(/boutique[^]*Nouvelle session/);
    expect(await text('[data-testid=code-git]')).toContain('à jour');
    expect(await text('[data-testid=code-side]')).toMatch(/boutique[^]*Pas encore de session/);
    await send('Regarde ce projet');
    await until(async () => (await count('[data-testid=code-session]')) === 1, 'the session, in its folder');
    await until(() => app.ev("document.body.innerText.includes('Bien reçu.')"), 'answer', 30_000);
    await press('[data-testid=code-run-tests]');
    await until(async () => (await count('[data-testid=code-run][data-kind=tests][data-ok=false]')) === 1, 'the failed tests', 60_000);
    expect(await text('[data-testid=code-run]')).toMatch(/Tests\s+0 réussi · 1 échec/);
    await audit();
    await app.shot2('k1-code-tests-en-echec');
  });

  it('asks for a fix with the output, and writes nothing before the user accepts', async () => {
    await press('[data-testid=code-fix]');
    await until(() => app.ev("document.querySelector('textarea').value.includes('échoue')"), 'the words of the request');
    await app.ev(
      "(() => { const t = document.querySelector('textarea'); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })); return true; })()"
    );
    await until(() => app.ev("document.body.innerText.includes('Le signe était faux')"), 'answer', 30_000);
    await until(async () => (await count('[data-testid=code-change][data-status=pending]')) === 2, 'two changes');
    expect(await text('[data-testid=code-changes]')).toMatch(/2 fichiers à modifier[^]*src\/total\.mjs[^]*NOTES\.md/);
    expect(await text('[data-testid=code-diff]')).toMatch(/- export const total = \(a, b\) => a - b;\s+\+ export const total = \(a, b\) => a \+ b;/);
    expect(await text('[data-testid=code-state]')).toBe('2 à valider');
    expect(sum()).toContain('a - b');
    await audit();
    await app.shot2('k2-code-modifications');
  });

  it('applies one, refuses the other, sees the tests pass, and goes back', async () => {
    await press('[data-path="src/total.mjs"] [data-testid=code-apply]');
    await until(async () => (await count('[data-path="src/total.mjs"][data-status=approved]')) === 1, 'applied');
    expect(sum()).toContain('a + b');
    await press('[data-path="NOTES.md"] [data-testid=code-refuse]');
    await until(async () => (await count('[data-path="NOTES.md"][data-status=rejected]')) === 1, 'refused');
    expect(fs.existsSync(path.join(site, 'NOTES.md'))).toBe(false);
    await until(async () => /1 non commité/.test(await text('[data-testid=code-git]')), 'what Git sees');
    await press('[data-testid=code-run-tests]');
    await until(async () => (await count('[data-testid=code-run][data-ok=true]')) === 1, 'the tests pass', 60_000);
    await app.shot2('k3-code-tests-reussis');
    await press('[data-path="src/total.mjs"] [data-testid=code-undo]');
    await until(async () => (await count('[data-path="src/total.mjs"][data-status=undone]')) === 1, 'undone');
    expect(sum()).toContain('a - b');
  });

  it('opens a file beside, saves what the user writes in it', async () => {
    await press('[data-testid=code-tab-files]');
    await until(() => app.ev("[...document.querySelectorAll('[data-testid=code-side] button')].some((b) => b.innerText === 'src')"), 'tree');
    await app.mustClick('src', "document.querySelector('[data-testid=code-side]')");
    await app.mustClick('total.mjs', "document.querySelector('[data-testid=code-side]')");
    await until(() => app.ev("document.querySelector('[data-testid=code-text]')?.value.includes('a - b')"), 'the file');
    await app.fill('[data-testid=code-text]', 'export const total = (a, b) => b + a;\n');
    await press('[data-testid=code-save]');
    await until(() => sum().includes('b + a'), 'saved');
    await audit();
    await app.shot2('k4-code-fichier-ouvert');
    await app.ev("[...document.querySelectorAll('[data-testid=code-editor] button')].at(-1).click(); true");
    await press('[data-testid=code-tab-sessions]');
  });

  it('keeps the sessions by folder: pinned, put away, found, and taken up again with everything', async () => {
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/codeWorkspace', { value: { ...settings.codeWorkspace, activeFolder: other } });
    await app.send('Page.reload');
    await app.ready();
    await press('[data-testid=mode-code]');
    await until(async () => /outils/.test(await text('[data-testid=code-header]')), 'the other folder');
    await send('Un petit script');
    await until(async () => (await count('[data-folder=outils] [data-testid=code-session]')) === 1, 'its session');
    // The chats of the sidebar are not drowned under the sessions.
    expect(await text('aside[data-ol-slot=sidebar]')).not.toContain('Un petit script');
    await press('[data-folder=boutique] button');
    await press('[data-folder=boutique] [data-testid=code-session] button');
    await until(async () => (await count('[data-testid=code-change]')) >= 3, 'the changes of that session', 20_000);
    expect(await text('[data-testid=code-header]')).toMatch(/boutique[^]*Regarde ce projet/);
    await until(async () => /panier/.test(await text('[data-testid=code-git]')), 'its branch');
    await app.fill('[data-testid=code-search]', 'petit script');
    await until(async () => (await count('[data-testid=code-session]')) === 1, 'found');
    await app.fill('[data-testid=code-search]', '');
    if (!(await count('[data-folder=outils] [data-testid=code-session]'))) await press('[data-folder=outils] button');
    await press('[data-folder=outils] [data-testid=code-pin]');
    await until(async () => (await app.api('/api/conversations')).conversations.some((c) => c.pinned && c.title === 'Un petit script'), 'pinned');
    await press('[data-folder=outils] [data-testid=code-archive]');
    await until(async () => (await count('[data-folder=outils]')) === 0, 'put away');
    await press('[data-testid=code-archived]');
    await until(async () => (await count('[data-folder=outils]')) === 1, 'still there');
    if (!(await count('[data-folder=outils] [data-testid=code-session]'))) await press('[data-folder=outils] button');
    await press('[data-folder=outils] [data-testid=code-archive]');
    await until(async () => (await app.api('/api/conversations')).conversations.every((c) => !c.archived), 'brought back');
    await audit();
    expect(app.errors).toEqual([]);
  });
});
