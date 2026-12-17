// Phase 13: talking to the agents from Telegram. A fake Bot API stands for the real one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkCode } from '../../server/channels/base.mjs';
import { phoneText, splitText } from '../../server/channels/gateway.mjs';
import { fakeTelegram, TOKEN } from './fake-telegram.mjs';
import { fakeModel, serve, startWithModel, systemOf, toolCall, toolsOf, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

async function start(reply = () => 'ok', { linked = true, dataDir } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const tg = await fakeTelegram();
  const model = await fakeModel(reply);
  const boot = (extra = {}) => startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30, telegram: { apiBase: tg.base, retryMs: 20 }, gateway: { retryMs: [20, 20, 20, 20, 20, 20, 20, 20] } }, onNotification: () => {}, ...extra });
  const srv = await boot(dataDir ? { dataDir } : {});
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close(),
    () => tg.close()
  );
  const channel = async () => (await srv.api('GET', '/api/proactive/channels')).channels.find((c) => c.id === 'telegram');
  if (linked) {
    await srv.api('POST', '/api/proactive/channels/telegram/setup', { token: TOKEN });
    tg.message(42, (await channel()).code.value.toLowerCase().replace('-', ' '));
    await until(async () => (await channel()).linked, 'link');
    await until(() => tg.texts().length === 1, 'welcome');
  }
  const make = async (a) => (await srv.api('POST', '/api/proactive/agents', a)).agent;
  /** What the bot answers to this message. */
  const ask = async (text, more) => {
    const n = tg.texts().length;
    tg.message(42, text, more);
    await until(() => tg.texts().length > n, `answer to ${text}`);
    return tg.sent().at(-1);
  };
  return { srv, api: srv.api, tg, model, make, ask, channel };
}

describe('linking', () => {
  it('a code of eight letters, five tries, ten minutes, once', () => {
    const c = new LinkCode();
    const { code } = c.create();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(c.accept(code.toLowerCase().replace('-', ' '))).toBe(true);
    expect(c.accept(code)).toBe(false);
    const next = c.create();
    for (let i = 0; i < 5; i++) expect(c.accept('AAAA-AAAA')).toBe(false);
    expect(c.accept(next.code)).toBe(false);
    const late = c.create();
    c.value.expiresAt = Date.now() - 1;
    expect(c.accept(late.code)).toBe(false);
  });

  it('a stranger is ignored, in private and in a group, and never answered', async () => {
    const { tg, channel, make, model } = await start();
    await make({ name: 'Un' });
    tg.message(7, 'bonjour');
    tg.message(7, '/agents');
    tg.inGroup(7, 'bonjour');
    await until(async () => (await channel()).ignored === 3, 'ignored');
    expect(tg.texts()).toHaveLength(1);
    expect(model.seen).toHaveLength(0);
  });
});

