// Where the sources go, what stays on the computer, what it costs, and what is kept.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { ConnectorRegistry } from '../../server/connectors/registry.mjs';
import { searxngTrust } from '../../server/connectors/websearch.mjs';
import { sourcesText } from '../../server/channels/base.mjs';
import { DiscordChannel } from '../../server/channels/discord.mjs';
import { SlackChannel } from '../../server/channels/slack.mjs';
import { tempDir } from '../security/helpers.mjs';
import { fakeTelegram, TOKEN } from '../proactive/fake-telegram.mjs';
import { fakeModel, pairDevice, serve, startWithModel, systemOf, toolCall, toolsOf, until } from '../proactive/helpers.mjs';
import { rawRequest } from '../security/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});
const json = (body, status = 200, headers = {}) => ({ ok: status < 400, status, headers: { get: (k) => headers[k] ?? null }, json: async () => body });
const shops = { results: [{ title: 'Chips paprika 150 g – E.Leclerc', url: 'https://www.e.leclerc/fp/chips-paprika', content: '1,29 €' }, { title: 'Avis [chips]', url: 'https://avis.fr/a?x=1', content: 'bon' }] };

async function start(reply, { searchFetch = async () => json(shops), telegram = null, ...extra } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { searchFetch, onNotification: () => {}, proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30, ...(telegram ? { telegram: { apiBase: telegram.base, retryMs: 20 } } : {}), gateway: { retryMs: [20, 20] } }, ...extra });
  open.push(() => srv.stop(), () => model.close());
  return { srv, api: srv.api, model };
}
const search = (b) => (b.messages.some((m) => m.role === 'tool') ? 'Chez Leclerc, à 1,29 €. Voir aussi https://invente.fr/faux' : toolCall('connector_web_search', { query: 'chips paprika Leclerc' }));
const connector = async (api) => (await api('GET', '/api/bootstrap')).connectors.find((c) => c.id === 'web_search');

describe('sources in the messaging applications', () => {
  it('criterion b: Telegram, one run, one search, links under the answer, and only what the tool returned', async () => {
    const tg = await fakeTelegram();
    const { api, srv } = await start(search, { telegram: tg });
    open.push(() => tg.close());
    await api('POST', '/api/connectors/web_search', { config: { engine: 'tavily', apiKey: 'tvly-cle-de-test-1234' } });
    const { agent } = await api('POST', '/api/proactive/agents', { name: 'Courses', model: 'fake:m', tools: ['connector_web_search'] });
    await api('POST', '/api/proactive/channels/telegram/setup', { token: TOKEN });
    const code = (await api('GET', '/api/proactive/channels')).channels.find((c) => c.id === 'telegram').code.value;
    tg.message(42, code);
    await until(() => tg.texts().length === 1, 'welcome');
    tg.message(42, 'Chips paprika chez Leclerc ?');
    await until(() => tg.texts().length === 2, 'answer');
    const said = tg.sent().at(-1);
    expect(said.text).toBe('Chez Leclerc, à 1,29 €. Voir aussi https://invente.fr/faux\n\nSources :\n• Chips paprika 150 g – E.Leclerc — e.leclerc\n• Avis [chips] — avis.fr');
    expect(said.entities.map((e) => [e.type, said.text.slice(e.offset, e.offset + e.length), e.url])).toEqual([
      ['text_link', 'Chips paprika 150 g – E.Leclerc — e.leclerc', 'https://www.e.leclerc/fp/chips-paprika'],
      ['text_link', 'Avis [chips] — avis.fr', 'https://avis.fr/a?x=1'],
    ]);
    const runs = (await api('GET', '/api/proactive/runs')).runs.filter((r) => r.kind === 'channel_message');
    expect(runs).toHaveLength(1);
    expect(srv.db.getConversation(agent.conversation_id).messages.at(-1).meta.search.sources).toHaveLength(2);
    expect((await api('GET', '/api/proactive/searches')).searches).toHaveLength(1);
  });

  it('a search that found nothing is said by OpenLab, whatever the model claims', async () => {
    const tg = await fakeTelegram();
    const { api } = await start((b) => (b.messages.some((m) => m.role === 'tool') ? 'Elles coûtent 3 €.' : toolCall('connector_web_search', { query: 'chips' })), { telegram: tg, searchFetch: async () => json({}) });
    open.push(() => tg.close());
    await api('POST', '/api/proactive/agents', { name: 'Courses', model: 'fake:m', tools: ['connector_web_search'] });
    await api('POST', '/api/proactive/channels/telegram/setup', { token: TOKEN });
    tg.message(42, (await api('GET', '/api/proactive/channels')).channels.find((c) => c.id === 'telegram').code.value);
    await until(() => tg.texts().length === 1, 'welcome');
    tg.message(42, 'Prix des chips ?');
    await until(() => tg.texts().length === 2, 'answer');
    expect(tg.texts().at(-1)).toBe('Elles coûtent 3 €.\n\n(Recherche web : aucun résultat.)');
  });

  it('Discord and Slack: a title cannot break out of its link', () => {
    const nasty = [{ title: 'a](https://pirate.fr) <@1> *b*', domain: 'x.fr', url: 'https://x.fr/1' }];
    const db = { db: {} };
    expect(new DiscordChannel({ db }).sourcesOf(nasty)).toBe('\n\nSources :\n• [a  https://pirate.fr    1   b  — x.fr](<https://x.fr/1>)');
    expect(new SlackChannel({ db }).sourcesOf(nasty)).toBe('\n\nSources :\n• <https://x.fr/1|a](https://pirate.fr) &lt;@1&gt; *b* — x.fr>');
    expect(sourcesText([])).toBe('');
  });
});

