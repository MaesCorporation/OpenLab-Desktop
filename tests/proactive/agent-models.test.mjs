// Local models in the creation of an agent: found, named, kept in sight when stopped, and never replaced by an online one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { money } from '../../server/ai/money.mjs';
import { rawRequest } from '../security/helpers.mjs';
import { fakeLlamaCpp, fakeOllama } from './fake-engines.mjs';
import { fakeModel, serve, startWithModel, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.useRealTimers();
});

async function start() {
  const model = await fakeModel(() => 'En ligne.');
  const ollama = await fakeOllama(['qwen3.5:4b', 'lfm3-vl:latest']);
  const llama = await fakeLlamaCpp('C:/modeles/mon-modele.gguf');
  const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 3600_000 }, onNotification: () => {} });
  open.push(
    () => srv.stop(),
    () => model.close(),
    () => ollama.close().catch(() => {}),
    () => llama.close().catch(() => {})
  );
  const { api } = srv;
  // The helper's model plays the online one here.
  await api('POST', '/api/providers', { id: 'fake', name: 'En ligne', type: 'openai-compat', base_url: model.url, api_key: 'k'.repeat(20), enabled: true, config: { kind: 'cloud' } });
  const set = (id, patch) => api('POST', '/api/providers', { id, ...patch });
  await set('ollama', { name: 'Ollama (Local)', type: 'ollama', base_url: ollama.url, enabled: true });
  for (const id of ['lmstudio', 'vllm']) await set(id, { name: id, type: 'openai-compat', base_url: 'http://127.0.0.1:1/v1', enabled: true });
  await set('llamacpp', { name: 'llama.cpp Server (Local)', type: 'openai-compat', base_url: llama.url, enabled: false });
  const models = async () => (await api('GET', '/api/models')) || {};
  const byDefault = (id) => api('POST', '/api/settings/assistant', { value: { ...srv.db.getSetting('assistant'), defaultModel: id } });
  const create = (a) => api('POST', '/api/proactive/agents', a);
  const say = async (agent, more = {}) => {
    const res = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: { 'x-openlab-app': srv.appSecret, 'content-type': 'application/json' }, body: { conversationId: agent.conversation_id, content: 'bonjour', ...more } });
    const events = [...res.body.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
    return events.find((e) => e.type === 'done')?.message?.content ?? res.json?.error ?? events.find((e) => e.type === 'error')?.error;
  };
  return { srv, api, set, models, byDefault, create, say, ollama, llama, online: model };
}

describe('what is found on this computer', () => {
  it('each local server says what it offers, or that it is not detected', async () => {
    const { models, set, llama } = await start();
    const r = await models();
    const status = (id) => r.providers.find((p) => p.id === id);
    expect(r.models.filter((m) => m.providerId === 'ollama').map((m) => [m.fullId, m.isLocal])).toEqual([
      ['ollama:qwen3.5:4b', true],
      ['ollama:lfm3-vl:latest', true],
    ]);
    expect(status('ollama')).toMatchObject({ kind: 'local', status: 'online', count: 2 });
    expect(status('lmstudio')).toMatchObject({ kind: 'local', status: 'offline' });
    // Not turned on in OpenLab, but it runs: it is said, and nothing of it is offered before a click.
    expect(status('llamacpp')).toMatchObject({ status: 'disabled', detected: true, count: 1 });
    expect(r.models.some((m) => m.providerId === 'llamacpp')).toBe(false);
    await set('llamacpp', { name: 'llama.cpp', type: 'openai-compat', base_url: llama.url, enabled: true });
    expect((await models()).models.find((m) => m.providerId === 'llamacpp')).toMatchObject({ fullId: 'llamacpp:C:/modeles/mon-modele.gguf', name: 'mon-modele.gguf', isLocal: true });
  });

  it('a stopped server keeps the names of its models', async () => {
    const { models, ollama } = await start();
    await models();
    await ollama.close();
    const r = await models();
    expect(r.models.some((m) => m.providerId === 'ollama')).toBe(false);
    expect(r.providers.find((p) => p.id === 'ollama')).toMatchObject({ status: 'offline', known: ['qwen3.5:4b', 'lfm3-vl:latest'] });
  });

  it('"the default one" is named, by place of work', async () => {
    const { models, byDefault, srv } = await start();
    await byDefault('ollama:qwen3.5:4b');
    expect((await models()).defaults).toEqual({ any: 'ollama:qwen3.5:4b', local: 'ollama:qwen3.5:4b', cloud: '' });
    await byDefault('fake:m');
    expect((await models()).defaults).toEqual({ any: 'fake:m', local: '', cloud: 'fake:m' });
    srv.db.setSetting('proactivity', { routing: { localModel: 'ollama:lfm3-vl:latest' } });
    expect((await models()).defaults.local).toBe('ollama:lfm3-vl:latest');
  });
});