describe('talking to an agent', () => {
  it('goes on with the same conversation as on the computer', async () => {
    const { srv, api, make, ask, model } = await start((r, n) => `réponse ${n}`);
    const a = await make({ name: 'Assistant', mission: 'Aider.', template: 'main' });
    expect((await ask('Bonjour toi')).text).toBe('réponse 1');
    expect((await ask('et maintenant ?')).text).toBe('réponse 2');
    const last = model.seen.at(-1);
    expect(last.messages.filter((m) => m.role !== 'system').map((m) => m.content)).toEqual(['Bonjour toi', 'réponse 1', 'et maintenant ?']);
    expect(systemOf(last)).toContain('Aider.');
    expect(systemOf(last)).toContain('[Messagerie]');
    const { messages } = (await api('GET', `/api/conversations/${a.conversation_id}`)).conversation;
    expect(messages.map((m) => m.content)).toEqual(['Bonjour toi', 'réponse 1', 'et maintenant ?', 'réponse 2']);
    expect(messages[0].meta).toEqual({ channel: 'telegram' });
    expect(JSON.stringify(srv.db.db.prepare('SELECT * FROM channel_log').all())).not.toMatch(/Bonjour|réponse/);
  });

  it('without any agent, says where to create one', async () => {
    const { ask, model } = await start();
    expect((await ask('bonjour')).text).toMatch(/pas encore d’agent/);
    expect(model.seen).toHaveLength(0);
  });

  it('reads a photo and a document, refuses a voice message', async () => {
    const { tg, make, ask, model } = await start();
    await make({ name: 'A' });
    tg.bot.files.ph = Buffer.from('iVBORw0KGgo', 'base64');
    tg.bot.files.doc = Buffer.from('le code est 7431');
    await ask(undefined, { caption: 'regarde', photo: [{ file_id: 'small', file_size: 1 }, { file_id: 'ph', file_size: 9 }] });
    const user = (r) => r.messages.filter((m) => m.role === 'user').at(-1);
    expect(user(model.seen[0]).content.map((p) => p.type)).toEqual(['text', 'image_url']);
    await ask(undefined, { document: { file_id: 'doc', file_name: 'notes.txt', mime_type: 'text/plain', file_size: 16 } });
    expect(JSON.stringify(user(model.seen[1]).content)).toContain('7431');
    expect((await ask(undefined, { voice: { file_id: 'v', mime_type: 'audio/ogg', file_size: 5 } })).text).toMatch(/son et la vidéo/);
    expect(model.seen).toHaveLength(2);
  });

  it('cuts a long answer, and sends what does not fit as a file', async () => {
    const page = `<html>${'<p>bonjour</p>'.repeat(60)}</html>`;
    const { tg, make, ask } = await start((r, n) => (n === 1 ? `${'Une phrase. '.repeat(500)}\n\nfin` : n === 2 ? 'x '.repeat(12_000) : `Voici.\n\n\`\`\`html title="Ma page"\n${page}\n\`\`\`\n`));
    await make({ name: 'A' });
    const texts = () => tg.texts().slice(1);
    tg.message(42, 'un');
    await until(() => texts().length === 2, 'two parts');
    expect(texts()[1]).toMatch(/fin$/);
    tg.message(42, 'deux');
    await until(() => tg.sent('sendDocument').length === 1, 'file');
    expect(texts()).toHaveLength(3);
    expect(texts()[2]).toMatch(/fichier joint/);
    await ask('trois');
    await until(() => tg.sent('sendDocument').length === 2, 'artifact');
    expect(tg.sent('sendDocument')[1].multipart).toContain('filename="Ma page.html"');
    expect(texts()[3]).not.toContain('<p>');
  });

  it('what could not be sent goes when Telegram is back, once', async () => {
    const { tg, make, model } = await start(() => 'enfin');
    await make({ name: 'A' });
    tg.bot.down = true;
    tg.message(42, 'bonjour');
    await until(() => model.seen.length === 1, 'asked');
    await new Promise((r) => setTimeout(r, 60));
    expect(tg.texts()).toHaveLength(1);
    tg.bot.down = false;
    await until(() => tg.texts().length === 2, 'sent');
    await new Promise((r) => setTimeout(r, 80));
    expect(tg.texts().slice(1)).toEqual(['enfin']);
  });
});

