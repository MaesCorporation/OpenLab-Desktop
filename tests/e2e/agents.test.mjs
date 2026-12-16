// The agents in the packaged app: made, talked to, watched and stopped with the mouse and the keyboard.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fakeTelegram, TOKEN } from '../proactive/fake-telegram.mjs';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { binary, Driver, until } from './driver.mjs';

const NAV = "document.querySelector('aside nav')";
const WIZARD = "document.querySelector('[data-testid=agent-wizard]')";

describe.skipIf(!binary)('agents', () => {
  const app = new Driver();
  let model;
  let site;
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
      return /offres/.test(text) ? 'Trois offres à Nantes, dont une chez Dupont.' : 'Bien reçu.';
    });
    site = await fakeTelegram(); // any local address will do to send something to
    await app.start();
    await app.welcome();
    await app.size(1280);
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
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
  });

  it('is created from the sidebar in a few steps, and its conversation opens', async () => {
    await app.mustClick('Agents', NAV);
    await app.shot2('11-agents-vide');
    const before = Date.now();
    await app.ev("document.querySelector('[data-testid=new-agent]').click(); true");
    await until(() => app.ev(`!!${WIZARD}`), 'wizard');
    await app.ev("document.querySelector('[data-template=jobs]').click(); true");
    await app.shot2('11-creation-1');
    for (const [i, name] of ['Cerveau', 'Contexte', 'Proactivité', 'Contrôle'].entries()) {
      await app.mustClick('Continuer', WIZARD);
      await until(() => app.ev(`${WIZARD}.querySelector('[aria-current=step]').innerText.includes('${name}')`), name);
      await app.shot2(`11-creation-${i + 2}`);
    }
    await app.ev("document.querySelector('[data-testid=agent-create]').click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=agent-header] h1')?.innerText === 'Veille emploi'"), 'conversation');
    expect(Date.now() - before).toBeLessThan(120_000);
    expect(await app.ev("document.querySelector('textarea').placeholder")).toBe('Écrire à Veille emploi');
    const { tasks, agents } = await app.api('/api/bootstrap');
    expect(agents).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ agent_id: agents[0].id, cron_expr: '30 8 * * 1-5' });
    expect(agents[0].proactivity.enabled).toBe(false);
  });

  it('answers in its conversation, listed in the recent ones with its face', async () => {
    await write('Bonjour');
    await until(() => app.seen('Bien reçu.'), 'answer');
    const line = await app.ev("(() => { const li = document.querySelector('[data-testid=recents] li'); return { text: li.innerText.trim(), dot: !!li.querySelector('[role=img][aria-label=actif]') }; })()");
    expect(line.text).toContain('Veille emploi');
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
    await app.mustClick('Veille emploi', "document.querySelector('[data-testid=recents]')");
    await until(() => app.seen('Trois offres à Nantes'), 'message');
    expect(await app.ev("document.querySelector('[data-testid=why]').innerText")).toMatch(/Pourquoi je te parle : .*Offres du matin/);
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
    expect(card).toContain('l’agent « Veille emploi »');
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
    expect(channels.map((c) => [c.id, c.enabled, c.configured])).toEqual(['telegram', 'discord', 'slack', 'whatsapp'].map((id) => [id, false, false]));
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
    await app.send('Input.insertText', { text: 'veille' });
    await until(() => app.ev("[...document.querySelectorAll('[role=option]')].some((o) => o.innerText.includes('Veille emploi'))"), 'agent');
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
    await app.mustClick('Veille emploi', "document.querySelector('[data-testid=recents]')");
    await until(() => app.seen('Bien reçu.'), 'history');
    expect((await app.api('/api/proactive/agents')).agents[0].mission).toBe('Nouvelle mission.');
  });
});