describe('local-only mode', () => {
  const local = (api, on = true) => api('POST', '/api/settings/privacy', { value: { localOnlyMode: on, storeHistoryLocally: true } });

  it('criterion e: an online engine is blocked, said to the model and to the user, and its test too', async () => {
    let sent = 0;
    const { api, model, srv } = await start(() => 'Je n’ai pas pu chercher.', { searchFetch: async () => (sent++, json(shops)) });
    await api('POST', '/api/connectors/web_search', { config: { engine: 'tavily', apiKey: 'tvly-cle-de-test-1234' } });
    await local(api);
    expect((await connector(api)).search).toMatchObject({ ready: false, code: 'local_only' });
    await api('POST', '/api/chat/send', { content: 'Cherche le prix des chips', model: 'fake:m' });
    expect(toolsOf(model.seen[0])).not.toContain('connector_web_search');
    expect(systemOf(model.seen[0])).toMatch(/Recherche web indisponible\] Mode local uniquement/);
    expect(srv.db.getConversation(srv.db.listConversations(1)[0].id).messages.at(-1).meta.search).toMatchObject({ status: 'blocked', message: expect.stringMatching(/Mode local uniquement/) });
    // A question that does not need the web says nothing about it.
    await api('POST', '/api/chat/send', { content: 'Bonjour', model: 'fake:m' });
    expect(srv.db.getConversation(srv.db.listConversations(1)[0].id).messages.at(-1).meta).not.toHaveProperty('search');
    expect(await api('POST', '/api/connectors/web_search/test')).toMatchObject({ ok: false, code: 'blocked' });
    expect(sent).toBe(0);
  });

  it('criterion e: a SearXNG instance on this computer works, for real', async () => {
    const asked = [];
    const instance = await serve((req, res) => {
      asked.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(shops));
    });
    open.push(() => new Promise((r) => (instance.closeAllConnections(), instance.close(r))));
    const { api, srv } = await start(search, { searchFetch: null });
    await local(api);
    await api('POST', '/api/connectors/web_search', { config: { engine: 'searxng', searxngUrl: `http://127.0.0.1:${instance.address().port}` } });
    expect((await connector(api)).search).toMatchObject({ ready: true, code: '' });
    expect(await api('POST', '/api/connectors/web_search/test')).toMatchObject({ ok: true, results: 2 });
    await api('POST', '/api/chat/send', { content: 'Prix des chips', model: 'fake:m' });
    expect(asked).toHaveLength(2);
    expect(srv.db.getConversation(srv.db.listConversations(1)[0].id).messages.at(-1).meta.search).toMatchObject({ status: 'ok', engine: 'searxng' });
  });

  it('an address of the network must be confirmed, and confirmed again when it changes', async () => {
    const { api } = await start(() => 'ok');
    await local(api);
    const set = async (config) => {
      await api('POST', '/api/connectors/web_search', { config });
      return connector(api);
    };
    let c = await set({ engine: 'searxng', searxngUrl: 'http://192.168.1.20:8888' });
    expect(c.search).toMatchObject({ ready: false, code: 'local_only', message: expect.stringMatching(/confirmez/) });
    // The client cannot say by itself that it is confirmed.
    c = await set({ searxngConfirmed: 'http://192.168.1.20:8888', searxngTrust: 'confirmed' });
    expect(c.search.ready).toBe(false);
    c = await set({ confirmInstance: true });
    expect(c.search.ready).toBe(true);
    c = await set({ searxngUrl: 'http://192.168.1.21:8888' });
    expect(c.search.ready).toBe(false);
    expect(c.config.searxngTrust).toBe('unconfirmed');
    // A public address is never local, even confirmed.
    c = await set({ searxngUrl: 'https://searx.exemple.fr', confirmInstance: true });
    expect(c.search.ready).toBe(false);
    expect((await api('POST', '/api/connectors/web_search', { config: { searxngUrl: 'file:///etc/passwd' } })).status_code).toBe(400);
    expect((await api('POST', '/api/connectors/web_search', { config: { searxngUrl: 'http://moi:secret@192.168.1.20' } })).status_code).toBe(400);
    expect(searxngTrust({ searxngUrl: 'http://localhost.pirate.fr' })).toBe('public');
  });

  it('only known settings are kept, and an engine is one of the list', async () => {
    const { api, srv } = await start(() => 'ok');
    const set = (config) => api('POST', '/api/connectors/web_search', { config });
    for (const engine of ['constructor', '__proto__', 'toString', 'google', 42]) expect((await set({ engine })).status_code).toBe(400);
    await set(JSON.parse('{"engine":"brave","apiKey":"BSA-cle-de-test","__proto__":{"x":1},"health":{"ok":true},"apiKeysEnc":{"tavily":"x"},"intrus":"y","prices":{"constructor":1,"brave":0.01}}'));
    const saved = JSON.parse(srv.db.db.prepare("SELECT config_json FROM connectors WHERE id = 'web_search'").get().config_json);
    expect(Object.keys(saved).sort()).toEqual(['apiKeysEnc', 'engine', 'prices']);
    expect(Object.keys(saved.apiKeysEnc)).toEqual(['brave']);
    expect(saved.prices).toEqual({ brave: 0.01 });
  });

  it('a redirection of the instance is not followed', async () => {
    let reached = false;
    const other = await serve((_q, res) => ((reached = true), res.end('{}')));
    const instance = await serve((_q, res) => res.writeHead(302, { Location: `http://127.0.0.1:${other.address().port}/` }).end());
    open.push(() => new Promise((r) => other.close(r)), () => new Promise((r) => instance.close(r)));
    const { api } = await start(() => 'ok', { searchFetch: null });
    await api('POST', '/api/connectors/web_search', { config: { engine: 'searxng', searxngUrl: `http://127.0.0.1:${instance.address().port}` } });
    expect(await api('POST', '/api/connectors/web_search/test')).toMatchObject({ ok: false, code: 'refused' });
    expect(reached).toBe(false);
  });

  it('an address saved by an older version is kept, but has to be confirmed like a new one', async () => {
    const dir = tempDir();
    const old = new LocalDB(dir);
    old.db.prepare("UPDATE connectors SET config_json = ? WHERE id = 'web_search'").run(JSON.stringify({ engine: 'searxng', searxngUrl: 'http://192.168.1.9:8080/' }));
    const before = old.db.prepare('PRAGMA user_version').get().user_version;
    expect(before).toBeGreaterThanOrEqual(19);
    old.db.exec('PRAGMA user_version = 18; DROP TABLE search_log');
    old.close();
    const db = new LocalDB(dir);
    const c = () => new ConnectorRegistry(db).listConnectors().find((x) => x.id === 'web_search');
    expect(c().config).toMatchObject({ engine: 'searxng', searxngUrl: 'http://192.168.1.9:8080/', searxngTrust: 'unconfirmed' });
    // Outside local-only mode, nothing changes for the user.
    expect(c().search.ready).toBe(true);
    db.setSetting('privacy', { localOnlyMode: true });
    expect(c().search).toMatchObject({ ready: false, code: 'local_only', message: expect.stringMatching(/confirmez/) });
    db.close();

    // At the first question: nothing is sent, the user is asked, and their yes is enough.
    let sent = 0;
    const { api, srv } = await start(search, { dataDir: dir, searchFetch: async () => (sent++, json(shops)) });
    const ask = async () => {
      await api('POST', '/api/chat/send', { content: 'Cherche le prix des chips', model: 'fake:m' });
      return srv.db.getConversation(srv.db.listConversations(1)[0].id).messages.at(-1).meta.search;
    };
    expect(await ask()).toMatchObject({ status: 'blocked', message: expect.stringMatching(/confirmez/) });
    expect(sent).toBe(0);
    await api('POST', '/api/connectors/web_search', { config: { confirmInstance: true } });
    expect(await ask()).toMatchObject({ status: 'ok', engine: 'searxng' });
    expect(sent).toBe(1);
  });
});