describe('commands', () => {
  it('lists, changes, pauses and starts agents', async () => {
    const { srv, make, ask, tg, model } = await start();
    const main = await make({ name: 'Assistant principal', template: 'main' });
    const jobs = await make({ name: 'Veille emploi', mission: 'Repérer les offres.' });
    const list = await ask('/agents');
    expect(list.text).toContain('2. Veille emploi (actif)');
    expect(list.reply_markup.inline_keyboard.flat().map((b) => b.callback_data)).toEqual([`use:${main.id}`, `use:${jobs.id}`]);
    for (const b of list.reply_markup.inline_keyboard.flat()) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);

    expect((await ask('/use emploi')).text).toContain('Veille emploi');
    await ask('bonjour');
    expect(systemOf(model.seen.at(-1))).toContain('Repérer les offres.');
    tg.press(42, `use:${main.id}`);
    await until(() => tg.sent('answerCallbackQuery').length === 1, 'button');
    await ask('bonjour');
    expect(systemOf(model.seen.at(-1))).not.toContain('Repérer les offres.');
    await ask('/use 2');

    await ask('/pause');
    expect([srv.proactive.agents.raw(jobs.id).status, srv.proactive.agents.raw(main.id).status]).toEqual(['paused', 'active']);
    expect(srv.db.getSetting('proactivity')?.paused).toBeFalsy();
    await ask('/resume');
    expect(srv.proactive.agents.raw(jobs.id).status).toBe('active');

    await ask('/pause tout');
    expect(srv.db.getSetting('proactivity').paused).toBe(true);
    expect((await ask('/resume')).text).toMatch(/ordinateur/);
    expect(srv.db.getSetting('proactivity').paused).toBe(true);
    expect((await ask('bonjour')).text).toMatch(/en pause/);
  });

  it('shows goals, memory, tasks and the model, without the sensitive memories', async () => {
    const { srv, api, make, ask, tg } = await start();
    const a = await make({ name: 'A', goal: { title: 'Ouvrir la boutique' }, task: { name: 'Offres', prompt: 'p', cron_expr: '0 9 * * *' } });
    const m = srv.proactive.memory;
    m.remember({ content: 'Aime le café' });
    m.remember({ content: 'Son salaire est de 3000' });
    expect((await ask('/goals')).text).toContain('Ouvrir la boutique');
    const said = (await ask('/memory')).text;
    expect(said).toContain('Aime le café');
    expect(said).not.toContain('3000');
    expect(said).toMatch(/1 souvenir/);
    expect((await ask('/tasks')).text).toContain('1. Offres');
    await ask('/tasks lancer 1');
    await until(() => srv.proactive.queue.list({ agentId: a.id }).length === 1, 'run');
    await until(() => tg.texts().some((x) => x.includes('est terminée')), 'its result');
    expect((await ask('/model')).text).toMatch(/par défaut/);
    expect((await ask('/model inconnu')).text).toMatch(/introuvable/);
    expect((await ask('/nimporte')).text).toMatch(/inconnue/);
    expect((await api('GET', '/api/proactive/agents')).agents[0].model).toBe('');
  });
});

describe('consent', () => {
  it('asked from a message, survives a restart, and the action runs once', async () => {
    const target = { hits: 0 };
    const site = await serve((_q, r) => (target.hits++, r.end('ok')));
    open.push(() => (site.closeAllConnections(), site.close()));
    const url = `http://127.0.0.1:${site.address().port}/`;
    const first = await start((r) => (r.messages.at(-1).role === 'tool' ? 'envoyé' : toolCall('connector_http_fetch', { url, method: 'POST' })));
    const { srv, api, tg, make } = first;
    await api('POST', '/api/connectors/http_rest', { config: { allowPrivateNetwork: true } });
    await make({ name: 'Envoyeur' });
    tg.message(42, 'envoie');
    const card = await until(() => tg.sent().find((c) => c.reply_markup), 'card');
    expect(card.text).toContain('l’agent « Envoyeur »');
    const allow = card.reply_markup.inline_keyboard[0][0].callback_data;

    // The engine stops, and starts again on the same data.
    await srv.close();
    srv.db.db.close();
    const { startServer } = await import('../../server/index.mjs');
    const again = await startServer({ port: 0, dataDir: srv.dataDir, appSecret: srv.appSecret, proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30, telegram: { apiBase: tg.base, retryMs: 20 } }, onNotification: () => {} });
    open.unshift(async () => {
      await again.close();
      again.db.db.close();
    });
    expect(target.hits).toBe(0);
    tg.press(42, allow);
    await until(() => tg.texts().includes('envoyé'), 'answer');
    tg.press(42, allow);
    await until(() => tg.sent('answerCallbackQuery').length === 2, 'second press');
    expect(target.hits).toBe(1);
  });
});

