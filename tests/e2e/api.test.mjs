// A token made in the settings, used by another program, then revoked: in the packaged app.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

describe.skipIf(!binary)('API and MCP', () => {
  const app = new Driver();
  let model;
  let base;
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) => until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`), sel, 15_000);
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000);
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };
  const v1 = async (token, p, body) => {
    const res = await fetch(`${base}/api/v1/${p}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { ...(await res.json()), status: res.status };
  };

  beforeAll(async () => {
    model = await fakeModel(() => 'Je suis là.');
    await app.start();
    await app.welcome();
    await app.size(1280, 900);
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    await app.api('/api/proactive/agents', { name: 'Assistant', mission: 'Aider.', model: 'fake:m' });
    base = await app.ev('location.origin');
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('a token is made for one use, works from another program, and is refused once revoked', async () => {
    await app.opens(',', 2, 'Comma');
    await app.mustClick('API et MCP', "document.querySelector('[role=dialog]')");
    await app.fill('[data-testid=token-name]', 'Claude Code');
    await press('[data-testid=token-create]');
    const token = await until(() => one('[data-testid=token-value]'), 'token');
    expect(token).toMatch(/^olk_/);
    await audit();
    await app.shot2('api-jeton-cree');

    const sent = await v1(token, 'agents/Assistant/messages', { text: 'Bonjour' });
    const run = await until(async () => ((r) => r.status === 'succeeded' && r)((await v1(token, `runs/${sent.run}`)).run), 'answer');
    expect(run.answer).toBe('Je suis là.');
    expect((await v1(token, 'activity')).status).toBe(403); // not ticked

    await press('[data-testid=mcp-prepare]');
    expect(await until(() => one('[data-testid=mcp-setup]'), 'mcp ready')).toContain('claude mcp add openlab');
    await until(async () => (await one('[data-testid=token-list]')).includes('utilisé le'), 'used');
    // The journal is read when the panel opens again.
    await app.mustClick('API et MCP', "document.querySelector('[role=dialog]')");
    await until(() => app.ev("(() => { const d = [...document.querySelectorAll('[data-testid=api-panel] details')].at(-1); if (!d) return false; d.open = true; return true; })()"), 'journal');
    expect(await until(() => one('[data-testid=api-journal]'), 'journal shown')).toContain('/api/v1/agents/Assistant/messages');
    await audit();
    await app.shot2('api-journal');

    await app.mustClick('Révoquer Claude Code');
    await app.ev("[...document.querySelectorAll('[role=alertdialog] button')].at(-1).click(); true");
    await until(async () => (await one('[data-testid=token-list]')).includes('révoqué'), 'revoked');
    expect(await v1(token, 'agents')).toMatchObject({ status: 401, error: 'Ce jeton a été révoqué.' });
    expect(app.errors).toEqual([]);
  });
});
