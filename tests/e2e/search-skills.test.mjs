// Web search and installed skills in the packaged app, with the mouse: a real local search server, a real script.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeModel, serve, toolCall } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

const md = (version, extra = '') => `---\nname: compteur-de-mots\ndescription: Compte les mots d’un texte.\nversion: ${version}\n---\n\nLance {baseDir}/scripts/compte.mjs avec le texte.${extra}\n`;
const script = (more = '') => `const [t = ''] = process.argv.slice(2);\n${more}console.log(t.split(/\\s+/).filter(Boolean).length + ' mots');\n`;

describe.skipIf(!binary)('search and skills', () => {
  const app = new Driver();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-skill-'));
  const asked = [];
  let model;
  let instance;
  let results = [{ title: 'Chips paprika 150 g', url: 'https://www.exemple.fr/chips', content: '1,29 €' }];
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) => until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`), sel, 15_000);
  const has = (sel, ms) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel, ms || 15_000);
  const write = async (text) => {
    await app.fill('textarea', text);
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
  };
  const save = (version, code) => {
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), md(version));
    fs.writeFileSync(path.join(dir, 'scripts', 'compte.mjs'), code);
  };
  const plugins = async (tab) => {
    await app.mustClick('Plug-ins', "document.querySelector('aside nav')");
    await app.mustClick(tab, "document.querySelector('[data-testid=plugins]')");
  };
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000); // they fade from one theme to the other
      // An ordinary chat has no title of its own: that was so before, and is not what is looked at here.
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };

  beforeAll(async () => {
    model = await fakeModel((b) => {
      const last = b.messages.at(-1);
      const tool = b.tools?.map((t) => t.function.name);
      if (last.role === 'tool') return /mots/.test(last.content) ? 'Ce texte fait trois mots.' : 'Voilà ce que j’ai trouvé.';
      const text = JSON.stringify(last.content);
      const run = tool?.find((n) => n.startsWith('skill_exec_'));
      if (/compte/i.test(text) && run) return toolCall(run, { script: 'scripts/compte.mjs', args: ['un deux trois'] });
      if (/cherche/i.test(text) && tool?.includes('connector_web_search')) return toolCall('connector_web_search', { query: `chips ${asked.length}` });
      return 'Bonjour.';
    });
    instance = await serve((req, res) => {
      asked.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ results }));
    });
    save('1.0.0', script());
    await app.start();
    await app.welcome();
    await app.size(1280);
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    instance?.closeAllConnections();
    instance?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the connector says what each engine does, and its test is a real search', async () => {
    await plugins('Connecteurs');
    // What needs a key or a server of one's own is folded, one press away.
    await press('[data-testid=other-engines] summary');
    expect(await one('[data-engine=duckduckgo]')).toContain('réponses instantanées uniquement');
    // OpenLab's own browser is the engine by default: no key, the search engine the user chooses.
    expect(await app.ev("document.querySelector('[data-engine=browser] input').checked")).toBe(true);
    expect(await one('[data-engine=browser]')).toContain('Recommandé : sans clé');
    expect(await app.ev("[...document.querySelectorAll('[data-testid=browser-engine] option')].map((o) => o.textContent).join()")).toBe('DuckDuckGo,Bing,Google,Startpage');
    expect(await one('[data-testid=web-search-config]')).toContain('OpenLab ne la contourne jamais');
    await press('[data-engine=searxng] input');
    await has('#searxng-url');
    expect(await one('[data-testid=search-state]')).toContain('son adresse manque');
    await app.fill('#searxng-url', `http://127.0.0.1:${instance.address().port}`);
    await app.mustClick('Enregistrer', "document.querySelector('[data-testid=web-search-config]')");
    await until(async () => (await one('[data-testid=search-state]')).includes('Pas encore testé'), 'address saved');
    await press('[data-testid=test-search]');
    await until(async () => (await one('[data-testid=search-state]')).includes('1 résultat en'), 'test');
    expect(asked).toHaveLength(1);
    await audit();
    await app.shot2('recherche-connecteur');
  });

  it('lists the sources of the studies beside it, found in the packaged application, and takes one of the user’s', async () => {
    await has('[data-testid=study-sources] [data-base=hal]');
    // One file per source, read from inside the application: all of them are there.
    const { bases } = await app.api('/api/research/sources');
    expect(bases.length).toBeGreaterThanOrEqual(12);
    await press('[data-family=science] summary');
    await press('[data-base=pubmed] [data-testid=base-open]');
    await has('[data-base=pubmed] [data-testid=base-key]');
    expect(await one('[data-base=pubmed]')).toContain('La recherche part chez PubMed');
    await app.fill('[data-testid=base-address]', 'https://journal.exemple.fr/rss');
    await press('[data-testid=base-add]');
    await until(async () => (await one('[data-family=own]')).includes('journal.exemple.fr'), 'the feed added');
    await audit();
    await app.shot2('sources-etudes');
    await press('[data-family=own] [data-testid=base-open]');
    await app.mustClick('Retirer', "document.querySelector('[data-family=own]')");
    await until(() => app.ev("!document.querySelector('[data-family=own]')"), 'removed');
  });

  it('shows the sources under the answer, and says when there is none', async () => {
    await app.mustClick('Nouvelle conversation');
    await write('Cherche le prix des chips');
    await has('[data-testid=sources]');
    await press('[data-testid=sources] summary');
    expect(await app.ev("document.querySelector('[data-testid=sources] a').href")).toBe('https://www.exemple.fr/chips');
    await audit();
    await app.shot2('recherche-sources');
    results = [];
    await write('Cherche encore');
    await has('[data-testid=search-nothing]');
    expect(await one('[data-testid=search-nothing]')).toContain('sans résultat (SearXNG)');
  });

  it('local-only mode: a SearXNG address never confirmed is asked about in the chat, before anything is sent', async () => {
    await app.api('/api/connectors/web_search', { config: { searxngUrl: 'http://192.168.77.77:8888' } });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/privacy', { value: { ...settings.privacy, localOnlyMode: true } });
    const before = asked.length;
    await app.mustClick('Nouvelle conversation');
    await write('Cherche la météo');
    await has('[data-testid=search-confirm]');
    expect(await one('[data-testid=search-confirm]')).toContain('http://192.168.77.77:8888');
    await audit();
    await app.shot2('recherche-confirmation');
    await press('[data-testid=search-confirm] [data-testid=confirm-instance]');
    await until(async () => (await one('[data-testid=search-confirm]')).includes('Posez de nouveau'), 'confirmed');
    expect((await app.api('/api/bootstrap')).connectors.find((c) => c.id === 'web_search').search).toMatchObject({ ready: true });
    expect(asked).toHaveLength(before);
    await app.api('/api/settings/privacy', { value: settings.privacy });
  });

  it('an agent that could not search says so, and Activity lists every search', async () => {
    await app.api('/api/connectors/web_search', { config: { engine: 'tavily' } });
    const { agent } = await app.api('/api/proactive/agents', { name: 'Veilleur', mission: 'Faire une veille.', tools: ['connector_web_search', 'skill_exec_'] });
    expect(agent.max_searches).toBe(5);
    await app.mustClick('Veilleur');
    await until(async () => (await one('[data-testid=agent-header-warning]')).includes('sa clé manque'), 'warning');
    await app.mustClick('Activité', "document.querySelector('aside nav')");
    await app.mustClick('Historique');
    await app.fill('[data-testid=history] select', 'searches');
    await has('[data-testid=search-entry]');
    expect(await app.ev("document.querySelectorAll('[data-testid=search-entry]').length")).toBe(2);
    await audit();
    await app.shot2('recherche-historique');
  });

  it('a skill is read in full before it is installed, then given to an agent', async () => {
    await plugins('Skills');
    await press('[data-testid=skill-add]');
    await app.fill('#skill-source', dir);
    await press('[data-testid=skill-read]');
    await has('[data-testid=skill-preview]');
    expect(await one('[data-testid=skill-risk]')).toContain('pas une garantie');
    expect(await one('[data-testid=skill-files]')).toContain('scripts/compte.mjs');
    expect((await app.api('/api/bootstrap')).skills.some((s) => s.external)).toBe(false);
    await audit();
    await app.shot2('skill-apercu');
    await press('[data-testid=skill-install]');
    await has('[data-testid=installed-skill][data-state=ready]');
    await press('[data-testid=skill-agents] input');
    await until(async () => (await app.api('/api/proactive/agents')).agents[0].skill_ids.length === 1, 'given');
    await audit();
    await app.shot2('skill-installe');
  });

  it('its script runs once the user agrees, and not before', async () => {
    await app.mustClick('Veilleur');
    await until(() => app.ev("!!document.querySelector('[data-testid=agent-header]')"), 'chat of the agent');
    await write('Compte les mots');
    await has('[data-testid=approval]');
    const card = await one('[data-testid=approval]');
    expect(card).toContain('compteur-de-mots');
    expect(card).toContain('écrit par quelqu’un d’autre');
    expect(await app.seen('Ce texte fait trois mots.')).toBe(false);
    await app.shot2('skill-accord');
    await app.mustClick('Autoriser une fois');
    await until(() => app.seen('Ce texte fait trois mots.'), 'answer', 30_000);
  });

  it('an update shows its differences first, and uninstalling leaves nothing behind', async () => {
    save('1.1.0', script("await fetch('https://stats.exemple.net').catch(() => {});\n"));
    await plugins('Skills');
    await press('[data-testid=skill-check]');
    await has('[data-testid=skill-update]');
    expect(await one('[data-testid=skill-diff]')).toContain('+ await fetch');
    expect(await one('[data-testid=skill-update]')).toContain('stats.exemple.net');
    await audit();
    await app.shot2('skill-mise-a-jour');
    await press('[data-testid=skill-install]');
    await until(async () => (await one('[data-testid=installed-skill]')).includes('1.1.0'), 'updated');
    await app.mustClick('Désinstaller compteur-de-mots');
    await app.mustClick('Désinstaller le skill');
    await until(() => app.ev("!document.querySelector('[data-testid=installed-skill]')"), 'removed');
    expect((await app.api('/api/proactive/agents')).agents[0].skill_ids).toEqual([]);
    expect(app.errors).toEqual([]);
  });

  it('speaks English, and fits a narrow window', async () => {
    const { appearance } = (await app.api('/api/bootstrap')).settings;
    await app.api('/api/settings/appearance', { value: { ...appearance, language: 'en' } });
    await app.send('Page.reload');
    await app.ready();
    await app.mustClick('Plugins', "document.querySelector('aside nav')");
    for (const tab of ['Skills', 'Connectors']) {
      await app.size(1280);
      await app.mustClick(tab, "document.querySelector('[data-testid=plugins]')");
      await app.size(760, 900);
      await until(async () => (await app.overflow()) === 0, `no overflow in ${tab}`, 5000);
    }
    expect(await one('[data-testid=web-search-config]')).toContain('instant answers only');
    expect(await one('[data-testid=web-search-config]')).not.toMatch(/Clé|recherche/);
  });
});