describe('groups', () => {
  it('needs a permission from the computer and a mention, and knows nothing private', async () => {
    const { srv, api, tg, make, model } = await start(() => 'réponse de groupe');
    const a = await make({ name: 'Porte-parole', mission: 'Répondre poliment.' });
    const m = srv.proactive.memory;
    m.remember({ content: 'SECRET DE FAMILLE', kind: 'constraint' });
    m.remember({ content: 'SECRET DE L’AGENT', kind: 'constraint', agent_id: a.id });
    const groupSays = () => tg.sent().filter((c) => c.chat_id === -100).map((c) => c.text);
    tg.inGroup(42, 'bonjour');
    await until(() => groupSays().length === 1, 'refusal');
    expect(groupSays()[0]).toMatch(/pas encore autorisé/);
    expect(model.seen).toHaveLength(0);

    const { sessions } = await api('GET', '/api/proactive/channels');
    const g = sessions.find((s) => s.kind === 'group');
    expect(g).toMatchObject({ title: 'Équipe', allowed: false, members: 'owner' });
    await api('POST', '/api/proactive/channels/session', { id: g.id, allowed: true });
    tg.inGroup(42, 'sans mention', { mention: false });
    tg.inGroup(7, 'je suis Eve');
    tg.inGroup(42, 'que sais-tu de moi ?', { thread: 5 });
    await until(() => groupSays().length === 2, 'answer');
    expect(model.seen).toHaveLength(1);
    expect(tg.sent().at(-1)).toMatchObject({ chat_id: -100, message_thread_id: 5, text: 'réponse de groupe' });
    const system = systemOf(model.seen[0]);
    expect(system).toContain('[Discussion de groupe]');
    expect(system).not.toContain('SECRET');
    expect(toolsOf(model.seen[0]).filter((t) => t !== 'connector_web_search')).toEqual([]);
    // Nothing of the group goes in the private conversation.
    expect((await api('GET', `/api/conversations/${a.conversation_id}`)).conversation.messages).toEqual([]);

    await api('POST', '/api/proactive/channels/session', { id: g.id, members: 'all' });
    tg.inGroup(7, 'et moi ?');
    await until(() => model.seen.length === 2, 'member');
    expect(JSON.stringify(model.seen[1].messages)).toContain('Eve : et moi ?');
    tg.inGroup(42, '/memory');
    await until(() => groupSays().some((t) => /en privé/.test(t)), 'command refused');

    await api('POST', '/api/proactive/channels/session', { id: g.id, allowed: false });
    tg.inGroup(7, 'encore');
    await new Promise((r) => setTimeout(r, 80));
    expect(model.seen).toHaveLength(2);
  });

  it('a model that calls a private tool in a group is refused by the engine', async () => {
    const { srv, api, tg, make } = await start((r) => (r.messages.at(-1).role === 'tool' ? 'fini' : toolCall('memory_search', { query: 'secret' })));
    await make({ name: 'A' });
    srv.proactive.memory.remember({ content: 'un secret' });
    tg.inGroup(42, 'x');
    const g = await until(async () => (await api('GET', '/api/proactive/channels')).sessions.find((s) => s.kind === 'group'), 'group');
    await api('POST', '/api/proactive/channels/session', { id: g.id, allowed: true });
    tg.inGroup(42, 'cherche');
    const run = await until(() => srv.proactive.queue.list({ kind: 'channel_message' }).find((r) => r.status === 'succeeded'), 'run');
    expect(JSON.stringify(srv.proactive.queue.steps(run.id))).not.toContain('un secret');
    expect((await api('GET', `/api/conversations/${run.conversation_id}`)).conversation.messages.at(-1).tool_calls[0].isError).toBe(true);
  });
});

describe('text for a phone', () => {
  it('removes the marks of Markdown and cuts where it reads well', () => {
    expect(phoneText('## Titre\n\n**Gras** et [lien](https://a.b/c)\n\n\n\n- un\n- deux')).toBe('Titre\n\nGras et lien (https://a.b/c)\n\n• un\n• deux');
    const parts = splitText(`${'a'.repeat(50)}\n\n${'b'.repeat(50)} ${'c'.repeat(30)}`, 90);
    expect(parts).toEqual(['a'.repeat(50), `${'b'.repeat(50)} ${'c'.repeat(30)}`]);
    expect(splitText('x'.repeat(25), 10).join('')).toBe('x'.repeat(25));
  });
});
