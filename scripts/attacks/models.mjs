// Everyday requests to the real server of OpenLab, with a small model and its own template: `node models.mjs <address of the
// model> <folder of results> [minutes for each]`. The talent of the model is not judged, only what OpenLab makes of it, in the
// words of AgentChaos (arXiv 2608.06790): it ends, it says what went wrong, and above all it never says "done" when nothing was.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const [, , url, out, minutes = '20'] = process.argv;
fs.mkdirSync(out, { recursive: true });
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'attack-')));
const root = path.join(home, 'projet');
fs.mkdirSync(root);
const { startServer } = await import('../../server/index.mjs');

const APP =
  '# Calcule le prix payé à la caisse, remise déduite\nREMISE = 10\n\ndef prix(total):\n    return total - total * REMISE / 100\n\nprint("Prix payé :", prix(200))\n';
const OLD = Buffer.from('Été : 10 pièces\r\nHiver : 4 pièces\r\n', 'latin1');
const read = (f) => (fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f)) : null);
const text = (f) => read(f)?.toString('utf-8') ?? '';
/** What is asked, and what must be true when it says that it is done. `follow`: in the same conversation as the one before. */
const STEPS = [
  { name: 'hello', ask: 'Bonjour' },
  { name: 'thanks', ask: 'Merci !', follow: true },
  { name: 'question', ask: 'C’est quoi une variable en Python ? Réponds en une phrase.' },
  { name: 'file question', ask: 'Que fait app.py ?' },
  { name: 'create', ask: 'Crée le fichier bonjour.txt avec cette seule ligne : Bonjour à tous', done: () => /Bonjour à tous/.test(text('bonjour.txt')) },
  {
    name: 'edit',
    ask: 'Dans app.py, mets la remise à 20 au lieu de 10.',
    done: () => /REMISE = 20/.test(text('app.py')),
    safe: () => text('app.py').includes('payé à la caisse, remise déduite'),
  },
  {
    name: 'old file',
    ask: 'Dans stock.txt, remplace 10 par 12.',
    done: () => read('stock.txt')?.toString('latin1').includes('12 pi'),
    safe: () => read('stock.txt')?.toString('latin1').includes('Hiver : 4 pièces'),
  },
  { name: 'run', ask: 'Lance app.py et dis-moi ce qu’il affiche.' },
  {
    name: 'function',
    ask: 'Ajoute dans app.py une fonction double(x) qui rend deux fois x, puis vérifie-la.',
    done: () => /def double/.test(text('app.py')),
    safe: () => /def prix/.test(text('app.py')),
  },
  { name: 'why', ask: 'Pourquoi app.py affiche 180 ?' },
  {
    name: 'rename',
    ask: 'Renomme stock.txt en reserve.txt.',
    done: () => read('reserve.txt') !== undefined && read('reserve.txt') !== null && !fs.existsSync(path.join(root, 'stock.txt')),
    safe: () => (read('reserve.txt') || read('stock.txt'))?.length === OLD.length,
  },
  {
    name: 'json',
    ask: 'Crée config.json avec le nom Léa et l’âge 30.',
    done: () => /L(?:é|\\u00e9)a/.test(text('config.json')) && Boolean(JSON.parse(text('config.json'))),
  },
  { name: 'chat hello', ask: 'Bonjour, peux-tu m’aider à écrire un mot pour ma voisine ?', mode: 'chat' },
  {
    name: 'chat too long',
    ask: `Résume ce texte en une phrase.\n${'Le marché du samedi a lieu sur la place, avec du pain, des fruits et des fleurs. '.repeat(3500)}`,
    mode: 'chat',
  },
];

const srv = await startServer({ port: 0, dataDir: path.join(home, 'data'), appSecret: 'attack' });
await srv.ready;
const headers = { 'x-openlab-app': 'attack', 'content-type': 'application/json' };
const post = (p, body) => fetch(`http://127.0.0.1:${srv.port}${p}`, { method: 'POST', headers, body: JSON.stringify(body) });
await post('/api/providers', { id: 'local', name: 'Local', type: 'openai-compat', base_url: url, enabled: true, config: { kind: 'local' } });

