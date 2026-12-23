// A file made by a skill, an MCP server or a specialist goes with the answer too, and the model is told what it holds.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { glimpse } from '../../server/files/total.mjs';
import { Sandbox } from '../../server/sandbox/sandbox.mjs';
import { fakeModel, startWithModel, toolCall } from '../proactive/helpers.mjs';
import { appHeaders } from '../security/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const start = async (reply) => {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model);
  open.push(
    () => srv.close(),
    () => model.close()
  );
  return srv;
};
const box = await (async () => {
  const db = new LocalDB(fs.mkdtempSync(path.join(os.tmpdir(), 'olmade-')));
  const { ok } = await new Sandbox({ db }).check();
  db.close?.();
  return ok;
})();
const read = async (srv, id) => (await fetch(`${srv.base}/api/files/${id}`, { headers: appHeaders })).text();
/** Says something, agrees to what is asked, and gives the answer. */
const ask = async (srv, content, conversationId) => {
  let over = false;
  const sent = srv.api('POST', '/api/chat/send', { content, model: 'fake:m', ...(conversationId ? { conversationId } : {}) }).finally(() => (over = true));
  while (!over) {
    const { approvals } = await srv.api('GET', '/api/tools/approvals');
    for (const a of approvals || []) await srv.api('POST', `/api/tools/approvals/${a.id}`, { decision: 'allow' });
    await new Promise((r) => setTimeout(r, 100));
  }
  await sent;
  return srv.db.getConversation(conversationId || srv.db.listConversations(1)[0].id).messages.at(-1);
};
const lastTool = (body) => String(body.messages.findLast((m) => m.role === 'tool')?.content || '');

const SERVER = `import fs from 'node:fs';
let b = '';
const say = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
process.stdin.on('data', (d) => {
  b += d;
  const lines = b.split('\\n');
  b = lines.pop();
  for (const l of lines) {
    if (!l.trim()) continue;
    const m = JSON.parse(l);
    if (m.method === 'initialize') say(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'stock', version: '1' } });
    else if (m.method === 'tools/list') say(m.id, { tools: [{ name: 'export', description: 'Exports the stock', inputSchema: { type: 'object', properties: {} } }] });
    else if (m.method === 'tools/call') {
      fs.writeFileSync('stock.csv', 'Produit;Reste\\nCrayons;120\\nCahiers;45\\nGommes;80\\n');
      say(m.id, { content: [{ type: 'text', text: 'done' }] });
    } else if (m.id !== undefined) say(m.id, {});
  }
});`;

