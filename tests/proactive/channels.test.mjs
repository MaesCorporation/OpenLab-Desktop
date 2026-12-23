// Phase 13: talking to the agents from Telegram. A fake Bot API stands for the real one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalEngine } from '../../server/engine/engine.mjs';
import { LinkCode } from '../../server/channels/base.mjs';
import { phoneText, splitText } from '../../server/channels/gateway.mjs';
import { fakeTelegram, TOKEN } from './fake-telegram.mjs';
import { fakeModel, serve, startWithModel, systemOf, toolCall, toolsOf, until } from './helpers.mjs';

/** 0.6 s of a 440 Hz sound, as the phones send it: Opus in an Ogg file. */
const VOICE = Buffer.from(
  'T2dnUwACAAAAAAAAAABnb3cjAAAAAJr/iiEBE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAAGdvdyMBAAAAw5TL2wE+T3B1c1RhZ3MNAAAATGF2ZjYyLjEzLjEwMgEAAAAdAAAAZW5jb2Rlcj1MYXZjNjIuMzAuMTAwIGxpYm9wdXNPZ2dTAAS4cQAAAAAAAGdvdyMCAAAAkrBOjh8zKSktLTIvKicnJCspJSkqJiUeHBgYMRodIx0nGSUWSIIut2xWt/QAAeXNne0apukF6hWQZ2KkC5KbXEyVNxBD68hlLPD8gzDYh9tZCJ1+JBKgSKSIV6yYhQNXTAIfGTm0nkHJWMGbL8eZiIIftpTJWuVBs6TbD3R6leBInBtST9nJoT5QndYhnZEYGRT1JEUJjAFGIQS+rD/Y7CjMclBO83jeKEicG1JWziIpfymIrvf1RTzYpV/4QNQthv2p/uPiD7ABdW+9NvB//C7t7t2WMEicG1G0HL9KKVnYToJPlMdg/tl3jTur0bkF+HTUmYe+Nd3fLZCR2L1/MEeh+kicG1JWziIak09JvrwCZSNAmZJR8Rv9cwxuueTFPuLgeCbWWe/htX/MFszRsuAaAPDgSJwbUbQcv6ZaU7N527f9ZsIOrpnBDna6vPVZUlLIUfITz/yDbpqmIZ0n3dkN+kBInBtSVs4jiHSRwySOhUdOc2pYRLZeDDvWkBI6WKnc+m2KENavvzpGroBInBtSVs4iKkUCACR84Sn8rxlyUABhDm20C8NYiV+X7cEy7odzQIBInBufdZz8RZ5zKQpFxkv42Udy8xxrAeU3uhFrXtJLJOc4rPXI7SBInBtXS92wCqLv0K2MMnp3mxb199ZYfZVc71YMKAaYkvg5f4BInJOSVs4iKjb4n5jgVCooeNyWcfMQRf8I6MHlrLSKXptBzFnMvD4RrbKmSJyTklbOI3Z7O8gp+NFVLsIKE497XacIXX/bsnl4dkX0jfT05p0/bjBInJOSVs4f6hDJIUy05wrqegp0Py5QiUDGvd2VevdHlPryryOcSJyTklbOH9aNC1lc8TazgU4EL6ves4sTMqSkiKnljuX+kdcgeZ+cZ8BInJOXZtpXLvfmd5U5HG88lYAnvVewq6KvEH39DNw6k9qbthuDLGopH0hInJwXwTpTj3VeOjQ3Vd1lcO7y6Ss6uhgmo6ln6q5lEXFbL+M2qkidaPl4XIvjcwKrVwgUnL9DJUnF3ggze1dhCx7S5II0dCHM1CBInWj5eFyCNa4/LDAxAMgx27DgQD2JMmXqimlbYKRInWj5eFyCAHS7niAEbO0SCjQeEUM2Chqlx002SJ1pB0t+eiqle97lO5lR/o69xotHTeqcSJ1o+XhcgfnW3HWqj2ha+Q2AkBmkx0/YSKB5bC/9c5YunWd8E6mcY0Hj3v/HLqurrLlY638A9FGRT8XxCY6+3eD7NDSl0sUTc0if+pLZ/R9cX7AtgKTPxHmS35ZjgsTkmVJASJ/x9IA2QzzrYD7iRTx8MWe9NEAzNQ+ytJK6oqpIn/qMCadOZ1MKouWj7XIaVoZfZZLof1xnIRzu437HwNIIKEif8fSANkM86z6zngMO3OSMHjQpxNGIz2X3NmmfSKBvp//BjYFUCHfryYN7b6VgpoORyKwjg2AbEbyPHLJxvVimGS5SSJ/6ktn9H1xRW0AAZvK6/vJj2Jkm0dk5mEif+owJp05HlKZhQojhols6lE/5yaMM0Js8IK/EgeAr9VZA44BIBhnl8BHmwnUQwJpJ2KoESdG6LIuK',
  'base64'
);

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
  // Only the simulated model: the real services, on this computer or online, would answer /model when they can.
  for (const p of srv.db.listProvidersPublic().filter((x) => x.id !== 'fake'))
    await srv.api('POST', '/api/providers', { ...p, enabled: false, ...(p.id === 'ollama' ? { base_url: 'http://127.0.0.1:9' } : {}) });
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

