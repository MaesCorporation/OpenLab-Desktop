// Phase 15: Discord, Slack and WhatsApp behind the same gateway as Telegram. Fake services stand for the real ones.
import { afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { rawRequest } from '../security/helpers.mjs';
import { fakeModel, serve, startWithModel, toolCall, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

/** HTTP and WebSocket on the same port. `http(path, body, req)` returns the JSON answer, or { status, json }. */
async function service(http, onSocket) {
  const calls = [];
  const server = await serve((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      const raw = Buffer.concat(parts).toString('utf-8');
      const type = req.headers['content-type'] || '';
      const body = type.includes('json') ? JSON.parse(raw || '{}') : type.includes('urlencoded') ? Object.fromEntries(new URLSearchParams(raw)) : raw;
      calls.push({ path: req.url, method: req.method, body, auth: req.headers.authorization });
      const out = http(req.url, body, req) ?? {};
      res.writeHead(out.status || 200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out.json ?? out));
    });
  });
  const base = `127.0.0.1:${server.address().port}`;
  const sockets = [];
  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws) => {
    const got = [];
    const s = { ws, got, send: (m) => ws.send(JSON.stringify(m)) };
    ws.on('message', (m) => got.push(JSON.parse(m.toString())));
    sockets.push(s);
    onSocket?.(s);
  });
  open.push(() => (wss.close(), sockets.forEach((s) => s.ws.terminate()), server.closeAllConnections(), new Promise((r) => server.close(r))));
  return { calls, sockets, http: `http://${base}`, ws: `ws://${base}`, to: (path) => calls.filter((c) => c.path.startsWith(path)) };
}

async function start(options, reply = () => 'réponse') {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 40, gateway: { retryMs: [20, 20, 20, 20, 20, 20] }, ...options }, onNotification: () => {} });
  open.unshift(
    () => srv.stop(),
    () => model.close()
  );
  const { api } = srv;
  const channel = async (id) => (await api('GET', '/api/proactive/channels')).channels.find((c) => c.id === id);
  const agent = (await api('POST', '/api/proactive/agents', { name: 'Assistant', mission: 'Aider.' })).agent;
  return { srv, api, model, channel, agent };
}

const DISCORD = `${'M'.repeat(24)}.${'a'.repeat(6)}.${'b'.repeat(30)}`;

