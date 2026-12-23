// The builder: one agent seen at three levels, its blocks run by the code, a trial without effect, versions, a frozen set.
import { checkCard, objectIn, questionsFor, toolsFor } from '../../server/agents/forge.mjs';
import { afterEach, describe, expect, it } from 'vitest';
import { readCard, plainAgent } from '../../server/agents/builder.mjs';
import { toolsOf as toolsOfBlock, verdict } from '../../server/agents/flow.mjs';
import { shorterTools } from '../../server/ai/router.mjs';
import { cleanFlow, cleanHelpers, cleanPerms, groupsOf, permOf } from '../../server/agents/spec.mjs';
import { fakeModel, startWithModel, systemOf, toolCall, toolsOf, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const asked = (r) => r.messages.filter((m) => m.role === 'user').at(-1).content;

async function start(reply = () => 'ok') {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 3600_000 }, onNotification: () => {} });
  open.push(
    () => srv.stop(),
    () => model.close()
  );
  const { api } = srv;
  const post = (path, body = {}) => api('POST', `/api/proactive/agents${path}`, body);
  const run = async (agent) => {
    const { tasks } = await api('GET', `/api/proactive/agents/${agent.id}`);
    await api('POST', `/api/tasks/${tasks[0].id}/run`);
    return until(() => srv.proactive.queue.list({ agentId: agent.id }).find((r) => ['succeeded', 'failed', 'waiting_approval'].includes(r.status)), 'run');
  };
  return { srv, api, post, model, run };
}
const block = (kind, text, more = {}) => ({ kind, text, ...more });

