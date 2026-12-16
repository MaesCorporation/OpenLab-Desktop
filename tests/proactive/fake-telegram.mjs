// The part of the Telegram Bot API that OpenLab uses, under the control of a test.
import { serve } from './helpers.mjs';

export const TOKEN = `123456789:${'A'.repeat(35)}`;
const BOT = 'openlab_test_bot';

export async function fakeTelegram() {
  const bot = { calls: [], files: {}, updates: [], next: 1, waiting: [], down: false };
  const push = (u) => {
    bot.updates.push({ update_id: bot.next++, ...u });
    for (const w of bot.waiting.splice(0)) w();
  };
  const server = await serve((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', async () => {
      const data = Buffer.concat(parts);
      const reply = (result) => res.end(JSON.stringify({ ok: true, result }));
      if (req.url.startsWith(`/file/bot${TOKEN}/`)) return res.end(bot.files[req.url.split('/').pop()] || '');
      if (!req.url.startsWith(`/bot${TOKEN}/`)) return res.writeHead(401).end('{"ok":false,"error_code":401,"description":"Unauthorized"}');
      const method = req.url.split('/').pop();
      if (bot.down && method !== 'getUpdates') return res.writeHead(502).end('{}');
      const form = (req.headers['content-type'] || '').startsWith('multipart/');
      const p = form ? { multipart: data.toString('utf-8') } : JSON.parse(data.toString() || '{}');
      if (method === 'getMe') return reply({ username: BOT });
      if (method === 'getFile') return reply({ file_path: `documents/${p.file_id}` });
      if (method === 'getUpdates') {
        const ready = () => bot.updates.filter((u) => u.update_id >= p.offset);
        if (!ready().length) await new Promise((r) => (bot.waiting.push(r), res.on('close', r)));
        return reply(ready());
      }
      bot.calls.push({ method, ...p });
      reply({ message_id: bot.calls.length });
    });
  });
  const person = (id) => ({ id, first_name: id === 42 ? 'Ada' : 'Eve' });
  /** @param {object} [more] other fields of the message (photo, document, entities…) */
  const message = (id, text, more = {}) => push({ message: { chat: { id, type: 'private', first_name: person(id).first_name }, from: person(id), text, ...more } });
  const inGroup = (from, text, { mention = true, thread = 0, group = -100, title = 'Équipe' } = {}) => {
    const full = mention ? `@${BOT} ${text}` : text;
    push({
      message: {
        chat: { id: group, type: 'supergroup', title },
        from: person(from),
        text: full,
        entities: mention ? [{ type: 'mention', offset: 0, length: BOT.length + 1 }] : [],
        ...(thread ? { is_topic_message: true, message_thread_id: thread } : {}),
      },
    });
  };
  const press = (id, data, from = id) => push({ callback_query: { id: 'q', from: { id: from }, data, message: { message_id: 1, chat: { id }, text: 'question' } } });
  const sent = (method = 'sendMessage') => bot.calls.filter((c) => c.method === method);
  const texts = () => sent().map((c) => c.text);
  return { bot, message, inGroup, press, sent, texts, base: `http://127.0.0.1:${server.address().port}`, close: () => (server.closeAllConnections(), new Promise((r) => server.close(r))) };
}
