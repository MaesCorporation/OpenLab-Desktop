// Web search through OpenLab's own browser: no key, the engine the user chose, sources from what the page showed.
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webSearch, PERMANENT } from '../../server/connectors/websearch.mjs';
import { ConnectorRegistry } from '../../server/connectors/registry.mjs';
import { fakeTelegram, TOKEN } from '../proactive/fake-telegram.mjs';
import { fakeModel, startWithModel, toolCall, until } from '../proactive/helpers.mjs';

const require = createRequire(import.meta.url);
const { realUrl, isPrivateHost, resolvesPrivate } = require('../../electron/browser-pages.cjs');

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

/** OpenLab's browser, as the engine sees it: what it was asked, and what the page showed. */
const fakeBrowser = (page = {}) => {
  const asked = [];
  return {
    asked,
    ask: async (op, args) => {
      asked.push({ op, ...args });
      if (page.fail) throw Object.assign(new Error(page.fail), { code: page.code || 'network' });
      return { blocked: page.blocked || '', results: page.results || [], page: 'https://html.duckduckgo.com/html/' };
    },
  };
};
const found = [
  { title: 'Tarifs et horaires - La tour Eiffel', url: 'https://www.toureiffel.paris/fr/tarifs-horaires', snippet: 'Ouvert tous les jours.' },
  { title: 'Pas une page', url: 'javascript:alert(1)', snippet: '' },
];

describe('the browser engine', () => {
  it('asks the browser for the engine the user chose, and keeps only addresses of the web', async () => {
    const browser = fakeBrowser({ results: found });
    const out = await webSearch('horaires tour eiffel', { engine: 'browser', browserEngine: 'bing' }, { browser });
    expect(browser.asked).toEqual([{ op: 'search', engine: 'bing', query: 'horaires tour eiffel', maxResults: 6 }]);
    expect(out).toEqual({ engine: 'browser:bing', results: [found[0]] });
    // An engine that is not in the list is never asked for: DuckDuckGo instead.
    await webSearch('x', { engine: 'browser', browserEngine: 'constructor' }, { browser });
    expect(browser.asked.at(-1).engine).toBe('duckduckgo');
  });

  it('stops at a check that a site asks for, and never tries again by itself', async () => {
    const err = await webSearch('x', { engine: 'browser', browserEngine: 'google' }, { browser: fakeBrowser({ blocked: 'check' }) }).catch((e) => e);
    expect(err.code).toBe('page_check');
    expect(err.message).toContain('ne l’a pas faite à temps');
    expect(err.message).toContain('Ne change pas de moteur toi-même');
    expect(PERMANENT.has('page_check')).toBe(true);
    const consent = await webSearch('x', { engine: 'browser', browserEngine: 'google' }, { browser: fakeBrowser({ blocked: 'consent' }) }).catch((e) => e);
    expect(consent.message).toContain('C’est à l’utilisateur de le faire');
  });

  it('on a server, without the desktop app, says another engine is needed', async () => {
    const err = await webSearch('x', { engine: 'browser' }, { browser: null }).catch((e) => e);
    expect(err.code).toBe('no_browser');
    expect(PERMANENT.has('no_browser')).toBe(true);
  });
});

describe('what the browser reads', () => {
  it('the real address behind the links of the engines, and nothing of the engines themselves', () => {
    expect(realUrl('https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.toureiffel.paris%2Ffr%2Ftarifs-horaires&rut=abc')).toBe(
      'https://www.toureiffel.paris/fr/tarifs-horaires'
    );
    const b64 = Buffer.from('https://www.toureiffel.paris/fr').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(realUrl(`https://www.bing.com/ck/a?!&&p=x&u=a1${b64}&ntb=1`)).toBe('https://www.toureiffel.paris/fr');
    expect(realUrl('https://www.google.com/url?q=https://example.org/a&sa=U')).toBe('https://example.org/a');
    // An ad of the engine, or the engine itself, is not a source.
    expect(realUrl('https://duckduckgo.com/l/?uddg=https%3A%2F%2Fduckduckgo.com%2Fy.js%3Fad_domain%3Dx')).toBe('');
    expect(realUrl('https://www.bing.com/images/search?q=x')).toBe('');
    expect(realUrl('javascript:alert(1)')).toBe('');
    expect(realUrl('file:///C:/secret.txt')).toBe('');
  });

  it('a name of the web that resolves to this computer or the local network is refused too (DNS)', async () => {
    const lookup = async (h) =>
      ({
        'piege.exemple': [{ address: '192.168.1.10' }],
        'mixte.exemple': [{ address: '8.8.8.8' }, { address: '127.0.0.1' }],
        'public.exemple': [{ address: '93.184.215.14' }],
      })[h] || [];
    expect(await resolvesPrivate('piege.exemple', lookup)).toBe(true);
    expect(await resolvesPrivate('mixte.exemple', lookup)).toBe(true);
    expect(await resolvesPrivate('public.exemple', lookup)).toBe(false);
    expect(
      await resolvesPrivate('inconnu.exemple', async () => {
        throw new Error('ENOTFOUND');
      })
    ).toBe(false);
  });

  it('the pages of the web never reach this computer nor its network', () => {
    for (const h of [
      'localhost',
      'app.localhost',
      '127.0.0.1',
      '10.0.0.4',
      '192.168.1.1',
      '172.16.0.1',
      '169.254.169.254',
      '[::1]',
      'fd12:3456::1',
      'imprimante.local',
      '0.0.0.0',
    ])
      expect(isPrivateHost(h), h).toBe(true);
    for (const h of ['www.toureiffel.paris', '172.32.0.1', '8.8.8.8', 'duckduckgo.com']) expect(isPrivateHost(h), h).toBe(false);
  });
});