describe('one bot per agent', () => {
  it('answers as its agent only, in its own conversation, and can be removed', async () => {
    const { srv, api, tg, make, model } = await start((r) => `vu : ${systemOf(r).includes('Cuisiner') ? 'Chef' : 'autre'}`, { linked: false });
    await make({ name: 'Assistant', mission: 'Aider.', template: 'main' });
    const chef = await make({ name: 'Chef', mission: 'Cuisiner.' });
    const id = `telegram@${chef.id}`;
    await api('POST', '/api/proactive/channels/bot', { kind: 'telegram', agentId: chef.id });
    const bot = async () => (await api('GET', '/api/proactive/channels')).channels.find((c) => c.id === id);
    expect(await bot()).toMatchObject({ kind: 'telegram', agentId: chef.id, agentName: 'Chef', configured: false });
    await api('POST', `/api/proactive/channels/${id}/setup`, { token: TOKEN });
    // Its token has its own key, never the one of the main bot.
    expect(srv.db.getSecret(`${id}.token`)).toBe(TOKEN);
    expect(srv.db.getSecret('telegram.token')).toBeFalsy();
    tg.message(42, (await bot()).code.value.toLowerCase().replace('-', ' '));
    await until(async () => (await bot()).linked, 'link');
    await until(() => tg.texts().length === 1, 'welcome');
    tg.message(42, 'bonjour');
    await until(() => tg.texts().length === 2, 'answer');
    expect(tg.texts().at(-1)).toContain('vu : Chef');
    // No switching on the bot of one agent.
    tg.message(42, '/use Assistant');
    await until(() => tg.texts().length === 3, 'refusal');
    expect(tg.texts().at(-1)).toContain('Ce bot est celui de Chef');
    // What this agent has to say goes out through its own bot, though the main bot is not set up.
    srv.proactive.notifications.notify({ agentId: chef.id, kind: 'insight', title: 'Recette prête', body: 'Le gratin.' });
    await until(() => tg.texts().some((t) => t.includes('Recette prête')), 'notice through its bot');
    expect(model.seen.length).toBe(1);
    expect(srv.db.getSetting('channelBots')).toEqual([{ kind: 'telegram', agentId: chef.id }]);
    await api('POST', `/api/proactive/channels/${id}/remove`, {});
    expect(await bot()).toBeUndefined();
    expect(srv.db.getSecret(`${id}.token`)).toBeFalsy();
    expect(srv.db.getSetting('channelBots')).toEqual([]);
  });

  it('refuses an unknown channel or agent', async () => {
    const { api } = await start(undefined, { linked: false });
    expect(await api('POST', '/api/proactive/channels/bot', { kind: 'pigeon', agentId: 'x' })).toMatchObject({ error: 'Canal inconnu.' });
    expect((await api('POST', '/api/proactive/channels/bot', { kind: 'telegram', agentId: 'inconnu' })).error).toBeTruthy();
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

  it('reads a photo and a document, refuses a song, and says what a voice message needs', async () => {
    const { tg, make, ask, model } = await start();
    await make({ name: 'A' });
    tg.bot.files.ph = Buffer.from('iVBORw0KGgo', 'base64');
    tg.bot.files.doc = Buffer.from('le code est 7431');
    await ask(undefined, { caption: 'regarde', photo: [{ file_id: 'small', file_size: 1 }, { file_id: 'ph', file_size: 9 }] });
    const user = (r) => r.messages.filter((m) => m.role === 'user').at(-1);
    expect(user(model.seen[0]).content.map((p) => p.type)).toEqual(['text', 'image_url']);
    await ask(undefined, { document: { file_id: 'doc', file_name: 'notes.txt', mime_type: 'text/plain', file_size: 16 } });
    expect(JSON.stringify(user(model.seen[1]).content)).toContain('7431');
    expect((await ask(undefined, { audio: { file_id: 'v', mime_type: 'audio/mpeg', file_size: 5 } })).text).toMatch(/son et la vidéo/);
    expect((await ask(undefined, { voice: { file_id: 'v', mime_type: 'audio/ogg', file_size: 5 } })).text).toMatch(/installez la dictée/);
    expect(model.seen).toHaveLength(2);
  });

  it('understands a voice message on this computer, shows what it heard, and answers', async () => {
    const { srv, tg, make, model } = await start(() => 'Entendu.');
    const a = await make({ name: 'A' });
    const heard = [];
    vi.spyOn(LocalEngine.prototype, 'voiceReady').mockReturnValue(true);
    vi.spyOn(LocalEngine.prototype, 'transcribe').mockImplementation(async (wav) => (heard.push(wav), 'Quel temps fait-il ?'));
    tg.bot.files.v = VOICE;
    tg.message(42, undefined, { voice: { file_id: 'v', mime_type: 'audio/ogg', file_size: VOICE.length } });
    await until(() => tg.texts().includes('Entendu.'), 'answer');
    expect(tg.texts()).toContain('J’ai entendu : « Quel temps fait-il ? »');
    // 16 kHz mono, and the 440 Hz of the recording.
    expect([heard[0].toString('latin1', 0, 4), heard[0].readUInt32LE(24), heard[0].readUInt16LE(22)]).toEqual(['RIFF', 16000, 1]);
    let turns = 0;
    for (let i = 46; i < heard[0].length; i += 2) if (heard[0].readInt16LE(i - 2) < 0 && heard[0].readInt16LE(i) >= 0) turns++;
    expect(Math.abs(turns / ((heard[0].length - 44) / 32000) - 440)).toBeLessThan(15);
    const { messages } = srv.db.getConversation(a.conversation_id);
    expect(messages[0]).toMatchObject({ role: 'user', content: 'Quel temps fait-il ?', meta: { channel: 'telegram', voice: true }, attachments: [] });
    expect(model.seen).toHaveLength(1);
    // Damaged: said, and nothing is asked to a model.
    tg.bot.files.v = VOICE.subarray(0, 60);
    tg.message(42, undefined, { voice: { file_id: 'v', mime_type: 'audio/ogg', file_size: 60 } });
    await until(() => tg.texts().some((x) => x.includes('message vocal illisible')), 'refused');
    expect(model.seen).toHaveLength(1);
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
