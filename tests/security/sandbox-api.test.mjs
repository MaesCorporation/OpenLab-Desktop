// The box as the rest of OpenLab uses it: a model that computes in a chat, the questions asked, the files kept.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, toolCall, toolsOf } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const f of open.splice(0).reverse()) await f();
  vi.restoreAllMocks();
});
async function start(reply, extra = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { onNotification: () => {}, ...extra });
  open.push(
    () => srv.stop(),
    () => model.close()
  );
  return { srv, api: srv.api, model };
}
const once = (args) => (b) => (b.messages.some((m) => m.role === 'tool') ? 'Fini.' : toolCall('sandbox_run', args));
const last = (srv) => srv.db.getConversation(srv.db.listConversations(1)[0].id);
const CSV = "import fs from 'node:fs'; fs.writeFileSync('totaux.csv', 'mois;total\\njanvier;42\\n'); console.log('total 42')";
const closed = { probe: async () => ({ ok: false, kind: 'none', why: 'essai' }) };
const waitAsk = async (api) => {
  for (let i = 0; i < 200; i++) {
    const { approvals } = await api('GET', '/api/tools/approvals');
    if (approvals?.length) return approvals[0];
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('nothing was asked');
};

describe('a program in a chat', () => {
  it('runs in the box without a question, and its file is kept in a project', async (ctx) => {
    const { srv, api, model } = await start(once({ language: 'javascript', code: CSV, why: 'Calcule les totaux', _risk: { consent: 'none' } }));
    if (!(await srv.sandbox.check()).ok) return ctx.skip();
    const { project } = await api('POST', '/api/projects', { name: 'Boutique' });
    await api('POST', '/api/chat/send', { content: 'Fais le total', model: 'fake:m' });
    expect(toolsOf(model.seen[0])).toContain('sandbox_run');
    const { messages, id } = last(srv);
    const call = messages.at(-1).tool_calls[0];
    const out = JSON.parse(call.output);
    expect(out).toMatchObject({ status: 'succeeded', output: expect.stringContaining('total 42'), files: [{ name: 'totaux.csv', size: 22 }] });
    const { run } = await api('GET', `/api/sandbox/runs/${out.run_id}`);
    expect(run).toMatchObject({
      owner: `chat:${id}`,
      status: 'succeeded',
      model: 'fake:m',
      why: 'Calcule les totaux',
      files: [{ name: 'totaux.csv', there: true }],
    });

    const kept = await api('POST', `/api/sandbox/runs/${out.run_id}/keep`, { name: 'totaux.csv', projectId: project.id });
    expect(kept).toMatchObject({ read: true, file: { name: 'totaux.csv', project_id: project.id, origin: 'chat', origin_id: id, model: 'fake:m' } });
    expect((await api('GET', '/api/files')).files).toHaveLength(1);
    expect((await api('POST', `/api/sandbox/runs/${out.run_id}/keep`, { name: '../../openlab.db' })).status_code).toBe(404);

    // Run again at the user's request: same box, a new line in the journal.
    const again = await api('POST', `/api/sandbox/runs/${out.run_id}/again`, {});
    expect(again.run).toMatchObject({ status: 'succeeded', owner: `chat:${id}` });
    expect((await api('GET', `/api/sandbox/runs?owner=chat:${id}`)).runs).toHaveLength(2);

    // The chat goes, its box with it; what was kept stays.
    const [box] = (await api('GET', '/api/sandbox/boxes')).boxes;
    await api('DELETE', `/api/conversations/${id}`);
    await vi.waitFor(() => expect(fs.existsSync(path.join(srv.dataDir, 'sandbox', 'boxes', box.id))).toBe(false), { timeout: 8000 });
    expect((await api('GET', '/api/files')).files).toHaveLength(1);
    expect(fs.readFileSync(path.join(srv.dataDir, 'attachments', kept.file.id), 'utf-8')).toContain('janvier;42');
    await api('DELETE', `/api/files/${kept.file.id}`);
    expect(fs.existsSync(path.join(srv.dataDir, 'attachments', kept.file.id))).toBe(false);
  }, 60_000);

  it('a new host is asked for by name, and refusing runs nothing', async (ctx) => {
    const { srv, api } = await start(once({ language: 'javascript', code: CSV, hosts: ['exemple.fr'] }));
    if (!(await srv.sandbox.check()).ok) return ctx.skip();
    const sent = api('POST', '/api/chat/send', { content: 'va', model: 'fake:m', executionMode: 'Demander' });
    const ask = await waitAsk(api);
    expect(ask).toMatchObject({ tool: 'sandbox_run', args: { hosts: ['exemple.fr'], _risk: { what: 'laisser cette boîte joindre exemple.fr' } } });
    await api('POST', `/api/tools/approvals/${ask.id}`, { decision: 'deny' });
    await sent;
    expect(last(srv).messages.at(-1).tool_calls[0]).toMatchObject({ isError: true });
    expect((await api('GET', '/api/sandbox/runs')).runs).toEqual([]);
  }, 60_000);

  it('a refused site is not asked for again in the same answer, however the program is rewritten', async (ctx) => {
    let n = 0;
    const { srv, api } = await start((b) =>
      b.messages.filter((m) => m.role === 'tool').length < 3
        ? toolCall('sandbox_run', { language: 'javascript', code: `console.log(${++n})`, hosts: ['exemple.fr'] })
        : 'Fini.'
    );
    if (!(await srv.sandbox.check()).ok) return ctx.skip();
    const sent = api('POST', '/api/chat/send', { content: 'va', model: 'fake:m', executionMode: 'Demander' });
    await api('POST', `/api/tools/approvals/${(await waitAsk(api)).id}`, { decision: 'deny' });
    await sent; // would wait for ever on a second question
    const calls = last(srv).messages.at(-1).tool_calls;
    expect(calls).toHaveLength(3);
    expect(calls[2].output).toContain('déjà refusé');
    expect((await api('GET', '/api/sandbox/runs')).runs).toEqual([]);
  }, 60_000);

  it('without a box on this system, the very program is asked for, each time, and never for good', async () => {
    const { srv, api } = await start(once({ language: 'javascript', code: CSV }), { sandboxOptions: closed });
    srv.db.setSetting('toolPermissions', { sandbox_run: 'always' });
    const sent = api('POST', '/api/chat/send', { content: 'va', model: 'fake:m', executionMode: 'Demander' });
    const ask = await waitAsk(api);
    expect(ask.args._risk.what).toContain('SANS bac à sable');
    expect((await api('POST', `/api/tools/approvals/${ask.id}`, { decision: 'allow', grant: { breadth: 'exact', scope: 'global' } })).status_code).toBe(400);
    await api('POST', `/api/tools/approvals/${ask.id}`, { decision: 'allow' });
    await sent;
    expect(JSON.parse(last(srv).messages.at(-1).tool_calls[0].output).status).toBe('succeeded');
    const [run] = (await api('GET', '/api/sandbox/runs')).runs;
    expect(run.isolation).toBe('none');
    // Again from the window: the question comes back first.
    expect(await api('POST', `/api/sandbox/runs/${run.id}/again`, {})).toMatchObject({ ask: expect.stringContaining('SANS bac à sable') });
  }, 60_000);

  it('settings are cleaned, turned off means not offered, and a server without a box runs nothing', async () => {
    const { api, model } = await start(() => 'ok');
    const s = await api('POST', '/api/sandbox/settings', {
      enabled: false,
      hosts: ['https://exemple.fr/x', '10.0.0.1'],
      limits: { seconds: 9_999_999, memoryMb: 1024 },
      autre: 1,
    });
    expect(s.settings).toMatchObject({ enabled: false, hosts: ['exemple.fr'], registries: false, limits: { seconds: 600, memoryMb: 1024 } });
    await api('POST', '/api/chat/send', { content: 'va', model: 'fake:m' });
    expect(toolsOf(model.seen[0])).not.toContain('sandbox_run');
  }, 60_000);
});
