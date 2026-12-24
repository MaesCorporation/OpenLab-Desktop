// The results other than the usual report, in the packaged app: what the words of the subject want, the outline of a long
// report, and a prototype whose sheet is validated, then really shown, tried and delivered.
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
const status = () => app.ev("document.querySelector('[data-testid=study-run]')?.dataset.status");
let model;
let engine;

const SHEET = {
  name: 'Outils prêtés',
  goal: 'Savoir qui a emprunté quel outil.',
  data: {
    one: 'outil',
    many: 'outils',
    fields: [
      { label: 'Nom', type: 'text' },
      { label: 'Retour', type: 'date' },
      { label: 'État', type: 'choice', choices: ['Libre', 'Prêté'] },
    ],
  },
  screens: [
    { title: 'Accueil', kind: 'home' },
    { title: 'Outils', kind: 'list', why: 'on cherche un outil', cites: [1] },
    { title: 'Ajouter', kind: 'form' },
  ],
};
const reply = (r) => {
  const asked = String(r.messages.at(-1).content);
  const last = asked.split('# Ce qu’on te demande').at(-1);
  if (/sommaire d’un rapport très détaillé/.test(String(r.messages[0].content)))
    return JSON.stringify({
      parts: ['Usages', 'Prix', 'Règles', 'Acteurs', 'Risques', 'Avenir'].map((title) => ({ title, asks: [`${title} : quels faits ?`] })),
    });
  if (/recherches web courtes/.test(last)) return 'prêt outils entre voisins';
  if (/Compare chaque phrase/.test(last))
    return last
      .split('\n')
      .filter((l) => /^\d+\. /.test(l))
      .map((l) => `${l.split('.')[0]} : OUI`)
      .join('\n');
  if (/fiche de construction/.test(last)) return JSON.stringify(SHEET);
  if (/textes courts/.test(last)) return '{"screens":[{"id":"s1","intro":"Vos outils, à portée de main.","button":"Voir les outils"}]}';
  if (/Invente 8/.test(last)) return '{"rows":[["Perceuse","2026-03-02","Libre"],["Échelle","2026-03-05","Prêté"],["Scie","2026-03-07","Libre"]]}';
  if (/lignes du budget/.test(last))
    return JSON.stringify({
      start: [{ name: 'Outils de départ', price: 1500, why: 'Vingt outils courants' }],
      monthly: [{ name: 'Assurance', price: 40, why: 'Pour les prêts' }],
      sales: [{ name: 'Adhésion', price: 5, quantity: 30, why: 'Un petit prix' }],
      missing: ['Quel est le prix d’une assurance pour des outils prêtés ?'],
    });
  if (/business plan court/.test(last)) {
    const share = /(F\d+) = 42 %/.exec(asked)?.[1];
    return ['En résumé', 'Le projet et ses clients', 'Le marché et la concurrence', 'Se faire connaître et vendre', 'Les étapes', 'Les risques']
      .map((t, i) => `## ${t}\n${i === 2 ? `Déjà {{fait:${share}}} des voisins prêtent leurs outils.` : 'Un atelier où chacun emprunte ce qui lui manque.'}`)
      .join('\n\n');
  }
  return 'En 2025, 42 % des voisins de la région prêtent leurs outils [S1].';
};
/** The screen of the subject, with this sentence. */
const write = async (question) => {
  await app.mustClick('Études', "document.querySelector('nav')");
  // The study left open is still there: back to the list.
  if (await app.ev("!!document.querySelector('[data-testid=study-run]')")) await app.mustClick('Études', "document.querySelector('[data-testid=study-run]')");
  await press('[data-testid=new-study-button]');
  await has('[data-testid=step-subject]');
  await app.fill('#st-q', question);
  // One call less: this is about the result, not about the team.
  await app.ev("(() => { const b = document.querySelector('[data-testid=study-propose]'); if (b.checked) b.click(); return true; })()");
};
const ticked = () => app.ev("[...document.querySelectorAll('[data-tick]')].filter((x) => x.checked).map((x) => x.dataset.tick)");
const begin = async (question) => {
  await write(question);
  await press('[data-testid=study-next]');
  await has('[data-testid=recipe]');
};

