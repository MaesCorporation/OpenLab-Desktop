// The agents in the packaged app: made, talked to, watched and stopped with the mouse and the keyboard.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fakeTelegram, TOKEN } from '../proactive/fake-telegram.mjs';
import { fakeLlamaCpp, fakeOllama } from '../proactive/fake-engines.mjs';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const NAV = "document.querySelector('aside nav')";
const BUILDER = "document.querySelector('[data-testid=agent-builder]')";
const tab = (name) => `[...${BUILDER}.querySelectorAll('[role=tab]')].find((b) => b.innerText === '${name}').click(); true`;

describe.skipIf(!binary)('agents', () => {
  const app = new Driver();
  let model;
  let site;
  let ollamaServer;
  let llamaServer;
  const write = async (text) => {
    await app.fill('textarea', text);
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
  };

  beforeAll(async () => {
    model = await fakeModel((r) => {
      const last = r.messages.at(-1);
      if (last.role === 'tool') return 'C’est envoyé.';
      const text = JSON.stringify(last.content);
      if (/envoie/.test(text)) return toolCall('connector_http_fetch', { url: `${site.base}/x`, method: 'POST' });
      return /priorités/.test(text) ? 'Trois priorités aujourd’hui, dont le dossier Dupont.' : 'Bien reçu.';
    });
    site = await fakeTelegram(); // any local address will do to send something to
    await app.start();
    await app.welcome();
    await app.size(1280);
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    ollamaServer = await fakeOllama(['qwen-test:4b']);
    llamaServer = await fakeLlamaCpp('test.gguf');
    const local = (id, name, type, base_url, enabled) => app.api('/api/providers', { id, name, type, base_url, enabled, config: { kind: 'local' } });
    await local('ollama', 'Ollama (Local)', 'ollama', ollamaServer.url, true);
    await local('llamacpp', 'llama.cpp Server (Local)', 'openai-compat', llamaServer.url, false);
    for (const id of ['lmstudio', 'vllm']) await local(id, id === 'vllm' ? 'vLLM (Local)' : 'LM Studio (Local)', 'openai-compat', 'http://127.0.0.1:1/v1', true);
    await local('custom', 'Custom', 'openai-compat', 'http://127.0.0.1:1/v1', false);
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.api('/api/connectors/http_rest', { config: { allowPrivateNetwork: true } });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    await site?.close();
    await llamaServer?.close();
  });

  it('is created from the sidebar, in the page: a sentence, or a starting point that fills everything', async () => {
    await app.mustClick('Agents', NAV);
    await app.shot2('11-agents-vide');
    await app.ev("document.querySelector('[data-testid=new-agent]').click(); true");
    await until(() => app.ev(`!!${BUILDER}`), 'builder');
    // One sentence first; the levels come with the agent, or at once for who wants to set everything.
    const tabs = () => app.ev(`[...${BUILDER}.querySelectorAll('[role=tab]')].map((b) => b.innerText)`);
    expect(await tabs()).toEqual([]);
    await app.ev("document.querySelector('[data-testid=builder-by-hand]').click(); true");
    expect(await tabs()).toEqual(['Simple', 'Medium', 'Avancé']);
    await app.ev(tab('Avancé'));
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-advanced]')"), 'advanced, without a sentence');
    await app.ev(tab('Simple'));
    // Two starters only, for everyone: OpenNova, then the project agent.
    expect(await app.ev(`[...${BUILDER}.querySelectorAll('[data-template]')].map((b) => b.dataset.template).join()`)).toBe('main,project');
    await app.ev(`${BUILDER}.querySelector('[data-template=main]').click(); true`);
    await until(() => app.ev("!!document.querySelector('[data-testid=builder-card]')"), 'card');
    const card = await app.ev("document.querySelector('[data-testid=builder-card]').innerText");
    for (const t of ['OpenNova', 'Prêt à être activé', 'Tous les jours à 8h', 'Pourra', 'Ne pourra pas', 'Payer', 'Tester', 'Activer']) expect(card).toContain(t);
    await app.shot2('11-creation');
  });

  it('the settings are all there, in euros, with the skills that fit', async () => {
    await app.ev(tab('Medium'));
    // The trigger holds what it watches; the agent, all the rest.
    await app.ev("document.querySelector('[data-testid=block-trigger] > button').click(); true");
    // Its blocks open one at a time: each is read in turn.
    const whole = async () => {
      let all = '';
      for (const id of await app.ev("[...document.querySelectorAll('[data-testid=medium-side] [data-block]')].map((b) => b.dataset.block)")) {
        await app.ev(`(() => { const b = document.querySelector('[data-testid=medium-side] [data-block="${id}"]'); if (b.dataset.open !== 'true') b.querySelector('h3 button').click(); return true; })()`);
        all += await app.ev("document.querySelector('[data-testid=medium-side]').innerText");
      }
      return all;
    };
    const watched = await whole();
    await app.ev("document.querySelector('[data-testid=add-source]').click(); true");
    expect(await app.ev("[...document.querySelectorAll('[data-testid=agent-sources] select option')].map((o) => o.value)")).toEqual(['rss', 'http', 'file', 'github']);
    await app.ev("document.querySelector('[data-testid=node-agent] > button').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-testid=medium-agent]')"), 'the settings of the agent');
    const details = watched + (await whole());
    for (const t of ['Sources à surveiller', 'Vérifier toutes les', 'Heures actives', 'Heures de silence', 'Budget par jour', '€']) expect(details).toContain(t);
    expect(details).not.toContain('USD');
    expect(details).not.toContain('Architecte Full-Stack'); // folded in "Avancé"
    expect(await app.ev("document.querySelector('[data-testid=agent-initiative] input:checked').value")).toBe('balanced');
    await until(() => app.ev("document.querySelector('[data-testid=part-tools]').textContent.includes('Lire vos dossiers')"), 'tools in plain words');
    await app.fill('[data-testid=agent-budget]', '2,50');
    await app.shot2('11-creation-details');
    expect(await app.ev(AUDIT)).toEqual([]);
  });

  it('the model picker: local servers first, the stopped ones said, a search, and local only', async () => {
    await app.ev("(() => { const b = document.querySelector('[data-testid=part-model]'); if (b.dataset.open !== 'true') b.querySelector('h3 button').click(); return true; })()");
    await app.ev("document.querySelector('[data-testid=agent-model] button').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-testid=model-list] [data-provider=fake]')"), 'list, filled');
    const list = () => app.ev("document.querySelector('[data-testid=model-list]').innerText");
    const order = await app.ev("[...document.querySelectorAll('[data-testid=model-list] [data-provider]')].map((g) => g.dataset.provider)");
    // Those that have a model, then the ones that offer nothing now, with the reason; then what is online.
    expect(order.slice(0, 7)).toEqual(['ollama', 'fake', 'openlab', 'llamacpp', 'lmstudio', 'vllm', 'custom']);
    const ollama = await app.ev("document.querySelector('[data-provider=ollama]').innerText");
    expect(ollama).toMatch(/qwen-test:4b[^]*Ollama[^]*gratuit/i);
    expect(await app.ev("document.querySelector('[data-provider=ollama] [data-model]').dataset.cost")).toBe('local');
    expect(await app.ev("document.querySelector('[data-provider=lmstudio]').innerText")).toContain('non détecté');
    expect(await app.ev("document.querySelector('[data-provider=llamacpp]').innerText")).toContain('détecté, pas activé');
    await app.shot2('11-selecteur');
    expect(await app.ev(AUDIT)).toEqual([]);

    // Turned on from here, its model shows up.
    await app.ev("[...document.querySelectorAll('[data-provider=llamacpp] button')].find((b) => b.innerText === 'Activer').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-model=\"llamacpp:test.gguf\"]')"), 'llama.cpp');
    // One that stops keeps its line and its name.
    await ollamaServer.close();
    await app.ev("document.querySelector('[data-testid=refresh-models]').click(); true");
    await until(async () => /non détecté/.test(await app.ev("document.querySelector('[data-provider=ollama]').innerText")), 'stopped');
    expect(await app.ev("document.querySelector('[data-provider=ollama]').innerText")).toMatch(/qwen-test:4b\s+indisponible/);

    await app.fill('[data-testid=model-search]', 'test.gguf');
    expect(await app.ev("[...document.querySelectorAll('[data-testid=model-list] [data-model]')].map((m) => m.dataset.model)")).toEqual(['llamacpp:test.gguf']);
    await app.ev("document.querySelector('[data-model=\"llamacpp:test.gguf\"]').click(); true");
    const value = () => app.ev("document.querySelector('[data-testid=agent-model-value]').innerText");
    expect(await value()).toMatch(/^test\.gguf\s+llama\.cpp · local · gratuit$/);

    // Local only: nothing online is left in either list.
    await app.ev("document.querySelector('[data-testid=agent-local-only]').click(); true");
    await app.ev("document.querySelector('[data-testid=agent-fallback] button').click(); true");
    expect(await list()).not.toContain('En ligne');
    expect(await app.ev("document.querySelectorAll('[data-testid=model-panel] [data-filter=cloud]').length")).toBe(0);
    await app.key('Escape');
    await until(() => app.ev("!document.querySelector('[data-testid=model-panel]')"), 'the panel, closed');
    expect(await app.ev(`!!${BUILDER}`)).toBe(true); // Escape closed the list, not the builder
    // The default one is said by its real name.
    await app.ev("document.querySelector('[data-testid=agent-local-only]').click(); true");
    await app.ev("document.querySelector('[data-testid=agent-model] button').click(); true");
    await app.ev("document.querySelector('[data-testid=model-default]').click(); true");
    expect(await value()).toMatch(/^m\s+Par défaut · Modèle de test · local · gratuit$/);
  });

  it('refuses a default model that is not installed, instead of making an agent that cannot speak', async () => {
    const { settings } = await app.api('/api/bootstrap');
    const byDefault = async (id) => {
      await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: id } });
      await app.ev("window.dispatchEvent(new Event('openlab:refresh-models')); true");
    };
    const create = () => app.ev("document.querySelector('[data-testid=builder-activate]').click(); true");
    await byDefault('llamacpp:absent.gguf');
    await until(() => app.ev("document.querySelector('[data-testid=agent-model-value]').innerText.includes('Introuvable')"), 'missing');
    await create();
    await until(() => app.ev(`document.querySelector('[data-testid=builder-note]')?.innerText.includes('n’est pas installé')`), 'refusal');
    expect((await app.api('/api/bootstrap')).agents).toEqual([]);
    await byDefault('fake:m');
    await until(() => app.ev("document.querySelector('[data-testid=agent-model-value]').innerText.includes('Modèle de test')"), 'back');
  });

  it('is created at once, and its conversation opens', async () => {
    await app.ev(tab('Simple'));
    await app.ev("document.querySelector('[data-testid=builder-activate]').click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=agent-header] h1')?.innerText === 'OpenNova'"), 'conversation');
    expect(await app.ev("document.querySelector('textarea').placeholder")).toBe('Écrire à OpenNova');
    const { tasks, agents } = await app.api('/api/bootstrap');
    expect(agents).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ agent_id: agents[0].id, cron_expr: '0 8 * * *' });
    expect(agents[0]).toMatchObject({ template: 'main', avatar: 'opennova', proactivity: { enabled: true, level: 'balanced' } });
    expect(agents[0].tools).toEqual(expect.arrayContaining(['connector_web_search', 'connector_http_fetch']));
    expect(agents[0].daily_cap_usd * 0.92).toBeCloseTo(2.5);
  });

  it('answers in its conversation, listed in the recent ones with its face', async () => {
    await write('Bonjour');
    await until(() => app.seen('Bien reçu.'), 'answer');
    const line = await app.ev("(() => { const li = document.querySelector('[data-testid=recents] li'); return { text: li.innerText.trim(), dot: !!li.querySelector('[role=img][aria-label=actif]') }; })()");
    expect(line.text).toContain('OpenNova');
    expect(line.dot).toBe(true);
    await app.ev("document.querySelector('[data-testid=agent-panel-toggle]').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-panel] [data-testid=agent-detail]')"), 'panel');
    await app.shot2('11-discussion');
  });

  it('its work arrives as a message with its reason, counted until it is read', async () => {
    await app.mustClick('Nouvelle conversation');
    const { tasks } = await app.api('/api/bootstrap');
    await app.api(`/api/tasks/${tasks[0].id}/run`, {});
    await until(() => app.ev("document.querySelector('[data-testid=conversation-unread]')?.innerText === '1'"), 'unread');
    await app.shot2('11-non-lu');
    await app.mustClick('OpenNova', "document.querySelector('[data-testid=recents]')");
    await until(() => app.seen('Trois priorités aujourd’hui'), 'message');
    expect(await app.ev("document.querySelector('[data-testid=why]').innerText")).toMatch(/Pourquoi je te parle : .*Point du matin/);
    await until(() => app.ev("!document.querySelector('[data-testid=conversation-unread]')"), 'read');
    await app.mustClick('Pas utile', "document.querySelector('[data-testid=why]')");
    await until(() => app.seen('ce sujet ne reviendra pas'), 'feedback');
  });

  it('every tab of its page opens, and every change is kept', async () => {
    await app.mustClick('Agents', NAV);
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-line]')"), 'list');
    await app.ev("document.querySelector('[data-testid=agent-line]').click(); true");
    const detail = "document.querySelector('[data-testid=agents] [data-testid=agent-detail]')";
    await until(() => app.ev(`!!${detail}`), 'detail');
    for (const t of ['Vue d’ensemble', 'Objectifs', 'Mémoire', 'Tâches', 'Surveillance', 'Canaux', 'Autorisations', 'Historique', 'Réglages']) {
      await app.mustClick(t, detail);
      await app.shot2(`11-fiche-${t}`);
      expect(await app.ev('document.documentElement.scrollWidth - innerWidth'), t).toBe(0);
    }
    await app.fill('[data-testid=agent-settings] [data-testid=agent-mission]', 'Nouvelle mission.');
    await app.mustClick('Enregistrer', "document.querySelector('[data-testid=agent-settings]')");
    const agent = await until(async () => (await app.api('/api/proactive/agents')).agents.find((a) => a.mission === 'Nouvelle mission.'), 'saved');
    const ws = await app.api('/api/proactive/workspace');
    expect(fs.readFileSync(path.join(ws.path, 'agents', agent.id, 'AGENT.md'), 'utf-8')).toContain('Nouvelle mission.');
    await app.mustClick('Pause', detail);
    await until(() => app.ev("!!document.querySelector('[data-testid=recents] [aria-label=\"en pause\"]')"), 'paused');
    await app.mustClick('Reprendre', detail);
  });

  it('memory: the profile is edited here or outside, without losing either version', async () => {
    await app.mustClick('Mémoire', NAV);
    await until(() => app.ev("!!document.querySelector('[data-testid=file-editor] textarea')"), 'editor');
    const ws = await app.api('/api/proactive/workspace');
    const file = path.join(ws.path, 'USER.md');
    await app.fill('[data-testid=file-editor] textarea', '# Profil\n\nJe suis apiculteur.\n');
    fs.writeFileSync(file, '# Profil\n\nÉcrit dehors.\n');
    await app.mustClick('Enregistrer', "document.querySelector('[data-testid=file-editor]')");
    await until(() => app.ev("document.querySelector('[data-testid=file-conflict]')?.innerText.includes('Écrit dehors.')"), 'conflict');
    expect(fs.readFileSync(file, 'utf-8')).toContain('Écrit dehors.');
    await app.shot2('10-conflit');
    await app.mustClick('Garder la mienne');
    await until(() => fs.readFileSync(file, 'utf-8').includes('apiculteur'), 'saved');
    for (const t of ['Objectifs', 'Suivis', 'Souvenirs', 'Notes', 'Fichiers']) {
      await app.mustClick(t, "document.querySelector('[data-testid=goals]')");
      await app.shot2(`12-memoire-${t}`);
    }
  });

  it('activity: a request is answered there, and the badge is exact', async () => {
    const badge = () => app.ev("document.querySelector('[data-testid=activity-count]')?.innerText || ''");
    expect(await badge()).toBe('');
    const { agents } = await app.api('/api/bootstrap');
    await app.api('/api/tasks', { name: 'Envoi', prompt: 'envoie le rapport', cron_expr: '0 9 * * *', agent_id: agents[0].id });
    const { tasks } = await app.api('/api/bootstrap');
    await app.api(`/api/tasks/${tasks.find((t) => t.name === 'Envoi').id}/run`, {});
    await until(async () => (await badge()) === '1', 'badge');
    await app.mustClick('Activité', NAV);
    await until(() => app.ev("!!document.querySelector('[data-testid=approval]')"), 'card');
    const card = await app.ev("document.querySelector('[data-testid=approval]').innerText");
    expect(card).toContain('l’agent « OpenNova »');
    expect(card).toContain('Ces données sont envoyées');
    await app.shot2('12-a-traiter');
    await app.mustClick('Refuser', "document.querySelector('[data-testid=approval]')");
    await until(async () => (await badge()) === '', 'no badge');
    for (const [t, id] of [['En cours', 'activity'], ['Historique', 'history'], ['Autorisations', 'permissions'], ['Santé', 'health']]) {
      await app.mustClick(t, "document.querySelector('[data-testid=activity]')");
      await until(() => app.ev(`!!document.querySelector('[data-testid=${id}]')`), t);
      await app.shot2(`12-${t}`);
    }
  });

  it('channels: every application explains how to set it up, and nothing is on', async () => {
    await app.mustClick('Agents', NAV);
    await app.mustClick('Canaux', "document.querySelector('[data-testid=agents]')");
    await until(() => app.ev("!!document.querySelector('[data-testid=channels]')"), 'channels');
    const { channels } = await app.api('/api/proactive/channels');
    expect(channels.map((c) => [c.id, c.enabled, c.configured])).toEqual(['telegram', 'discord', 'slack', 'whatsapp', 'signal', 'matrix', 'teams', 'googlechat', 'email'].map((id) => [id, false, false]));
    for (const c of channels) {
      await app.mustClick('Configurer', `document.querySelector('[data-testid=channel-${c.id}]')`);
      expect(await app.ev(`document.querySelectorAll('[data-testid=channel-${c.id}] input').length`)).toBeGreaterThan(0);
    }
    await app.shot2('13-canaux');
    expect(TOKEN).toMatch(/^\d+:/);
  });

  it('from the palette: an agent by its name, and a file of the memory', async () => {
    await app.key('k', 2);
    await until(() => app.ev("document.activeElement?.getAttribute('role') === 'combobox'"), 'palette');
    await app.send('Input.insertText', { text: 'OpenNova' });
    await until(() => app.ev("[...document.querySelectorAll('[role=option]')].some((o) => o.innerText.includes('OpenNova'))"), 'agent');
    await app.key('Enter');
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-header]')"), 'conversation');
    await app.key('k', 2);
    await until(() => app.ev("document.activeElement?.getAttribute('role') === 'combobox'"), 'palette');
    await app.send('Input.insertText', { text: 'apiculteur' });
    await until(() => app.ev("[...document.querySelectorAll('[role=option]')].some((o) => o.innerText.startsWith('USER.md'))"), 'file');
    await app.ev("[...document.querySelectorAll('[role=option]')].find((o) => o.innerText.startsWith('USER.md')).click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=file-editor] code')?.innerText === 'USER.md'"), 'editor');
    expect(app.errors).toEqual([]);
  });

  it('is still there after the app was closed and opened again', async () => {
    expect(await app.quit()).toBe('clean');
    await app.start();
    await app.ready();
    await app.mustClick('OpenNova', "document.querySelector('[data-testid=recents]')");
    await until(() => app.seen('Bien reçu.'), 'history');
    expect((await app.api('/api/proactive/agents')).agents[0].mission).toBe('Nouvelle mission.');
  });
});
