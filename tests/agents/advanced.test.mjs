// The Advanced page, behind the screen: each setting acts, each Markdown file follows its fields and leads them,
// nothing is overwritten in silence, and what leaves the computer carries no permission.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AutoChoice } from '../../server/agents/choice.mjs';
import { docsOf, fieldsOf, holderOf, readDoc, withFields, writeDoc } from '../../server/agents/files.mjs';
import { runFlow } from '../../server/agents/flow.mjs';
import { cannotUndo } from '../../server/agents/freedom.mjs';
import { callOptions, cleanOptions, fill, missingSources, optionsGuide, sharedOptions, tighter } from '../../server/agents/options.mjs';
import { cleanFlow, cleanHelpers } from '../../server/agents/spec.mjs';
import { withLimits } from '../../server/ai/toollimits.mjs';
import { today } from '../../server/proactive/context.mjs';
import { insideHours } from '../../server/proactive/notifications.mjs';
import { fakeModel, startWithModel, systemOf, toolCall, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

async function start(reply = () => 'ok') {
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { proactiveOptions: { queue: { tickMs: 20 }, choresMs: 3600_000 }, onNotification: () => {} });
  open.push(
    () => srv.stop(),
    () => model.close()
  );
  const post = (p, body = {}) => srv.api('POST', `/api/proactive/agents${p}`, body);
  const get = (p) => srv.api('GET', `/api/proactive/agents${p}`);
  const file = (a, rel) => path.join(srv.proactive.agents.workspace.root, 'agents', a.id, ...rel.split('/'));
  const read = (a, rel) => fs.readFileSync(file(a, rel), 'utf-8');
  const edit = (a, rel, change) => {
    const f = file(a, rel);
    fs.writeFileSync(f, change(fs.readFileSync(f, 'utf-8')));
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(f, later, later);
  };
  const run = async (agent, prompt, ends = ['succeeded', 'failed']) => {
    const { task } = await srv.api('POST', '/api/tasks', { name: 't', prompt, cron: '0 8 * * *', agent_id: agent.id }).then((r) => ({ task: r.tasks.at(-1) }));
    const mine = (await srv.api('GET', `/api/proactive/agents/${agent.id}`)).tasks.at(-1) || task;
    await srv.api('POST', `/api/tasks/${mine.id}/run`);
    return until(() => srv.proactive.queue.list({ agentId: agent.id }).find((r) => ends.includes(r.status)), 'run');
  };
  return { srv, model, post, get, read, edit, file, run, api: srv.api };
}

describe('settings', () => {
  it('keeps what it understands, and what it does not know stays out', () => {
    const o = cleanOptions({
      language: 'French',
      temperature: '3',
      seed: '42',
      tries: 99,
      tool_seconds: 1,
      alert_pct: 33,
      zone: 'Nulle/Part',
      auto: 'magic',
      blocked_sites: ['https://A.example/x', 'bad host'],
      variables: [
        { name: 'nom du client', value: 'X' },
        { name: '<b>', value: 'Y' },
      ],
      level: 'free',
    });
    expect(o).toMatchObject({
      language: 'fr',
      temperature: 2,
      seed: 42,
      tries: 5,
      tool_seconds: 5,
      alert_pct: 0,
      zone: '',
      auto: '',
      blocked_sites: ['a.example'],
      variables: [{ name: 'nom_du_client', value: 'X' }],
    });
    expect(o).not.toHaveProperty('level');
    expect(cleanOptions(null)).toMatchObject({ temperature: null, seed: null, tries: 1, scenarios: [] });
  });

  it('says its settings to the model, except the note kept for its user', () => {
    const o = cleanOptions({
      language: 'en',
      tone: 'dry',
      format: 'A table',
      never: ['Give a price'],
      limits: ['No jokes'],
      examples: [{ ask: 'Q', answer: 'A' }],
      model_note: 'SECRET NOTE',
    });
    const said = optionsGuide(o);
    for (const w of ['English', 'dry', 'A table', 'Give a price', 'No jokes', 'Q', 'A']) expect(said).toContain(w);
    expect(said).not.toContain('SECRET NOTE');
    expect(optionsGuide(o, { helper: true })).toContain('Give a price');
    expect(optionsGuide(o, { helper: true })).not.toContain('A table');
  });

  it('fills the variables, and leaves in sight a name nobody gave', () => {
    const a = { options: cleanOptions({ variables: [{ name: 'Client', value: 'Dupont' }], watch: 'les prix' }) };
    expect(fill('{{client}} : {{ veille }} ; {{inconnu}}', a)).toBe('Dupont : les prix ; {{inconnu}}');
  });

  it('only sends a temperature, a length or a seed that was chosen', () => {
    expect(callOptions(cleanOptions({}))).toEqual({ toolLimits: { seconds: 0, tries: 1, together: false } });
    expect(callOptions(cleanOptions({ temperature: 0, seed: 0, max_tokens: 900 }))).toMatchObject({ temperature: 0, seed: 0, maxTokens: 900 });
  });

  it('an older version never loses a limit there is now', () => {
    const back = tighter(
      { month_cap_usd: 50, blocked_sites: ['a.example'] },
      { month_cap_usd: 10, blocked_sites: ['b.example'], confirm: true, read_only: ['C:\\x'] }
    );
    expect(back).toMatchObject({ month_cap_usd: 10, confirm: true, read_only: ['C:\\x'] });
    expect(back.blocked_sites.toSorted()).toEqual(['a.example', 'b.example']);
  });

  it('names the sources it read when the answer gives none, and says when there is none', () => {
    const long = 'Le prix a baissé de dix pour cent depuis le mois dernier, selon les chiffres publiés hier par le ministère.';
    expect(missingSources(long, { search: { sources: [{ url: 'https://a.example/p', title: 'Prix' }] } })).toContain('[Prix](https://a.example/p)');
    expect(missingSources(long, {})).toMatch(/Sans source|No source/);
    expect(missingSources(`${long} [1]`, {})).toBe('');
    expect(missingSources('Bonjour.', {})).toBe('');
  });

  it('knows the hour of another country', () => {
    const noon = new Date('2026-01-15T12:00:00Z');
    expect(insideHours('20:30', '21:30', noon, 'Asia/Tokyo')).toBe(true);
    expect(insideHours('20:30', '21:30', noon, 'Europe/London')).toBe(false);
    expect(today(noon, 'Asia/Tokyo')).toMatch(/21 h.*Asia\/Tokyo|21.*Asia\/Tokyo/);
  });
});