describe('Discord', () => {
  async function discord(reply) {
    let n = 0;
    const svc = await service(
      (path) => {
        if (path === '/users/@me') return { id: '900', username: 'openlab' };
        if (path === '/channels/77') return { id: '77', name: 'équipe' };
        return { id: String(++n) };
      },
      (s) => s.send({ op: 10, d: { heartbeat_interval: 60_000 } })
    );
    const t = await start({ discord: { apiBase: svc.http, gatewayUrl: svc.ws, retryMs: 20, fetchFile: async () => Buffer.from('contenu du fichier') } }, reply);
    const on = () => svc.sockets.at(-1);
    let seq = 0;
    const dispatch = (type, d) => on().send({ op: 0, s: ++seq, t: type, d });
    expect((await t.api('POST', '/api/proactive/channels/discord/setup', { token: 'non' })).status_code).toBe(400);
    await t.api('POST', '/api/proactive/channels/discord/setup', { token: DISCORD });
    await until(() => on()?.got.length, 'identify');
    expect(on().got[0]).toMatchObject({ op: 2, d: { token: DISCORD, intents: (1 << 9) | (1 << 12) } });
    dispatch('READY', { session_id: 'S1', resume_gateway_url: svc.ws });
    const dm = (content, more = {}) => dispatch('MESSAGE_CREATE', { channel_id: '55', author: { id: '42', username: 'ada' }, content, mentions: [], ...more });
    const sent = () => svc.to('/channels/').filter((c) => c.path.endsWith('/messages'));
    dm((await t.channel('discord')).code.value);
    await until(async () => (await t.channel('discord')).linked, 'linked');
    await until(() => sent().length === 1, 'welcome');
    return { ...t, svc, on, dispatch, dm, sent };
  }

  it('links, talks, reads a file, and never notifies a whole server', async () => {
    const { dm, sent, model, dispatch, channel, agent, api } = await discord(() => 'bonjour @everyone');
    dm('salut');
    await until(() => sent().length === 2, 'answer');
    expect(sent()[1]).toMatchObject({ path: '/channels/55/messages', auth: `Bot ${DISCORD}`, body: { content: 'bonjour @everyone', allowed_mentions: { parse: [] } } });
    dm('lis', { attachments: [{ url: 'https://cdn.invalid/a.txt', filename: 'a.txt', content_type: 'text/plain; charset=utf-8', size: 10 }] });
    await until(() => model.seen.length === 2, 'file');
    expect(JSON.stringify(model.seen[1].messages)).toContain('contenu du fichier');
    expect((await api('GET', `/api/conversations/${agent.conversation_id}`)).conversation.messages).toHaveLength(4);
    dispatch('MESSAGE_CREATE', { channel_id: '56', author: { id: '7', username: 'eve' }, content: 'coucou', mentions: [] });
    dispatch('MESSAGE_CREATE', { channel_id: '55', author: { id: '900', username: 'openlab', bot: true }, content: 'moi', mentions: [] });
    await until(async () => (await channel('discord')).ignored === 1, 'ignored');
    expect(model.seen).toHaveLength(2);
  });

  it('a button allows once, for its owner only', async () => {
    const target = { hits: 0 };
    const site = await serve((_q, r) => (target.hits++, r.end('ok')));
    open.push(() => (site.closeAllConnections(), site.close()));
    const { dm, sent, dispatch, svc, api } = await discord((r) => (r.messages.at(-1).role === 'tool' ? 'fait' : toolCall('connector_http_fetch', { url: `http://127.0.0.1:${site.address().port}/`, method: 'POST' })));
    await api('POST', '/api/connectors/http_rest', { config: { allowPrivateNetwork: true } });
    dm('envoie');
    const card = await until(() => sent().find((c) => c.body.components), 'card');
    const { custom_id } = card.body.components[0].components[0];
    expect(custom_id.length).toBeLessThanOrEqual(100);
    const press = (id, more) => dispatch('INTERACTION_CREATE', { type: 3, id: 'i', token: 'tok', data: { custom_id }, message: { content: 'q' }, ...(more || { user: { id } }) });
    press('7');
    press('42', { guild_id: '1', member: { user: { id: '42' } } });
    press('42');
    await until(() => sent().some((c) => c.body.content === 'fait'), 'done');
    press('42');
    await until(() => svc.to('/interactions/i/tok/callback').length === 2, 'answers');
    expect(svc.to('/interactions/')[0]).toMatchObject({ auth: undefined, body: { type: 7, data: { components: [] } } });
    expect(target.hits).toBe(1);
  });

  it('comes back after a cut where it was, and stops when the token is refused', async () => {
    const { on, svc, dm, sent, channel } = await discord();
    const first = on();
    first.ws.close(4000);
    await until(() => svc.sockets.length === 2 && on().got.length, 'again');
    expect(on().got[0]).toMatchObject({ op: 6, d: { session_id: 'S1', seq: expect.any(Number) } });
    dm('toujours là ?');
    await until(() => sent().length === 2, 'answer');
    on().ws.close(4004);
    await until(async () => /refuse ce jeton/.test((await channel('discord')).error), 'refused');
    await new Promise((r) => setTimeout(r, 120));
    expect(svc.sockets.length).toBeLessThanOrEqual(3); // the chores may try once more, not in a loop
  });

  it('a channel of a server needs a permission, and an agent knows nothing private there', async () => {
    const { dispatch, sent, api, model, srv } = await discord();
    srv.proactive.memory.remember({ content: 'SECRET', kind: 'constraint' });
    const say = (content, mention = true) => dispatch('MESSAGE_CREATE', { guild_id: '1', channel_id: '77', author: { id: '42', username: 'ada' }, content: mention ? `<@900> ${content}` : content, mentions: mention ? [{ id: '900' }] : [] });
    say('coucou');
    await until(() => sent().some((c) => c.path === '/channels/77/messages'), 'refusal');
    const g = (await api('GET', '/api/proactive/channels')).sessions.find((s) => s.kind === 'group');
    expect(g).toMatchObject({ channel: 'discord', title: '#équipe', allowed: false });
    await api('POST', '/api/proactive/channels/session', { id: g.id, allowed: true });
    say('rien', false);
    say('qui suis-je ?');
    await until(() => model.seen.length === 1, 'asked');
    expect(JSON.stringify(model.seen[0])).not.toContain('SECRET');
    expect(JSON.stringify(model.seen[0].messages)).toContain('qui suis-je ?');
  });
});

