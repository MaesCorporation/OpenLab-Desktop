// The files an answer makes: joined to it, kept with their versions, previewed without being run, and never pretended.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { unconfirmed } from '../../server/ai/trace.mjs';
import { LocalDB } from '../../server/db.mjs';
import { completeFiles, tableIn } from '../../server/files/complete.mjs';
import { amountsIn, askTotal, madeUp, noTotal, withoutTotal } from '../../server/files/total.mjs';
import { makeFile } from '../../server/files/write.mjs';
import { oldWords, Sandbox } from '../../server/sandbox/sandbox.mjs';
import { askAgain, calledInWords, wantedFiles } from '../../server/files/wanted.mjs';
import { preview, readCsv, readXlsx } from '../../server/files/preview.mjs';
import { appHeaders, rawRequest, tempDir } from '../security/helpers.mjs';
import { fakeModel, startWithModel, toolCall } from '../proactive/helpers.mjs';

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
  const db = new LocalDB(tempDir('olmade-'));
  const { ok } = await new Sandbox({ db }).check();
  db.close?.();
  return ok;
})();
const program = (code) => toolCall('sandbox_run', { language: 'javascript', code });
const bytes = async (srv, id) => (await rawRequest(srv.base, { path: `/api/files/${id}`, headers: appHeaders })).body;
const talk = async (api, srv, content, conversationId) => {
  await api('POST', '/api/chat/send', { content, model: 'fake:m', ...(conversationId ? { conversationId } : {}) });
  const conv = srv.db.listConversations(1)[0];
  return srv.db.getConversation(conv.id);
};

