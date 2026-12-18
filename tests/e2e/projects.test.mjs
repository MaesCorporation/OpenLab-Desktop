// A subject kept in a project, from its creation to its copy, with the mouse, in the packaged app.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

const PAGE = '```html title="Fiche tarifs"\n<main><h1>Tarifs</h1><p>Forfait Atelier : 42 euros.</p></main>\n```';

describe.skipIf(!binary)('projects', () => {
  const app = new Driver();
  let model;
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) => until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`), sel, 15_000);
  const has = (sel, ms) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel, ms || 15_000);
  const tab = (name) => app.mustClick(name, "document.querySelector('[data-testid=project-detail] [role=tablist]')");
  const write = async (text) => {
    await app.fill('textarea', text);
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
  };
  /** Gives a file to a hidden field, as a drop would. */
  const give = (sel, name, content) =>
    app.ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(content)}], ${JSON.stringify(name)}, { type: 'text/plain' })); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000); // they fade from one theme to the other
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };
  const boot = () => app.api('/api/bootstrap');

  beforeAll(async () => {
    model = await fakeModel((b) => {
      const text = JSON.stringify(b.messages.at(-1).content);
      if (/fiche/i.test(text)) return PAGE;
      if (/combien|prix/i.test(text)) return 'D’après tarifs.txt, le forfait Atelier coûte 42 euros par mois.';
      return 'Bonjour.';
    });
    await app.start();
    await app.welcome();
    await app.size(1280);
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    const { settings } = await boot();
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.api('/api/proactive/agents', { name: 'Documentaliste', mission: 'Tenir les sources à jour.' });
    await app.send('Page.reload');
    await app.ready();
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('is created in one click from the sidebar, with its goal', async () => {
    await press('[data-testid=sidebar-new-project]');
    await has('[data-testid=project-form]');
    await app.fill('[data-testid=project-name]', 'Première étude, essai');
    await app.fill('[data-testid=project-goal]', 'Savoir si le modèle local suffit.');
    await audit();
    await press('[data-testid=project-save]');
    await has('[data-testid=project-detail]');
    expect(await one('h1')).toBe('Première étude, essai');
    expect(await one('[data-testid=sidebar-projects]')).toContain('Première étude, essai');
  });

  it('gathers an agent, that stays in the recent chats', async () => {
    await tab('Agents');
    await press('[data-testid=attach-agent]');
    await press('[data-testid=attach-candidate]');
    await until(async () => (await one('[data-testid=project-agents]')).includes('Documentaliste'), 'agent');
    expect(await one('[data-testid=recents]')).toContain('Documentaliste');
    await audit();
  });

  it('answers from a document, and shows the extract it was given', async () => {
    await tab('Documents');
    await give('[data-testid=document-file]', 'tarifs.txt', 'Le forfait Atelier coûte 42 euros par mois.');
    await until(async () => (await one('[data-testid=project-documents]')).includes('tarifs.txt'), 'document');
    await audit();
    await app.shot2('projet-documents');
    await press('[data-testid=project-chat]');
    await app.ready();
    await write('Combien coûte le forfait Atelier ?');
    await press('[data-testid=document-sources] summary');
    expect(await one('[data-testid=document-source]')).toContain('cité dans la réponse');
    expect(await one('[data-testid=document-source]')).toContain('42 euros par mois');
    await audit();
    await app.shot2('projet-reponse-sourcee');
  });

  it('an artifact is changed by hand, and outlives its chat', async () => {
    await press('[data-testid=sidebar-project]');
    await press('[data-testid=project-chat]');
    await app.ready();
    await write('Fais une fiche');
    await has('[data-testid=artifact-panel]');
    await press('[data-testid=artifact-edit]');
    await app.fill('[data-testid=artifact-editor]', '<main><h1>Tarifs 2027</h1></main>');
    await press('[data-testid=artifact-save]');
    await until(async () => (await boot()).artifacts[0].current_version === 2, 'version 2');
    // Another conversation opened: the artifact of this one does not stay beside it.
    await until(() => app.ev("(() => { const b = [...document.querySelectorAll('[data-testid=recents] button')].find((x) => x.innerText.trim() && !x.innerText.includes('Fais une fiche')); if (!b) return false; b.click(); return true; })()"), 'another chat');
    await until(() => app.ev("!document.querySelector('[data-testid=artifact-panel]')"), 'panel closed');
    const { conversations } = await boot();
    const chat = conversations.find((c) => c.title === 'Fais une fiche');
    await app.api(`/api/conversations/${chat.id}`, undefined, 'DELETE');
    await press('[data-testid=sidebar-project]');
    await tab('Artéfacts');
    await until(async () => (await one('[data-testid=project-artifacts]')).includes('discussion supprimée'), 'kept');
    expect(await one('[data-testid=project-artifacts]')).toContain('v2');
    await audit();
    await app.shot2('projet-artefact-garde');
  });

  it('a measured study gives its verdict, computed by the code', async () => {
    await tab('Études');
    await press('[data-testid=new-study]');
    await app.fill('[data-testid=study-title]', 'Le modèle connaît-il nos tarifs ?');
    await app.fill('[data-testid=study-question]', 'Retrouve-t-il un prix dans nos documents ?');
    await app.fill('[data-testid=study-case] textarea', 'Prix du forfait Atelier ?');
    await app.fill('[data-testid=study-case] input', '42');
    await audit();
    await app.shot2('etude-protocole');
    await press('[data-testid=study-save]');
    await press('[data-testid=study-start]');
    await has('[data-testid=study][data-status=done]');
    expect(await app.ev("document.querySelector('[data-testid=study-measure]').dataset.verdict")).toBe('passed');
    expect(await one('[data-testid=study-measure]')).toContain('Résultat fragile');
    await app.ev("document.querySelectorAll('[data-testid=study] details').forEach((d) => (d.open = true)); true");
    expect(await one('[data-testid=study-answer]')).toContain('Juste');
    await audit();
    await app.shot2('etude-verdict');
  });

  it('everything is still there after a restart', async () => {
    const before = await boot();
    expect(await app.quit()).toBe('clean');
    await app.start();
    await app.ready();
    const after = await boot();
    expect(after.projects[0]).toMatchObject({ id: before.projects[0].id, goal: 'Savoir si le modèle local suffit.' });
    await press('[data-testid=sidebar-project]');
    await has('[data-testid=project-chats] li');
    await tab('Études');
    expect(await until(() => one('[data-testid=project-studies]'), 'studies')).toContain('Critères atteints');
    await tab('Activité');
    const journal = await until(() => one('[data-testid=project-journal]'), 'journal');
    for (const x of ['Projet créé', 'Agent rattaché', 'Document ajouté', 'Artéfact modifié', 'Discussion supprimée', 'Étude terminée']) expect(journal).toContain(x);
    await audit();
    await app.shot2('projet-activite');
    expect(await one('[data-testid=recents]')).toContain('Documentaliste');
  }, 60_000);

  it('travels in a file, read before anything is written', async () => {
    const [p] = (await boot()).projects;
    await tab('Réglages');
    await audit();
    const { data } = await app.api(`/api/projects/${p.id}/export`);
    await app.mustClick('Tous les projets');
    await give('[data-testid=project-file]', 'projet.openlab.json', JSON.stringify(data));
    await has('[data-testid=project-preview]');
    expect(await one('[data-testid=project-preview]')).toContain('Rien n’est encore écrit');
    expect((await boot()).projects).toHaveLength(1);
    await audit();
    await app.shot2('projet-import');
    await press('[data-testid=confirm-import]');
    await has('[data-testid=project-detail]');
    expect((await boot()).projects).toHaveLength(2);
    expect(app.errors).toEqual([]);
  });

  it('speaks English, and fits a narrow window', async () => {
    const { appearance } = (await boot()).settings;
    await app.api('/api/settings/appearance', { value: { ...appearance, language: 'en' } });
    await app.send('Page.reload');
    await app.ready();
    await press('[data-testid=sidebar-project]');
    for (const name of ['Chats', 'Agents', 'Artifacts', 'Documents', 'Studies', 'Activity', 'Settings']) {
      await app.size(1280);
      await tab(name);
      expect(await one('[data-testid=project-detail]')).not.toMatch(/Réglages|Nouvelle|Étude(?! terminée)/);
      await app.size(760, 900);
      await until(async () => (await app.overflow()) === 0, `no overflow in ${name}`, 5000);
    }
  });
});