describe('on this computer only', () => {
  it('is refused without a local model, or with an online one, also as a fallback', async () => {
    const { create, byDefault } = await start();
    await byDefault('fake:m');
    const refused = async (a, why) => expect(await create({ name: 'X', locality: 'local', ...a })).toMatchObject({ status_code: 400, error: expect.stringMatching(why) });
    await refused({}, /choisissez un modèle local/);
    await refused({ model: 'fake:m' }, /Le modèle choisi est en ligne/);
    await refused({ model: 'ollama:qwen3.5:4b', fallback_model: 'fake:m' }, /Le modèle de secours est en ligne/);
    expect((await create({ name: 'X', locality: 'local', model: 'ollama:qwen3.5:4b' })).status_code).toBe(200);
  });

  it('talks and works with Ollama, then with llama.cpp, without a word online', async () => {
    const { srv, api, create, set, say, byDefault, ollama, llama, online } = await start();
    await byDefault('fake:m');
    await set('llamacpp', { name: 'llama.cpp', type: 'openai-compat', base_url: llama.url, enabled: true });
    for (const [model, server, text] of [
      ['ollama:qwen3.5:4b', ollama, 'Réponse locale.'],
      ['llamacpp:C:/modeles/mon-modele.gguf', llama, 'Réponse de llama.cpp.'],
    ]) {
      const r = await create({ name: 'Local', locality: 'local', model, task: { name: 'T', prompt: 'travaille', cron_expr: '0 9 * * *' } });
      expect(r.agent.effective_model).toBe(model);
      expect(await say(r.agent)).toBe(text);
      await api('POST', `/api/tasks/${r.tasks[0].id}/run`, {});
      const run = await until(() => srv.proactive.queue.list({ agentId: r.agent.id }).find((x) => x.status === 'succeeded'), model);
      expect(run).toMatchObject({ model, output_text: text });
      expect(server.seen).toHaveLength(2);
    }
    expect(online.seen).toHaveLength(0);
  });

  it('its server stopped, it waits or fails and says why: nothing goes online', async () => {
    const { srv, api, create, say, byDefault, ollama, online } = await start();
    await byDefault('fake:m');
    srv.db.setSetting('proactivity', { routing: { mode: 'manual', fallback: true, cloudModel: 'fake:m' } });
    // Even an agent that may work anywhere keeps the local model it was given.
    const only = await create({ name: 'Seulement', locality: 'local', model: 'ollama:qwen3.5:4b', task: { prompt: 'p', cron_expr: '0 9 * * *' } });
    const any = await create({ name: 'Partout', model: 'ollama:qwen3.5:4b', task: { prompt: 'p', cron_expr: '0 9 * * *' } });
    await ollama.close();
    expect(await say(only.agent)).not.toBe('En ligne.');
    expect(await say(only.agent, { model: 'fake:m' })).toMatch(/reste sur cet ordinateur/);
    for (const r of [only, any]) {
      await api('POST', `/api/tasks/${r.tasks[0].id}/run`, {});
      await until(() => srv.proactive.queue.list({ agentId: r.agent.id })[0]?.error_message, 'a reason');
      expect(srv.proactive.queue.list({ agentId: r.agent.id })[0].model).not.toBe('fake:m');
    }
    expect(online.seen).toHaveLength(0);
  });
});

describe('what goes with an agent', () => {
  it('takes several sources of every kind, all or nothing', async () => {
    const { create, api } = await start();
    const site = await serve((_q, res) => res.end('ok'));
    open.push(() => (site.closeAllConnections(), site.close()));
    const bad = await create({ name: 'A', sources: [{ kind: 'http', config: { url: 'https://example.com' } }, { kind: 'github', config: { repo: 'pas un dépôt' } }] });
    expect(bad.status_code).toBe(400);
    expect((await api('GET', '/api/proactive/agents')).agents).toEqual([]);
    const r = await create({
      name: 'A',
      sources: [
        { kind: 'rss', config: { url: 'https://example.com/feed' } },
        { kind: 'http', config: { url: 'https://example.com/page' } },
        { kind: 'github', config: { repo: 'owner/name', what: ['releases'] } },
      ],
    });
    expect(r.sources.map((s) => s.kind).sort()).toEqual(['github', 'http', 'rss']);
  });

  it('keeps quiet during its own silence, except for what cannot wait', async () => {
    const shown = [];
    const model = await fakeModel(() => 'fini');
    const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 3600_000 }, onNotification: (n) => shown.push(n.title) });
    open.push(
      () => srv.stop(),
      () => model.close()
    );
    const now = new Date();
    const at = (h) => `${String((now.getHours() + h + 24) % 24).padStart(2, '0')}:00`;
    const r = await srv.api('POST', '/api/proactive/agents', { name: 'Veilleur', proactivity: { enabled: true, quiet: { enabled: true, from: at(-1), to: at(2) } }, task: { name: 'T', prompt: 'p', cron_expr: '0 9 * * *' } });
    expect(r.agent.proactivity.quiet).toEqual({ enabled: true, from: at(-1), to: at(2) });
    const run = async () => {
      await srv.api('POST', `/api/tasks/${r.tasks[0].id}/run`, {});
      await until(() => !srv.proactive.queue.counts().queued && !srv.proactive.queue.counts().running, 'idle');
    };
    const said = async () => (await srv.api('GET', `/api/conversations/${r.agent.conversation_id}`)).conversation.messages.length;
    await run();
    expect([shown.length, await said()]).toEqual([0, 1]); // said in its chat, without ringing
    await srv.api('POST', '/api/proactive/agents', { id: r.agent.id, proactivity: { quiet: { enabled: false } } });
    await run();
    await until(() => shown.length === 1, 'rings again');
  });
});

describe('euros', () => {
  it('amounts are said in the currency of the language, or the one that was chosen', () => {
    const db = (usageDisplay) => ({ getSetting: () => usageDisplay });
    const said = (d) => money(db(d), 1).replace(/\s/g, ' ');
    expect(said({})).toBe('0,92 €');
    expect(said({ currency: 'USD' })).toBe('0,92 €'); // the old default, never chosen
    expect(said({ currency: 'USD', currencyChosen: true })).toBe('1,00 $');
    expect(said({ currency: 'EUR', eurPerUsd: 0.5 })).toBe('0,50 €');
  });
});