describe('recipes', () => {
  beforeAll(async () => {
    model = await fakeModel(reply);
    engine = await serve((_req, res) =>
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(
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

  it('a doubt gives one question, and nothing is chosen alone', async () => {
    await write('Je veux créer une application pour prêter des outils entre voisins.');
    await until(async () => (await text('[data-testid=recipe-doubt]')).includes('Que voulez-vous recevoir'), 'the question');
    expect(await ticked()).toEqual(['report']);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('r1-question');
    await app.mustClick('Un rapport', "document.querySelector('[data-testid=recipe-doubt]')");
    await until(() => app.ev("!document.querySelector('[data-testid=recipe-doubt]')"), 'answered');
    expect(await ticked()).toEqual(['report']);
    // The three goals only tick for the user, who unticks and ticks what they want.
    await press('[data-goal=build]');
    await until(async () => (await ticked()).includes('application-complete'), 'suggested');
    expect(await ticked()).toEqual(['requirements', 'application-complete']);
    await press('[data-tick=application-complete]');
    await press('[data-tick=prototype-app]');
    await press('[data-tick=requirements]');
    await press('[data-tick=slides]');
    await until(async () => (await ticked()).join() === 'slides,prototype-app', 'the choice of the user');
    await app.mustClick('Annuler');
  });

  it('a very detailed report shows its outline, which can be changed before the launch', async () => {
    await begin('Fais un rapport très détaillé sur le prêt d’outils entre voisins');
    await until(() => app.ev("document.querySelectorAll('[data-testid=outline] li').length === 6"), 'six parts');
    expect(await app.ev("document.querySelector('[data-testid=outline] li input').value")).toBe('Usages');
    // Six at least: none can be taken out, one can be added.
    expect(
      await app.ev(
        "[...document.querySelectorAll('[data-testid=outline] li button')].filter((b) => /^Retirer/.test(b.getAttribute('aria-label'))).every((b) => b.disabled)"
      )
    ).toBe(true);
    await press('[data-testid=outline-add]');
    expect(await app.ev("document.querySelectorAll('[data-testid=outline] li').length")).toBe(7);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('r2-sommaire');
    await app.mustClick('Retirer la partie 7');
    await press('[data-testid=study-launch]');
    await has('[data-testid=study-run]');
    await until(async () => (await status()) === 'done', 'finished', 90_000);
    expect(await text('[data-testid=report-card]')).toMatch(/Sommaire[\s\S]*1\. Usages[\s\S]*6\. Avenir[\s\S]*Méthode[\s\S]*Synthèse/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('r3-rapport-detaille');
  }, 120_000);

  it('a prototype waits for its sheet, is shown and tried for real, and is delivered with its limits', async () => {
    await begin('Fais-moi un prototype pour prêter des outils entre voisins');
    await until(() => app.ev("[...document.querySelectorAll('[data-wanted]')].map((x) => x.dataset.wanted).join() === 'prototype-app'"), 'chosen');
    expect(await text('[data-testid=recipe]')).toContain('ni vraie base de données');
    // Its specialists come with it, in sight.
    expect(await text('[data-testid=step-launch]')).toMatch(/Designer d’interface, Développeur/);
    await app.fill('[data-testid=recipe-ask-who]', 'des voisins');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('r4-prototype-lancer');
    await press('[data-testid=study-launch]');
    await has('[data-testid=sheet]');
    expect(await status()).toBe('paused');
    expect(await text('[data-testid=sheet]')).toContain('[1] Enquête sur le prêt');
    expect(await app.ev("!!document.querySelector('[data-testid=study-resume], [data-testid=page-made]')")).toBe(false);
    await app.fill('[data-testid=sheet-goal]', 'Savoir où est chaque outil.');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('r5-fiche');
    await press('[data-testid=sheet-validate]');
    await has('[data-testid=page-made]');
    await until(() => app.ev("document.querySelector('[data-testid=page-made]').dataset.trial === 'done'"), 'tried', 90_000);
    await until(async () => (await status()) === 'done', 'finished', 60_000);
    expect(await text('[data-testid=trial-state]')).toContain('tous les boutons agissent');
    expect(await text('[data-testid=journal]')).toMatch(/la page s’affiche sans erreur\. 3 écran\(s\) ouverts/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('r6-prototype');
    // No report was ticked: what the study has to say of its prototype is read from its line.
    expect(await app.ev("!!document.querySelector('[data-testid=report-card]')")).toBe(false);
    await press('[data-testid=outcome-read]');
    await has('[data-testid=study-report]');
    const report = await text('[data-testid=study-report]');
    for (const w of ['Savoir où est chaque outil.', 'Fiche validée par vous', 'ni comptes, ni garantie de sécurité', 'aucune erreur d’affichage'])
      expect(report).toContain(w);
    await app.mustClick('Fermer', "document.querySelector('[data-testid=study-report]')");
    // The prototype is an artifact, and there is no report beside it.
    const { artifacts } = await app.api('/api/artifacts');
    expect(artifacts.some((a) => a.title === 'Outils prêtés')).toBe(true);
    expect(artifacts.some((a) => /prototype pour prêter/i.test(a.title))).toBe(false);
  }, 180_000);

  it('another result is made from the study, with the same figures and no search, then one point alone is searched', async () => {
    const first = await app.ev("document.querySelector('[data-testid=study-run] h1').innerText");
    await has('[data-testid=results]');
    await press('[data-testid=facts] > summary');
    await until(() => app.ev("document.querySelectorAll('[data-testid=facts] li[data-status]').length > 0"), 'facts');
    expect(await text('[data-testid=facts]')).toMatch(/Vérifié\s+42 % · /);
    await press('[data-testid=result-new]');
    await has('[data-testid=result-choice]');
    expect(await text('[data-testid=result-choice]')).toMatch(/Site[^]*Business plan[^]*Présentation/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.ev("document.querySelector('[data-testid=results]').scrollIntoView(); true");
    await app.shot2('r7-autre-resultat');
    await press('[data-testid=result-create]');
    await has('[data-testid=result-of]');
    await until(async () => (await status()) === 'done', 'result', 60_000);
    await has('[data-testid=missing]');
    expect(await text('[data-testid=study-run]')).toContain('Aucune recherche n’a été faite');
    expect(await text('[data-testid=report-card]')).toMatch(/business-plan\.docx[^]*budget\.xlsx|budget\.xlsx[^]*business-plan\.docx/);
    await press('[data-testid=facts] > summary');
    await until(() => app.ev("document.querySelectorAll('[data-testid=facts] li[data-status=hypothesis]').length > 5"), 'hypotheses');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.ev("document.querySelector('[data-testid=result-of]').scrollIntoView(); true");
    await app.shot2('r8-resultat');
    await press('[data-testid=open-report]');
    await has('[data-testid=study-report]');
    const report = await text('[data-testid=study-report]');
    for (const w of ['42 % ', '1 500 € (hypothèse)', '110 € par mois', 'Hypothèses, à vérifier']) expect(report).toContain(w);
    expect(report).not.toMatch(/\{\{|F\d+/);
    await app.mustClick('Fermer', "document.querySelector('[data-testid=study-report]')");
    await press('[data-testid=search-point]');
    await until(async () => /Aucun chiffre trouvé|fait\(s\) trouvé/.test(await text('[data-testid=missing]')), 'the point', 60_000);
    await press('[data-testid=open-home]');
    await until(() => app.ev(`document.querySelector('[data-testid=study-run] h1')?.innerText === ${JSON.stringify(first)}`), 'the study');
    expect(await text('[data-testid=results-made]')).toContain('Business plan');
    expect(await status()).toBe('done');
    // A figure changes: the result that says it is marked, it shows what would change, and is updated when asked.
    if (!(await app.ev("document.querySelector('[data-testid=facts]').open"))) await press('[data-testid=facts] > summary');
    await until(() => app.ev("document.querySelectorAll('[data-testid=fact-change]').length > 0"), 'facts to change');
    await app.ev("document.querySelector('[data-testid=fact-change][aria-label*=\"Outils de départ\"]').click(); true");
    await has('[data-testid=fact-edit]');
    await app.fill('[data-testid=fact-edit] input[inputmode=decimal]', '1 800');
    await app.fill('[data-testid=fact-edit] input:not([inputmode])', 'Devis du magasin');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.ev("document.querySelector('[data-testid=fact-edit]').scrollIntoView({ block: 'center' }); true");
    await app.shot2('r9-changer-un-fait');
    await press('[data-testid=fact-save]');
    await until(async () => /À mettre à jour/.test(await text('[data-testid=results-made]')), 'the result is marked');
    await press('[data-testid=results-made] button');
    await has('[data-testid=due]');
    expect(await text('[data-testid=due]')).toMatch(/1 500 €[^]*1 800 €[^]*Devis du magasin/);
    await press('[data-testid=due-see]');
    await has('[data-testid=difference]');
    expect(await text('[data-testid=difference]')).toMatch(/budget\.xlsx|business-plan\.docx/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.ev("document.querySelector('[data-testid=due]').scrollIntoView(); true");
    await app.shot2('r10-a-mettre-a-jour');
    await press('[data-testid=due-update]');
    await until(() => app.ev("!document.querySelector('[data-testid=due]')"), 'updated', 60_000);
    await press('[data-testid=open-report]');
    await has('[data-testid=study-report]');
    expect(await text('[data-testid=study-report]')).toContain('1 800 € (hypothèse)');
    expect(await text('[data-testid=study-report]')).not.toContain('1 500 € (hypothèse)');
    await app.mustClick('Fermer', "document.querySelector('[data-testid=study-report]')");
    await press('[data-testid=open-home]');
    await until(() => app.ev(`document.querySelector('[data-testid=study-run] h1')?.innerText === ${JSON.stringify(first)}`), 'the study again');
    // In the list, a result says where it comes from.
    await press('[data-testid=studies-back]');
    await has('[data-testid=study-list]');
    expect(await text('[data-testid=study-list]')).toContain('Fait à partir de «');
  }, 180_000);
});
