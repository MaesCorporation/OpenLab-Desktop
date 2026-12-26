// Several results ticked from one sentence, in the packaged app: they arrive one by one, one fails and is made alone with its
// button, and the application closed in the middle makes nothing twice.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, serve } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { Driver, until } from './driver.mjs';

const app = new Driver();
const text = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
const press = async (sel) => {
  await until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && !b.disabled; })()`), sel);
  await app.ev(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
};
const has = (sel) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel);
const states = () =>
  app.ev("Object.fromEntries([...document.querySelectorAll('[data-testid=outcomes] [data-result]')].map((x) => [x.dataset.result, x.dataset.state]))");
const status = () => app.ev("document.querySelector('[data-testid=study-run]')?.dataset.status");
const ticked = () => app.ev("[...document.querySelectorAll('[data-tick]')].filter((x) => x.checked).map((x) => x.dataset.tick)");
/** The same screen at the width of a computer and in a narrow window: nothing is wider than the page. */
const shots = async (name) => {
  for (const [w, h] of [
    [1440, 1000],
    [720, 1000],
  ]) {
    await app.size(w, h);
    expect(await app.ev(AUDIT), `${name} ${w}`).toEqual([]);
    expect(await app.overflow(), `${name} ${w}`).toBeLessThanOrEqual(2);
    await app.shot(`t-${name}-${w}`);
  }
  await app.size(1440, 1000);
};
const speak = async (language) => {
  const { settings } = await app.api('/api/bootstrap');
  await app.api('/api/settings/appearance', { value: { ...settings.appearance, language } });
  await app.ev(`localStorage.setItem('openlab_lang', '${language}'); true`);
  await app.send('Page.reload');
  await app.ready();
};
let model;
let engine;
let broken = true;
let hold = null;
let plans = 0;

const reply = async (r) => {
  const asked = String(r.messages.at(-1).content);
  const last = asked.split(/# (?:Ce qu’on te demande|What you are asked)/).at(-1);
  const mark = (value) => `{{fait:${new RegExp(`(F\\d+) = ${value}`).exec(asked)?.[1]}}}`;
  if (/recherches web courtes/.test(last)) return 'prêt outils entre voisins';
  if (/Compare chaque phrase/.test(last))
    return last
      .split('\n')
      .filter((l) => /^\d+\. /.test(l))
      .map((l) => `${l.split('.')[0]} : OUI`)
      .join('\n');
  if (/fiche de construction/.test(last))
    return JSON.stringify({
      name: 'Outils prêtés',
      goal: 'Savoir qui a emprunté quel outil.',
      data: {
        one: 'outil',
        many: 'outils',
        fields: [
          { label: 'Nom', type: 'text' },
          { label: 'Retour', type: 'date' },
        ],
      },
      screens: [
        { title: 'Accueil', kind: 'home' },
        { title: 'Outils', kind: 'list' },
        { title: 'Ajouter', kind: 'form' },
      ],
    });
  if (/textes courts/.test(last)) return '{"screens":[{"id":"s1","intro":"Vos outils, à portée de main.","button":"Voir les outils"}]}';
  if (/Invente 8/.test(last)) return '{"rows":[["Perceuse","2026-03-02"],["Échelle","2026-03-05"],["Scie","2026-03-07"]]}';
  if (/lignes du budget/.test(last))
    return JSON.stringify({
      start: [{ name: 'Outils de départ', price: 1500, why: 'Vingt outils courants' }],
      monthly: [{ name: 'Assurance', price: 40, why: 'Pour les prêts' }],
      sales: [{ name: 'Adhésion', price: 5, quantity: 30, why: 'Un petit prix' }],
      missing: ['Quel est le prix d’une assurance pour des outils prêtés ?'],
    });
  if (/business plan court/.test(last)) {
    plans++;
    if (hold) await hold;
    return ['En résumé', 'Le projet et ses clients', 'Le marché et la concurrence', 'Se faire connaître et vendre', 'Les étapes', 'Les risques']
      .map((t, i) => `## ${t}\n${i === 2 ? `Déjà ${mark('42 %')} des voisins prêtent leurs outils.` : 'Un atelier où chacun emprunte ce qui lui manque.'}`)
      .join('\n\n');
  }
  if (/diapositives exactement/.test(last))
    return broken
      ? 'Je ne peux pas le faire.'
      : Array.from({ length: 7 }, (_, i) => `# Idée ${i + 1}\n- Déjà ${mark('42 %')} des voisins\n- Départ de ${mark('1 500 €')}`).join('\n\n');
  return 'En 2025, 42 % des voisins de la région prêtent leurs outils [S1].';
};