describe('Slack', () => {
  const tokens = { botToken: `xoxb-${'1'.repeat(24)}`, appToken: `xapp-${'2'.repeat(24)}` };
  async function slack(reply) {
    let ts = 0;
    let svc;
    svc = await service(
      (path, body) => {
        if (path === '/auth.test') return { ok: true, user_id: 'UBOT', user: 'openlab' };
        if (path === '/apps.connections.open') return { ok: true, url: svc.ws };
        if (path === '/users.info') return { ok: true, user: { profile: { display_name: body.user === 'UADA' ? 'Ada' : 'Eve' } } };
        if (path === '/files.getUploadURLExternal') return { ok: true, upload_url: `${svc.http}/upload`, file_id: 'F1' };
        return { ok: true, ts: String(++ts) };
      },
      (s) => s.send({ type: 'hello' })
    );
    const t = await start({ slack: { apiBase: svc.http, retryMs: 20 } }, reply);
    for (const bad of [{ ...tokens, botToken: 'x' }, { ...tokens, appToken: 'x' }]) expect((await t.api('POST', '/api/proactive/channels/slack/setup', bad)).status_code).toBe(400);
    await t.api('POST', '/api/proactive/channels/slack/setup', tokens);
    await until(() => svc.sockets.length, 'socket');
    let n = 0;
    const event = (e, id = `E${++n}`) => svc.sockets.at(-1).send({ type: 'events_api', envelope_id: `env${n}`, payload: { event_id: id, event: e } });
    const dm = (text, user = 'UADA', more = {}) => event({ type: 'message', channel_type: 'im', channel: 'D1', user, text, ts: '1.1', ...more });
    const sent = () => svc.to('/chat.postMessage').map((c) => c.body);
    dm((await t.channel('slack')).code.value);
    await until(async () => (await t.channel('slack')).linked, 'linked');
    await until(() => sent().length === 1, 'welcome');
    return { ...t, svc, event, dm, sent };
  }

  it('links, acknowledges every envelope, answers once, and cannot call a whole channel', async () => {
    const { event, dm, sent, svc, model } = await slack(() => 'bonjour <!channel>');
    expect(svc.to('/apps.connections.open')[0].auth).toBe(`Bearer ${tokens.appToken}`);
    event({ type: 'message', channel_type: 'im', channel: 'D1', user: 'UADA', text: 'salut &amp; merci', ts: '2.1' }, 'SAME');
    event({ type: 'message', channel_type: 'im', channel: 'D1', user: 'UADA', text: 'salut &amp; merci', ts: '2.1' }, 'SAME');
    dm('moi-même', 'UBOT', { bot_id: 'B1' });
    dm('modifié', 'UADA', { subtype: 'message_changed' });
    await until(() => sent().length === 2, 'answer');
    expect(sent()[1]).toMatchObject({ channel: 'D1', text: 'bonjour &lt;!channel&gt;', unfurl_links: false });
    await until(() => svc.sockets.at(-1).got.length === 5, 'acknowledged');
    expect(svc.sockets.at(-1).got.every((m) => m.envelope_id)).toBe(true);
    expect(model.seen).toHaveLength(1);
    expect(JSON.stringify(model.seen[0].messages)).toContain('salut & merci');
  });

  it('answers in the thread of a mention, sends a file, and opens a new connection when asked', async () => {
    const page = `<html>${'<p>x</p>'.repeat(100)}</html>`;
    const { event, sent, api, svc, dm } = await slack((r, n) => (n === 1 ? 'dans le fil' : `\`\`\`html title="Page"\n${page}\n\`\`\``));
    const mention = () => event({ type: 'app_mention', channel: 'C9', user: 'UADA', text: '<@UBOT> une question', ts: '5.5' });
    mention();
    await until(() => sent().some((m) => m.channel === 'C9'), 'refusal');
    const g = (await api('GET', '/api/proactive/channels')).sessions.find((s) => s.kind === 'group');
    await api('POST', '/api/proactive/channels/session', { id: g.id, allowed: true });
    mention();
    await until(() => sent().some((m) => m.text === 'dans le fil'), 'answer');
    expect(sent().at(-1)).toMatchObject({ channel: 'C9', thread_ts: '5.5' });
    svc.sockets.at(-1).send({ type: 'disconnect', reason: 'refresh_requested' });
    await until(() => svc.sockets.length === 2, 'new connection');
    await new Promise((r) => setTimeout(r, 50));
    dm('une page');
    await until(() => svc.to('/files.completeUploadExternal').length === 1, 'file');
    expect(svc.to('/files.completeUploadExternal')[0].body).toMatchObject({ files: [{ id: 'F1', title: 'Page.html' }], channel_id: 'D1' });
    expect(svc.to('/upload')[0].body).toContain('<p>x</p>');
  });
});