describe('what is kept of a form, a file or a model', () => {
  it('a real small model: the moment alone, no consent before a mere message, a search before reading', () => {
    const plain = plainAgent('Chaque matin à 8h, cherche les nouvelles du vélo et préviens-moi des baisses.');
    expect(plain.when.length).toBeLessThan(30);
    const answer =
      'NOM : Vélo\nMISSION : Suivre le vélo.\nOUTILS : web\nÉTAPES :\nLire : ouvrir les sites\nChercher : les nouvelles\nDécider : une baisse ?\nDemander accord : je vous préviens ?\nPrévenir : dire la baisse';
    expect(readCard(answer, plain).flow.map((b) => b.kind)).toEqual(['search', 'read', 'decide', 'tell']);
    expect(readCard(answer, plainAgent('Cherche une baisse, puis demande-moi mon accord avant de me l’écrire.')).flow.map((b) => b.kind)).toContain('ask');
    expect(
      readCard('NOM : A\nÉTAPES :\nDemander accord : j’envoie ?\nAgir : envoyer\nPrévenir : fini', plainAgent('Envoie le rapport.')).flow.map((b) => b.kind)
    ).toEqual(['ask', 'act', 'tell']);
  });

  it('a sentence that asks to compute always gets the box, whatever the model lists', () => {
    const plain = plainAgent('Chaque lundi, calcule la mensualité d’un prêt avec un programme Python et écris un CSV.');
    const card = readCard(
      'NOM : Prêt\nMISSION : Calculer un prêt.\nOUTILS : web, fichiers\nÉTAPES :\nAgir : calculer la mensualité et créer le CSV\nPrévenir : dire le résultat',
      plain
    );
    expect(card.tools).toContain('sandbox_');
    expect(card.flow.map((b) => b.kind)).toEqual(['act', 'tell']);
    const forgot = readCard('NOM : Prêt\nMISSION : Calculer.\nOUTILS : fichiers\nÉTAPES :\nLire : les paramètres\nPrévenir : dire le résultat', plain);
    expect(forgot.flow.map((b) => b.kind)).toEqual(['read', 'act', 'tell']);
    const has = [{ name: 'sandbox_run' }, { name: 'connector_web_search' }, { name: 'connector_fs_write' }];
    expect(['read', 'search', 'decide', 'tell'].map((k) => toolsOfBlock(k, has).some((t) => t.name === 'sandbox_run'))).toEqual([true, true, false, false]);
  });

  it('a model that forgets the colons, adds an action, a browser or a moment nobody asked for', () => {
    const plain = plainAgent('Lis mes factures et dis-moi celles qui arrivent à échéance cette semaine.');
    const card = readCard(
      'NOM : Factures\nMISSION : Suivre les échéances.\nOUTILS : fichiers, navigateur\nQUAND : tous les jours à 8h\nÉTAPES :\n1. Lire les factures du dossier\nDécider si une échéance est proche\nAgir en payant la facture',
      plain
    );
    expect(card.flow.map((b) => [b.kind, b.text])).toEqual([
      ['read', 'les factures du dossier'],
      ['decide', 'si une échéance est proche'],
      ['tell', 'vous dire le résultat'],
    ]);
    expect(card.tools).toEqual(['connector_fs_']);
    expect(card.when).toBe('');
    expect(plainAgent('Chaque matin à 8h, cherche les nouvelles du vélo.').name).toBe('Cherche les nouvelles du vélo');
    expect(plainAgent('Every Monday, prepare a table of my weekly sales in Excel.').name).toBe('Prepare a table');
  });

  it('long results of tools are cut in the middle, said to the model, and no message is lost', () => {
    const messages = [
      { role: 'user', content: 'x' },
      { role: 'assistant', tool_calls: [{}] },
      { role: 'tool', content: 'a'.repeat(90_000) },
      { role: 'tool', content: 'court' },
    ];
    const cut = shorterTools(messages, 20_000);
    expect(cut).toHaveLength(4);
    expect(cut[2].content.length).toBeLessThan(30_200);
    expect(cut[2].content).toContain('coupé');
    expect(cut[3].content).toBe('court');
    expect(shorterTools(messages, -5)).toBe(messages);
  });

  it('drops unknown blocks, unknown specialists, and pairs only two readings', () => {
    const helpers = cleanHelpers([{ id: 'h1', name: 'Relecteur', mission: 'relit' }, { name: 'sans mission' }, { name: 'relecteur', mission: 'double' }]);
    expect(helpers.map((h) => h.name)).toEqual(['Relecteur']);
    const flow = cleanFlow(
      [
        block('search', 'a', { together: true }),
        block('read', 'b', { together: true, helper: 'h1' }),
        block('hack', 'x'),
        block('act', 'c', { together: true, helper: 'zz', temperature: 9 }),
        block('tell', ' '),
      ],
      helpers
    );
    expect(flow.map((b) => [b.kind, b.together, b.helper, b.temperature])).toEqual([
      ['search', false, '', null],
      ['read', true, 'h1', null],
      ['act', false, '', 2],
    ]);
    expect(groupsOf(flow).map((g) => g.length)).toEqual([2, 1]);
  });
  it('applies the rule of the most precise group', () => {
    const perms = cleanPerms({ mcp__notes__: 'ask', mcp__notes__read_: 'read', connector_fs_: 'sometimes', '../x': 'read' });
    expect(perms).toEqual({ mcp__notes__: 'ask', mcp__notes__read_: 'read' });
    expect([permOf(perms, 'mcp__notes__write'), permOf(perms, 'mcp__notes__read_page'), permOf(perms, 'other')]).toEqual(['ask', 'read', '']);
  });
  it('understands yes and no as models write them', () => {
    expect(['OUI', '**Non.** rien', 'Yes, lower', 'No\nsame', 'Peut-être', 'Notons'].map(verdict)).toEqual([true, false, true, false, null, null]);
  });
  it('makes an agent without a model, and reads the card of a model with care', () => {
    const plain = plainAgent('Surveille les prix des trains pour Lyon et préviens-moi si ça baisse.');
    expect(plain).toMatchObject({ tools: ['connector_web_search', 'connector_http_fetch'], when: 'tous les jours à 8h' });
    const card = readCard(
      '**NOM :** « Trains Lyon »\nMISSION : Suivre les prix.\nOUTILS : web, tout l’ordinateur\nQUAND : quand tu veux\nÉTAPES :\n1. Chercher : les prix du jour\n- Décider : le prix a-t-il baissé ?\n- Pirater : tout\n- Prévenir : dire le nouveau prix',
      plain
    );
    expect(card).toMatchObject({ name: 'Trains Lyon', mission: 'Suivre les prix.', tools: plain.tools, when: 'tous les jours à 8h' });
    expect(card.flow.map((b) => b.kind)).toEqual(['search', 'decide', 'tell']);
  });
});