describe('limits on tools', () => {
  it('stops what takes too long, reads again what failed, never does an action twice', async () => {
    let n = 0;
    const failing = async () => {
      n++;
      throw new Error('network');
    };
    await expect(withLimits(failing, { tries: 3, reads: true })).rejects.toThrow('network');
    expect(n).toBe(3);
    n = 0;
    await expect(withLimits(failing, { tries: 3, reads: false })).rejects.toThrow('network');
    expect(n).toBe(1);
    let stopped = false;
    const slow = (signal) => new Promise(() => signal.addEventListener('abort', () => (stopped = true)));
    await expect(withLimits(slow, { seconds: 0.05 })).rejects.toMatchObject({ code: 'slow' });
    expect(stopped).toBe(true);
  });

  it('knows what cannot be undone', () => {
    expect(cannotUndo('channel_send', {})).toBe(true);
    expect(cannotUndo('connector_fs_write', {})).toBe(false);
    expect(cannotUndo('connector_http_fetch', { method: 'POST' })).toBe(true);
    expect(cannotUndo('connector_http_fetch', { method: 'GET' })).toBe(false);
    // Computing in the closed box undoes itself; without a box it is a command.
    expect(cannotUndo('sandbox_run', { _box: { isolation: 'appcontainer', more: ['a.example'] }, _risk: { consent: 'ask' } })).toBe(false);
    expect(cannotUndo('sandbox_run', { _box: { isolation: 'none' } })).toBe(true);
  });

  it('forbids a site and writing in a folder, whatever its freedom', async () => {
    const { srv, post } = await start();
    const work = path.resolve('travail');
    const archives = path.join(work, 'archives');
    const { agent } = await post('', {
      name: 'A',
      tools: null,
      folders: [work],
      options: { blocked_sites: ['ads.example'], read_only: [archives] },
    });
    const why = (name, args) => srv.proactive.agents.blockedReason(srv.proactive.agents.raw(agent.id), name, args);
    expect(why('connector_http_fetch', { url: 'https://www.ads.example/x' })).toMatch(/ads\.example/);
    expect(why('connector_http_fetch', { url: 'https://ok.example/x' })).toBe('');
    expect(why('connector_fs_write', { filePath: path.join(archives, 'a.txt') })).toMatch(/lecture seule|read only/);
    expect(why('connector_fs_read', { filePath: path.join(archives, 'a.txt') })).toBe('');
    expect(why('connector_fs_write', { filePath: path.join(work, 'a.txt') })).toBe('');
  });
});

