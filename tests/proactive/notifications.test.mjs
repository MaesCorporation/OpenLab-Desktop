// Phase 4: inbox, outbox, when to interrupt, and Telegram (against a fake Bot API).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { LocalDB } from '../../server/db.mjs';
import { NotificationCenter, quietUntil } from '../../server/proactive/notifications.mjs';
import { appHeaders, rawRequest, tempDir } from '../security/helpers.mjs';
import { fakeModel, pairDevice, startWithModel, toolCall, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

describe('when to interrupt', () => {
  let clock;
  let up;
  let sent;
  let center;
  let db;
  const setup = (notify = {}) => {
    clock = new Date(2030, 0, 15, 12, 0).getTime();
    up = true;
    sent = [];
    db = new LocalDB(tempDir());
    open.push(() => db.close());
    db.setSetting('proactivity', { notify });
    const channel = {
      ready: () => true,
      send: async (n) => {
        if (!up) throw new Error('offline');
        sent.push(n.title);
      },
    };
    center = new NotificationCenter({ db, channels: { desktop: channel }, secrets: () => ['very-secret-value'], now: () => clock });
  };
  const at = async (h, m = 0, day = 15) => {
    clock = new Date(2030, 0, day, h, m).getTime();
    await center.tick();
  };
  const say = async (title, extra = {}) => {
    center.notify({ kind: 'result', title, ...extra });
    await center.flush();
  };
  beforeEach(() => setup());

  it('what could not be sent is sent when the channel is back', async () => {
    up = false;
    await say('a');
    expect(sent).toEqual([]);
    up = true;
    clock += 60_000;
    await center.tick();
    expect(sent).toEqual(['a']);
    await center.tick();
    expect(sent).toEqual(['a']);
  });

  it('is not sent any more once it was read in the app', async () => {
    up = false;
    await say('a');
    center.mark('all', 'read');
    up = true;
    clock += 3600_000;
    await center.tick();
    expect(sent).toEqual([]);
  });

  it('the same subject is one line and one interruption, until the delay ends', async () => {
    await say('down', { dedupeKey: 'k', cooldownMs: 3600_000 });
    await say('down', { dedupeKey: 'k', cooldownMs: 3600_000, body: 'again' });
    expect(sent).toEqual(['down']);
    expect(center.list()).toMatchObject([{ count: 2, body: 'again' }]);
    clock += 2 * 3600_000;
    await say('down', { dedupeKey: 'k', cooldownMs: 3600_000 });
    expect(sent).toHaveLength(2);
  });

  it('quiet hours keep everything for the morning, in one message, except what is urgent', async () => {
    setup({ quiet: { enabled: true, from: '22:00', to: '08:00' } });
    await at(23);
    await say('one');
    await say('two');
    await say('fire', { priority: 'urgent' });
    expect(sent).toEqual(['fire']);
    await at(7, 59, 16);
    expect(sent).toEqual(['fire']);
    await at(8, 0, 16);
    expect(sent).toEqual(['fire', '2 éléments à voir']);
    expect(center.list().map((n) => n.title)).not.toContain('2 éléments à voir');
    expect(center.unreadCount()).toBe(3);
  });

  it('urgent messages wait too when the user says so', async () => {
    setup({ quiet: { enabled: true, from: '22:00', to: '08:00' }, urgentBypass: false });
    await at(23);
    await say('fire', { priority: 'urgent' });
    expect(sent).toEqual([]);
    await at(8, 1, 16);
    expect(sent).toEqual(['fire']);
  });

  it('small things and overflow go to the daily summary', async () => {
    setup({ maxPerHour: 2, digestHour: 18 });
    await say('small', { priority: 'low' });
    for (const t of ['a', 'b', 'c']) await say(t);
    expect(sent).toEqual(['a', 'b']);
    await at(17, 59);
    expect(sent).toHaveLength(2);
    await at(18);
    expect(sent[2]).toBe('2 éléments à voir');
  });

  it('can stay in the inbox only, and never keeps a secret', async () => {
    await say('quiet', { push: false, body: 'key very-secret-value and sk-abcdefghijklmnopqrstu' });
    expect(sent).toEqual([]);
    expect(center.list()[0].body).toBe('key •••• and ••••');
  });

  it('quiet hours cross midnight or not', () => {
    const q = (from, to, h, enabled = true) => quietUntil({ enabled, from, to }, new Date(2030, 0, 15, h, 30));
    expect(q('22:00', '08:00', 23).getDate()).toBe(16);
    expect(q('22:00', '08:00', 3).getDate()).toBe(15);
    expect(q('22:00', '08:00', 12)).toBeNull();
    expect(q('13:00', '14:00', 13).getHours()).toBe(14);
    expect(q('22:00', '08:00', 23, false)).toBeNull();
    expect(q('x', '08:00', 23)).toBeNull();
  });
});

/** The part of the Bot API that OpenLab uses. */
async function fakeTelegram() {
  const bot = { calls: [], down: false, updates: [], next: 1, waiting: [] };
  const push = (u) => {
    bot.updates.push({ update_id: bot.next++, ...u });
    for (const w of bot.waiting.splice(0)) w();
  };
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (d) => (data += d));
    req.on('end', async () => {
      const method = req.url.split('/').pop();
      const p = JSON.parse(data || '{}');
      const reply = (result) => res.end(JSON.stringify({ ok: true, result }));
      if (!req.url.includes('/bot123456789:')) return res.writeHead(401).end('{"ok":false,"error_code":401,"description":"Unauthorized"}');
      if (bot.down && method !== 'getUpdates') return res.writeHead(502).end('{}');
      if (method === 'getMe') return reply({ username: 'openlab_test_bot' });
      if (method === 'getUpdates') {
        const ready = () => bot.updates.filter((u) => u.update_id >= p.offset);
        if (!ready().length) await new Promise((r) => (bot.waiting.push(r), res.on('close', r)));
        return reply(ready());
      }
      bot.calls.push({ method, ...p });
      reply({ message_id: bot.calls.length });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  open.push(() => (server.closeAllConnections(), new Promise((r) => server.close(r))));
  const message = (id, text, type = 'private') => push({ message: { chat: { id, type, first_name: 'Ada' }, from: { id }, text } });
  const press = (id, data, from = id) => push({ callback_query: { id: 'q', from: { id: from }, data, message: { message_id: 1, chat: { id }, text: 'question' } } });
  const texts = () => bot.calls.filter((c) => c.method === 'sendMessage').map((c) => c.text);
  return { ...bot, bot, message, press, texts, base: `http://127.0.0.1:${server.address().port}` };
}

const TOKEN = `123456789:${'A'.repeat(35)}`;

async function withTelegram(reply) {
  const target = { hits: 0 };
  const site = http.createServer((_q, r) => (target.hits++, r.end('ok')));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${site.address().port}/`;
  const tg = await fakeTelegram();
  const model = await fakeModel((r, n) => reply(n, url));
  const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30, telegram: { apiBase: tg.base, retryMs: 20 } }, onNotification: () => {} });
  open.unshift(
    () => srv.stop(),
    () => model.close(),
    () => (site.closeAllConnections(), site.close())
  );
  await srv.api('POST', '/api/connectors/http_rest', { config: { allowPrivateNetwork: true } });
  const { tasks } = await srv.api('POST', '/api/tasks', { name: 'T', prompt: 'p', cron_expr: '0 9 * * *' });
  const run = () => srv.api('POST', `/api/tasks/${tasks[0].id}/run`);
  const last = async () => (await srv.api('GET', `/api/tasks/${tasks[0].id}/runs`)).runs[0];
  const link = async () => {
    const s = await srv.api('POST', '/api/proactive/telegram/token', { token: TOKEN });
    tg.message(42, `/start ${new URL(s.link.url).searchParams.get('start')}`);
    await until(async () => (await srv.api('GET', '/api/proactive/telegram')).linked, 'link');
    return s;
  };
  return { srv, api: srv.api, tg, target, run, last, link, task: tasks[0], model };
}
const asks = (n, url) => (n % 2 ? toolCall('connector_http_fetch', { url, method: 'POST' }) : 'finished');

describe('Telegram', () => {
  it('links one chat from the computer, and ignores the others', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { srv, api, tg, link } = await withTelegram(() => 'ok');
    expect((await api('POST', '/api/proactive/telegram/token', { token: 'nope' })).status_code).toBe(400);
    expect((await api('POST', '/api/proactive/telegram/token', { token: `999999999:${'B'.repeat(35)}` })).status_code).toBe(400);
    tg.message(7, '/start wrong-code-wrong-code');
    const s = await link();
    expect(s.link.url).toMatch(/^https:\/\/t\.me\/openlab_test_bot\?start=[\w-]{20,64}$/);
    tg.message(7, `/start ${new URL(s.link.url).searchParams.get('start')}`); // used already
    tg.message(7, 'private words of a stranger');
    await until(async () => (await api('GET', '/api/proactive/telegram')).ignored === 3, 'ignored');
    expect(tg.texts()).toHaveLength(1);
    expect(tg.bot.calls[0].chat_id).toBe(42);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('private words');
    warn.mockRestore();

    const phone = await pairDevice(srv);
    expect((await rawRequest(srv.base, { path: '/api/proactive/telegram', headers: phone })).status).toBe(403);
    const boot = (await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).body;
    expect(boot).not.toMatch(/A{20}|chatId/);
    expect(JSON.stringify(srv.db.db.prepare('SELECT * FROM secrets').all())).not.toContain('AAAA');
  });

  it('a button answers once; a replay, a late press or someone else’s press does nothing', async () => {
    const { tg, target, run, last, link, srv } = await withTelegram(asks);
    await link();
    const question = async (n) => until(() => tg.bot.calls.filter((c) => c.reply_markup)[n], 'question');
    await run();
    const q1 = await question(0);
    expect(q1.text).toContain('connector_http_fetch');
    const [allow, deny] = q1.reply_markup.inline_keyboard[0].map((b) => b.callback_data);
    for (const d of [allow, deny]) expect(Buffer.byteLength(d)).toBeLessThanOrEqual(64);
    tg.press(42, allow, 7); // another account
    tg.press(7, allow);
    tg.press(42, 'a:' + 'x'.repeat(22)); // made up
    await until(() => tg.bot.calls.some((c) => c.method === 'answerCallbackQuery'), 'answer');
    expect(target.hits).toBe(0);
    tg.press(42, allow);
    await until(async () => (await last()).status === 'succeeded', 'run');
    expect(target.hits).toBe(1);
    tg.press(42, allow);
    tg.press(42, deny);
    await until(() => tg.bot.calls.filter((c) => c.method === 'answerCallbackQuery').length === 4, 'answers');
    expect(tg.bot.calls.filter((c) => c.method === 'answerCallbackQuery').map((c) => c.text)).toEqual([expect.stringMatching(/trop tard/), 'Autorisé une fois.', expect.stringMatching(/trop tard/), expect.stringMatching(/trop tard/)]);

    await run();
    const q2 = await question(1);
    srv.db.db.prepare("UPDATE channel_callbacks SET expires_at = '2000' WHERE used_at IS NULL").run();
    tg.press(42, q2.reply_markup.inline_keyboard[0][0].callback_data);
    await until(() => tg.bot.calls.filter((c) => c.method === 'answerCallbackQuery').length === 5, 'late answer');
    expect(target.hits).toBe(1);
    expect((await last()).status).toBe('waiting_approval');
  });

  it('an action whose secrets are hidden can only be refused from the phone', async () => {
    const { tg, run, link } = await withTelegram((n, url) => (n === 1 ? toolCall('connector_http_fetch', { url: `${url}?token=abcdef123456`, method: 'POST' }) : 'ok'));
    await link();
    await run();
    const q = await until(() => tg.bot.calls.find((c) => c.reply_markup), 'question');
    expect(q.reply_markup.inline_keyboard[0]).toHaveLength(1);
    expect(q.text).not.toContain('abcdef123456');
  });

  it('sends the title only unless the user wants an extract, comes back after a cut, and stops in local-only mode', async () => {
    const { api, tg, run, last, link } = await withTelegram(() => 'private result');
    await link();
    const runOnce = async (n) => {
      await run();
      await until(async () => (await last()).status === 'succeeded', 'run');
      if (n) await until(() => tg.texts().length === n, `message ${n}`);
    };
    await runOnce(2);
    expect(tg.texts()[1]).toBe('« T » est terminée');
    await api('POST', '/api/proactive/telegram', { details: true });
    await runOnce(3);
    expect(tg.texts()[2]).toContain('private result');
    await api('POST', '/api/settings/privacy', { value: { localOnlyMode: true } });
    await runOnce(0);
    await new Promise((r) => setTimeout(r, 100));
    expect(tg.texts()).toHaveLength(3);
    expect((await api('GET', '/api/proactive/telegram')).error).toContain('mode local');
  });

  it('/pause stops the agent; forgetting the bot removes its token', async () => {
    const { srv, api, tg, link } = await withTelegram(() => 'ok');
    await link();
    tg.message(42, '/status');
    await until(() => tg.texts().some((t) => t.startsWith('Actif.')), 'status');
    tg.message(42, '/pause');
    await until(() => srv.db.getSetting('proactivity')?.paused, 'pause');
    await api('POST', '/api/proactive/telegram/forget');
    expect(srv.db.getSecret('telegram.token')).toBe('');
    expect(await api('GET', '/api/proactive/telegram')).toMatchObject({ hasToken: false, linked: false, enabled: false });
  });
});

describe('end of a task', () => {
  const setup = async (reply) => {
    const shown = [];
    const model = await fakeModel((_r, n) => reply(n));
    const srv = await startWithModel(model, { onNotification: (n) => shown.push(n), proactiveOptions: { queue: { tickMs: 20 } } });
    open.push(
      () => srv.stop(),
      () => model.close()
    );
    const { tasks } = await srv.api('POST', '/api/tasks', { name: 'T', prompt: 'p', cron_expr: '0 9 * * *', max_attempts: 1 });
    const run = async () => {
      const before = (await srv.api('GET', `/api/tasks/${tasks[0].id}/runs`)).runs.length;
      await srv.api('POST', `/api/tasks/${tasks[0].id}/run`);
      await until(async () => {
        const { runs } = await srv.api('GET', `/api/tasks/${tasks[0].id}/runs`);
        return runs.length > before && ['succeeded', 'failed'].includes(runs[0].status);
      }, 'run');
    };
    return { srv, shown, run, task: tasks[0], inbox: async () => (await srv.api('GET', '/api/proactive/inbox')).notifications };
  };

  it('interrupts for a new result, files "nothing new" in the inbox', async () => {
    const { shown, run, inbox, srv } = await setup((n) => (n === 1 ? 'price is 10' : '[RIEN_DE_NOUVEAU] same price'));
    await run();
    await run();
    expect(shown.map((n) => n.title)).toEqual(['« T » est terminée']);
    expect((await inbox()).map((n) => [n.title, n.body])).toEqual([
      ['« T » : rien de nouveau', 'same price'],
      ['« T » est terminée', 'price is 10'],
    ]);
    const { unread } = await srv.api('POST', '/api/proactive/inbox', { ids: 'all', status: 'read' });
    expect(unread).toBe(0);
  });

  it('a task that keeps failing is one subject; "never" keeps it silent', async () => {
    const { srv, shown, run, inbox, task } = await setup(() => ({ status: 400, body: 'bad' }));
    await run();
    await run();
    expect(shown).toHaveLength(1);
    expect(await inbox()).toMatchObject([{ kind: 'error', count: 2 }]);
    await srv.api('POST', '/api/tasks', { ...task, name: 'Other', id: undefined, notify_policy: 'never' });
  });
});