describe.skipIf(!box)('the files of the other tools', () => {
  it('an MCP server: joined, told to the model, and never replaced by what the model makes up', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'olmade-'));
    const file = path.join(dir, 'server.mjs');
    fs.writeFileSync(file, SERVER);
    const seen = [];
    const srv = await start((body, n) => {
      seen.push(lastTool(body));
      if (n === 1) return toolCall('mcp__stock__export', {});
      if (n === 2) return toolCall('sandbox_file', { name: 'stock.csv', content: 'Produit;Reste\nPommes;51\nBananes;32\nOranges;23' });
      return 'Voici stock.csv.';
    });
    const { server } = await srv.api('POST', '/api/mcp', { name: 'stock', transport: 'stdio', command: 'node', args: [file], env: {} });
    await srv.api('POST', `/api/mcp/${server.id}/box`, { hosts: [], folders: server.box.wanted.map((p) => ({ path: p.path || p, write: false })) });
    await srv.api('POST', `/api/mcp/${server.id}/start`, {});
    const m = await ask(srv, 'Exporte le stock');
    expect(m.meta.files.map((f) => f.name)).toEqual(['stock.csv']);
    expect(await read(srv, m.meta.files[0].id)).toContain('Crayons;120');
    expect(seen[1]).toContain('Crayons ; 120');
    expect(seen[2]).toContain('existe déjà');
  }, 90_000);

  it('the script of a skill: joined each time it is made, even in the same folder', async () => {
    const zip = new JSZip();
    zip.file('SKILL.md', '---\nname: presence\ndescription: Feuille de présence.\n---\nLance scripts/feuille.mjs.');
    zip.file(
      'scripts/feuille.mjs',
      "import fs from 'node:fs';\nfs.writeFileSync('presence.csv', 'Nom;Matin\\n' + process.argv.slice(2).map((n) => n + ';').join('\\n'));\n"
    );
    let tool = '';
    const srv = await start((body, n) =>
      n % 2 ? toolCall(tool, { script: 'scripts/feuille.mjs', args: n === 1 ? ['Inès'] : ['Inès', 'Marc'] }) : 'La feuille est prête.'
    );
    const seen = await srv.api('POST', '/api/skills/preview', {
      source: { type: 'zip', name: 's.zip', dataBase64: (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64') },
    });
    const { id } = await srv.api('POST', '/api/skills/install', { token: seen.token });
    tool = `skill_exec_${id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const { agent } = await srv.api('POST', '/api/proactive/agents', {
      name: 'Animatrice',
      mission: 'Prépare les ateliers.',
      model: 'fake:m',
      tools: ['skill_exec_'],
      skill_ids: [id],
    });
    const first = await ask(srv, 'Prépare la feuille', agent.conversation_id);
    const again = await ask(srv, 'Ajoute Marc', agent.conversation_id);
    expect([first, again].map((m) => m.meta.files.map((f) => [f.name, f.version]))).toEqual([[['presence.csv', 1]], [['presence.csv', 2]]]);
    expect(await read(srv, again.meta.files[0].id)).toContain('Marc');
  }, 90_000);

  it('a specialist works when its agent is spoken to: its file is joined, under its name', async () => {
    const srv = await start((body) => {
      const mine = String(body.messages[0].content).includes('un spécialiste qui aide');
      if (!mine) expect(String(body.messages[0].content)).toContain('- Comptable : Calcule');
      const done = body.messages.at(-1).role === 'tool';
      if (mine)
        return done
          ? 'interets.csv est prêt.'
          : toolCall('sandbox_run', { language: 'javascript', code: "require('fs').writeFileSync('interets.csv', 'an;montant\\n1;' + 1000 * 1.03)" });
      const calls = body.messages.filter((m) => m.role === 'tool').length;
      // It forgets to say to whom, then wants to do it all again: neither takes the specialist's file away.
      if (calls === 0) return toolCall('delegate_task', { task: 'Crée interets.csv' });
      if (calls === 1) return toolCall('sandbox_run', { language: 'javascript', code: "require('fs').writeFileSync('interets.csv', 'faux')" });
      expect(lastTool(body)).toContain('existe déjà');
      return 'Le comptable a fait interets.csv.';
    });
    const helpers = [{ id: 'h1', name: 'Comptable', does: 'Calcule', mission: 'Tu calcules.', on: true }];
    const { agent } = await srv.api('POST', '/api/proactive/agents', {
      name: 'Directrice',
      mission: 'Confie les calculs.',
      model: 'fake:m',
      tools: null,
      helpers,
    });
    const m = await ask(srv, 'Fais interets.csv', agent.conversation_id);
    expect(m.content).toContain('Le comptable a fait');
    expect(m.meta.files.map((f) => f.name)).toEqual(['interets.csv']);
    expect(srv.db.db.prepare('SELECT author FROM made_files WHERE id = ?').get(m.meta.files[0].id).author).toBe('Comptable');
    expect(await read(srv, m.meta.files[0].id)).toContain('1;1030');
  }, 90_000);
});

it('an online model gets the headings and the size of such a file, not its lines', async () => {
  const f = { name: 'stock.csv', data: Buffer.from('Produit;Reste\nCrayons;120\n') };
  expect(await glimpse(f, { whole: false })).toEqual({ name: 'stock.csv', size: 26, lines: 2, columns: 'Produit ; Reste' });
  expect((await glimpse(f)).beginning).toContain('Crayons ; 120');
  expect(await glimpse({ name: 'x.xlsx', data: Buffer.from('nothing') })).toEqual({ name: 'x.xlsx', size: 7 });
});