describe('in the app', () => {
  async function start(reply, browser, extra = {}) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const model = await fakeModel(reply);
    const srv = await startWithModel(model, {
      browser,
      onNotification: () => {},
      proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30, gateway: { retryMs: [20, 20] } },
      ...extra,
    });
    open.push(
      () => srv.stop(),
      () => model.close()
    );
    return { srv, api: srv.api, model };
  }
  const connector = async (api) => (await api('GET', '/api/bootstrap')).connectors.find((c) => c.id === 'web_search');
  const search = (b) =>
    b.messages.some((m) => m.role === 'tool')
      ? 'Ouverte tous les jours, voir le site officiel.'
      : toolCall('connector_web_search', { query: 'horaires tour eiffel' });

  it('replaces the instant answers of DuckDuckGo once, and keeps a choice made afterwards', async () => {
    const { api, srv } = await start(search, fakeBrowser({ results: found }));
    let c = await connector(api);
    expect(c.config.engine).toBe('browser');
    expect(c.browserAvailable).toBe(true);
    expect(c.browserEngines.map((e) => e.id)).toEqual(['duckduckgo', 'bing', 'google', 'startpage']);
    expect(c.engines[0]).toMatchObject({ id: 'browser', needsKey: false, needsBrowser: true });
    await api('POST', '/api/connectors/web_search', { config: { engine: 'duckduckgo' } });
    new ConnectorRegistry(srv.db, { browser: fakeBrowser() }); // the next start of the app
    c = await connector(api);
    expect(c.config.engine).toBe('duckduckgo');
    const refused = await api('POST', '/api/connectors/web_search', { config: { engine: 'browser', browserEngine: 'altavista' } });
    expect(refused.status_code).toBe(400);
  });

  it('a question from Telegram: one run, the local browser searches, the answer comes with its sources, no key', async () => {
    const browser = fakeBrowser({ results: found });
    const tg = await fakeTelegram();
    const { api } = await start(search, browser, {
      proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30, telegram: { apiBase: tg.base, retryMs: 20 }, gateway: { retryMs: [20, 20] } },
    });
    open.push(() => tg.close());
    await api('POST', '/api/connectors/web_search', { config: { engine: 'browser', browserEngine: 'bing' } });
    await api('POST', '/api/proactive/agents', { name: 'Sorties', model: 'fake:m', tools: ['connector_web_search'] });
    await api('POST', '/api/proactive/channels/telegram/setup', { token: TOKEN });
    const code = (await api('GET', '/api/proactive/channels')).channels.find((c) => c.id === 'telegram').code.value;
    tg.message(42, code);
    await until(() => tg.texts().length === 1, 'welcome');
    tg.message(42, 'La tour Eiffel est ouverte quand ?');
    await until(() => tg.texts().length === 2, 'answer');
    const said = tg.sent().at(-1);
    expect(said.text).toContain('Sources :\n• Tarifs et horaires - La tour Eiffel — toureiffel.paris');
    expect(said.entities.map((e) => e.url)).toEqual(['https://www.toureiffel.paris/fr/tarifs-horaires']);
    // Its window is told the engine chosen, and the search goes to that one: one truth for both.
    expect(browser.asked).toMatchObject([{ op: 'look', engine: 'bing', language: 'fr' }, { op: 'search', engine: 'bing' }]);
    const [logged] = (await api('GET', '/api/proactive/searches')).searches;
    expect(logged).toMatchObject({ engine: 'browser:bing', query: 'horaires tour eiffel', status: 'ok', results: 1 });
  });

  it('in local-only mode, the browser search is blocked and said, and the browser is not asked', async () => {
    const browser = fakeBrowser({ results: found });
    const { api } = await start(search, browser);
    await api('POST', '/api/settings/privacy', { value: { localOnlyMode: true, storeHistoryLocally: true } });
    expect((await connector(api)).search).toMatchObject({ ready: false, code: 'local_only' });
    expect(await api('POST', '/api/connectors/web_search/test')).toMatchObject({ ok: false, code: 'blocked' });
    expect(browser.asked).toHaveLength(0);
  });

  it('on a server, the browser engine says it is not there', async () => {
    const { srv, api } = await start(search, null);
    expect((await connector(api)).config.engine).toBe('duckduckgo'); // nothing switched without a browser
    srv.db.db.prepare("UPDATE connectors SET config_json = ? WHERE id = 'web_search'").run(JSON.stringify({ engine: 'browser' }));
    expect(new ConnectorRegistry(srv.db, { browser: null }).searchState()).toMatchObject({ ready: false, code: 'no_browser' });
    expect((await connector(api)).browserAvailable).toBe(false);
  });
});