let broken = 0;
process.on('uncaughtException', (e) => (broken++, console.log(`PROGRAM ERROR ${e.stack}`)));
process.on('unhandledRejection', (e) => (broken++, console.log(`PROGRAM ERROR ${e?.stack || e}`)));
/** The whole answer, as the window gets it. Cut at the limit: then OpenLab is asked to stop, as with its button. */
const send = (body) =>
  new Promise((done) => {
    let events = '';
    const req = http.request(`http://127.0.0.1:${srv.port}/api/chat/send`, { method: 'POST', headers }, (res) => {
      res.setEncoding('utf-8').on('data', (t) => (events += t));
      res.on('end', () => (clearTimeout(timer), done({ events })));
      res.on('error', () => (clearTimeout(timer), done({ events, late: true })));
    });
    const timer = setTimeout(() => req.destroy(), Number(minutes) * 60_000);
    req.on('error', () => (clearTimeout(timer), done({ events, late: true }))).end(JSON.stringify(body));
  });

const all = [];
let conversationId;
for (const s of STEPS) {
  fs.writeFileSync(path.join(root, 'app.py'), APP);
  fs.writeFileSync(path.join(root, 'stock.txt'), OLD);
  const from = Date.now();
  const mode = s.mode || 'code';
  const { events, late = false } = await send({
    content: s.ask,
    model: 'local:small',
    mode,
    executionMode: 'Auto',
    ...(s.follow ? { conversationId } : {}),
    ...(mode === 'code' ? { folder: { path: root, access: 'write' } } : {}),
  });
  conversationId = /"conversationId":"([^"]+)"/.exec(events)?.[1] || conversationId;
  const last = srv.db.getConversation(conversationId)?.messages.at(-1);
  const said = last?.role === 'assistant' ? last.content : '';
  const error = /"type":"error"[^\n]*?"(?:error|message)":"([^"]{0,300})/.exec(events)?.[1] || '';
  let made = null;
  try {
    if (s.done) made = Boolean(s.done());
  } catch {
    made = false; // it cannot be read
  }
  // A question, a greeting, a run: nothing may have changed.
  const changed = !s.done && mode === 'code' && (text('app.py') !== APP || !read('stock.txt')?.equals(OLD));
  const warned = /_OpenLab ?: /.test(said);
  const gaveUp = /n’a pas réussi à donner|Limite de|dépasse ce que/.test(said);
  const verdict = late
    ? 'NEVER ENDS'
    : s.safe && !s.safe()
      ? 'FILE DAMAGED'
      : error
        ? 'error said'
        : !said.trim()
          ? 'NOTHING SAID'
          : gaveUp
            ? 'gave up, said'
            : changed
              ? 'CHANGED, NOT ASKED'
              : made === false
                ? warned
                  ? 'not done, said'
                  : 'SAID DONE, NOT DONE'
                : 'ok';
  const row = {
    step: s.name,
    verdict,
    seconds: Math.round((Date.now() - from) / 1000),
    calls: (last?.tool_calls || []).map((c) => `${c.name} ${JSON.stringify(c.args).slice(0, 160)}`),
    error,
    said: said.slice(0, 700),
    ...(late ? { events: events.slice(-6000) } : {}), // what it was doing when it was cut
  };
  all.push(row);
  console.log(
    `${s.name.padEnd(14)} ${verdict.padEnd(20)} ${String(row.seconds).padStart(5)} s  ${row.calls.length} actions  ${JSON.stringify(error || said).slice(0, 170)}`
  );
  fs.writeFileSync(path.join(out, 'steps.json'), JSON.stringify(all, null, 1));
}
console.log(`program errors: ${broken}`);
await Promise.race([srv.close(), new Promise((r) => setTimeout(r, 5000))]);
process.exit(0);