describe('a loop that has an end', () => {
  const flow = cleanFlow(
    [
      { id: 'b1', kind: 'read', text: 'écris' },
      { id: 'b2', kind: 'decide', text: 'assez long ?', back: 'b1', times: 2 },
      { id: 'b3', kind: 'tell', text: 'dis' },
    ],
    []
  );
  const play = (answers) => {
    const said = [];
    return runFlow({
      flow,
      prompt: 'p',
      ask: () => ({ allowed: true }),
      call: async ({ block }) => {
        said.push(block.kind);
        return { text: block.kind === 'decide' ? answers.shift() : `fait ${said.length}`, costUsd: 0, search: null };
      },
    }).then((out) => ({ out, said }));
  };

  it('does the work again while the answer is no, then goes on', async () => {
    const { out, said } = await play(['NON, trop court', 'OUI, assez long']);
    expect(said).toEqual(['read', 'decide', 'read', 'decide', 'tell']);
    expect(out.text).toContain('fait 5');
  });

  it('stops by itself at the limit, and says it', async () => {
    const { out, said } = await play(['NON a', 'NON b', 'NON c', 'NON d']);
    expect(said.filter((k) => k === 'decide')).toHaveLength(3);
    expect(said).not.toContain('tell');
    expect(out.text).toMatch(/2 reprises|2 more|after 2/);
  });
});

describe('the Markdown converter', () => {
  const agent = {
    id: 'x',
    name: 'Veilleur',
    mission: 'Suivre les prix.\n\n## Variables\nn’est pas un titre',
    personality: 'Calme.',
    system: 'Toujours en euros.',
    tool_notes: 'Le dossier utile est C:\\prix.',
    helpers: cleanHelpers([{ id: 'relit', name: 'Relit', mission: 'Relire.', personality: 'Exigeant', does: 'relit', when: 'à la fin' }]),
    options: cleanOptions({
      language: 'fr',
      tone: 'direct',
      format: 'Un tableau',
      variables: [{ name: 'ville', value: 'Lyon' }],
      never: ['Inventer un prix'],
      limits: ['Pas de blague'],
      examples: [{ ask: 'Et hier ?', answer: '12 €\n### Demande\nça' }],
      watch: 'les baisses',
      model_note: 'le petit suffit',
      scenarios: [{ question: 'Combien ?', check: 'number', expected: '12' }],
    }),
  };

  it('a scenario is written the way one would write it: the question as a title, then what is expected', () => {
    const read = (t) => readDoc('TESTS', t);
    const cases = [
      { question: 'Quel jour est-elle fermée ?', check: 'contains', expected: 'dimanche' },
      { question: 'Total de 120, 95 et 85 ?', check: 'number', expected: '300' },
    ];
    const text = writeDoc('TESTS', { scenarios: cases });
    expect(text).toContain('## Quel jour est-elle fermée ?\n\n- contient : dimanche');
    expect(read(text)).toMatchObject({ fields: { scenarios: cases }, problems: [] });
    // In plain words, or under a title that only counts.
    expect(
      read('# Tests\n\n## Quel jour est-elle fermée ?\nLa réponse contient : dimanche\n\n## Scénario 2\n\nTotal de 120, 95 et 85 ?\n\n- donne le nombre : 300')
        .fields.scenarios
    ).toEqual(cases);
    // A question of several lines, or that looks like a title, comes back the same.
    const odd = ['Lis ceci :\n## Un titre\nEt résume.', '# Dièse', 'Scénario 3', 'a <b> c'].map((question) => ({ question, check: 'contains', expected: 'x' }));
    expect(read(writeDoc('TESTS', { scenarios: odd })).fields.scenarios).toEqual(odd);
    // Nothing expected: it is said, with the question it is about.
    expect(read('## Et demain ?\n').problems[0]).toContain('« Et demain ? »');
  });

  it('writes every field in its file, and reads them back the same', () => {
    for (const d of docsOf(agent)) {
      const wanted = fieldsOf(d.kind, holderOf(agent, d));
      const text = writeDoc(d.kind, wanted);
      expect(readDoc(d.kind, text)).toMatchObject({ fields: wanted, problems: [] });
      expect(writeDoc(d.kind, wanted, text)).toBe(text);
    }
    expect(docsOf(agent).map((d) => d.path)).toEqual([
      'agents/x/AGENT.md',
      'agents/x/SOUL.md',
      'agents/x/TOOLS.md',
      'agents/x/TESTS.md',
      'agents/x/relit/AGENT.md',
      'agents/x/relit/SOUL.md',
    ]);
  });

  it('changes one part and leaves the words, the order and the comments of the others', () => {
    const mine =
      '<!-- à moi -->\n# Veilleur\n\nSuivre les prix.\n\n## Variables\n\n* ville : Lyon   <!-- la mienne -->\n\n## Consigne système\n\nToujours en euros.\n';
    const now = { ...readDoc('AGENT', mine).fields, system: 'Toujours en dollars.' };
    const text = writeDoc('AGENT', now, mine);
    expect(text).toContain('<!-- à moi -->');
    expect(text).toContain('* ville : Lyon   <!-- la mienne -->');
    expect(text).toContain('Toujours en dollars.');
    expect(text.indexOf('## Variables')).toBeLessThan(text.indexOf('## Consigne système'));
  });

  it('reads French and English titles, and says the line it does not understand', () => {
    const { fields, problems } = readDoc('AGENT', '# A\n\nm\n\n## System instructions\n\nS\n\n## Variables\n\n- ville Lyon\n');
    expect(fields).toMatchObject({ name: 'A', mission: 'm', system: 'S', variables: [] });
    expect(problems[0]).toContain('ville Lyon');
  });

  it('gives no permission, whatever a file says', () => {
    const doc = docsOf(agent)[0];
    const { fields } = readDoc(
      'AGENT',
      '# A\n\nLiberté totale.\n\n## Permissions\n\n- level: free\n- tools: all\n\n## Outils\n\n- shell : toujours autoriser\n'
    );
    expect(Object.keys(fields).toSorted()).toEqual(['examples', 'format', 'mission', 'model_note', 'name', 'never', 'system', 'variables', 'watch']);
    const next = withFields({ ...agent, freedom: { level: 'ask' }, tools: [], perms: {} }, doc, fields);
    expect(next).toMatchObject({ freedom: { level: 'ask' }, tools: [], perms: {} });
  });
});

