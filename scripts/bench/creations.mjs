// One thing to make, asked as a person does with a tile of Code, to the real server of OpenLab:
// `node creations.mjs <site|app|report> <address of the model> <folder of results>`
// Nothing is graded here: the files, the answer, the steps and the time are kept, to be looked at.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../server/index.mjs';

const ASKED = {
  site: 'Crée le site d’une boulangerie de quartier, « Au Pain Doré », à Nantes : une page d’accueil, les produits avec leurs prix, les horaires et un moyen de nous contacter.',
  app: 'Gérer les réservations de salles d’une association : trois salles, choisir une date et un créneau, voir les réservations, en annuler une, et refuser deux réservations au même moment.',
  report: 'À partir de ventes.csv, écris un rapport d’une page pour ma gérante : le chiffre d’affaires par mois et par produit, ce qui monte ou baisse, et une recommandation.',
};
const [, , kind, url, out] = process.argv;
fs.mkdirSync(out, { recursive: true });
const root = path.join(fs.realpathSync(os.homedir()), 'Creations', kind);
fs.mkdirSync(root, { recursive: true });
if (kind === 'report') {
  // Written by a rule, so that the right figures are known: checked by hand afterwards.
  const products = [['Pain', 1.2, 900, 1.02], ['Croissant', 1.1, 600, 1.08], ['Gâteau', 18, 40, 0.93]];
  const rows = ['mois,produit,quantite,prix_unitaire'];
  for (let m = 1; m <= 6; m++) for (const [name, price, start, rate] of products) rows.push(`2026-0${m},${name},${Math.round(start * rate ** (m - 1))},${price}`);
  fs.writeFileSync(path.join(root, 'ventes.csv'), `${rows.join('\n')}\n`);
}

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-creation-'));
const srv = await startServer({ port: 0, dataDir: data, appSecret: 'banc' });
await srv.ready;
const call = (p, body) => fetch(`http://127.0.0.1:${srv.port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-openlab-app': 'banc', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
await call('/api/providers', { id: 'local', name: 'Local', type: 'openai-compat', base_url: url, enabled: true, config: { kind: 'local' } });

const started = Date.now();
const res = await call('/api/chat/send', { content: ASKED[kind], model: 'local:gemma-4-26b-a4b-it', mode: 'code', kind, executionMode: 'Auto', folder: { path: root, access: 'write' } });
let text = '';
let id = '';
for await (const chunk of res.body) {
  text += Buffer.from(chunk).toString();
  id ||= /"conversationId":"([^"]+)"/.exec(text)?.[1] || /"conversation":\{"id":"([^"]+)"/.exec(text)?.[1] || '';
}
const minutes = Math.round((Date.now() - started) / 6000) / 10;
fs.writeFileSync(path.join(out, 'evenements.txt'), text);
const { conversations } = await (await call('/api/bootstrap')).json();
id ||= conversations[0]?.id;
const { messages } = await (await call(`/api/conversations/${id}`)).json().then((c) => c.conversation || c);
const last = messages.at(-1);
fs.writeFileSync(path.join(out, 'reponse.json'), JSON.stringify(last, null, 1));
const session = await (await call(`/api/code/session/${id}`)).json();
fs.writeFileSync(path.join(out, 'session.json'), JSON.stringify(session, null, 1));
fs.cpSync(root, path.join(out, 'dossier'), { recursive: true, filter: (f) => !/[\\/](?:node_modules|\.git)([\\/]|$)/.test(f) });
console.log(`${kind}: ${minutes} min, ${(session.files || []).map((f) => `${f.path} (+${f.added})`).join(', ') || 'no file'}`);
console.log(last.content);
await srv.close();
process.exit(0);
