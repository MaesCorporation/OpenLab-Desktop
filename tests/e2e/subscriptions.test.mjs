// The subscriptions in the packaged app: their group is first, what the conditions forbid says so, and an official program
// kept outside the application is started by the Node that ships with it.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { binary, Driver, until } from './driver.mjs';

describe.skipIf(!binary)('subscriptions', () => {
  const app = new Driver();
  const one = (id) => `document.querySelector('[data-subscription=${id}]')`;
  beforeAll(async () => {
    await app.start();
    await app.welcome();
    await app.size(1280);
  }, 90_000);
  afterAll(() => app.dispose());

  it('come first in the choice of the model, and say where they stand', async () => {
    await app.ev("document.querySelector('[data-menu=model]').click(); true");
    await until(() => app.ev(`!!${one('sub-gemini')}`), 'the group');
    expect(await app.ev("document.querySelector('[data-testid=model-list]').firstElementChild.dataset.testid")).toBe('subscriptions');
    expect(await app.ev(`['sub-claude', 'sub-chatgpt'].map((id) => document.querySelector('[data-subscription=' + id + ']').dataset.state).join()`)).toMatch(/^unavailable,(install|connect)$/);
    await app.ev(`${one('sub-claude')}.querySelector('button').click(); true`);
    expect(await until(() => app.ev(`${one('sub-claude')}.innerText.includes('Anthropic n’autorise pas') && 'yes'`), 'why')).toBe('yes');
    await app.shot2('abonnements');
  });

  // The program of Codex is a file that runs: written here as a script, which Windows does not start as a program.
  it.skipIf(process.platform === 'win32')('an official program outside the application answers in a conversation', async () => {
    const [found] = fs.globSync('**/openlab.sqlite', { cwd: app.profile });
    const dir = path.join(app.profile, path.dirname(found), 'subscriptions', 'sub-chatgpt');
    const state = path.join(app.profile, 'acp');
    const agent = path.resolve('tests/features/fake-acp-agent.mjs');
    const bin = path.join(dir, 'codex', 'package', 'vendor', 'essai', 'bin');
    fs.mkdirSync(state, { recursive: true });
    fs.mkdirSync(bin, { recursive: true });
    fs.mkdirSync(path.join(dir, 'adapter', 'package', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(state, 'signed'), 'ChatGPT');
    fs.writeFileSync(path.join(bin, 'codex'), '#!/bin/sh\necho "Logged in using ChatGPT"\n', { mode: 0o755 });
    // The adapter: our false agent, told where its state is.
    fs.writeFileSync(path.join(dir, 'adapter', 'package', 'package.json'), '{"type":"module"}');
    fs.writeFileSync(path.join(dir, 'adapter', 'package', 'dist', 'index.js'), `process.argv[2] = ${JSON.stringify(state)};\nawait import(${JSON.stringify(`file://${agent}`)});\n`);
    await app.api('/api/subscriptions?fresh=1');
    await app.api('/api/subscriptions/sub-chatgpt/start', {});
    await until(async () => (await app.api('/api/subscriptions')).subscriptions.find((s) => s.id === 'sub-chatgpt').state === 'ready', 'ready');
    await until(() => app.ev(`${one('sub-chatgpt')}?.dataset.state === 'ready'`), 'shown ready');
    await app.ev(`${one('sub-chatgpt')}.querySelector('button').click(); true`);
    await until(() => app.ev(`!!document.querySelector('[data-model="sub-chatgpt:grand"]')`), 'its models');
    await app.ev(`document.querySelector('[data-model="sub-chatgpt:grand"]').click(); true`);
    await app.fill('textarea', 'Bonjour');
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
    await until(() => app.ev("document.body.innerText.includes('Réponse 1 de grand')"), 'the answer');
    expect(await app.ev("document.querySelector('[data-testid=message-usage]').innerText")).toContain('abonnement');
    // Started by the Node of the application, without a key around it.
    const env = fs.readFileSync(path.join(state, 'env.json'), 'utf-8');
    expect(env).not.toMatch(/"(?:OPENAI|ANTHROPIC|GEMINI|CODEX)_API_KEY"/);
    expect(app.errors).toEqual([]);
  });
});
