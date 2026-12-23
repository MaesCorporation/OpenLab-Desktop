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

const reply = async (r) => {
  const system = String(r.messages[0].content);
  const asked = String(r.messages.at(-1).content).split('# Ce qu’on te demande').at(-1);
  if (/fiche d’un spécialiste/.test(system))
    return 'NOM : Conseiller aides\nFAIT : Trouve les aides aux entreprises.\nMISSION : Cherche les aides publiques et leurs conditions. Dis leurs limites.';
  const who = /Tu es ([^,]+),/.exec(system)?.[1] || '';
  if (/recherches web courtes/.test(asked)) return 'petites entreprises réseaux sociaux région';
  if (who === 'Chercheur')
    return '- 42 % des commerces de la région publient chaque semaine [S1].\n- Une prestation coûte 350 euros par mois en moyenne [S2].\n- Aucun chiffre par ville n’a été trouvé.';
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

  it('one is created in three screens, with a proposed team', async () => {
    await press('[data-testid=new-study-button]');
    await has('[data-testid=step-subject]');
    await app.fill('#st-q', 'Comment les commerces de proximité utilisent-ils les réseaux sociaux ?');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b1-etude-sujet');
    await press('[data-testid=study-next]');
    await has('[data-testid=step-team]');
    expect(await app.ev("[...document.querySelectorAll('[data-testid=step-team] [data-member]')].map((x) => x.dataset.member)")).toEqual([
      'researcher',
      'analyst',
      'critic',
      'checker',
      'writer',
    ]);
    expect(await text('[data-testid=orchestrator]')).toContain('Simple');
    expect(await text('[data-testid=study-limits]')).toMatch(/Budget maximum[\s\S]*Durée maximum[\s\S]*gratuit, modèles locaux/);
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
    await press('[data-testid=study-next]');
    await has('[data-testid=step-launch]');
    expect(await text('[data-testid=step-launch]')).toContain('Équilibré');
    await app.shot('b5-etude-lancer');
    await press('[data-testid=study-launch]');
    await has('[data-testid=study-run]');
    await until(() => app.ev("document.querySelector('[data-testid=team] [data-member=analyst]')?.dataset.state === 'running'"), 'analyst at work', 30_000);
    expect(await app.ev("document.querySelector('[data-testid=team] [data-member=researcher]').innerText")).toMatch(/Terminé|En attente/);
    expect(await text('[data-testid=journal]')).toContain('Finance → Chercheur');
    expect(await text('[data-testid=sources]')).toContain('INSEE — Commerces et numérique');
    expect(await text('[data-testid=budget-card]')).toMatch(/0,00 €\s+sur/);
    expect(await text('[data-testid=time-card]')).toContain('au plus');
    expect(await text('[data-testid=report-card]')).toMatch(/Rapport en construction[\s\S]*Ce qui est établi[\s\S]*À venir/);
    expect(await app.ev(AUDIT)).toEqual([]);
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
    await press('[data-testid=open-report]');
    await has('[data-testid=study-report]');
    const report = await text('[data-testid=study-report]');
    for (const t of ['En bref', 'Ce qui est établi', 'Finance', 'Désaccords dans l’équipe', 'Sources', 'Limites de cette étude']) expect(report).toContain(t);
    expect(await app.ev("[...document.querySelectorAll('[data-testid=study-report] a')].map((a) => a.href)")).toContain('https://insee.invalid/commerces');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot('b8-rapport');
    await press('[data-testid=report-pdf]');
    await until(() => fs.readdirSync(pdfs).length > 0, 'pdf');
    const file = path.join(pdfs, fs.readdirSync(pdfs)[0]);
    await until(() => fs.statSync(file).size > 5000, 'pdf written');
    expect(fs.readFileSync(file).subarray(0, 5).toString()).toBe('%PDF-');
    await app.key('Escape');
    expect((await app.api('/api/artifacts')).artifacts[0].title).toContain('Comment les commerces');
  });

  it('joins a project, and a conclusion becomes a task the user still has to save', async () => {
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
    await app.shot('b10-projet-etudes');
  });
});