describe('files and fields together', () => {
  it('a field writes its file, a file writes its field, and both have their versions', async () => {
    const { post, get, read, edit, api } = await start();
    const { agent } = await post('', { name: 'Prix', mission: 'Suivre.', options: { tone: 'direct', never: ['Inventer'] }, tool_notes: 'Le dossier.' });
    expect(read(agent, 'AGENT.md')).toMatch(/# Prix[\s\S]*Suivre\.[\s\S]*- Inventer/);
    expect(read(agent, 'SOUL.md')).toContain('direct');
    expect(read(agent, 'TOOLS.md')).toContain('Le dossier.');

    edit(agent, 'SOUL.md', (t) => t.replace('direct', 'chaleureux'));
    const after = (await get(`/${agent.id}`)).agent;
    expect(after.options.tone).toBe('chaleureux');
    expect(after.conflicts).toEqual([]);
    expect((await get(`/${agent.id}/builder`)).versions[0].note).toMatch(/SOUL\.md/);

    const { versions } = await api('GET', `/api/proactive/workspace/history?path=agents/${agent.id}/SOUL.md`);
    expect(versions.length).toBeGreaterThan(1);
    const old = await api('GET', `/api/proactive/workspace/version?path=agents/${agent.id}/SOUL.md&n=${versions.at(-1).n}`);
    expect(old.content).toContain('direct');
    expect(old.lines.some((l) => l.t === '+' && l.text.includes('chaleureux'))).toBe(true);
  });

  it('changed on both sides: both versions are shown, nothing is written until the user chooses', async () => {
    const { post, get, read, edit } = await start();
    const { agent } = await post('', { name: 'Prix', mission: 'Suivre.', personality: 'Calme.' });
    const opened = (await get(`/${agent.id}`)).agent;
    edit(agent, 'AGENT.md', (t) => t.replace('Suivre.', 'Mission du fichier.'));
    const no = await post('', { id: agent.id, mission: 'Mission du formulaire.', versions: opened.versions });
    expect(no.status_code).toBe(409);
    expect(no.conflicts).toHaveLength(1);
    expect(no.conflicts[0].mine).toContain('Mission du formulaire.');
    expect(no.conflicts[0].theirs).toContain('Mission du fichier.');
    expect(read(agent, 'AGENT.md')).toContain('Mission du fichier.');
    // The choice of the user, with the versions they have just seen.
    const yes = await post('', { id: agent.id, mission: 'Mission du formulaire.', versions: no.versions });
    expect(yes.agent.mission).toBe('Mission du formulaire.');
    expect(read(agent, 'AGENT.md')).toContain('Mission du formulaire.');
  });

  it('two files, two sides: a change in SOUL.md is not lost by saving the mission', async () => {
    const { post, get, read, edit } = await start();
    const { agent } = await post('', { name: 'Prix', mission: 'Suivre.', personality: 'Calme.' });
    const opened = (await get(`/${agent.id}`)).agent;
    edit(agent, 'SOUL.md', (t) => t.replace('Calme.', 'Vive.'));
    const { agent: saved } = await post('', { id: agent.id, mission: 'Autre.', personality: 'Calme.', versions: opened.versions });
    expect(saved).toMatchObject({ mission: 'Autre.', personality: 'Vive.' });
    expect(read(agent, 'SOUL.md')).toContain('Vive.');
  });

  it('a specialist has its own files, never mixed with those of the agent', async () => {
    const { post, get, read, edit } = await start();
    const helpers = [{ id: 'relecteur', name: 'Relecteur', mission: 'Relire.', personality: 'Exigeant.', on: true }];
    const { agent } = await post('', { name: 'Prix', mission: 'Suivre.', helpers });
    const id = agent.helpers[0].id;
    edit(agent, `${id}/AGENT.md`, (t) => t.replace('Relire.', 'Relire deux fois.'));
    const now = (await get(`/${agent.id}`)).agent;
    expect(now.helpers[0].mission).toBe('Relire deux fois.');
    expect(now.mission).toBe('Suivre.');
    expect(read(agent, 'AGENT.md')).not.toContain('Relire');
    expect(read(agent, `${id}/SOUL.md`)).toContain('Exigeant.');
  });

  it('shows the file of a form that is not saved, and reads one that is being written', async () => {
    const { post } = await start();
    const spec = { name: 'N', mission: 'M', options: { language: 'en' } };
    const { files } = await post('/files', { spec });
    expect(files.find((f) => f.key === 'SOUL').text).toContain('English');
    const read = await post('/files', { spec, key: 'AGENT', text: '# N2\n\nM2\n\n## Variables\n\n- a : 1\n' });
    expect(read.spec).toMatchObject({ name: 'N2', mission: 'M2', options: { variables: [{ name: 'a', value: '1' }], language: 'en' } });
    expect((await post('/files', { spec, key: 'AGENT', text: 'sans titre' })).problems[0]).toMatch(/nom manque|name is missing/);
  });

  it('one file goes back to an earlier version, the others stay', async () => {
    const { post, get } = await start();
    const { agent } = await post('', { name: 'Prix', mission: 'Un.', personality: 'Calme.' });
    await post('', { id: agent.id, mission: 'Deux.', personality: 'Vive.' });
    const { versions } = await get(`/${agent.id}/builder`);
    const { files, settings } = await post(`/${agent.id}/compare`, { from: versions.at(-1).n, to: versions[0].n });
    expect(files.map((f) => f.name).toSorted()).toEqual(['AGENT.md', 'SOUL.md']);
    expect(files[0].lines.some((l) => l.t === '-')).toBe(true);
    expect(settings).toEqual([]);
    await post(`/${agent.id}/rollback`, { n: versions.at(-1).n, key: 'SOUL' });
    expect((await get(`/${agent.id}`)).agent).toMatchObject({ mission: 'Deux.', personality: 'Calme.' });
  });

  it('a forgotten line leaves the memory, its file and its earlier versions', async () => {
    const { srv, post, read, api } = await start();
    const { agent } = await post('', { name: 'Prix' });
    const m = await srv.proactive.memory.remember({ content: 'Il habite à Lyon', agent_id: agent.id });
    await srv.proactive.memory.remember({ content: 'Il aime le thé', agent_id: agent.id });
    expect(read(agent, 'MEMORY.md')).toContain('Lyon');
    srv.proactive.memory.forget(m.id);
    expect(read(agent, 'MEMORY.md')).not.toContain('Lyon');
    const rel = `agents/${agent.id}/MEMORY.md`;
    const { versions } = await api('GET', `/api/proactive/workspace/history?path=${rel}`);
    for (const v of versions) expect((await api('GET', `/api/proactive/workspace/version?path=${rel}&n=${v.n}`)).content).not.toContain('Lyon');
  });

  it('forgets by itself what is older than the time its user keeps', async () => {
    const { srv, post } = await start();
    const { agent } = await post('', { name: 'Prix', options: { keep_days: 30 } });
    const { memory } = srv.proactive;
    const old = memory.remember({ content: 'vieux', agent_id: agent.id });
    memory.remember({ content: 'récent', agent_id: agent.id });
    memory.remember({ content: 'à tous' });
    srv.db.db.prepare('UPDATE memories SET updated_at = ? WHERE id = ?').run(new Date(Date.now() - 40 * 86_400_000).toISOString(), old.id);
    expect(memory.expire(agent.id, 30)).toBe(1);
    expect(
      memory
        .memories()
        .map((m) => m.content)
        .toSorted()
    ).toEqual(['récent', 'à tous'].toSorted());
  });
});

describe('what the settings do to a run', () => {
  it('sends the temperature, the seed and the filled task, and adds the sources that were not given', async () => {
    const { model, post, run } = await start(() => 'Le prix a baissé de dix pour cent depuis le mois dernier, selon les chiffres publiés hier matin.');
    const { agent } = await post('', {
      name: 'P',
      mission: 'Suivre.',
      options: { temperature: 0.1, seed: 7, max_tokens: 500, cite: true, variables: [{ name: 'ville', value: 'Lyon' }], never: ['Inventer'] },
    });
    const out = await run(agent, 'Les prix à {{ville}}');
    expect(out.status).toBe('succeeded');
    const sent = model.seen.at(-1);
    expect(sent).toMatchObject({ temperature: 0.1, seed: 7 });
    expect(JSON.stringify(sent.messages)).toContain('Les prix à Lyon');
    expect(systemOf(sent)).toContain('- Inventer');
    expect(out.output_text).toMatch(/Sans source|No source/);
  });

  it('drops a setting the model refuses, and answers all the same', async () => {
    const { model, post, run } = await start((b) =>
      b.seed === undefined ? 'fini' : { status: 400, body: '{"error":{"message":"Unsupported parameter: seed"}}' }
    );
    const { agent } = await post('', { name: 'P', mission: 'm', options: { seed: 7 } });
    expect((await run(agent, 'va')).status).toBe('succeeded');
    expect(model.seen.at(-1).seed).toBeUndefined();
  });

  it('answers in a conversation with the settings of the agent', async () => {
    const { srv, model, post, api } = await start();
    const { agent } = await post('', { name: 'P', mission: 'm', model: 'fake:m', options: { temperature: 0.2, seed: 3 } });
    const { conversation } = await post(`/${agent.id}/talk`).then((r) =>
      r.conversation ? r : { conversation: srv.db.createConversation({ title: 't', agent_id: agent.id }) }
    );
    await api('POST', '/api/chat/send', { conversationId: conversation.id, content: 'bonjour' });
    await until(() => model.seen.some((r) => r.seed === 3), 'answer');
    expect(model.seen.find((r) => r.seed === 3).temperature).toBe(0.2);
  });
});

describe('the budget of the month and the follow-up', () => {
  const spend = (srv, agent, usd) =>
    srv.db.db
      .prepare(
        "INSERT INTO agent_runs (id, kind, title, status, agent_id, cost_usd, started_at, finished_at, created_at, updated_at, error_message) VALUES (?, 'manual', 'Prix', 'failed', ?, ?, ?, ?, ?, ?, 'Site 503 injoignable')"
      )
      .run(crypto.randomUUID(), agent.id, usd, ...Array(4).fill(new Date().toISOString()));

  it('warns once at the share chosen, and spends nothing more at the limit', async () => {
    const { srv, post } = await start();
    const { agent } = await post('', { name: 'P', options: { month_cap_usd: 1, alert_pct: 80 } });
    const { tracking, notifications } = srv.proactive;
    const told = () => notifications.list().filter((n) => n.kind === 'budget');
    spend(srv, agent, 0.85);
    tracking.alerts();
    tracking.alerts();
    expect(told()).toHaveLength(1);
    expect(told()[0].title).toContain('80');
    expect(tracking.overMonth(srv.proactive.agents.raw(agent.id))).toBe('');
    expect(tracking.overMonth(srv.proactive.agents.raw(agent.id), 0.5)).not.toBe('');
    spend(srv, agent, 0.2);
    tracking.alerts();
    expect(told()).toHaveLength(2);
    expect(tracking.overMonth(srv.proactive.agents.raw(agent.id))).toMatch(/budget/);
  });

  it('counts the costs, the times, the same failures together, and keeps thoughts apart from actions', async () => {
    const { srv, post, get, run } = await start((b) =>
      b.messages.some((m) => m.role === 'tool') ? { reasoning_content: 'je réfléchis au prix', content: 'fini' } : toolCall('memory_search', { query: 'prix' })
    );
    const { agent } = await post('', { name: 'P', mission: 'm', tools: null });
    await run(agent, 'cherche');
    spend(srv, agent, 0.1);
    spend(srv, agent, 0.3);
    const v = await get(`/${agent.id}/tracking`);
    expect(v).toMatchObject({ total: 3, ok: 1 });
    expect(v.costUsd).toBeCloseTo(0.4);
    expect(v.errors[0]).toMatchObject({ count: 2, message: 'Site 503 injoignable' });
    const done = v.runs.find((r) => r.status === 'succeeded');
    const film = await post(`/${agent.id}/replay`, { run: done.id });
    expect(film.actions.length).toBeGreaterThan(0);
    expect(JSON.stringify(film.actions)).not.toContain('je réfléchis');
    const report = await get(`/${agent.id}/report`);
    expect(report.name).toMatch(/\.md$/);
    expect(report.content).toContain('Site 503 injoignable');
    expect((await post(`/${agent.id}/again`, { run: done.id })).run.status).toBe('queued');
    expect((await post(`/${agent.id}/replay`, { run: 'other' })).status_code).toBe(404);
  });

  it('the emergency stop pauses it, stops its work and takes its freedom back', async () => {
    let sent = 0;
    const { srv, post, api } = await start((_b, _n, _res) => void sent++);
    const { agent } = await post('', {
      name: 'P',
      mission: 'm',
      model: 'fake:m',
      freedom: { level: 'free', hosts: ['a.example'], pay: { cap: 5, payees: ['a.example'] } },
    });
    await api('POST', '/api/tasks', { name: 't', prompt: 'va', cron: '0 8 * * *', agent_id: agent.id });
    const { tasks } = await api('GET', `/api/proactive/agents/${agent.id}`);
    await api('POST', `/api/tasks/${tasks[0].id}/run`);
    await until(() => sent > 0, 'the model');
    const out = await post(`/${agent.id}/halt`);
    expect(out.stopped).toBe(1);
    expect(out.agent.status).toBe('paused');
    expect(out.agent.freedom.level).toBe('ask');
    expect(out.agent.freedom.pay.cap).toBe(0);
    await until(() => !srv.proactive.queue.list({ agentId: agent.id, status: ['running', 'queued'] }).length, 'the end');
  });
});

describe('what a model really takes', () => {
  it('says it for its provider, with the reason', async () => {
    const { srv, post } = await start();
    srv.db.upsertProvider({ id: 'an', name: 'an', type: 'anthropic', base_url: 'http://127.0.0.1:9', enabled: true, config: {} });
    const { model, models } = await post('/knobs', { spec: { name: 'x', model: 'an:some-model', fallback_model: 'fake:m' } });
    expect(model).toBe('an:some-model');
    expect(models['an:some-model'].seed).toBe(false);
    expect(models['an:some-model'].why.seed).toMatch(/Anthropic/);
    // A server that says nothing: neither yes nor no.
    expect(models['fake:m'].seed).toBe(null);
  });

  it('a reading looked at ahead, to run beside others, is written once in the journal', async () => {
    const fetch = (i) => ({
      index: i,
      id: `c${i}`,
      function: { name: 'connector_http_fetch', arguments: JSON.stringify({ url: `https://other${i}.example/` }) },
    });
    const { post, get, run } = await start((b) => (b.messages.some((m) => m.role === 'tool') ? 'fini' : { tool_calls: [fetch(0), fetch(1)] }));
    const { agent } = await post('', {
      name: 'J',
      mission: 'm',
      model: 'fake:m',
      tools: null,
      freedom: { level: 'free', hosts: ['mine.example'] },
      options: { together: true },
    });
    await run(agent, 'lis', ['waiting_approval']);
    const { actions } = await get(`/${agent.id}/journal`);
    expect(actions.map((x) => x.decision)).toEqual(['ask']);
  });

  it('reads several things at once when its user says so, and one after the other otherwise', async () => {
    for (const together of [true, false]) {
      let now = 0;
      let most = 0;
      const { srv, post, run } = await start((b) =>
        b.messages.some((m) => m.role === 'tool')
          ? 'fini'
          : {
              tool_calls: [0, 1, 2].map((i) => ({ index: i, id: `c${i}`, function: { name: 'memory_search', arguments: JSON.stringify({ query: `q${i}` }) } })),
            }
      );
      const { memory } = srv.proactive;
      // Without a memory, there is nothing to search: the tool is not offered.
      memory.remember({ content: 'q0 q1 q2' });
      const search = memory.executeTool.bind(memory);
      memory.executeTool = async (...a) => {
        most = Math.max(most, ++now);
        await new Promise((r) => setTimeout(r, 60));
        now--;
        return search(...a);
      };
      const { agent } = await post('', { name: 'P', mission: 'm', model: 'fake:m', tools: null, options: { together } });
      expect((await run(agent, 'cherche')).status).toBe('succeeded');
      expect(most > 1).toBe(together);
    }
  });
});

describe('the choice of a model', () => {
  const models = [
    { id: 'small', fullId: 'l:small', isLocal: true, sizeBytes: 2e9, supportsTools: true, fit: { verdict: 'fits' } },
    { id: 'big', fullId: 'l:big', isLocal: true, sizeBytes: 9e9, supportsTools: true, fit: { verdict: 'partial' } },
    { id: 'huge', fullId: 'l:huge', isLocal: true, sizeBytes: 90e9, supportsTools: true, fit: { verdict: 'too-big' } },
    { id: 'nomic-embed', fullId: 'l:nomic-embed', isLocal: true, sizeBytes: 1e8, supportsTools: true },
    { id: 'cheap', fullId: 'c:cheap', isLocal: false, priceIn: 1e-7, priceOut: 2e-7, supportsTools: true },
    { id: 'dear', fullId: 'c:dear', isLocal: false, priceIn: 1e-5, priceOut: 2e-5, supportsTools: true },
  ];
  const pick = async (agent, { usage = [], marks = null } = {}) => {
    const { srv, post } = await start();
    const { id } = (await post('', { name: 'a' })).agent;
    for (const [model, ms] of usage)
      for (let i = 0; i < 3; i++)
        srv.db.db
          .prepare('INSERT INTO usage_logs (id, model, provider, tokens_out, latency_ms, created_at) VALUES (?, ?, ?, 100, ?, ?)')
          .run(crypto.randomUUID(), model, 'l', ms, new Date().toISOString());
    if (marks)
      srv.db.db
        .prepare("INSERT INTO agent_evals (agent_id, cases_json, hash, frozen_at, results_json) VALUES (?, '[]', 'h', '', ?)")
        .run(id, JSON.stringify(marks));
    const c = new AutoChoice({ db: srv.db, listModels: async () => models });
    await c.refresh();
    return c.pick({ id, locality: 'any', daily_cap_usd: 0, ...agent, options: cleanOptions(agent.options) });
  };

  it('the cheapest runs here for nothing; online, the lowest known price', async () => {
    expect((await pick({ options: { auto: 'cost' } })).model).toBe('l:big');
    expect((await pick({ locality: 'cloud', options: { auto: 'cost' } })).model).toBe('c:cheap');
  });

  it('the fastest is measured here, else the smallest, and the reason says which', async () => {
    const a = await pick(
      { options: { auto: 'speed' } },
      {
        usage: [
          ['small', 5000],
          ['big', 1000],
        ],
      }
    );
    expect(a.model).toBe('l:big');
    expect(a.reason).toMatch(/100/);
    const b = await pick({ options: { auto: 'speed' } });
    expect(b.model).toBe('l:small');
    expect(b.reason).toMatch(/aucune vitesse|no speed/);
  });

  it('the best has the best mark, and a paid model is never chosen without a budget', async () => {
    const marks = [
      { model: 'l:small', ok: 9, total: 10 },
      { model: 'l:big', ok: 5, total: 10 },
      { model: 'c:dear', ok: 10, total: 10 },
    ];
    expect((await pick({ options: { auto: 'quality' } }, { marks })).model).toBe('l:small');
    expect((await pick({ options: { auto: 'quality', month_cap_usd: 5 } }, { marks })).model).toBe('c:dear');
    expect((await pick({ options: { auto: 'quality' } })).model).toBe('l:big');
  });
});

describe('what leaves the computer', () => {
  it('no permission, no site, no folder, no payee, no value, no key; and it comes back as a draft that asks', async () => {
    const { srv, post, get } = await start();
    srv.db.setSecret('provider:fake', 'sk-verysecretvalue123456');
    const { agent } = await post('', {
      name: 'P',
      mission: 'Suivre.',
      tools: ['connector_fs_'],
      folders: ['C:\\prive'],
      perms: { connector_shell_exec: 'deny' },
      freedom: {
        level: 'free',
        auto: true,
        minutes: 45,
        hosts: ['banque.example'],
        recipients: ['moi@a.example'],
        pay: { cap: 20, payees: ['dupont.example'] },
      },
      tool_notes: 'Prudence.',
      helpers: [{ name: 'R', mission: 'Relire.', tools: ['connector_web_search'] }],
      options: {
        tone: 'direct',
        blocked_sites: ['ads.example'],
        read_only: ['C:\\prive\\a'],
        month_cap_usd: 12,
        zone: 'Asia/Tokyo',
        variables: [{ name: 'compte', value: 'FR76-1234' }],
      },
    });
    const { content } = await get(`/${agent.id}/export`);
    expect(content).not.toMatch(/prive|banque|dupont|moi@a|ads\.example|FR76|sk-very|Tokyo|"freedom"|"perms"|"free"|month_cap/);
    expect(content).toContain('Prudence.');
    const { drafts } = await post('/import', { content });
    expect(drafts[0].spec).toMatchObject({
      name: 'P',
      freedom: { level: 'ask' },
      perms: {},
      tool_notes: 'Prudence.',
      options: { tone: 'direct', variables: [{ name: 'compte', value: '' }] },
      imported: true,
    });
    // A file changed by hand to ask for more gets nothing more.
    const forged = JSON.parse(content);
    Object.assign(forged.agent, { freedom: { level: 'free', pay: { cap: 999 } }, perms: { connector_shell_exec: 'always' } });
    forged.agent.options.month_cap_usd = 9999;
    const again = (await post('/import', { content: JSON.stringify(forged) })).drafts[0].spec;
    expect(again.freedom.level).toBe('ask');
    expect(again.freedom.pay?.cap || 0).toBe(0);
    expect(Object.values(again.perms)).not.toContain('always');
    expect(sharedOptions(again.options)).not.toHaveProperty('month_cap_usd');
  });

  it('its memory without what is sensitive', async () => {
    const { srv, post, get } = await start();
    const { agent } = await post('', { name: 'P' });
    srv.proactive.memory.remember({ content: 'Aime le thé', agent_id: agent.id });
    srv.proactive.memory.remember({ content: 'Une chose intime', agent_id: agent.id, sensitive: true });
    const out = await get(`/${agent.id}/memory-file`);
    expect(out.content).toContain('Aime le thé');
    expect(out.content).not.toContain('intime');
    expect(out.left).toBe(1);
  });
});