describe.skipIf(!box)('joined to the answer', () => {
  it('a file, then its new version with the new message; the old one stays', async () => {
    const steps = [
      program("require('fs').writeFileSync('ventes.csv', 'mois;total\\njanvier;40\\n')"),
      'Voici ventes.csv.',
      program("const fs = require('fs'); fs.writeFileSync('ventes.csv', 'mois;total\\njanvier;42\\n'); fs.writeFileSync('notes.md', '# Notes')"),
      'C’est corrigé.',
      'Le fichier ventes.csv est toujours là.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, steps.length - 1)]);
    const { api } = srv;
    let conv = await talk(api, srv, 'Fais un CSV');
    const first = conv.messages.at(-1).meta.files;
    expect(first).toEqual([{ id: expect.any(String), name: 'ventes.csv', size: 22, version: 1 }]);
    expect(conv.messages.at(-1).meta.unconfirmed).toBeUndefined();
    conv = await talk(api, srv, 'Corrige', conv.id);
    const second = conv.messages.at(-1).meta.files;
    expect(second.map((f) => [f.name, f.version])).toEqual([
      ['notes.md', 1],
      ['ventes.csv', 2],
    ]);
    expect(await bytes(srv, first[0].id)).toContain('40');
    expect(await bytes(srv, second[1].id)).toContain('42');
    // Named again without being made again: the same version is joined.
    conv = await talk(api, srv, 'Où est-il ?', conv.id);
    expect(conv.messages.at(-1).meta.files).toEqual([second[1]]);
    // Emptying the box changes nothing.
    for (const b of (await api('GET', '/api/sandbox/boxes')).boxes) await api('DELETE', `/api/sandbox/boxes/${b.id}`);
    expect((await api('GET', `/api/files/${second[1].id}/preview`)).preview.sheets[0].rows[1]).toEqual(['janvier', '42']);
    const { project } = await api('POST', '/api/projects', { name: 'Boutique' });
    expect(await api('POST', `/api/files/${second[1].id}/keep`, { projectId: project.id })).toMatchObject({
      read: true,
      file: { name: 'ventes.csv', project_id: project.id },
    });
  }, 60_000);
});

describe('what is not the file', () => {
  it('a placeholder is refused, a text that speaks of one is not', async () => {
    for (const t of ['S17 content placeholder', 'Lorem ipsum dolor sit amet', 'Contenu à venir', 'Insert your data here'])
      await expect(makeFile('notes.txt', t), t).rejects.toThrow(/provisoire|placeholder/);
    expect(
      (await makeFile('notes.md', '# Formulaires\n\nUn placeholder est le texte gris affiché dans un champ vide avant la saisie.')).data.length
    ).toBeGreaterThan(40);
  });
  it('a file with next to nothing in it says so', async () => {
    expect((await makeFile('a.csv', 'mois;total')).thin).toBe(true);
    expect((await makeFile('a.xlsx', 'mois;total\njanvier;40')).thin).toBe(false);
    expect((await makeFile('a.docx', '# Titre')).thin).toBe(true);
  });
});

describe.skipIf(!box)('drafts', () => {
  it('the files the answer names come first, those made on the way are set apart, and placeholders are left out', async () => {
    const steps = [
      program(
        "const fs = require('fs'); fs.writeFileSync('essai.csv', 'a;b\\n1;2\\n'); fs.writeFileSync('ventes.csv', 'mois;total\\njanvier;40\\n'); fs.writeFileSync('S17.txt', 'S17 content placeholder')"
      ),
      'Voici ventes.csv.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 1)]);
    const files = (await talk(srv.api, srv, 'Fais un CSV')).messages.at(-1).meta.files;
    expect(files.map((f) => [f.name, Boolean(f.draft)])).toEqual([
      ['ventes.csv', false],
      ['essai.csv', true],
    ]);
    // Set apart, never lost: it opens like the others.
    expect((await srv.api('GET', `/api/files/${files[1].id}/preview`)).preview.kind).toBe('table');
  }, 60_000);
  it('a document or a picture that the answer forgot to name stays in sight', async () => {
    const steps = [
      program(
        "const fs = require('fs'); for (const n of ['b.csv', 'essai.csv', 'courbe.png', 'bilan.pdf', 'trace.log', 'calcul.py']) fs.writeFileSync(n, Buffer.from({ 'courbe.png': '\\x89PNG ', 'bilan.pdf': '%PDF-1.4 ' }[n] || '' + 'contenu de ' + n, 'latin1'))"
      ),
      'Voici b.csv.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 1)]);
    const files = (await talk(srv.api, srv, 'Fais un CSV')).messages.at(-1).meta.files;
    expect(files.filter((f) => !f.draft).map((f) => f.name)).toEqual(['b.csv', 'bilan.pdf', 'courbe.png']);
    expect(
      files
        .filter((f) => f.draft)
        .map((f) => f.name)
        .sort()
    ).toEqual(['calcul.py', 'essai.csv', 'trace.log']);
  }, 60_000);
  it('a call that the server of the model could not read is asked again, twice at most, then once without tools', async () => {
    const unread = { status: 500, body: '{"error":"The model produced output that does not match the expected peg-native format"}' };
    const srv = await start((_b, n) => (n < 3 ? unread : 'Bonjour.'));
    expect((await talk(srv.api, srv, 'Bonjour')).messages.at(-1).content).toBe('Bonjour.');
    const tools = [];
    const never = await start((b) => (tools.push(Boolean(b.tools?.length)), unread));
    await talk(never.api, never, 'Bonjour').catch(() => {});
    expect(tools).toEqual([true, true, true, false]);
    // Llama 3.2 3B: it cannot call, and can still write its note.
    const plain = await start((b) => (b.tools?.length ? unread : 'Chère voisine, merci.'));
    expect((await talk(plain.api, plain, 'Écris un mot pour ma voisine')).messages.at(-1).content).toBe('Chère voisine, merci.');
  }, 60_000);
  it('a program to run oneself is not the answer once the files are there; it stays with the thinking', async () => {
    const steps = [
      'Voici un script à lancer :\n```python\nprint(1)\n```',
      toolCall('sandbox_file', { name: 'ventes.csv', content: 'Mois;Ventes\nJanvier;12' }),
      'Voici ventes.csv.',
    ];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 2)]);
    const m = (await talk(srv.api, srv, 'Crée ventes.csv')).messages.at(-1);
    expect(m.content).toBe('Voici ventes.csv.');
    expect(m.meta.trace.thinking.text).toContain('print(1)');
    // Asked for, the program is the answer.
    const both = await start((_b, n) => steps[Math.min(n - 1, 2)]);
    expect((await talk(both.api, both, 'Crée ventes.csv et montre le script')).messages.at(-1).content).toContain('print(1)');
  }, 60_000);
  it('the file of a scheduled task is under what the agent says in its own conversation, and stays when the task is erased', async () => {
    const srv = await start((_b, n) =>
      n === 1 ? toolCall('sandbox_file', { name: 'stock.csv', content: 'Produit;Quantité\nFarine;12' }) : 'Voici stock.csv.'
    );
    const { api } = srv;
    const { agent } = await api('POST', '/api/proactive/agents', { name: 'Stocks', mission: 'Suivre les stocks.', model: 'fake:m' });
    const { tasks } = await api('POST', '/api/tasks', {
      name: 'Matin',
      prompt: 'Crée stock.csv',
      cron_expr: '0 9 * * *',
      agent_id: agent.id,
      notify_policy: 'always',
    });
    await api('POST', `/api/tasks/${tasks[0].id}/run`);
    let said;
    for (let i = 0; i < 100 && !said; i++) {
      await new Promise((r) => setTimeout(r, 100));
      said = srv.db.getConversation(agent.conversation_id)?.messages.at(-1);
    }
    expect(said).toMatchObject({ content: 'Voici stock.csv.', meta: { proactive: true, files: [{ name: 'stock.csv', version: 1 }] } });
    const [run] = (await api('GET', `/api/tasks/${tasks[0].id}/runs`)).runs;
    await api('DELETE', `/api/conversations/${run.conversation_id}`);
    expect(await bytes(srv, said.meta.files[0].id)).toContain('Farine');
  }, 60_000);
  it('a model that breaks down after its files does not take them away', async () => {
    const unread = { status: 500, body: '{"error":"The model produced output that does not match the expected peg-native format"}' };
    const srv = await start((_b, n) => (n === 1 ? toolCall('sandbox_file', { name: 'ventes.csv', content: 'Mois;Ventes\nJanvier;12' }) : unread));
    const m = (await talk(srv.api, srv, 'Crée ventes.csv')).messages.at(-1);
    expect(m.content).toBe('Le modèle n’a pas pu finir sa réponse. Voici ce qui a été créé : ventes.csv.');
    expect(m.meta.files.map((f) => f.name)).toEqual(['ventes.csv']);
  }, 60_000);
  it('amounts worked out in the head of a model are sent back to a program, then said', async () => {
    const wish = 'Calcule un budget de 300 € augmenté de 5 % par mois et donne-moi budget.csv';
    const byHead = 'Mois;Montant\n1;300\n2;315\n3;330.75\n4;347.29\n5;364.65\n6;382.93\n7;402.13';
    expect(madeUp(byHead, [wish])).toBeGreaterThan(3);
    expect(madeUp(byHead, [wish, '{"output":"315.0 330.75 347.2875 364.651875 382.93 402.13"}'])).toBe(0);
    expect(madeUp('Mois;Montant\n1;300\n2;=B2*1.05\n3;=B3*1.05\n4;=B4*1.05\n5;=B5*1.05', [wish])).toBe(0);
    const hand = toolCall('sandbox_file', { name: 'budget.csv', content: byHead });
    const right = [hand, program("require('fs').writeFileSync('budget.csv', 'Mois,Montant\\n1,300\\n2,315\\n3,330.75')"), 'Voici budget.csv.'];
    const good = await start((_b, n) => right[Math.min(n - 1, 2)]);
    const m = (await talk(good.api, good, wish)).messages.at(-1);
    expect(JSON.parse(m.tool_calls[0].output).error).toContain('calculés de tête');
    expect(m.content).toBe('Voici budget.csv.');
    // A comma may part two cells: "3,330.75" is the line 3 and its amount.
    expect(madeUp('Mois,Montant\n1,300\n2,315\n3,330.75\n4,347.29', [wish, '{"output":"1 300\\n2 315.0\\n3 330.75\\n4 347.2875"}'])).toBe(0);
    expect(madeUp('Mois,Montant\n1,300\n2,315\n3,330.75\n4,347.29', [wish])).toBe(3);
    // A program that only copies such amounts is no calculation.
    expect(madeUp('v = [300,315,330.75,347.2875,364.652875,382.93571875]', [wish], { code: true })).toBe(4);
    expect(
      madeUp(
        'for i in range(12): a = 300 * 1.05 ** i; w = 72.5; c.drawString(50,700,t); c.drawString(120,680,t); c.drawString(250,665,t); c.drawString(350,650,t)',
        [wish],
        { code: true }
      )
    ).toBe(0);
    const copied = program("require('fs').writeFileSync('budget.csv', 'Mois,Montant\\n4,347.29\\n5,364.65\\n6,382.93\\n7,402.13')");
    const list = [copied, right[1], 'Voici budget.csv.'];
    const code = await start((_b, n) => list[Math.min(n - 1, 2)]);
    const c = (await talk(code.api, code, wish)).messages.at(-1);
    expect(JSON.parse(c.tool_calls[0].output).error).toContain('calculés de tête');
    // Nor does one replace what a program worked out.
    const over = [right[1], hand, 'Voici budget.csv.'];
    const kept = await start((_b, n) => over[Math.min(n - 1, 2)]);
    const k = (await talk(kept.api, kept, wish)).messages.at(-1);
    expect(JSON.parse(k.tool_calls[1].output).error).toContain('a déjà calculé budget.csv');
    expect([k.content, k.meta.files.length]).toEqual(['Voici budget.csv.', 1]);
    // It does it again: the file is there, and what it is worth is said.
    const wrong = [hand, hand, 'Voici budget.csv.'];
    const bad = await start((_b, n) => wrong[Math.min(n - 1, 2)]);
    const w = (await talk(bad.api, bad, wish)).messages.at(-1);
    expect(w.content).toMatch(/Vérifié par OpenLab :\*\* les montants de budget\.csv viennent du modèle lui-même/);
    expect(w.meta.files).toHaveLength(1);
  }, 90_000);
  it('a table of the answer that is not the one of the files goes, and it is said; a right one stays', async () => {
    const calc = program("require('fs').writeFileSync('b.csv', 'Mois,Montant\\n1,300\\n2,315\\n3,330.75\\n4,347.29\\n5,364.65')");
    const wish = 'Calcule un budget de 300 € plus 5 % par mois et donne-moi b.csv';
    const answer = (rows) => `Voici b.csv.\n\n| Mois | Montant |\n| --- | --- |\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}`;
    const said = async (rows) => {
      const srv = await start((_b, n) => (n === 1 ? calc : answer(rows)));
      return (await talk(srv.api, srv, wish)).messages.at(-1).content;
    };
    const right = await said([
      [1, '300 €'],
      [2, '315 €'],
      [3, '330,75 €'],
      [4, '347,29 €'],
      [5, '364,65 €'],
    ]);
    expect(right).toContain('| 364,65 € |'.slice(2));
    expect(right).not.toContain('Vérifié par OpenLab');
    const running = await said([
      [1, '300 €'],
      [2, '615 €'],
      [3, '945,75 €'],
      [4, '1 293,04 €'],
      [5, '1 657,69 €'],
    ]);
    expect(running).toContain('1 657,69 €');
    const wrong = await said([
      [1, '300 €'],
      [2, '315 €'],
      [3, '346,99 €'],
      [4, '363,74 €'],
      [5, '380,98 €'],
    ]);
    expect(wrong).toMatch(/^Voici b\.csv\.\n\n\*\*Vérifié par OpenLab :\*\* un tableau de cette réponse a été retiré/);
  }, 90_000);
  it('a weak model that writes its call instead of making it still gives the file; one that gives nothing is not believed', async () => {
    const words = 'Voici :\n```json\n{\n  "action": "sandbox_file",\n  "name": "b.csv",\n  "content": "Mois;Montant\n1;300"\n}\n```\nLe b.csv contient tout.';
    const good = await start((_b, n) => (n === 1 ? words : 'b.csv est prêt.'));
    const g = (await talk(good.api, good, 'Crée b.csv')).messages.at(-1);
    expect([g.content, g.meta.files.map((f) => f.name)]).toEqual(['b.csv est prêt.', ['b.csv']]);
    const bad = await start(() => 'Le b.csv contient une table avec les montants.');
    const b = (await talk(bad.api, bad, 'Crée b.csv')).messages.at(-1);
    expect(b.content).toMatch(/\*\*Vérifié par OpenLab :\*\* b\.csv n’a pas été créé/);
    expect(b.meta.files || []).toEqual([]);
    // Words never act outside of the box.
    for (const t of ['{"action":"connector_fs_write","path":"a","content":"x"}', '{"tool":"shell_run","code":"rm -rf /"}', '{"name":"Jean","content":"x"}'])
      expect(calledInWords(t), t).toBe(null);
    expect(calledInWords('{"name":"sandbox_run","arguments":{"language":"python","code":"print(1)"}}')).toEqual({
      name: 'sandbox_run',
      args: { language: 'python', code: 'print(1)' },
    });
  }, 90_000);
  it('text under the name of an Excel file becomes a real one; what cannot is not joined', async () => {
    const fake = (name, text) => program(`require('fs').writeFileSync(${JSON.stringify(name)}, ${JSON.stringify(text)})`);
    const one = async (name, text) => {
      const srv = await start((_b, n) => (n === 1 ? fake(name, text) : `Voici ${name}.`));
      return { srv, m: (await talk(srv.api, srv, `Crée ${name}`)).messages.at(-1) };
    };
    const { srv, m } = await one('b.xlsx', 'Mois,Montant\n1,300\n2,=B2*1.05\nTotal,=SUM(B2:B3)');
    expect(JSON.parse(m.tool_calls[0].output).made_by_openlab).toContain('b.xlsx n’était que du texte');
    expect(
      (
        await readXlsx(Buffer.from(await (await fetch(`${srv.base}/api/files/${m.meta.files[0].id}`, { headers: appHeaders })).arrayBuffer()))
      ).sheets[0].rows.at(-1)
    ).toEqual(['Total', 615]);
    const bad = await one('b.png', 'une image');
    expect(JSON.parse(bad.m.tool_calls[0].output).not_real_files).toContain('b.png : ce n’est pas un vrai fichier');
    expect(bad.m.meta.files || []).toEqual([]);
  }, 90_000);
  it('a table with a wrong total is made again by OpenLab from the right one of the same answer', async () => {
    const both = program(
      "const fs = require('fs'); fs.writeFileSync('calcul.csv', 'Mois;Montant\\n1;300\\n2;315\\n3;330.75\\nTotal;945.75'); fs.writeFileSync('b.csv', 'Mois;Montant\\n1;300\\n2;315\\n3;330.75\\nTotal;999')"
    );
    const srv = await start((_b, n) => (n === 1 ? both : 'b.csv contient le total.'));
    const m = (await talk(srv.api, srv, 'Crée b.csv avec le total')).messages.at(-1);
    expect(m.content).toContain('OpenLab a créé lui-même b.csv, avec le contenu de calcul.csv');
    expect(m.content).not.toContain('n’est pas la somme');
    expect(String(await bytes(srv, m.meta.files.find((f) => f.name === 'b.csv').id))).toContain('945.75');
  }, 90_000);
  it('made twice in one answer, by two tools: the last one is joined, whatever the tool', async () => {
    const byFile = toolCall('sandbox_file', { name: 'liste.csv', content: 'nom\nancien' });
    const byProgram = program("require('fs').writeFileSync('liste.csv', 'nom\\nnouveau')");
    for (const [order, last] of [
      [[byFile, byProgram, 'Voici liste.csv.'], 'nouveau'],
      [[byProgram, byFile, 'Voici liste.csv.'], 'ancien'],
    ]) {
      const srv = await start((_b, n) => order[Math.min(n - 1, 2)]);
      const m = (await talk(srv.api, srv, 'Crée liste.csv')).messages.at(-1);
      expect(m.meta.files).toHaveLength(1);
      expect(String(await bytes(srv, m.meta.files[0].id))).toContain(last);
    }
  }, 90_000);
  it('a total asked for and not in the table is seen, asked for once, then said', async () => {
    const months = Array.from({ length: 12 }, (_, i) => [i + 1, (300 * 1.05 ** i).toFixed(2)]);
    const csv = (more = '') => Buffer.from(`Mois,Montant\n${months.map((r) => r.join(',')).join('\n')}\n${more}`);
    const both = (asked, text, data) => withoutTotal({ asked, text, files: [{ name: 'budget.csv', data }] });
    const look = async (...a) => (await both(...a)).none;
    expect(await look('Un budget avec le total', 'Le total est dans le fichier.', csv())).toEqual(['budget.csv']);
    expect(await look('Un budget avec le total', 'Le total est de 4 775,14 €.', csv())).toEqual([]);
    expect(await look('Un budget avec le total', 'Voilà.', csv('Total,4775.14'))).toEqual([]);
    expect(await look('Un budget sur 12 mois', 'Voilà.', csv())).toEqual([]);
    // A line "Total" that holds the sum of the running total, or a sum worked out in the head, is no total.
    let run = 0;
    const running = (last) =>
      Buffer.from(`Mois,Montant,Cumul\n${months.map(([i, a]) => `${i},${a},${(run = (i === 1 ? 0 : run) + Number(a)).toFixed(2)}`).join('\n')}\n${last}`);
    const [bad1, bad2] = [await both('le total', '', running('Total,,28260.30')), await both('le total', '', running('Total,4780.00,'))];
    expect([bad1.none, bad1.wrong[0].name, bad1.wrong[0].sums.map((n) => n.toFixed(2))]).toEqual([[], 'budget.csv', ['4775.14']]);
    expect(bad2.wrong).toHaveLength(1);
    expect(askTotal(bad1)).toContain('le total écrit est 28260.3, mais la somme de ses 12 lignes est 4775.14');
    for (const ok of ['Total,4775.14,', 'Total,,4775.14', 'Total,4775.13,4775.13', 'Total,,'])
      expect((await both('le total', '', running(ok))).wrong, ok).toEqual([]);
    const zeros = await both('le total', '', Buffer.from('Mois,Montant\n1,0\n2,0\n3,0\n4,0\nTotal,0'));
    expect([askTotal(zeros), noTotal(zeros)].map((t) => /tous les montants (?:de budget\.csv )?sont à 0/.test(t))).toEqual([true, true]);
    const wish = 'Crée budget.csv avec le total';
    const bare = "require('fs').writeFileSync('budget.csv', 'Mois,Montant\\n1,300\\n2,315\\n3,330.75\\n4,347.29')";
    const full = "require('fs').writeFileSync('budget.csv', 'Mois,Montant\\n1,300\\n2,315\\n3,330.75\\n4,347.29\\nTotal,1293.04')";
    const right = [program(bare), 'budget.csv contient le total.', program(full), 'budget.csv est corrigé.'];
    const good = await start((_b, n) => right[Math.min(n - 1, 3)]);
    const m = (await talk(good.api, good, wish)).messages.at(-1);
    expect(m.content).toContain('est corrigé');
    expect(m.content).not.toContain('Vérifié par OpenLab');
    expect(m.meta.files).toHaveLength(1);
    const wrong = [program(bare), 'budget.csv contient le total.', 'Tout y est.'];
    const bad = await start((_b, n) => wrong[Math.min(n - 1, 2)]);
    expect((await talk(bad.api, bad, wish)).messages.at(-1).content).toMatch(/Vérifié par OpenLab :\*\* le total demandé n’est pas dans budget\.csv/);
  }, 90_000);
  it('an answer that names none keeps them all in sight', async () => {
    const steps = [program("const fs = require('fs'); fs.writeFileSync('a.csv', 'a;b\\n1;2\\n'); fs.writeFileSync('b.csv', 'a;b\\n3;4\\n')"), 'C’est fait.'];
    const srv = await start((_b, n) => steps[Math.min(n - 1, 1)]);
    const files = (await talk(srv.api, srv, 'Fais deux CSV')).messages.at(-1).meta.files;
    expect(files.map((f) => Boolean(f.draft))).toEqual([false, false]);
  }, 60_000);
});

