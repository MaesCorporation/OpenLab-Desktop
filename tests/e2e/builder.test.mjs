// Making an agent in the packaged app: one sentence, a trial, the blocks, everything by hand, and back.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const tab = (name) => `[...document.querySelectorAll('[data-testid=agent-builder] [role=tab]')].find((b) => b.innerText === '${name}').click(); true`;
const click = (id) => `document.querySelector('[data-testid=${id}]').click(); true`;

describe.skipIf(!binary)('the agent builder', () => {
  const app = new Driver();
  let model;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-builder-'));
  const text = (sel) => app.ev(`document.querySelector('${sel}')?.innerText || ''`);

  beforeAll(async () => {
    model = await fakeModel((r) => {
      const last = r.messages.filter((m) => m.role === 'user').at(-1).content;
      const system = r.messages.find((m) => m.role === 'system')?.content || '';
      // The card of the agent, in the strict form OpenLab asks for.
      if (/"steps"/.test(JSON.stringify(r.messages) + JSON.stringify(r.response_format || '')) || /steps/.test(system))
        return JSON.stringify({
          name: 'Trains pour Lyon',
          mission: 'Suivre les prix des trains pour Lyon et vous prévenir quand ils baissent.',
          steps: [
            { kind: 'search', text: 'les prix du jour' },
            { kind: 'decide', text: 'le prix a-t-il baissé depuis la dernière fois ?' },
            { kind: 'tell', text: 'dire le nouveau prix, avec l’adresse' },
          ],
        });
      if (/capitale/.test(last)) return 'Paris.';
      if (/Décider/.test(last)) return 'OUI\nLe prix a baissé.';
      if (/Chercher/.test(last) && !r.messages.some((m) => m.role === 'tool'))
        return toolCall('connector_http_fetch', { url: 'https://trains.invalid/', method: 'POST', body: 'x' });
      return 'Le train pour Lyon est à 29 euros.';
    });
    await app.start();
    await app.welcome();
    await app.size(1910, 1075);
    await app.api('/api/providers', {
      id: 'fake',
      name: 'Modèle de test',
      type: 'openai-compat',
      base_url: model.url,
      enabled: true,
      config: { kind: 'local' },
    });
    // The Ollama of the computer that runs the tests stays out of them.
    await app.api('/api/providers', { id: 'ollama', name: 'Ollama (Local)', type: 'ollama', base_url: 'http://127.0.0.1:1', enabled: true });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.api('/api/settings/appearance', { value: { ...settings.appearance, accentColor: 'violet', theme: 'light' } });
    // A skill from elsewhere, with a script: already installed, given to nobody.
    fs.mkdirSync(path.join(dir, 'scripts'));
    fs.writeFileSync(
      path.join(dir, 'SKILL.md'),
      '---\nname: compteur-de-mots\ndescription: Compte les mots d’un texte\nversion: 1.0.0\n---\nLance scripts/compte.mjs avec le texte.'
    );
    fs.writeFileSync(path.join(dir, 'scripts', 'compte.mjs'), 'console.log(process.argv[2].split(" ").length);');
    const seen = await app.api('/api/skills/preview', { source: { type: 'folder', path: dir } });
    await app.api('/api/skills/install', { token: seen.token });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('one sentence gives a whole agent, in plain words, and nothing exists yet', async () => {
    await app.mustClick('Agents', "document.querySelector('aside nav')");
    await app.ev(click('new-agent'));
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-wish]')"), 'builder');
    await app.shot2('c0-creer-agent-vide');
    await app.fill('[data-testid=agent-wish]', 'Surveille les prix des trains pour Lyon et préviens-moi si ça baisse.');
    // A beginner sees one sentence: no level, and one way in for who wants to set everything.
    expect(await app.ev("document.querySelectorAll('[data-testid=agent-builder] [role=tab]').length")).toBe(0);
    expect(await text('[data-testid=builder-maker]')).toContain('Fabriqué par');
    await app.ev(click('builder-describe'));
    // What the sentence leaves open is asked: two questions at most, in plain words, with answers ready.
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-questions]')"), 'questions');
    const asked = () => app.ev("[...document.querySelectorAll('[data-testid=builder-questions] label')].map((l) => l.innerText)");
    expect(await asked()).toEqual(['À quel moment ?']);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('c0-question');
    await app.mustClick('tous les jours à 8h', "document.querySelector('[data-testid=builder-questions]')");
    await app.mustClick('Continuer', "document.querySelector('[data-testid=builder-questions]')");
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-card]')"), 'card');
    expect(await app.ev("[...document.querySelectorAll('[data-testid=agent-builder] [role=tab]')].map((b) => b.innerText)")).toEqual(['Simple', 'Réglages', 'Blocs', 'Avancé']);
    const card = await text('[data-testid=builder-card]');
    for (const t of [
      'Trains pour Lyon',
      'Prêt à être activé',
      'Chercher sur le web',
      'Tous les jours à 8h',
      'Lire librement, agir avec mon accord',
      'Payer sans votre accord',
      'Envoyer, publier ou supprimer sans votre accord',
    ])
      expect(card).toContain(t);
    expect(card).not.toMatch(/token|température|MCP|prompt|API/i);
    expect((await app.api('/api/bootstrap')).agents).toEqual([]);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('c1-simple');
  });

  it('a trial goes through its steps, blocks what would act, and says so', async () => {
    await app.ev(click('builder-test'));
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-trial]')"), 'trial');
    expect(await text('[data-testid=agent-trial]')).toContain('Le train pour Lyon est à 29 euros.');
    expect(await text('[data-testid=trial-refused]')).toContain('lire une adresse web');
    expect(await text('[data-testid=trial-stray]')).toMatch(/calculés ou inventés : 29$/); // it had read nothing with this price
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('c2-simple-essai');
  });

  it('the same agent as blocks: one more, a sentence, and its place', async () => {
    await app.ev(tab('Blocs'));
    const kinds = () => app.ev("[...document.querySelectorAll('[data-testid=block]')].map((b) => b.dataset.kind)");
    expect(await kinds()).toEqual(['search', 'decide', 'tell']);
    expect(await app.ev("[...document.querySelectorAll('[data-testid=builder-blocks] aside li')].length")).toBe(7);
    await app.shot2('c3-blocs');
    await app.ev("document.querySelector('[data-add=ask]').click(); true");
    expect(await kinds()).toEqual(['search', 'decide', 'ask', 'tell']); // the message to the user stays last
    await app.fill('[data-testid=block-text]', 'Voulez-vous que je note ce prix ?');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('c3-blocs-modifier');
  });

  it('and with every setting: instructions, a model for each step, a permission, a specialist, the graph', async () => {
    await app.ev(tab('Réglages'));
    expect(await app.ev("document.querySelector('[data-testid=agent-name]').value")).toBe('Trains pour Lyon');
    await app.shot2('c4-reglages');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.ev(tab('Avancé'));
    for (const id of ['adv-system', 'adv-models', 'adv-tools', 'adv-memory', 'adv-helpers', 'adv-graph', 'adv-eval', 'adv-versions', 'adv-export'])
      expect(await app.ev(`!!document.querySelector('[data-testid=${id}]')`), id).toBe(true);
    await app.fill('[data-testid=agent-system]', 'Cite toujours la source du prix.');
    await app.fill('[data-testid=agent-memory]', '- Préfère partir le matin');
    await app.ev(click('models-default'));
    expect(await app.ev("document.querySelectorAll('[data-testid=step-model] input[type=range]').length")).toBe(3); // asking needs no model
    await app.ev(
      "(() => { const s = document.querySelector('[data-tool=connector_http_fetch] select'); s.value = 'deny'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()"
    );
    // The skill shows what it holds before it is given.
    await app.ev("document.querySelector('[data-testid=adv-tools] [data-skill] [role=switch]').click(); true");
    await until(async () => /scripts\/compte\.mjs/.test(await text('[data-testid=skill-gate]')), 'gate');
    expect(await text('[data-testid=skill-gate]')).toContain('Il ne garantit pas');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('c5-skill-apercu-securite');
    await app.ev(click('skill-gate-give'));
    await app.ev(click('add-helper'));
    await until(() => app.ev("!!document.querySelector('[role=dialog]')"), 'dialog');
    await app.mustClick('Finance', "document.querySelector('[role=dialog]')");
    await app.mustClick('Ajouter à l’équipe', "document.querySelector('[role=dialog]')");
    await until(() => app.ev("document.querySelectorAll('[data-testid=helper]').length === 1"), 'helper');
    await app.ev(click('graph-check'));
    expect(await text('[data-testid=graph-notes]')).toContain('Rien à signaler');
    expect(await app.ev("document.querySelectorAll('[data-testid=graph-node]').length")).toBe(4);
    await app.ev("(async () => { document.querySelector('[data-testid=adv-system] footer button:last-child').click(); return true; })()");
    await until(() => app.ev("(document.querySelector('[data-testid=system-preview]')?.innerText || '').includes('Cite toujours la source')"), 'preview');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('c5-avance');
  });

  it('waits as a draft when another screen is opened', async () => {
    await app.mustClick('Tâches', "document.querySelector('aside nav')");
    await app.mustClick('Agents', "document.querySelector('aside nav')");
    await until(async () => /Trains pour Lyon/.test(await text('[data-testid=agent-drafts]')), 'draft');
    await app.mustClick('Trains pour Lyon', "document.querySelector('[data-testid=agent-drafts]')");
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-card]')"), 'card');
  });

  it('is activated with all that, and its draft is gone', async () => {
    await app.ev(click('builder-activate'));
    await until(async () => (await text('[data-testid=agent-header] h1')) === 'Trains pour Lyon', 'conversation');
    const { agents, tasks } = await app.api('/api/bootstrap');
    expect(agents[0]).toMatchObject({
      system: 'Cite toujours la source du prix.',
      perms: { connector_http_fetch: 'deny' },
      freedom: { level: 'ask' },
      helpers: [{ name: 'Finance', on: true }],
    });
    expect(agents[0].skill_ids.filter((x) => x.startsWith('ext-'))).toHaveLength(1);
    expect(agents[0].flow.map((b) => b.kind)).toEqual(['search', 'decide', 'ask', 'tell']);
    expect(tasks[0]).toMatchObject({ agent_id: agents[0].id, cron_expr: '0 8 * * *' });
    const d = await app.api(`/api/proactive/agents/${agents[0].id}`);
    expect(d.memories.map((m) => m.content)).toEqual(['Préfère partir le matin']);
    expect((await app.api('/api/proactive/agents/drafts')).drafts).toEqual([]);
  });

  it('is opened again to be measured, changed and brought back', async () => {
    await app.mustClick('Agents', "document.querySelector('aside nav')");
    await app.ev("document.querySelector('[data-testid=agent-line]').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-build]')"), 'detail');
    await app.ev(click('agent-build'));
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-card]')"), 'builder');
    await app.ev(tab('Avancé'));
    await until(() => app.ev("!!document.querySelector('[data-testid=eval-freeze]')"), 'evaluation');
    await app.fill('[data-testid=adv-eval] input[aria-label="Question 1"]', 'Quelle est la capitale de la France ?');
    await app.fill('[data-testid=adv-eval] input[aria-label="Réponse attendue"]', 'Paris');
    await app.ev(click('eval-freeze'));
    await until(() => app.ev("!!document.querySelector('[data-testid=eval-run]')"), 'frozen');
    await app.ev(click('eval-run'));
    await until(async () => /1 bonne/.test(await text('[data-testid=eval-result]')), 'result');
    await app.shot2('c6-avance-agent-existant');
    expect(await app.ev(AUDIT)).toEqual([]);

    await app.fill('[data-testid=agent-system]', 'Autre consigne.');
    await app.ev(click('agent-create'));
    await until(() => app.ev("!document.querySelector('[data-testid=agent-builder]')"), 'saved');
    const [a] = (await app.api('/api/bootstrap')).agents;
    expect(a.system).toBe('Autre consigne.');
    await app.ev(click('agent-build'));
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-card]')"), 'builder');
    await app.ev(tab('Avancé'));
    await until(async () => /v2/.test(await text('[data-testid=adv-versions]')), 'versions');
    await app.mustClick('Restaurer', "document.querySelector('[data-testid=adv-versions]')");
    await until(() => app.ev("document.querySelector('[data-testid=agent-system]').value === 'Cite toujours la source du prix.'"), 'restored');
  });
});