describe('from one sentence', () => {
  it('gives a whole agent and creates nothing', async () => {
    const { api, post } = await start(
      () =>
        'NOM : Veille trains\nMISSION : Suivre les prix des trains.\nOUTILS : web\nQUAND : chaque lundi à 9h\nÉTAPES :\nChercher : les prix\nPrévenir : dire le prix'
    );
    const r = await post('/describe', { text: 'Surveille les prix des trains et dis-les-moi' });
    expect(r).toMatchObject({ by: 'model', agent: { name: 'Veille trains', task: { on: true, schedule: 'chaque lundi à 9h' } } });
    expect(r.agent.flow).toHaveLength(2);
    expect((await api('GET', '/api/proactive/agents')).agents.filter((a) => a.name === 'Veille trains')).toEqual([]);
  });
  it('still gives one when the model fails, and refuses a password', async () => {
    const { post } = await start(() => ({ status: 500 }));
    expect(await post('/describe', { text: 'Surveille les offres d’emploi à Nantes' })).toMatchObject({ by: 'rules', agent: { task: { on: true } } });
    expect((await post('/describe', { text: 'Connecte-toi avec sk-ant-api03-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })).status_code).toBe(400);
  });
});

describe('whatever the model', () => {
  it('the tools come from the sentence, never from the model', () => {
    const of = (t) => toolsFor(t);
    for (const t of ['Écris un script Python qui trie des notes', 'Fais un tableau Excel de mes heures', 'Crée un PDF', 'Make a Word document', 'Export it as CSV'])
      expect(of(t), t).toContain('sandbox_');
    expect(of('Range les factures du dossier Factures')).toContain('connector_fs_');
    expect(of('Crée un PDF de deux pages')).not.toContain('connector_fs_');
    expect(of('Résume ce PDF')).toContain('connector_fs_');
    expect(of('Surveille les prix des trains')).toContain('connector_web_search');
    expect(of('Réserve une table pour deux')).toEqual(['browser_']);
    expect(of('Envoie un message sur Telegram à Paul')).toContain('channel_send');
    expect(of('Les paysages de ce pays')).not.toContain('browser_');
    expect(of('Traduis en anglais ce que je te donne')).toEqual([]);
  });
  it('asks two short questions at most, and only about what is missing', () => {
    const ids = (t) => questionsFor(t).map((q) => q.id);
    expect(ids('Surveille les prix des trains pour Lyon')).toEqual(['when']);
    expect(ids('Tous les jours à 8h, cherche les prix des trains')).toEqual([]);
    expect(ids('Envoie le bilan chaque semaine')).toEqual(['to', 'when']);
    expect(ids('Envoie-moi un résumé des nouvelles tous les jours à 7h')).toEqual([]);
    expect(ids('Calcule mes heures et fais un tableau')).toEqual(['format']);
    expect(ids('Aide ma boutique')).toEqual(['result']);
    expect(plainAgent('Réserve une table vendredi soir').when).toBe('');
  });
  it('refuses a shape that is not the one asked for, field by field', () => {
    expect(checkCard({ name: 'Agent', mission: '…', steps: [{ kind: 'hack', text: 'tout effacer' }] }).wrong).toEqual(['name', 'mission', 'steps']);
    expect(checkCard(objectIn('Voici : {"name": "Suivi", "mission": "Suivre les prix des trains.", "steps": [{"kind":"search","text":"les prix"},{"kind":"tell","text":"le prix"}],}')).wrong).toEqual([]);
  });
  it('asks a small model again for what it missed, then completes it, and says so', async () => {
    const seen = [];
    const { post } = await start((b, n) => {
      seen.push(b);
      return n === 1 ? '{"name": "Suivi des trains"}' : '{"mission": "Suivre les prix des trains pour Lyon."}';
    });
    const r = await post('/describe', { text: 'Tous les jours à 8h, surveille les prix des trains pour Lyon' });
    expect(seen[1].messages.at(-1).content).toContain('mission, steps');
    expect(r).toMatchObject({ by: 'mixed', agent: { name: 'Suivi des trains', tools: ['connector_web_search', 'connector_http_fetch'], task: { on: true } } });
    expect(r.agent.flow.map((b) => b.kind)).toEqual(['search', 'tell']);
  });
  it('puts steps right: no search without the web, no work announced as done, nothing lost from the sentence', async () => {
    const { post } = await start(() =>
      JSON.stringify({
        name: 'Heures',
        mission: 'Additionner les heures travaillées.',
        steps: [
          { kind: 'search', text: 'Chercher les heures travaillées' },
          { kind: 'act', text: 'The table is ready and the file is saved' },
          { kind: 'tell', text: 'Le fichier CSV a été généré.' },
        ],
      })
    );
    const { agent } = await post('/describe', { text: 'Additionne mes 35 heures et fais un CSV' });
    expect(agent.mission).toContain('35');
    expect(agent.flow.map((b) => b.kind)).toEqual(['act', 'tell']);
    expect(JSON.stringify(agent.flow)).not.toMatch(/a été généré|is ready/);
  });
  it('questions come before any model is asked, and the answers are kept', async () => {
    let n = 0;
    const { post } = await start(() => (n++, '{}'));
    expect((await post('/describe', { text: 'Surveille les prix des trains', ask: true })).questions).toHaveLength(1);
    expect(n).toBe(0);
    expect(await post('/describe', { text: 'Surveille les prix des trains', ask: true, answers: { when: 'chaque lundi à 9h' } })).toMatchObject({ by: 'rules', agent: { task: { schedule: 'chaque lundi à 9h' } } });
    expect((await post('/describe', { text: 'Surveille les prix des trains', ask: true, answers: { when: 'Quand je le lui demande' } })).agent.task).toBeNull();
  });
});

describe('the blocks, when a task starts', () => {
  const task = { name: 'T', prompt: 'suivre le prix', cron_expr: '0 8 * * *', notify_policy: 'always' };
  it('runs them in order, each with its own tools, model and temperature', async () => {
    const { srv, post, model, run } = await start((r) =>
      /Étape 1/.test(asked(r)) ? 'Prix : 40 euros' : /Étape 2/.test(asked(r)) ? 'OUI\nLe prix a baissé.' : 'Le prix est de 40 euros.'
    );
    const { agent } = await post('', {
      name: 'Prix',
      mission: 'm',
      tools: ['connector_http_fetch'],
      task,
      flow: [block('search', 'le prix', { temperature: 0.1 }), block('decide', 'a-t-il baissé ?'), block('tell', 'dire le prix')],
    });
    const r = await run(agent);
    expect(r).toMatchObject({ status: 'succeeded', output_text: 'Le prix est de 40 euros.' });
    expect(model.seen.map((x) => x.temperature)[0]).toBe(0.1);
    expect(model.seen.map((x) => toolsOf(x).length > 0)).toEqual([true, false, false]);
    expect(asked(model.seen[1])).toContain('Prix : 40 euros');
    expect(
      srv.proactive.queue
        .steps(r.id)
        .filter((s) => s.type === 'block')
        .map((s) => [s.name, s.status])
    ).toEqual([
      ['1 · Chercher', 'succeeded'],
      ['2 · Décider', 'succeeded'],
      ['3 · Prévenir', 'succeeded'],
    ]);
  });
  it('stops at a no, and says that nothing is new', async () => {
    const { post, model, run } = await start((r) => (/Étape 2/.test(asked(r)) ? 'NON. Le prix est le même.' : 'x'));
    const { agent } = await post('', { name: 'Prix', mission: 'm', task, flow: [block('search', 'a'), block('decide', 'b'), block('tell', 'c')] });
    const r = await run(agent);
    expect([r.status, r.nothing_new, r.output_text]).toEqual(['succeeded', true, 'Le prix est le même.']);
    expect(model.seen).toHaveLength(2);
  });
  it('waits for the user at "ask", then goes on without doing the first blocks again', async () => {
    const { srv, api, post, model, run } = await start((r) => (/Étape 1/.test(asked(r)) ? 'brouillon' : 'fait'));
    const { agent } = await post('', {
      name: 'Envoi',
      mission: 'm',
      task,
      flow: [block('read', 'lire'), block('ask', 'Envoyer ce message ?'), block('tell', 'dire')],
    });
    const r = await run(agent);
    expect(r.status).toBe('waiting_approval');
    const [a] = srv.proactive.approvals.list({ status: 'pending' });
    expect(a.reason).toContain('Envoyer ce message ?');
    await api('POST', `/api/tools/approvals/${a.id}`, { decision: 'allow' });
    await until(() => srv.proactive.queue.get(r.id).status === 'succeeded', 'end');
    expect(model.seen.map((x) => /Étape (\d)/.exec(asked(x))[1])).toEqual(['1', '3']);
  });
  it('ends there when the user says no', async () => {
    const { srv, api, post, model, run } = await start();
    const { agent } = await post('', { name: 'Envoi', mission: 'm', task, flow: [block('ask', 'Continuer ?'), block('act', 'agir')] });
    const r = await run(agent);
    await api('POST', `/api/tools/approvals/${srv.proactive.approvals.list({ status: 'pending' })[0].id}`, { decision: 'deny' });
    await until(() => srv.proactive.queue.get(r.id).status === 'succeeded', 'end');
    expect(srv.proactive.queue.get(r.id).output_text).toContain('Arrêté à l’étape 1');
    expect(model.seen).toHaveLength(0);
  });
  it('gives a block to a specialist, who sees only what it is given', async () => {
    const { post, model, run } = await start(() => 'note');
    const { agent } = await post('', {
      name: 'Chef',
      mission: 'secret du chef',
      task,
      helpers: [{ id: 'h1', name: 'Relecteur', mission: 'Relis tout.', context: 'isolated' }],
      flow: [block('read', 'lire'), block('tell', 'relire', { helper: 'h1' })],
    });
    await run(agent);
    expect(systemOf(model.seen[1])).toContain('Relis tout.');
    expect(systemOf(model.seen[1])).not.toContain('secret du chef');
    expect(asked(model.seen[1])).not.toContain('note');
  });
});

describe('finer permissions', () => {
  it('keeps the rules of older agents (what each does is in freedom.test.mjs)', async () => {
    const { post } = await start();
    const { agent } = await post('', { name: 'A', mission: 'm', tools: null, perms: { connector_http_fetch: 'read', connector_fs_: 'ask' } });
    expect(agent.perms).toEqual({ connector_http_fetch: 'read', connector_fs_: 'ask' });
  });
});

describe('a trial', () => {
  it('reads, refuses every action, says so, and leaves nothing behind', async () => {
    let n = 0;
    const { api, post } = await start(() =>
      ++n === 1 ? toolCall('connector_http_fetch', { url: 'https://a.exemple/', method: 'POST', body: 'x' }) : 'Je l’aurais envoyé.'
    );
    const r = await post('/test', { spec: { name: 'Essai', mission: 'envoyer', tools: ['connector_http_fetch'] } });
    expect(r.refused).toMatchObject([{ tool: 'connector_http_fetch' }]);
    expect(r.text).toBe('Je l’aurais envoyé.');
    expect((await api('GET', '/api/proactive/agents')).agents.some((a) => a.name === 'Essai')).toBe(false);
    expect((await api('GET', '/api/bootstrap')).conversations.some((c) => /Essai/.test(c.title))).toBe(false);
  });
  it('names the figures that are in nothing it read', async () => {
    const { post } = await start(() => 'Le plafond est de 500 euros, et l’aide de 240 euros en 2026 (https://a.exemple/777).');
    const r = await post('/test', { spec: { name: 'E', mission: 'dire l’aide, sous le plafond de 500 euros' } });
    expect(r.stray).toEqual([240]);
  });
  it('goes through its blocks and says where it would have asked', async () => {
    const { post } = await start((r) => (/Étape 1/.test(asked(r)) ? 'lu' : 'fini'));
    const r = await post('/test', { spec: { name: 'E', mission: 'm', flow: [block('read', 'a'), block('ask', 'Envoyer ?'), block('tell', 'b')] } });
    expect(r.steps.map((s) => s.kind)).toEqual(['read', 'ask', 'tell']);
    expect(r.steps[1].text).toContain('Envoyer ?');
    expect(r.text).toBe('fini');
  });
});

describe('versions, drafts, frozen set, file', () => {
  it('keeps a version at each change and goes back without losing any', async () => {
    const { api, post } = await start();
    const { agent } = await post('', { name: 'V', mission: 'un' });
    await post('', { id: agent.id, mission: 'deux' });
    await post('', { id: agent.id, mission: 'deux' });
    expect((await api('GET', `/api/proactive/agents/${agent.id}/builder`)).versions.map((v) => v.n)).toEqual([2, 1]);
    expect((await post(`/${agent.id}/rollback`, { n: 1 })).agent.mission).toBe('un');
    expect((await api('GET', `/api/proactive/agents/${agent.id}/builder`)).versions.map((v) => v.note)).toEqual(['Retour à la version 1', '', 'Création']);
  });
  it('keeps a draft until the agent exists, and never a key', async () => {
    const { api, post } = await start();
    const { id } = await post('/drafts', { spec: { name: 'B', mission: 'm' } });
    expect((await post('/drafts', { spec: { system: 'sk-ant-api03-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } })).status_code).toBe(400);
    const r = await post('', { name: 'B', mission: 'm', draft: id, memories: ['Aime le train'] });
    expect(r.memories.map((m) => m.content)).toEqual(['Aime le train']);
    expect((await api('GET', '/api/proactive/agents/drafts')).drafts).toEqual([]);
  });
  it('measures on questions that do not change; the code compares', async () => {
    const { post } = await start((r) => (/capitale/.test(asked(r)) ? 'C’est Paris.' : 'Je ne sais pas.'));
    const { agent } = await post('', { name: 'Q', mission: 'm' });
    const { evaluation } = await post(`/${agent.id}/freeze`, {
      cases: [{ question: 'la capitale ?', expected: 'Paris' }, { question: '2+2 ?', check: 'number', expected: '4' }, { question: 'vide' }],
    });
    expect(evaluation.cases).toHaveLength(2);
    const done = await post(`/${agent.id}/evaluate`);
    expect(done.evaluation.results[0]).toMatchObject({ ok: 1, total: 2, version: 1 });
    expect(done.evaluation.hash).toBe(evaluation.hash);
  });
  it('exports how it is made without a key or a path, and comes back as a draft', async () => {
    const { api, post } = await start();
    const { agent } = await post('', {
      name: 'Partage',
      mission: 'm',
      folders: ['C:\\prive'],
      tools: null,
      flow: [block('tell', 'dire', { model: 'fake:m' })],
      perms: { connector_fs_: 'read' },
      memories: ['souvenir privé'],
    });
    const file = await api('GET', `/api/proactive/agents/${agent.id}/export`);
    expect(file.content).not.toMatch(/prive|souvenir|api_key/);
    const { drafts } = await post('/import', { content: file.content });
    // Its rules stay here: whoever opens the file sets their own.
    expect(drafts[0].spec).toMatchObject({ name: 'Partage', tools: [], perms: {}, freedom: { level: 'ask' }, imported: true });
    expect(drafts[0].spec.flow[0].model).toBe('');
    expect((await post('/import', { content: '{"a":1}' })).status_code).toBe(400);
  });
});