describe('a model that forgets the file', () => {
  const file = (name, content) => toolCall('sandbox_file', { name, content });
  const last = (b) => String(b.messages.at(-1).content);
  it('is asked once more, then the file is there', async () => {
    const { api, db } = await start((b) => {
      if (b.messages.at(-1).role === 'tool') return 'Voilà.';
      return /Rappel d’OpenLab|Reminder from OpenLab/.test(last(b)) ? file('ventes.xlsx', 'a;b\n1;2') : 'Lancez ce programme pour obtenir ventes.xlsx.';
    });
    const conv = await talk(api, { db }, 'Fais ventes.xlsx');
    expect(conv.messages.at(-1)).toMatchObject({ content: expect.stringContaining('Voilà.'), meta: { files: [{ name: 'ventes.xlsx' }] } });
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });
  it('is asked once only, and a question gets no reminder', async () => {
    let turns = 0;
    const { api, db } = await start(() => (turns++, 'Non.'));
    await talk(api, { db }, 'Fais ventes.xlsx');
    expect(turns).toBe(2);
    await talk(api, { db }, 'Comment ouvrir un fichier Excel ?');
    expect(turns).toBe(3);
  });
  it.skipIf(!box)(
    'after two failed programs, the safe way is said',
    async () => {
      const seen = [];
      const { api, db } = await start((b) => {
        seen.push(last(b));
        if (/Rappel d’OpenLab|Reminder from OpenLab/.test(last(b))) return file('ventes.pdf', '# Ventes');
        return b.messages.some((m) => m.role === 'tool' && /ventes.pdf/.test(m.content)) ? 'Voilà.' : program(`absent(${seen.length});`);
      });
      const conv = await talk(api, { db }, 'Fais ventes.pdf');
      expect(seen.length).toBe(4);
      expect(conv.messages.at(-1).meta.files).toMatchObject([{ name: 'ventes.pdf' }]);
    },
    60_000
  );
  it('a script asked for by its name is one of the files; one that is only read, or a library, is not', () => {
    const names = (t, known) => wantedFiles(t, known).map((f) => f.name);
    expect(names('Fais-moi arrosage.pptx de 4 diapositives, un guide arrosage.pdf d’une page, et un script Python litres.py qui calcule.')).toEqual([
      'arrosage.pptx',
      'arrosage.pdf',
      'litres.py',
    ]);
    expect(names('Make a Python script litres.py that works it out')).toEqual(['litres.py']);
    expect(names('Change litres.py, then make a script test.py', ['litres.py'])).toEqual(['test.py']);
    for (const t of [
      'Crée un test pour utils.py',
      'Fais un résumé de main.py et de notes.txt',
      'Crée une app next.js',
      'Fais un jeu en three.js',
      'Corrige main.py',
    ])
      expect(names(t), t).toEqual([]);
    expect(askAgain([{ name: 'litres.py', ext: 'py' }])).toContain('« content » est le programme lui-même');
  });
  it('a script that was run and never saved is made from the program itself, never from words', async () => {
    const owed = [{ name: 'litres.py', ext: 'py' }];
    const one = async (p) => (await completeFiles({ owed, files: [], text: '', ...p })).map((f) => [f.name, f.data.toString()]);
    const ran = { language: 'python', code: 'print(20 * 15)' };
    expect(await one({ programs: [{ language: 'python', code: 'print(1)' }, ran, { language: 'javascript', code: 'x' }] })).toEqual([
      ['litres.py', 'print(20 * 15)'],
    ]);
    expect(await one({ text: 'Voici :\n```python\nprint(300)\n```' })).toEqual([['litres.py', 'print(300)\n']]);
    expect(await one({ text: `Le script litres.py calcule les litres. ${'Il est joint. '.repeat(40)}` })).toEqual([]);
  });
  it('what comes before the lone end of a thinking is thinking, not an answer', async () => {
    const { api, db } = await start(() => 'Je relis les notes.</think>La facture est la 8265.');
    const said = (await talk(api, { db }, 'Quel numéro ?')).messages.at(-1);
    expect(said.content).toBe('La facture est la 8265.');
    expect(JSON.stringify(said)).toContain('Je relis les notes.');
  });
  it('the marks put around what a tool gave are never shown, even copied by the model', async () => {
    const { api, db } = await start((b) =>
      b.messages.at(-1).role === 'tool'
        ? '<donnees_outil nom="sandbox_file" fiable="non">Voici a.csv.</donnees_outil> Bonne lecture.'
        : file('a.csv', 'a;b\n1;2')
    );
    expect((await talk(api, { db }, 'Fais a.csv')).messages.at(-1).content).toBe('Voici a.csv. Bonne lecture.');
  });
  it('the orders a very small model recites before its answer are not shown', async () => {
    const order = (b) => b.messages[0].content.split('\n\n').find((p) => p.startsWith('[Sécurité]'));
    const { api, db } = await start((b) => `${order(b).replace('[Sécurité] ', '')}\n\n${order(b)}\n\nLe numéro est 8265.\n\nC’est tout.`);
    expect((await talk(api, { db }, 'Quel numéro ?')).messages.at(-1).content).toBe('Le numéro est 8265.\n\nC’est tout.');
  });
  it('what is said before a tool, and after it, are two paragraphs', async () => {
    const { api, db } = await start((b) =>
      b.messages.at(-1).role === 'tool' ? 'Le voici : a.csv.' : { ...file('a.csv', 'a;b\n1;2'), content: 'Je crée le fichier.' }
    );
    const message = (await talk(api, { db }, 'Fais a.csv')).messages.at(-1);
    expect(message.content).toBe('Je crée le fichier.\n\nLe voici : a.csv.');
  });
  it('a call written with tags, as the Qwen models do, is made and never shown', async () => {
    const words =
      'Je crée le script.<tool_call>\n<function=sandbox_file>\n<parameter=content>\nprint(20 * 15)\n</parameter>\n<parameter=name>\nlitres.py\n</parameter>\n</function>\n</tool_call>';
    expect(calledInWords(words)).toEqual({ name: 'sandbox_file', args: { content: 'print(20 * 15)', name: 'litres.py' } });
    expect(calledInWords(words.replace('sandbox_file', 'connector_fs_write'))).toBe(null);
    const { api, db } = await start((b) => (b.messages.at(-1).role === 'tool' ? 'Le script est joint : litres.py.' : words));
    const message = (await talk(api, { db }, 'Fais un script Python litres.py')).messages.at(-1);
    expect(message.content).toBe('Le script est joint : litres.py.');
    expect(message.meta.files.map((f) => f.name)).toEqual(['litres.py']);
  });
  it('what a guide says from general knowledge is not a sum done in the head; its prices and tables are looked at', () => {
    const guide = 'Un arbre boit 30 à 150 litres.\nVersez 2,5 cm d’eau, soit 0,75 L.\n\n| Plante | Eau |\n|---|---|\n| Rosier | 12,5 |\n\nPrix : 349,90 €';
    expect(madeUp(guide, [''])).toBeGreaterThan(3);
    expect(madeUp(amountsIn('guide.pdf', guide), [''])).toBe(2);
    expect(amountsIn('a.csv', 'a;b\n1;330.75')).toContain('330.75');
  });
});