describe('several results from one sentence', () => {
  beforeAll(async () => {
    model = await fakeModel(reply);
    engine = await serve((_req, res) =>
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          results: [
            { title: 'Enquête sur le prêt', url: 'https://enquete.invalid/pret', content: 'En 2025, 42 % des voisins de la région prêtent leurs outils.' },
          ],
        })
      )
    );
    await app.start();
    await app.welcome();
    await app.api('/api/providers', {
      id: 'fake',
      name: 'Modèle de test',
      type: 'openai-compat',
      base_url: model.url,
      enabled: true,
      config: { kind: 'local' },
    });
    await app.api('/api/connectors/web_search', { enabled: true, config: { engine: 'searxng', searxngUrl: `http://127.0.0.1:${engine.address().port}` } });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.send('Page.reload');
    await app.ready();
    await app.size(1440, 1000);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    engine?.closeAllConnections();
    engine?.close();
  });

  it('they are ticked right after the sentence, and the launch screen only says what is useful', async () => {
    await app.mustClick('Études', "document.querySelector('nav')");
    await press('[data-testid=new-study-button]');
    await has('[data-testid=ticks]');
    await app.fill('#st-q', 'Un atelier de quartier qui prête des outils entre voisins');
    await app.ev("(() => { const b = document.querySelector('[data-testid=study-propose]'); if (b.checked) b.click(); return true; })()");
    expect(await ticked()).toEqual(['report']);
    for (const id of ['business-plan', 'financial-model', 'slides']) await press(`[data-tick=${id}]`);
    await until(async () => (await ticked()).length === 4, 'four ticks');
    await shots('1-cocher');
    await press('[data-testid=study-next]');
    await has('[data-testid=step-launch]');
    expect(await text('[data-testid=wanted]')).toMatch(/Rapport complet[^]*Business plan[^]*Excel financier[^]*Présentation/);
    expect(await text('[data-testid=study-estimate]')).toMatch(/gratuit, modèles locaux[^]*pas encore mesurée avec ce modèle/);
    // One question for the two results that need the same answer.
    await press('[data-testid=precise] summary');
    expect(await app.ev("document.querySelectorAll('[data-testid=recipe-ask-known]').length")).toBe(1);
    await press('[data-testid=precise] summary');
    await shots('2-lancer');
  }, 60_000);

  it('each one appears as soon as it is ready; closed in the middle, nothing is made twice', async () => {
    let release;
    hold = new Promise((r) => (release = r));
    await press('[data-testid=study-launch]');
    await has('[data-testid=outcomes]');
    await until(async () => (await states())['business-plan'] === 'running' && plans === 1, 'the business plan at work', 90_000);
    // The report is there already, with its files.
    expect(await states()).toEqual({ report: 'done', 'business-plan': 'running', 'financial-model': 'waiting', slides: 'waiting' });
    expect(await text('[data-result=report]')).toMatch(/rapport\.docx/);
    for (const b of ['study-pause', 'study-say', 'budget-card', 'time-card']) await has(`[data-testid=${b}]`);
    expect(await app.ev("!!document.querySelector('[data-testid=team], [data-testid=sources]')")).toBe(false);
    await shots('3-en-cours');
    const { studies } = await app.api('/api/research');
    const { id } = studies.find((s) => !s.from_id);
    const before = (await app.api(`/api/research/${id}`)).study;
    hold = null;
    await app.restart();
    release();
    await app.ready();
    await app.size(1440, 1000);
    const back = (await app.api(`/api/research/${id}`)).study;
    expect(back.outcomes.map((o) => o.state)).toEqual(['done', 'paused', 'waiting', 'waiting']);
    expect(back.outcomes[0].files).toEqual(before.outcomes[0].files);
    await app.mustClick('Études', "document.querySelector('nav')");
    await has('[data-testid=study-list]');
    // The study itself, not one of its results.
    await app.ev(
      `[...document.querySelectorAll('[data-testid=study-list] button')].find((b) => b.innerText.includes('Un atelier de quartier') && !b.innerText.includes('Fait à partir de')).click(); true`
    );
    await press('[data-testid=study-resume]');
    await until(async () => (await status()) === 'done', 'finished', 120_000);
    expect(await states()).toEqual({ report: 'done', 'business-plan': 'done', 'financial-model': 'done', slides: 'failed' });
    expect((await app.api(`/api/research/${id}`)).study.outcomes[0].files).toEqual(before.outcomes[0].files);
  }, 240_000);

  it('the one that failed says why, and its button makes only that one', async () => {
    expect(await text('[data-result=slides]')).toMatch(/Bloqué[^]*aucune diapositive/);
    expect(await text('[data-testid=study-undone]')).toMatch(/Il manque : Présentation\.[^]*Continuer ce qui manque/);
    await app.ev("document.querySelector('[data-testid=study-run]').scrollTo(0, 0); true");
    await shots('4-un-echec');
    const made = plans;
    broken = false;
    await press('[data-testid=study-continue]');
    await until(async () => (await states()).slides === 'done' && (await status()) === 'done', 'made', 60_000);
    expect(plans).toBe(made);
    expect(await app.ev("!!document.querySelector('[data-testid=study-undone]')")).toBe(false);
    // Every file is in the last message, and opens there.
    const last = await app.ev("[...document.querySelectorAll('[data-kind=report]')].at(-1).innerText");
    for (const f of ['rapport.docx', 'business-plan.docx', 'budget.xlsx', 'modele-financier.xlsx', 'presentation.pptx']) expect(last).toContain(f);
    await app.ev(
      "[...document.querySelectorAll('[data-testid=outcomes] [data-testid=made-file] button')].find((b) => /modele-financier/.test(b.getAttribute('aria-label'))).click(); true"
    );
    await until(() => app.ev("/Prix pour/.test(document.querySelector('dialog[open] [data-testid^=preview]')?.innerText || '')"), 'the Excel, opened', 15_000);
    await app.shot('t-5-excel');
    await app.ev("document.querySelector('dialog[open] [data-close]').click(); true");
    await shots('5-tout-est-pret');
    // They are in the Library, with the study they come from.
    const { files } = await app.api('/api/files');
    for (const f of ['rapport.docx', 'modele-financier.xlsx', 'presentation.pptx']) expect(files.map((x) => x.name)).toContain(f);
    expect(app.errors).toEqual([]);
  }, 120_000);

  it('a prototype among them waits for its sheet alone, is tried on the same screen, and no report is made', async () => {
    await press('[data-testid=studies-back]');
    await press('[data-testid=new-study-button]');
    await app.fill('#st-q', 'Prêter des outils dans une résidence');
    for (const id of ['report', 'slides', 'prototype-app']) await press(`[data-tick=${id}]`);
    await until(async () => (await ticked()).join() === 'slides,prototype-app', 'two ticks');
    await press('[data-testid=study-next]');
    await press('[data-testid=study-launch]');
    await has('[data-testid=outcome-sheet]');
    expect(await states()).toEqual({ slides: 'done', 'prototype-app': 'sheet' });
    expect(await app.ev("!!document.querySelector('[data-testid=report-card]')")).toBe(false);
    await shots('6-une-fiche');
    await press('[data-testid=outcome-sheet]');
    await press('[data-testid=sheet-validate]');
    // Back to the study, that shows the page and tries it.
    await press('[data-testid=crumb-home]');
    await has('[data-testid=outcomes]');
    await until(async () => (await states())['prototype-app'] === 'done' && (await status()) === 'done', 'built and tried', 90_000);
    const { studies } = await app.api('/api/research');
    const { study } = await app.api(`/api/research/${studies.find((x) => !x.from_id && /Prêter des outils/.test(x.title)).id}`);
    const made = (await app.api(`/api/research/${study.outcomes[1].study}`)).study;
    expect(made.report.build.trial).toMatchObject({ state: 'done' });
    expect(study.artifact_id).toBe('');
    expect(await text('[data-testid=outcome-page]')).toContain('Outils prêtés');
    expect(app.errors).toEqual([]);
  }, 180_000);

  it('says the same in English', async () => {
    await speak('en');
    await app.mustClick('Studies', "document.querySelector('nav')");
    await has('[data-testid=study-list]');
    await app.ev(
      `[...document.querySelectorAll('[data-testid=study-list] button')].find((b) => b.innerText.includes('Un atelier de quartier') && !b.innerText.includes('Made from')).click(); true`
    );
    await has('[data-testid=outcomes]');
    expect(await text('[data-testid=outcomes]')).toMatch(/Your results 4 of 4[^]*Full report[^]*(?:Verified|Partial|Made, not verified)[^]*Financial Excel[^]*Slides/);
    await shots('en-5-ready');
    await press('[data-testid=studies-back]');
    await press('[data-testid=new-study-button]');
    await app.fill('#st-q', 'A neighbourhood workshop that lends tools');
    await app.ev("(() => { const b = document.querySelector('[data-testid=study-propose]'); if (b.checked) b.click(); return true; })()");
    for (const id of ['comparison', 'prototype-app', 'dataset']) await press(`[data-tick=${id}]`);
    expect(await text('[data-testid=ticks]')).toMatch(/What do you want to receive\?[^]*Full report[^]*Understand\s+Decide\s+Build/);
    await shots('en-1-tick');
    await press('[data-testid=study-next]');
    await has('[data-testid=step-launch]');
    expect(await text('[data-testid=step-launch]')).toMatch(/What you will receive[^]*Cost: free, local models[^]*Agents[^]*Sources/);
    await shots('en-2-start');
  }, 90_000);
});
