// Studies in the packaged app: under Agents in the sidebar, three screens to create one, specialists in three
// ways, the team at work, the shared journal, a disagreement, the report and its PDF, and the project.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, serve } from '../proactive/helpers.mjs';
import { tempDir } from '../security/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { Driver, until } from './driver.mjs';

const pdfs = tempDir();
const app = new Driver({ env: { OPENLAB_PDF_DIR: pdfs } });
const text = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
const press = async (sel) => {
  await until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && !b.disabled; })()`), sel);
  await app.ev(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
};
const has = (sel) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel);
const NAV = "document.querySelector('nav')";
let model;
let engine;
let hold = null;
let busy = null; // Finance does not answer until then

const reply = async (r) => {
  const system = String(r.messages[0].content);
  const asked = String(r.messages.at(-1).content).split('# Ce qu’on te demande').at(-1);
  if (/fiche d’un spécialiste/.test(system))
    return 'NOM : Conseiller aides\nFAIT : Trouve les aides aux entreprises.\nMISSION : Cherche les aides publiques et leurs conditions. Dis leurs limites.';
  const because = { why: 'Le sujet le demande.', miss: 'Les règles et leurs dates.' };
  if (/composer l’équipe/.test(system))
    return /potager/.test(asked)
      ? JSON.stringify({
          specialists: [
            { name: 'Conseiller potager', does: 'Choisit les légumes.', mission: 'Dis quoi planter et quand.', method: ['Regarder le climat', 'Choisir les légumes', 'Donner le calendrier'], ...because },
            { id: 'environment', ...because },
          ],
        })
      : 'Je ne sais pas.';
  if (system.startsWith('Tu es Conseiller potager.')) return 'Des radis.';
  if (system.startsWith('Réponds à la question, brièvement')) return 'Je ne sais pas.';
  const who = /Tu es ([^,]+),/.exec(r.messages.map((m) => m.content).join('\n'))?.[1] || '';
  if (/la question \? \| les mots à chercher/.test(asked) && /commerces de proximité/.test(asked))
    return 'Combien de commerces de proximité publient chaque semaine ? | commerces réseaux sociaux région\nQuel est le prix d’une prestation sur les réseaux sociaux ? | prix prestation réseaux sociaux';
  if (/recherches? web courtes/.test(asked)) return 'petites entreprises réseaux sociaux région';
  if (who === 'Chercheur')
    return '- 42 % des commerces de la région publient chaque semaine [S1].\n- Une prestation coûte 350 euros par mois en moyenne [S2].\n- Aucun chiffre par ville n’a été trouvé.';
  if (who === 'Finance' && busy) await busy;
  if (who === 'Finance')
    return 'Le prix moyen est de 350 euros par mois [S2].\n@Chercheur : cherche les prix des indépendants.\n```csv fichier=prix.csv\nprestation;prix\nréseaux sociaux;350\n```';
  if (who === 'Analyste') {
    if (hold) await hold;
    return /te contredit/.test(asked)
      ? 'D’accord : une présence n’est pas un résultat mesuré [S1].'
      : {
          reasoning_content: 'Je compare les deux sources avant de conclure.',
          content: 'La présence en ligne progresse, mais moins d’un commerce sur deux publie régulièrement [S1].',
        };
  }
  if (who === 'Critique') return 'DÉSACCORD @Analyste : publier chaque semaine ne prouve pas que les ventes augmentent [S1].';
  if (who === 'Vérificateur')
    return asked
      .split('\n')
      .filter((l) => /^\d+\. /.test(l))
      .map((l) => `${l.split('.')[0]} : OUI`)
      .join('\n');
  if (/En bref/.test(asked))
    return 'Moins de la moitié des commerces publient chaque semaine : 42 % [S1]. Une prestation coûte environ 350 euros par mois [S2].';
  return 'Les commerces publient surtout sur les réseaux sociaux : 42 % le font chaque semaine [S1].';
};

describe('studies', () => {
  beforeAll(async () => {
    model = await fakeModel(reply);
    engine = await serve((_req, res) =>
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          results: [
            {
              title: 'INSEE — Commerces et numérique',
              url: 'https://insee.invalid/commerces',
              content: 'En 2025, 42 % des commerces de la région publient chaque semaine.',
            },
            { title: 'CCI — Baromètre des prix', url: 'https://cci.invalid/prix', content: 'Une prestation coûte 350 euros par mois en moyenne.' },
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
    await app.api('/api/settings/appearance', { value: { ...settings.appearance, accentColor: 'violet', theme: 'light' } });
    await app.api('/api/projects', { name: 'Commerce local' });
    await app.api('/api/proactive/agents', { name: 'Jardinier', mission: 'Connaître mon jardin.' });
    await app.send('Page.reload');
    await app.ready();
    await app.size(1920, 1200);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
    engine?.closeAllConnections();
    engine?.close();
  });

  it('are right under Agents, and nothing else moved in the sidebar', async () => {
    const items = await app.ev(
      `[...${NAV}.querySelectorAll('button')].map((b) => b.innerText.trim()).filter((t) => ['Agents', 'Études', 'Activité', 'Tâches', 'Bibliothèque', 'Mémoire', 'Plug-ins'].includes(t))`
    );
    expect(items).toEqual(['Agents', 'Études', 'Activité', 'Tâches', 'Bibliothèque', 'Mémoire', 'Plug-ins']);
    await app.mustClick('Études', NAV);
    await has('[data-testid=studies]');
    expect(await text('[data-testid=studies]')).toContain(
      'Réunissez des experts pour étudier un sujet. Ils travaillent ensemble et vous rendent un rapport sourcé.'
    );
  });

  it('one is created in two screens, with a proposed team one click away', async () => {
    await press('[data-testid=new-study-button]');
    await has('[data-testid=step-subject]');
    await app.fill('#st-q', 'Comment les commerces de proximité utilisent-ils les réseaux sociaux ?');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b1-etude-sujet');
    await press('[data-testid=study-next]');
    await has('[data-testid=step-launch]');
    // What is received, the model, the cost and the time, the freedom, and the button: the rest is folded.
    expect(await text('[data-testid=step-launch]')).toMatch(/Ce que vous recevrez[^]*Rapport complet[^]*Modèle[^]*Coût : gratuit, modèles locaux[^]*Durée : pas encore mesurée/);
    expect(await app.ev("!!document.querySelector('[data-testid=step-team], [data-testid=study-where], [data-testid=study-limits]')")).toBe(false);
    await press('[data-testid=open-limits]');
    expect(await text('[data-testid=study-limits]')).toMatch(/Budget maximum \(facultatif\)[\s\S]*Durée maximum \(facultatif\)[\s\S]*Sans limite : l’étude va jusqu’au bout/);
    expect(await app.ev("[...document.querySelectorAll('[data-testid=study-cap], [data-testid=study-minutes]')].map((x) => x.value)")).toEqual(['', '']);
    expect(await app.ev(AUDIT)).toEqual([]);
    await press('[data-testid=open-team]');
    await has('[data-testid=step-team]');
    const members = () => app.ev("[...document.querySelectorAll('[data-testid=step-team] [data-member]')].map((x) => x.dataset.member)");
    // A small team to start with, whose report is read again all the same; every role in one press.
    expect(await members()).toEqual(['researcher', 'writer']);
    expect(await text('[data-testid=small-team]')).toContain('un modèle relit le rapport phrase par phrase avec ses sources');
    expect(await text('[data-testid=step-team]')).toContain('Modèle léger, pour chercher et lire les sources (facultatif)');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b2-etude-equipe-reduite');
    await press('[data-testid=add-all-roles]');
    await until(async () => (await members()).length === 5, 'every role');
    expect(await app.ev("!!document.querySelector('[data-testid=add-all-roles], [data-testid=small-team]')")).toBe(false);
    expect(await members()).toEqual([
      'researcher',
      'analyst',
      'critic',
      'checker',
      'writer',
    ]);
    // Compact cards of one height, with what matters in sight; the details of one open under them.
    expect(await text('[data-testid=orchestrator]')).toContain('ordre d’OpenLab, gratuit');
    const heights = await app.ev("[...document.querySelectorAll('[data-testid=team-cards] > *')].map((c) => Math.round(c.getBoundingClientRect().height))");
    expect(Math.max(...heights)).toBeLessThan(260);
    expect(await text('[data-testid=team-cards] [data-member=analyst]')).toMatch(/Analyste[^]*modèle de l’équipe[^]*Régler/);
    await press('[data-testid=orchestrator] [data-testid=member-open]');
    await until(async () => (await text('[data-testid=member-settings]')).includes('Simple'), 'the settings of the orchestrator');
    await press('[data-member=analyst] [data-testid=member-open]');
    expect(await app.ev("document.querySelectorAll('[data-testid=member-settings]').length")).toBe(1);
    expect(await text('[data-testid=member-settings]')).toContain('Analyste');
    await press('[data-member=analyst] [data-testid=member-open]');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b2-etude-equipe');
  });

  it('a specialist comes from the list, from one sentence, or from the agents', async () => {
    await press('[data-testid=add-specialist-open]');
    await has('[data-testid=add-specialist]');
    const names = await app.ev("[...document.querySelectorAll('[data-expert]')].map((b) => b.innerText.split('\\n')[0])");
    expect(names).toEqual(['Environnement', 'Finance', 'Droit et démarches', 'Santé du quotidien', 'Marketing', 'Immobilier', 'Emploi', 'Cyberdéfense']);
    expect(await app.ev("[...document.querySelectorAll('[data-way]')].map((b) => b.innerText.trim())")).toEqual([
      'Choisir dans la liste',
      'Décrire en une phrase',
      'Depuis mes agents',
    ]);
    await press('[data-expert=finance]');
    await has('[data-testid=spec-card]');
    expect(await text('[data-testid=spec-effect]')).toMatch(/Effet estimé : gratuit, modèles locaux, environ \d+ min de plus/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b3-specialiste-liste');
    await press('[data-testid=spec-add]');
    await until(() => app.ev("!!document.querySelector('[data-testid=step-team] [data-member=finance]')"), 'finance');
    // In one sentence: the card first, then the user adds it.
    await press('[data-testid=add-specialist-open]');
    await press('[data-way=sentence]');
    await app.fill('#spec-wish', 'Quelqu’un qui connaît les aides aux entreprises');
    await press('[data-testid=spec-create]');
    await until(async () => (await text('[data-testid=spec-card]')).includes('Cherche les aides publiques'), 'card');
    // Its freedom is the one of the study, unless another is chosen; what it means is written under it.
    expect(await app.ev("document.querySelector('[data-testid=spec-level]').selectedOptions[0].text")).toMatch(/^Celle de l’étude : /);
    expect(await text('[data-testid=spec-card]')).toContain('vous demande avant chaque action au-dehors');
    await app.ev("(() => { const s = document.querySelector('[data-testid=spec-level]'); s.value = 'read'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
    await until(async () => (await text('[data-testid=spec-card]')).includes('Il ne change, n’envoie et ne lance rien.'), 'reading only', 5000);
    await app.shot('b4-specialiste-phrase');
    await press('[data-way=agents]');
    expect(await text('[data-testid=add-specialist]')).toContain('Jardinier');
    await app.mustClick('Annuler', "document.querySelector('[data-testid=add-specialist]')");
    await until(() => app.ev("!document.querySelector('[data-testid=add-specialist]')"), 'closed');
  });

  it('the team works in sight: who speaks to whom, sources, money, time, and the report being written', async () => {
    let release;
    hold = new Promise((r) => (release = r));
    await press('[data-testid=open-limits]');
    expect(await text('[data-testid=step-launch]')).toContain('Équilibré');
    await press('[data-testid=open-sources]');
    await has('[data-testid=study-where]');
    // Where the searches go is said before anything leaves, and each base can be left out.
    await until(async () => (await text('[data-testid=study-where]')).includes('Recherche d’entreprises'), 'the sources announced');
    expect(await text('[data-testid=study-where]')).toContain('votre moteur web');
    expect(await app.ev(AUDIT)).toEqual([]);
    // Left out here: a test never goes out to the real ones.
    await app.ev("document.querySelectorAll('[data-testid=step-launch] [data-base] input:checked').forEach((x) => x.click()); true");
    await until(async () => (await text('[data-testid=study-where]')).trim().endsWith('votre moteur web.'), 'the web alone');
    await press('[data-testid=open-limits]');
    // Three choices for its project, and none is made without being asked for.
    expect(await app.ev("[...document.querySelectorAll('[data-testid=study-place] input[type=radio]')].map((r) => [r.value, r.checked])")).toEqual([
      ['new', false],
      ['existing', false],
      ['none', true],
    ]);
    await press('[data-testid=study-place] input[value=existing]');
    await has('[data-testid=study-project]');
    expect(await app.ev("document.querySelector('[data-testid=study-launch]').disabled")).toBe(true);
    await press('[data-testid=study-place] input[value=new]');
    await has('[data-testid=study-new-project]');
    expect(await app.ev("document.querySelector('[data-testid=study-new-project]').value")).toContain('Comment les commerces de proximité');
    await app.fill('[data-testid=study-new-project]', 'Vitrines du quartier');
    expect(await app.ev(AUDIT)).toEqual([]);
    expect((await app.api('/api/projects')).projects).toHaveLength(1);
    await app.shot('b5-etude-lancer');
    await press('[data-testid=study-launch]');
    await has('[data-testid=study-run]');
    // Who works and from which sources is one click away, and stays open once opened.
    expect(await app.ev("!!document.querySelector('[data-testid=team], [data-testid=sources]')")).toBe(false);
    await press('[data-testid=study-details]');
    await until(async () => (await text('[data-testid=sidebar-projects]')).includes('Vitrines du quartier'), 'the new project in the sidebar', 5000);
    await until(() => app.ev("document.querySelector('[data-testid=team] [data-member=analyst]')?.dataset.state === 'running'"), 'analyst at work', 30_000);
    expect(await app.ev("document.querySelector('[data-testid=team] [data-member=researcher]').innerText")).toMatch(/Terminé|En attente/);
    expect(await text('[data-testid=journal]')).toContain('Finance → Chercheur');
    expect(await text('[data-testid=sources]')).toContain('INSEE — Commerces et numérique');
    // The list folds and unfolds, and says how many there are when it is folded.
    const listed = () => app.ev("!document.getElementById('study-sources').hidden");
    expect(await listed()).toBe(true);
    await press('[data-testid=sources-fold]');
    expect(await listed()).toBe(false);
    expect(await text('[data-testid=sources-fold]')).toMatch(/Sources entrantes\s+\d+\s+Déplier/);
    await press('[data-testid=sources-fold]');
    expect(await listed()).toBe(true);
    expect(await text('[data-testid=budget-card]')).toMatch(/0,00 €\s+sans maximum/);
    expect(await text('[data-testid=time-card]')).toMatch(/sans limite · \d+ étapes? sur \d+/);
    expect(await app.ev("document.querySelector('[data-testid=team] [data-member=analyst]').innerText")).toMatch(/En cours\s+depuis \d+ s/);
    expect(await text('[data-testid=report-card]')).toMatch(/Rapport en construction[\s\S]*Ce qui est établi[\s\S]*À venir/);
    // Before the report: the questions, where each one stands, and the passage found for it with its source.
    const table = await text('[data-testid=coverage]');
    expect(table).toMatch(/Première réponse, en attendant le rapport[\s\S]*0 sur 2 avec leur réponse/);
    expect(table).toMatch(/publient chaque semaine \?\s+« En 2025, 42 % des commerces[^»]*» \[1\]\s+À confirmer\s+page non lue/);
    expect(await text('[data-testid=journal]')).toMatch(/Tour de recherche 1 : 0 question\(s\) sur 2[\s\S]*OpenLab cherche encore/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.ev("document.querySelector('[data-testid=coverage]').scrollIntoView({ block: 'center' }); true");
    await app.shot2('b6-etude-questions');
    await app.ev("document.querySelector('[data-testid=study-run]').scrollTo(0, 0); true");
    await app.shot2('b6-etude-en-cours');
    hold = null;
    release();
    await until(() => app.ev("document.querySelector('[data-testid=study-run]').dataset.status === 'done'"), 'finished', 60_000);
  });

  it('ends with a disagreement in sight, a sourced report, its PDF and its place in the Library', async () => {
    const journal = await text('[data-testid=journal]');
    expect(journal).toContain('Désaccord');
    expect(journal).toContain('À trancher');
    // The thinking of a specialist, under its name, read when it is opened.
    expect(await text('[data-testid=journal] [data-testid=thinking-block]')).toMatch(/^Réflexion pendant/);
    await press('[data-testid=journal] [data-testid=thinking-block] button');
    await until(async () => (await text('[data-testid=trace-thinking]')).includes('Je compare les deux sources avant de conclure.'), 'thinking');
    await app.shot2('d2-etude-reflexion');
    await press('[data-testid=settle]');
    await until(async () => (await text('[data-testid=journal]')).includes('Tranché'), 'settled');
    await app.shot('b7-etude-terminee');
    // The report is there: the first answer has left its place to it, the questions stay.
    expect(await text('[data-testid=coverage]')).toMatch(/^Questions de l’étude/);
    expect(await text('[data-testid=coverage]')).not.toContain('« En 2025');
    await press('[data-testid=open-report]');
    await has('[data-testid=study-report]');
    const report = await text('[data-testid=study-report]');
    for (const t of ['En bref', 'Ce qui est établi', 'Finance', 'Désaccords dans l’équipe', 'Questions encore ouvertes, et ce qui a été cherché', 'Sources', 'Limites de cette étude']) expect(report).toContain(t);
    expect(await app.ev("[...document.querySelectorAll('[data-testid=study-report] a')].map((a) => a.href)")).toContain('https://insee.invalid/commerces');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b8-rapport');
    // A sentence opens the passage that was read, from the keyboard or with a click; Escape closes it alone.
    await app.ev("document.querySelector('[data-testid=study-report] [data-testid=report-sentence]').focus(); true");
    await app.key('Enter');
    await has('[data-testid=report-passage]');
    expect(await text('[data-testid=report-passage]')).toMatch(/Confirmée[\s\S]*42 %[\s\S]*En 2025, 42 % des commerces de la région publient chaque semaine\.[\s\S]*\[1\] INSEE/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('b8-rapport-passage');
    await app.key('Escape');
    await until(() => app.ev("!document.querySelector('[data-testid=report-passage]') && !!document.querySelector('[data-testid=study-report]')"), 'passage closed');
    expect(await app.ev('document.activeElement.dataset.testid')).toBe('report-sentence');
    await press('[data-testid=study-report] [data-testid=report-sentence]');
    await has('[data-testid=report-passage]');
    await app.key('Escape');
    await press('[data-testid=report-pdf]');
    await until(() => fs.readdirSync(pdfs).length > 0, 'pdf');
    const file = path.join(pdfs, fs.readdirSync(pdfs)[0]);
    await until(() => fs.statSync(file).size > 5000, 'pdf written');
    expect(fs.readFileSync(file).subarray(0, 5).toString()).toBe('%PDF-');
    await app.key('Escape');
    expect((await app.api('/api/artifacts')).artifacts[0].title).toContain('Comment les commerces');
  });

  it('its results are together in the project made for it', async () => {
    await app.mustClick('Vitrines du quartier', NAV);
    await app.mustClick('Études', "document.querySelector('[role=tablist]')");
    await until(async () => (await text('[data-testid=study-results]')).includes('rapport.docx'), 'results');
    expect(await text('[data-testid=study-results]')).toContain('Comment les commerces');
    expect(await app.ev("document.querySelectorAll('[data-testid=study-group]').length")).toBe(1);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b9-projet-resultats');
    await press('[data-testid=study-group] [data-study]');
    await has('[data-testid=study-run]');
  });

  it('is followed from the study and from Tasks, with a limit on each check', async () => {
    await press('[data-testid=study-follow]');
    await has('[data-testid=follow-form]');
    expect(await app.ev("document.querySelector('[data-testid=follow-minutes]').value")).toBe('10');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('b15-suivre');
    await press('[data-testid=follow-save]');
    await until(async () => (await app.api('/api/bootstrap')).tasks.some((t) => t.study_id), 'task saved');
    const [t] = (await app.api('/api/bootstrap')).tasks;
    expect(t).toMatchObject({ study_minutes: 10, cron_expr: '0 9 * * 1', catch_up: true });
    await app.mustClick('Tâches', NAV);
    await has('[data-testid=tasks]');
    await app.mustClick('Nouvelle tâche', "document.querySelector('[data-testid=tasks]')");
    await has('[data-testid=task-kind]');
    await app.fill('[data-testid=task-kind]', 'study');
    await has('[data-testid=task-study]');
    await until(() => app.ev("document.querySelectorAll('[data-testid=task-study] option').length > 1"), 'studies listed');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('b15-tache-etude');
    await app.api(`/api/tasks/${t.id}`, undefined, 'DELETE');
    await app.send('Page.reload');
    await app.ready();
    await app.mustClick('Vitrines du quartier', NAV);
    await app.mustClick('Études', "document.querySelector('[role=tablist]')");
    await press('[data-testid=study-group] [data-study]');
    await has('[data-testid=study-run]');
  });

  it('joins another project, and a conclusion becomes a task the user still has to save', async () => {
    const id = await app.ev("[...document.querySelectorAll('[data-testid=study-attach] option')].at(-1).value");
    await app.fill('[data-testid=study-attach]', id);
    await until(async () => (await app.api('/api/research')).studies[0].project_id === id, 'attached');
    await app.shot('b9-etude-projet');
    await press('[data-testid=open-report]');
    await press('[data-testid=report-task]');
    await until(() => app.ev("!!document.querySelector('[data-testid=tasks] textarea')"), 'task form');
    expect(await app.ev("document.querySelector('[data-testid=tasks] textarea').value")).toContain('Moins de la moitié des commerces');
    expect((await app.api('/api/bootstrap')).tasks).toEqual([]);
    await app.mustClick('Commerce local', NAV);
    await app.mustClick('Études', "document.querySelector('[role=tablist]')");
    await has('[data-testid=project-team-studies]');
    expect(await text('[data-testid=project-team-studies]')).toContain('Comment les commerces');
    // Everything followed the study: nothing is left in the first project.
    await until(async () => (await text('[data-testid=study-results]')).includes('rapport.docx'), 'moved');
    await app.shot('b10-projet-etudes');
    await app.mustClick('Vitrines du quartier', NAV);
    await app.mustClick('Études', "document.querySelector('[role=tablist]')");
    await until(async () => (await text('[data-testid=project-team-studies]')).includes('Aucune étude dans ce projet'), 'nothing left');
  });

  it('with a chosen limit: a warning, more time in one click; stopped, it goes on for those who could not work', async () => {
    let release;
    busy = new Promise((r) => (release = r));
    const made = await app.api('/api/research', { question: 'Combien coûte une vitrine en ligne pour un petit commerce ?', level: 'quick', max_minutes: 1, team: ['researcher', 'finance', 'checker', 'writer'].map((role) => ({ role })) });
    await app.mustClick('Études', NAV);
    await app.mustClick('Études', "document.querySelector('[data-testid=study-run]')"); // the study left open is there: back to the list
    await until(() => app.ev("[...document.querySelectorAll('button')].some((b) => b.innerText.includes('Combien coûte une vitrine'))"), 'in the list');
    await app.ev("[...document.querySelectorAll('button')].find((b) => b.innerText.includes('Combien coûte une vitrine')).click(); true");
    await has('[data-testid=study-run]');
    const finance = made.study.team.find((m) => m.name === 'Finance').key;
    const state = () => app.ev(`document.querySelector('[data-testid=team] [data-member="${finance}"]')?.dataset.state`);
    await until(() => app.ev("!!document.querySelector('[data-testid=study-near]')"), 'warning before the limit', 50_000);
    expect(await text('[data-testid=study-near]')).toMatch(/Il reste \d+ s avant la limite que vous avez choisie\. Doivent encore travailler : Finance/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b9-etude-limite-proche');
    await press('[data-testid=study-extend]');
    await until(async () => (await text('[data-testid=time-card]')).includes('sur 11 min au plus'), 'extended');
    await app.mustClick('Arrêter', "document.querySelector('[data-testid=study-run] header')");
    await app.ev("[...document.querySelectorAll('[data-testid=study-run] [role=alertdialog] button')].at(-1).click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=study-run]').dataset.status === 'stopped'"), 'stopped', 20_000);
    expect(await state()).toBe('untreated');
    expect(await text('[data-testid=study-undone]')).toContain('N’ont pas pu travailler : ');
    expect(await text('[data-testid=report-card]')).toMatch(/Finance\s+Non traité/);
    expect(await text('[data-testid=journal]')).toMatch(/l’étude s’est arrêtée avant[\s\S]*rapport\.docx/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('b9-etude-a-continuer');
    release();
    busy = null;
    await press('[data-testid=study-continue]');
    await until(() => app.ev("document.querySelector('[data-testid=study-run]').dataset.status === 'done'"), 'finished', 60_000);
    expect(await state()).toBe('done');
    expect(await app.ev("!!document.querySelector('[data-testid=study-undone]')")).toBe(false);
    const { study } = await app.api(`/api/research/${made.study.id}`);
    expect(study.max_minutes).toBe(0);
    expect(study.markdown).not.toMatch(/non traitée|Non traité/);
    expect(study.events.at(-1).body).toContain('version 2');
    expect(study.events.filter((e) => e.kind === 'note' && e.author === 'researcher')).toHaveLength(1);
    await app.shot2('b9-etude-continuee');
    // Before it is deleted: what goes, and what stays.
    await app.mustClick('Supprimer', "document.querySelector('[data-testid=study-run] header')");
    const said = await text('[data-testid=study-run] [role=alertdialog]');
    expect(said).toMatch(/Effacés, sans retour possible : l’étude, son journal[\s\S]*Restent dans la Bibliothèque : « Combien coûte/);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.mustClick('Annuler', "document.querySelector('[data-testid=study-run] [role=alertdialog]')");
  }, 180_000);

  it('specialists are proposed for the subject; one created is accepted, kept at the end, tried and exported', async () => {
    const count = (sel) => app.ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    await press('[data-testid=studies-back]');
    await press('[data-testid=new-study-button]');
    // An answer that cannot be used: the basic team, and it is said.
    await app.fill('#st-q', 'Quels outils pour un petit jardin ?');
    await press('[data-testid=study-next]');
    await press('[data-testid=open-team]');
    await has('[data-testid=advice-said]');
    expect(await text('[data-testid=advice-said]')).toBe('La réponse du modèle n’était pas utilisable : voici l’équipe de base.');
    expect(await count('[data-testid=team-cards] [data-member]')).toBe(2);
    await app.mustClick('Retour', "document.querySelector('[data-testid=new-study]')");
    await app.fill('#st-q', 'Que planter dans un petit potager au printemps ?');
    await press('[data-testid=study-next]');
    // The two screens keep what was opened.
    if (!(await app.ev("!!document.querySelector('[data-testid=step-team]')"))) await press('[data-testid=open-team]');
    await has('[data-testid=advice]');
    expect(await app.ev("[...document.querySelectorAll('[data-testid=proposal]')].map((x) => x.dataset.kind)")).toEqual(['created', 'existing']);
    expect(await text('[data-testid=proposal]')).toMatch(/Conseiller potager[\s\S]*Créé pour cette étude[\s\S]*Pourquoi : Le sujet le demande\.[\s\S]*raterait : Les règles/);
    expect(await count('[data-testid=team-cards] [data-member]')).toBe(2); // nothing joins by itself
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('b11-specialistes-proposes');
    await press('[data-testid=proposal] [data-testid=proposal-add]');
    await until(async () => (await count('[data-testid=team-cards] [data-member=custom]')) === 1, 'accepted');
    await press('[data-testid=study-launch]');
    await until(() => app.ev("document.querySelector('[data-testid=study-run]')?.dataset.status === 'done'"), 'finished', 60_000);
    expect(await text('[data-testid=journal]')).toContain('Conseiller potager n’a pas traité toute sa méthode.');
    await press('[data-testid=keep-specialist]');
    await until(async () => (await count('[data-testid=keep-specialists]')) === 0, 'kept');
    await press('[data-testid=studies-back]');
    await press('[data-testid=my-specialists-open]');
    await until(async () => (await text('[data-testid=my-spec-list]')).includes('Conseiller potager'), 'in my specialists');
    expect(await app.ev(AUDIT)).toEqual([]);
    await press('[data-testid=my-spec-edit]');
    await has('[data-testid=spec-trial]');
    for (const i of [0, 1, 2]) {
      await app.ev(
        `(() => { const put = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; put(document.querySelectorAll('[data-testid=case-question]')[${i}], 'Quoi semer en mars, numéro ${i} ?'); return true; })()`
      );
      await app.ev(
        `(() => { const el = document.querySelectorAll('[data-testid=case-expected]')[${i}]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'radis'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`
      );
    }
    expect(await text('[data-testid=trial-cost]')).toContain('6 appels au modèle');
    await press('[data-testid=trial-run]');
    await has('[data-testid=trial-result]');
    expect(await text('[data-testid=trial-result]')).toContain('Il aide : 3 bonne(s) réponse(s) sur 3 avec lui, 0 sans lui.');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('b12-specialiste-essai');
    await press('[data-testid=spec-save]');
    await until(async () => (await text('[data-testid=my-spec-list]')).includes('Il aide'), 'result kept');
    const { specialists } = await app.api('/api/research/specialists');
    expect((await app.api(`/api/research/specialists/${specialists[0].id}/export`)).file.content).toContain('nom: Conseiller potager');
    await app.shot2('b13-mes-specialistes');
  }, 120_000);

  it('the library of sources keeps what was read, says where it was used, and deletes on request', async () => {
    const count = (sel) => app.ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    const made = await app.api('/api/research', {
      question: 'Que dit la note sur les jardins partagés du quartier ?',
      team: [{ role: 'researcher' }],
      level: 'quick',
      documents: [{ name: 'note-jardins.txt', content: 'Les jardins partagés du quartier ouvrent le samedi matin. '.repeat(8) }],
    });
    await until(async () => (await app.api(`/api/research/${made.study.id}`)).study.status === 'done', 'done', 60_000);
    // A fresh screen: the study list, wherever the last test left the section.
    await app.send('Page.reload');
    await app.ready();
    await app.mustClick('Études', NAV);
    await press('[data-testid=library-open]');
    await has('[data-testid=library-item]');
    const shown = await text('[data-testid=source-library]');
    expect(shown).toContain('note-jardins.txt');
    expect(shown).toContain('Privé : reste dans son projet');
    expect(shown).toContain('Utilisé dans ces études');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('b14-bibliotheque');
    const before = await count('[data-testid=library-item]');
    await press('[data-testid=library-item] [aria-label^="Supprimer"]');
    await has('[role=alertdialog]');
    expect(await text('[role=alertdialog]')).toContain('Ces études gardent leur copie');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.ev("[...document.querySelectorAll('[role=alertdialog] button')].at(-1).click(); true");
    await until(async () => (await count('[data-testid=library-item]')) === before - 1, 'deleted');
  }, 120_000);
});