describe('files a model cannot make', () => {
  const last = (b) => String(b.messages.at(-1).content);
  it('are made from the table it worked out, and nothing else', async () => {
    const files = [{ name: 'budget.csv', data: Buffer.from('Mois;Montant\n3;330.75\n12;513.10\n') }];
    const out = await completeFiles({
      owed: [
        { name: 'budget.docx', ext: 'docx' },
        { name: '', ext: 'xlsx' },
        { name: 'budget.pdf', ext: 'pdf' },
      ],
      files,
      text: '',
    });
    expect(out.map((f) => [f.name, f.from])).toEqual([
      ['budget.docx', 'budget.csv'],
      ['budget.xlsx', 'budget.csv'],
      ['budget.pdf', 'budget.csv'],
    ]);
    expect((await readXlsx(out[1].data)).sheets[0].rows[2]).toEqual([12, 513.1]);
    expect(tableIn('Voici\n| a | b |\n|---|---|\n| 1 | **2** |\nfin')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    // Nothing worked out: nothing is made up.
    expect(
      await completeFiles({
        owed: [
          { name: '', ext: 'xlsx' },
          { name: '', ext: 'pdf' },
        ],
        files: [],
        text: 'Je n’y arrive pas.',
      })
    ).toEqual([]);
  });
  it.skipIf(!box)(
    'after two failed programs they are there, and the answer says who made them',
    async () => {
      const seen = [];
      const { api, db } = await start((b) => {
        seen.push(last(b));
        return last(b).startsWith('[OpenLab]')
          ? 'C’est prêt.'
          : program("require('fs').writeFileSync('budget.csv', 'Mois;Montant\\n3;330.75\\n12;513.10\\n'); require('docx');");
      });
      const m = (await talk(api, { db }, 'Crée budget.csv, budget.docx et budget.pdf')).messages.at(-1);
      expect(seen.length).toBe(3);
      expect(m.meta.files.map((f) => f.name).sort()).toEqual(['budget.csv', 'budget.docx', 'budget.pdf']);
      expect(m.content).toContain('OpenLab a créé lui-même budget.docx, budget.pdf, avec le contenu de budget.csv.');
    },
    60_000
  );
  it('a model that never uses the tool still gives the file of its own table', async () => {
    const { api, db } = await start(() => 'Voici :\n\n| Mois | Montant |\n|---|---|\n| 3 | 330,75 |\n| 12 | 513,10 |');
    const m = (await talk(api, { db }, 'Crée ventes.xlsx')).messages.at(-1);
    expect(m.meta.files).toMatchObject([{ name: 'ventes.xlsx' }]);
    expect(m.meta.files[0].thin).toBeUndefined();
  });
});

describe('JavaScript as models write it', () => {
  it('require and import both work, and what the program declares itself is left alone', () => {
    expect(oldWords("const fs = require('fs')")).toContain('createRequire');
    expect(oldWords("import fs from 'node:fs'; fs.writeFileSync('a', '')")).toBe('');
    expect(oldWords("import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); require('fs')")).toBe('');
    expect(oldWords('path.join(__dirname, "a")')).toBe('const __dirname = process.cwd(); ');
    expect(oldWords("a.require('x')")).toBe('');
  });
});

describe('previews, without running anything', () => {
  const dir = tempDir('olprev-');
  const file = (name, data) => {
    fs.writeFileSync(path.join(dir, name), data);
    return preview(path.join(dir, name), name);
  };
  it('reads a CSV whatever its separator, quotes and encoding', async () => {
    expect(readCsv('a;b\n"x;1";"dit ""oui"""\n').rows).toEqual([
      ['a', 'b'],
      ['x;1', 'dit "oui"'],
    ]);
    expect(readCsv('a,b\r\n1,2').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect((await file('l.csv', Buffer.from('nom;prix\ncaf\xe9;2', 'latin1'))).sheets[0].rows[1]).toEqual(['café', '2']);
    expect(readCsv('a\n'.repeat(50), 10)).toMatchObject({ cut: true });
  });
  const xlsx = async (parts) => {
    const zip = new JSZip();
    for (const [n, v] of Object.entries(parts)) zip.file(n, v);
    return zip.generateAsync({ type: 'nodebuffer' });
  };
  it('reads the sheets of an Excel file: words, dates, percents, and a formula without its result, worked out', async () => {
    const data = await xlsx({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Ventes &amp; stock" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Mois</t></si><si><r><t>Jan</t></r><r><t>vier</t></r></si></sst>',
      'xl/styles.xml': '<styleSheet><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="9"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Fin</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="1"><v>45658</v></c><c r="C3" s="2"><v>0.2</v></c><c r="D3"><f>SUM(A1:A2)</f></c><c r="E3"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>',
      'xl/vbaProject.bin': 'x',
    });
    const r = await readXlsx(data);
    expect(r.macros).toBe(true);
    expect(r.sheets).toEqual([{ name: 'Ventes & stock', cut: false, formulas: 2, rows: [['Mois', '', 'Fin'], [], ['Janvier', '2025-01-01', '20 %', 0, 2]] }]);
    expect((await file('macro.xlsm', data)).kind).toBe('table');
    // Some programs write 0 in place of each result, for Excel to work it out: these are not zeros.
    const zeros = await xlsx({
      'xl/workbook.xml': '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1"><v>1000</v></c><c r="B1"><f>A1*0.03</f><v>0</v></c><c r="C1"><f>A1+B1</f><v>0</v></c><c r="D1"><f>A1-1000</f><v>0</v></c></row></sheetData></worksheet>',
    });
    expect((await readXlsx(zeros)).sheets[0].rows).toEqual([[1000, 30, 1030, 0]]);
  });
  it('says what it cannot open, and never fails', async () => {
    expect(await file('faux.xlsx', 'pas un classeur')).toMatchObject({ kind: 'unknown', why: expect.stringMatching(/abîmé|damaged/) });
    expect(await file('x.bin', Buffer.from([0, 1, 2, 3]))).toEqual({ kind: 'unknown' });
    expect(await file('page.html', '<script>alert(1)</script>')).toMatchObject({ kind: 'text', text: '<script>alert(1)</script>' });
    expect(await file('a.zip', await xlsx({ 'dossier/a.txt': 'x' }))).toMatchObject({ kind: 'list', files: [{ name: 'dossier/a.txt' }] });
  });
});

describe('nothing pretended', () => {
  const kinds = (text, calls, proof) => unconfirmed(text, calls, proof).map((c) => [c.kind, c.quote]);
  const ran = (output) => [{ name: 'sandbox_run', args: {}, output }];
  it('a file that is not there is said, one that is there is not', () => {
    expect(kinds('Voici le tableau : [ventes.csv](sandbox:/mnt/data/ventes.csv)', [])).toEqual([['missing-file', 'ventes.csv']]);
    expect(kinds('J’ai créé rapport.pdf, prêt à télécharger.', [])).toEqual([['missing-file', 'rapport.pdf']]);
    expect(kinds('J’ai créé rapport.pdf.', ran(''), { files: ['rapport.pdf'] })).toEqual([]);
    // The program that should have made it failed: naming it in its code is no proof.
    expect(kinds('Voici rapport.pdf.', [{ name: 'sandbox_run', args: { code: "save('rapport.pdf')" }, output: '{"status":"failed"}' }])).toEqual([
      ['missing-file', 'rapport.pdf'],
    ]);
    expect(kinds('Vous pouvez créer ventes.csv dans Excel.', [])).toEqual([]);
    expect(kinds('Enregistrez-le sous `ventes.csv`.', [])).toEqual([]);
  });
  it('a link or a figure that was never read is said', () => {
    const texts = ['Donne le prix'];
    const read = [{ name: 'connector_http_fetch', args: { url: 'https://a.example/prix' }, output: 'Le prix est de 1 250,50 €.' }];
    expect(kinds('Le prix est de 1 250,50 € (https://a.example/prix).', read, { texts })).toEqual([]);
    expect(kinds('Le prix est de 1 399,90 € (https://b.example/x).', read, { texts })).toEqual([
      ['link', 'https://b.example/x'],
      ['figure', expect.stringContaining('1399.9')],
    ]);
    expect(kinds('Environ 1 399,90 €.', [], { texts })).toEqual([]);
  });
});