describe('WhatsApp', () => {
  const secret = 'a'.repeat(32);
  async function whatsapp(reply) {
    const svc = await service((path) => {
      if (path.startsWith('/123456789?')) return { display_phone_number: '+33 1 00 00 00 00' };
      if (path === '/777') return { url: 'https://media.invalid/x' };
      return { messages: [{ id: 'wamid.x' }], id: 'M1' };
    });
    const t = await start({ whatsapp: { apiBase: svc.http, fetchFile: async () => Buffer.from('iVBORw0KGgo', 'base64') } }, reply);
    const setup = { token: `EAA${'b'.repeat(40)}`, appSecret: secret, phoneId: '123456789' };
    const before = await rawRequest(t.srv.base, { path: '/webhooks/whatsapp?hub.mode=subscribe' });
    expect(before.status).toBe(404); // closed until it is set up
    await t.api('POST', '/api/proactive/channels/whatsapp/setup', setup);
    const post = (value, sign = secret) => {
      const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '123456789' }, ...value } }] }] });
      return rawRequest(t.srv.base, { method: 'POST', path: '/webhooks/whatsapp', headers: { host: 'relais.example', 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', sign).update(body).digest('hex')}` }, body });
    };
    let n = 0;
    const message = (m, from = '33600000042') => post({ contacts: [{ wa_id: from, profile: { name: 'Ada' } }], messages: [{ id: `w${++n}`, from, ...m }] });
    const text = (body, from) => message({ type: 'text', text: { body } }, from);
    const sent = () => svc.to('/123456789/messages').map((c) => c.body);
    const link = async () => {
      await text((await t.channel('whatsapp')).code.value);
      await until(async () => (await t.channel('whatsapp')).linked, 'linked');
      await until(() => sent().length === 1, 'welcome');
    };
    return { ...t, svc, post, message, text, sent, link, setup };
  }

  it('answers Meta’s check with the right token only, and refuses what is not signed', async () => {
    const { srv, channel, post, model, text, link } = await whatsapp();
    const { webhook } = await channel('whatsapp');
    const check = (token) => rawRequest(srv.base, { path: `/webhooks/whatsapp?hub.mode=subscribe&hub.challenge=1158&hub.verify_token=${encodeURIComponent(token)}`, headers: { host: 'relais.example' } });
    expect(await check(webhook.verifyToken)).toMatchObject({ status: 200, body: '1158' });
    expect((await check('faux')).status).toBe(403);
    await link();
    expect((await post({ messages: [{ id: 'x', from: '33600000042', type: 'text', text: { body: 'faux' } }] }, 'b'.repeat(32))).status).toBe(403);
    expect((await text('un inconnu', '33699999999')).status).toBe(200);
    await until(async () => (await channel('whatsapp')).ignored === 1, 'ignored');
    expect(model.seen).toHaveLength(0);
    // Nothing else of the server answers to that name.
    expect((await rawRequest(srv.base, { path: '/api/health', headers: { host: 'relais.example' } })).status).toBe(403);
  });

  it('talks, reads a photo, and handles a message delivered twice once', async () => {
    const { link, text, message, sent, model, post } = await whatsapp(() => 'oui');
    await link();
    await text('tu es là ?');
    await until(() => sent().length === 2, 'answer');
    expect(sent()[1]).toMatchObject({ messaging_product: 'whatsapp', to: '33600000042', type: 'text', text: { body: 'oui' } });
    const same = { messages: [{ id: 'twice', from: '33600000042', type: 'text', text: { body: 'encore' } }] };
    await post(same);
    await post(same);
    await message({ type: 'image', image: { id: '777', mime_type: 'image/png', caption: 'regarde' } });
    await until(() => model.seen.length === 3, 'photo');
    expect(JSON.stringify(model.seen[2].messages)).toContain('data:image/png;base64');
  });

  it('cannot give consent unless the user turned it on, and only writes after 24 hours with a template', async () => {
    const { link, text, sent, api, srv, message, setup } = await whatsapp((r) => (r.messages.at(-1).role === 'tool' ? 'fait' : toolCall('connector_http_fetch', { url: 'http://127.0.0.1:1/', method: 'POST' })));
    await link();
    await text('envoie');
    const card = await until(() => sent().find((m) => m.type === 'interactive'), 'card');
    const titles = (c) => c.interactive.action.buttons.map((b) => b.reply.title);
    expect(titles(card)).toEqual(['Refuser']);
    for (const b of card.interactive.action.buttons) expect(b.reply.title.length).toBeLessThanOrEqual(20);
    await message({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: card.interactive.action.buttons[0].reply.id, title: 'Refuser' } } });
    await until(() => sent().some((m) => m.text?.body === 'Refusé.'), 'denied');
    await api('POST', '/api/proactive/channels/whatsapp', { approve: true });
    await text('envoie encore');
    await until(() => sent().filter((m) => m.type === 'interactive').length === 2, 'second card');
    expect(titles(sent().filter((m) => m.type === 'interactive')[1])).toEqual(['Autoriser une fois', 'Refuser']);

    const ch = srv.proactive.gateway.adapters.get('whatsapp');
    ch._save({ lastInAt: '2020-01-01T00:00:00.000Z' });
    await expect(ch.deliver(ch.ownerTarget(), { text: 'bonjour' })).rejects.toMatchObject({ permanent: true });
    ch._save({ template: 'openlab_info' });
    await ch.deliver(ch.ownerTarget(), { text: 'ligne 1\nligne 2' });
    expect(sent().at(-1)).toMatchObject({ type: 'template', template: { name: 'openlab_info', components: [{ parameters: [{ text: 'ligne 1 ligne 2' }] }] } });
    expect(setup.appSecret).toHaveLength(32);
  });
});