describe('what it costs, and what is kept', () => {
  it('a price set by the user joins the cost of the answer, and the daily limit of the agent stops the search', async () => {
    let n = 0;
    const { api, srv } = await start((b) => (b.messages.filter((m) => m.role === 'tool').length >= 3 || b.tool_choice === 'none' ? 'Voilà.' : toolCall('connector_web_search', { query: `sujet${b.messages.length}` })), { searchFetch: async (u) => (String(u).includes('/usage') ? json({}, 404) : (n++, json(shops))) });
    await api('POST', '/api/connectors/web_search', { config: { engine: 'tavily', apiKey: 'tvly-cle-de-test-1234', prices: { tavily: 0.01, pirate: 5 } } });
    expect((await connector(api)).config.prices).toEqual({ tavily: 0.01 });
    const { agent } = await api('POST', '/api/proactive/agents', { name: 'Payant', model: 'fake:m', tools: ['connector_web_search'], daily_cap_usd: 0.025 });
    await api('POST', '/api/tasks', { name: 'T', prompt: 'Cherche', agent_id: agent.id, cron_expr: '0 8 * * *' });
    const task = (await api('GET', '/api/bootstrap')).tasks.find((t) => t.name === 'T');
    await api('POST', `/api/tasks/${task.id}/run`);
    const run = await until(async () => (await api('GET', '/api/proactive/runs')).runs.find((r) => r.finished_at), 'run');
    expect(run.status).toBe('succeeded');
    expect(n).toBe(2);
    expect(run.cost_usd).toBeCloseTo(0.02, 5);
    expect(srv.db.getMonthCostUsd()).toBeCloseTo(0.02, 5);
    const log = await api('GET', '/api/proactive/searches');
    expect(log.searches[0]).toMatchObject({ status: 'blocked', detail: expect.stringMatching(/budget du jour/) });
    expect(log.today).toEqual([expect.objectContaining({ agent_id: agent.id, engine: 'tavily', searches: 2 })]);
  });

  it('warns before the free quota of the engine is used up, once', async () => {
    const { api } = await start(search, { searchFetch: async (u) => (String(u).endsWith('/usage') ? json({ key: { usage: 850, limit: null }, account: { plan_usage: 850, plan_limit: 1000 } }) : json(shops)) });
    await api('POST', '/api/connectors/web_search', { config: { engine: 'tavily', apiKey: 'tvly-cle-de-test-1234' } });
    await api('POST', '/api/connectors/web_search/test');
    await api('POST', '/api/connectors/web_search/test');
    const inbox = await until(async () => ((await api('GET', '/api/proactive/inbox')).notifications || []).filter((x) => x.kind === 'budget').length && (await api('GET', '/api/proactive/inbox')).notifications.filter((x) => x.kind === 'budget'), 'warning');
    expect(inbox).toHaveLength(1);
    expect(inbox[0].body).toBe('850 recherches utilisées sur 1000 ce mois-ci.');
    expect((await api('GET', '/api/proactive/searches')).quota).toMatchObject({ engine: 'tavily', used: 850, limit: 1000 });
  });

  it('the journal can be erased, keeps no trace of a temporary chat, and a phone cannot erase it', async () => {
    const { api, srv } = await start(search);
    await api('POST', '/api/chat/send', { content: 'visible', model: 'fake:m' });
    await api('POST', '/api/chat/send', { content: 'caché', model: 'fake:m', temporary: true, history: [] });
    let log = await api('GET', '/api/proactive/searches');
    expect(log.searches.map((s) => s.query)).toEqual(['', 'chips paprika Leclerc']);
    const phone = await pairDevice(srv);
    expect((await rawRequest(srv.base, { method: 'POST', path: '/api/proactive/searches/purge', headers: phone })).status).toBe(403);
    log = await api('POST', '/api/proactive/searches/purge');
    expect(log.searches).toEqual([]);
    expect(log.today[0].searches).toBe(2);
    expect(JSON.stringify(srv.db.db.prepare('SELECT * FROM search_log').all())).not.toContain('paprika');
  });
});