describe('all channels together', () => {
  it('no key leaves the engine, local-only mode closes them all, and forgetting one erases everything about it', async () => {
    const svc = await service((path) => (path === '/users/@me' ? { id: '900', username: 'openlab' } : {}), (s) => s.send({ op: 10, d: { heartbeat_interval: 60_000 } }));
    const { srv, api, channel } = await start({ discord: { apiBase: svc.http, gatewayUrl: svc.ws, retryMs: 20 } });
    await api('POST', '/api/proactive/channels/discord/setup', { token: DISCORD });
    srv.proactive.gateway.adapters.get('discord')._link({ id: '42', chat: '55', name: 'ada' });
    const seen = JSON.stringify([await api('GET', '/api/proactive/channels'), await api('GET', '/api/bootstrap')]);
    expect(seen).not.toContain(DISCORD);
    expect((await api('GET', '/api/bootstrap')).settings['channel.discord']).toBeUndefined();
    expect(JSON.stringify(srv.db.db.prepare('SELECT * FROM secrets').all())).not.toContain(DISCORD);
    await api('POST', '/api/settings/privacy', { value: { localOnlyMode: true } });
    expect((await channel('discord')).error).toMatch(/mode local/);
    expect(srv.proactive.gateway.adapters.get('discord').ready()).toBe(false);
    for (const id of ['telegram', 'discord', 'slack', 'whatsapp']) expect((await api('POST', `/api/proactive/channels/${id}/code`)).status_code, id).toBeGreaterThanOrEqual(400);
    await api('POST', '/api/proactive/channels/discord/forget');
    expect(await channel('discord')).toMatchObject({ configured: false, linked: false, enabled: false, ownerName: '' });
    expect(srv.db.getSecret('discord.token')).toBe('');
    expect(srv.db.db.prepare("SELECT COUNT(*) AS n FROM channel_callbacks WHERE channel = 'discord'").get().n).toBe(0);
  });
});
