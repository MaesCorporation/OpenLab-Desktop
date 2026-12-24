// « Je veux développer une app de santé », in the packaged app: questions with ticks, specialists offered, one skill and one MCP
// server at most for each, nothing sent nor installed without a click, the skill named in the report, then one part changed.
// The public catalogues are a server of this computer: no real network.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { fakeModel, serve } from '../proactive/helpers.mjs';
import { AUDIT } from './audit.mjs';
import { Driver, sleep, until } from './driver.mjs';

const asked = [];
// The spaces that hold a line together are spaces like the others.
const text = (sel) => app.ev(`(document.querySelector(${JSON.stringify(sel)})?.innerText || '').replaceAll('\\u00a0', ' ')`);
const all = (sel) => app.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((x) => x.innerText.replaceAll('\\u00a0', ' '))`);
const press = async (sel) => {
  await until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && !b.disabled; })()`), sel);
  await app.ev(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
};
const has = (sel) => until(() => app.ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel);
const NAV = "document.querySelector('nav')";
/** At the width of a computer and in a narrow window: nothing cut, nothing wider than the page. */
const shots = async (name, sel, themes = false) => {
  for (const w of [1440, 720]) {
    await app.size(w, 1000);
    await app.ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'start' }); true`);
    expect(await app.ev(AUDIT), `${name} ${w}`).toEqual([]);
    expect(await app.overflow(), `${name} ${w}`).toBeLessThanOrEqual(2);
    if (themes) await app.shot2(`sp-${name}-${w}`);
    else await app.shot(`sp-${name}-${w}`);
    if (themes) await app.theme('light');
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

const LAW = '« L’article 9 du RGPD protège les données de santé » [S1].';
const FR = {
  specialists: [
    { id: 'law', why: 'Les données de santé ont des règles à part.', miss: 'Les obligations avant la mise en ligne.' },
    { id: 'health', why: 'Les conseils doivent venir de sources reconnues.', miss: 'Les limites d’un conseil donné par une app.' },
    {
      name: 'Expert données de santé',
      does: 'Dit où et comment garder ces données.',
      gives: 'La liste des règles d’hébergement.',
      words: ['privacy', 'hosting'],
      mission: 'Dis quelles règles suivent les données de santé. Cite les textes.',
      method: ['Lister les données', 'Trouver les règles', 'Dire ce qui manque'],
      limits: 'Ne remplace pas un avocat.',
      why: 'L’app garde des mesures personnelles.',
      miss: 'Le choix de l’hébergeur.',
    },
  ],
  questions: [
    { q: 'Pour qui est cette app ?', answers: ['Grand public', 'Patients suivis', 'Soignants'] },
    { q: 'Dans quel pays sera-t-elle proposée ?', answers: ['France', 'Union européenne', 'Monde entier'] },
    { q: 'Quel niveau de détail ?', answers: ['Un résumé', 'Un rapport complet'] },
  ],
};
const EN = {
  specialists: [
    { id: 'law', why: 'Health data has rules of its own.', miss: 'What must be done before going online.' },
    { id: 'health', why: 'Advice must come from recognised sources.', miss: 'The limits of advice given by an app.' },
  ],
  questions: [
    { q: 'Who is this app for?', answers: ['General public', 'Patients', 'Carers'] },
    { q: 'In which country?', answers: ['France', 'European Union'] },
  ],
};
let model;
let catalogue;
let engine;
let app;

const reply = (r) => {
  const system = String(r.messages[0].content);
  const whole = r.messages.map((m) => m.content).join('\n');
  const last = whole.split(/# (?:Ce qu’on te demande|What you are asked)/).at(-1);
  if (/composer l’équipe/.test(system)) return JSON.stringify(FR);
  if (/put together the team/.test(system)) return JSON.stringify(EN);
  if (/recherches? web courtes/.test(last)) return 'règles application santé';
  if (/avec sa liste de contrôle/.test(last)) return '1 : OUI\n2 : OUI\n3 : NON, la date manque\n4 : OUI';
  if (/La partie telle qu’elle est/.test(last)) return 'Demandez un avis avant la mise en ligne [S1].';
  if (/Compare chaque phrase/.test(last)) return [...last.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]} : OUI`).join('\n');
  if (/En bref/.test(last)) return 'Une app de santé garde des données protégées par la loi [S1]. Il faut un hébergeur adapté [S1].';
  return LAW;
};

const skill = (slug, summary, downloads) => ({ slug, displayName: slug, summary, ownerHandle: 'auteur', downloads, canonicalUrl: `/auteur/skills/${slug}` });
const SKILLS = [
  skill('legal-runner', 'Legal compliance checks with a program', 900),
  skill('legal-method', 'A method to read law and legal texts', 40),
  skill('medical-sources', 'How to weigh medical and clinical sources', 70),
  skill('privacy-notes', 'Notes on privacy and hosting', 5),
];
// One word of the trade alone, or paid by the call: never offered.
SKILLS.push(skill('health-of-code', 'The health of a program', 9000));
const active = { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } };
const SERVERS = [
  {
    server: {
      name: 'io.example/privacy-atlas',
      description: 'Privacy and hosting rules by country',
      version: '1.0.0',
      remotes: [{ type: 'streamable-http', url: 'https://atlas.invalid/mcp' }],
    },
    _meta: active,
  },
  {
    server: {
      name: 'io.example/legal-paid',
      description: 'Legal and law texts, pay-per-call in USDC',
      version: '1.0.0',
      packages: [{ registryType: 'npm', identifier: '@example/legal-paid', version: '1.0.0' }],
    },
    _meta: active,
  },
  {
    server: {
      name: 'io.example/legal-texts',
      description: 'Legal texts and case law, read only',
      version: '1.0.0',
      packages: [{ registryType: 'npm', identifier: '@example/legal-texts', version: '1.0.0', environmentVariables: [] }],
    },
    _meta: active,
  },
  {
    server: {
      name: 'io.example/medical-library',
      description: 'Medical and clinical articles',
      version: '1.0.0',
      packages: [
        {
          registryType: 'npm',
          identifier: '@example/medical',
          version: '1.0.0',
          environmentVariables: [{ name: 'LIBRARY_KEY', isRequired: true, isSecret: true }],
        },
      ],
    },
    _meta: active,
  },
];
async function stand(req, res) {
  const u = new URL(req.url, 'http://x');
  asked.push(decodeURIComponent(`${u.pathname}${u.search}`));
  const json = (o) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
  const q = u.searchParams.get('q') || u.searchParams.get('search') || '';
  if (u.pathname.endsWith('/search')) return json({ results: SKILLS.filter((s) => q.split(' ').some((w) => s.summary.toLowerCase().includes(w))) });
  if (u.pathname.endsWith('/servers')) return json({ servers: SERVERS.filter((s) => s.server.name.includes(q)) });
  if (u.pathname.endsWith('/scan')) return json({ security: { status: 'clean', hasScanResult: true } });
  if (u.pathname.endsWith('/download')) {
    const slug = u.searchParams.get('slug');
    const zip = new JSZip();
    zip.file(
      'SKILL.md',
      `---\nname: ${slug}\ndescription: ${SKILLS.find((s) => s.slug === slug).summary}\n---\n\nCOMMENCE PAR LA RÈGLE GÉNÉRALE, puis ses exceptions.\n`
    );
    if (slug === 'legal-runner') zip.file('scripts/run.mjs', 'console.log(1)');
    return res.writeHead(200, { 'Content-Type': 'application/zip' }).end(await zip.generateAsync({ type: 'nodebuffer' }));
  }
  const slug = u.pathname.split('/').at(-1);
  return json({ skill: { slug }, owner: { handle: 'auteur' }, latestVersion: { version: '1.0.0' }, moderation: null });
}

const ask = async (subject) => {
  await press('[data-testid=new-study-button]');
  await has('[data-testid=step-subject]');
  await app.fill('#st-q', subject);
  await press('[data-testid=study-next]');
  await has('[data-testid=step-launch]');
  await has('[data-testid=advice-questions]');
};

describe('specialists of a study, with what they can work with', () => {
  beforeAll(async () => {
    model = await fakeModel(reply);
    catalogue = await serve(stand);
    engine = await serve((_req, res) =>
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          results: [
            {
              title: 'Guide des applications de santé',
              url: 'https://guide.invalid/sante',
              content: 'L’article 9 du RGPD protège les données de santé. Il faut un hébergeur adapté.',
            },
          ],
        })
      )
    );
    app = new Driver({ env: { OPENLAB_CATALOG_URL: `http://127.0.0.1:${catalogue.address().port}` } });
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
    await app.send('Page.reload');
    await app.ready();
    await app.size(1440, 1000);
    await app.mustClick('Études', NAV);
    await has('[data-testid=studies]');
  }, 120_000);
  afterAll(async () => {
    await app?.dispose();
    await model?.close();
    for (const s of [catalogue, engine]) {
      s?.closeAllConnections();
      s?.close();
    }
  });

  it('three questions with ticks, never in the way: one click still starts', async () => {
    await ask('Je veux développer une app de santé');
    expect(await text('[data-testid=advice-questions]')).toMatch(
      /Préciser votre demande\s+\(facultatif\)[^]*Pour qui est cette app \?[^]*Grand public[^]*Sans réponse, l’étude suppose : Grand public\./
    );
    expect(await text('[data-testid=study-launch]')).toBe('Lancer sans répondre');
    expect(await app.ev("document.querySelector('[data-testid=study-launch]').disabled")).toBe(false);
    await shots('questions', '[data-testid=launch-subject]', true);
    await app.ev("[...document.querySelectorAll('[data-testid=advice-questions] label')].find((l) => l.innerText.includes('Patients suivis')).click(); true");
    await until(async () => (await text('[data-testid=study-launch]')) === 'Lancer', 'an answer was given');
    expect(await text('[data-testid=advice-questions]')).not.toContain('Sans réponse, l’étude suppose : Grand public');
  });

  it('each specialist says its task; nothing left before the button, which names everyone it contacts', async () => {
    await press('[data-testid=open-team]');
    await has('[data-testid=advice]');
    const cards = await all('[data-testid=proposal]');
    expect(cards.map((c) => c.split('\n')[0])).toEqual(['Droit et démarches', 'Santé du quotidien', 'Expert données de santé']);
    expect(cards[2]).toContain('Dit où et comment garder ces données.');
    await has('[data-testid=extras-search]');
    const said = await text('[data-testid=team-extras]');
    for (const who of ['ClawHub', 'registre MCP', 'GitHub', 'Aucun serveur trouvé n’est contacté']) expect(said, who).toContain(who);
    expect(said).toMatch(/Seuls ces mots partiront[^]*legal, law, compliance, health, medical, clinical, privacy, hosting/);
    expect(asked).toEqual([]);
    expect(await app.ev("document.querySelectorAll('[data-testid=extra-add]').length")).toBe(0);
    await shots('avant-recherche', '[data-testid=advice]');
  });

  it('one skill and one server at most for each; one with a program is not offered; only the words shown left', async () => {
    await press('[data-testid=extras-search]');
    await until(async () => (await all('[data-testid=extras]')).length === 3, 'found for the three');
    const lines = await all('[data-testid=proposal] [data-testid=extras]');
    expect(lines[0]).toMatch(
      /Skill : legal-method \(externe, non testé\) ·\s*Ajouter\s*A method to read law and legal texts\s*MCP : legal-texts \(externe, non testé\) ·\s*Ajouter\s*Legal texts and case law, read only/
    );
    expect(lines[1]).toMatch(/Skill : medical-sources[^]*MCP : medical-library \(externe, non testé, demande une clé\)/);
    // A remote one says where it is, and waits for its own click.
    expect(lines[2]).toMatch(/Skill : privacy-notes[^]*MCP : privacy-atlas \(externe, non testé\)[^]*Service à distance : atlas\.invalid ·\s*Tester/);
    for (const l of lines) for (const kind of ['Skill', 'MCP']) expect(l.split(`${kind} :`).length).toBeLessThanOrEqual(2);
    expect(lines.join()).not.toMatch(/legal-runner|legal-paid|health-of-code|sûr|vérifié/);
    const sent = asked.filter((a) => /[?&](?:q|search)=/.test(a)).flatMap((a) => /[?&](?:q|search)=([^&]*)/.exec(a)[1].split(/[+ ]/));
    expect([...new Set(sent)].sort()).toEqual(['clinical', 'compliance', 'health', 'hosting', 'law', 'legal', 'medical', 'privacy']);
    expect(asked.join('\n')).not.toMatch(/npmjs|santé|sante|patient|développer|app de/i);
    expect((await app.api('/api/bootstrap')).skills.filter((s) => s.external)).toEqual([]);
    await shots('proposes', '[data-testid=advice]', true);
  });

  it('a remote server is called by its own button only, which names it and its address', async () => {
    expect(await app.ev("document.querySelector('[data-testid=extra-test]').getAttribute('aria-label')")).toBe('Tester privacy-atlas : appelle atlas.invalid');
    await press('[data-testid=extra-test]');
    await until(
      async () => /privacy-atlas \(externe, n’a pas répondu, ou n’a rien à lire\)/.test((await all('[data-testid=proposal] [data-testid=extras]'))[2]),
      'its answer',
      30_000
    );
  });

  it('a skill in two clicks, after its files were shown; a server is added stopped', async () => {
    await press('[data-testid=proposal] [data-testid=extra-add]');
    await has('[data-testid=skill-preview]');
    expect(await text('[data-testid=skill-preview]')).toContain('legal-method');
    expect((await app.api('/api/bootstrap')).skills.filter((s) => s.external)).toEqual([]);
    await shots('apercu', '[data-testid=skill-preview]');
    await press('[data-testid=skill-install]');
    await until(async () => /Skill : legal-method \(installé\) ·\s*Retirer/.test(await text('[data-testid=proposal] [data-testid=extras]')), 'attached');
    await press('[data-testid=proposal] [data-testid=extra-add]');
    await has('[data-testid=server-preview]');
    await press('[data-testid=server-add]');
    await until(
      async () => /MCP : legal-texts \(installé, arrêté\) ·\s*Démarrer\s*Retirer/.test(await text('[data-testid=proposal] [data-testid=extras]')),
      'the server, stopped'
    );
    await shots('ajoutes', '[data-testid=advice]');
    await press('[data-testid=proposal] [data-testid=proposal-add]');
    await until(() => app.ev("!!document.querySelector('[data-testid=team-cards] [data-member=law] [data-testid=extras]')"), 'in the team');
    expect(await text('[data-testid=team-cards] [data-member=law]')).toMatch(
      /Droit et démarches[^]*Skill : legal-method \(installé\)[^]*MCP : legal-texts \(installé, arrêté\) ·\s*Démarrer/
    );
    await shots('equipe', '[data-testid=step-team]');
  });

  it('the report names the skill, the answers and the hypotheses; the skill went to that specialist alone', async () => {
    await press('[data-testid=study-launch]');
    await has('[data-testid=study-run]');
    await until(() => app.ev("document.querySelector('[data-testid=study-run]').dataset.status === 'done'"), 'finished', 60_000);
    await press('[data-testid=open-report]');
    await has('[data-testid=study-report]');
    const report = await text('[data-testid=study-report]');
    expect(report).toMatch(/Pour qui est cette app \? Patients suivis[^]*Dans quel pays sera-t-elle proposée \? France \(hypothèse/);
    expect(report).toContain('Droit et démarches a travaillé avec ce skill installé, écrit par quelqu’un d’autre : « legal-method ».');
    expect(report).toContain('sans le serveur MCP « legal-texts »');
    expect(report).toContain('Contrôles propres aux spécialistes');
    const reads = model.seen.map((r) => r.messages.map((m) => m.content).join('\n')).filter((m) => m.includes('COMMENCE PAR LA RÈGLE'));
    expect(reads.length).toBeGreaterThan(0);
    for (const r of reads) expect(r).toContain('Tu es Droit et démarches,');
    await shots('rapport', '[data-testid=study-report]');
    await app.key('Escape');
  });

  it('a change asked on the finished report: that part alone, the others are the same to the letter', async () => {
    const [{ id }] = (await app.api('/api/research')).studies;
    const before = (await app.api(`/api/research/${id}`)).study;
    await app.fill('[data-testid=study-say]', 'Raccourcis la partie En bref');
    await app.ev("document.querySelector('[data-testid=study-say]').closest('form').requestSubmit(); true");
    await until(
      async () => (await app.api(`/api/research/${id}`)).study.report.sections.find((x) => x.key === 'brief').body.startsWith('Demandez un avis'),
      'changed',
      60_000
    );
    await until(() => app.ev("document.querySelector('[data-testid=study-run]').dataset.status === 'done'"), 'finished', 60_000);
    const after = (await app.api(`/api/research/${id}`)).study;
    const others = (s) => s.report.sections.filter((x) => x.key !== 'brief').map((x) => [x.key, x.body]);
    expect(others(after)).toEqual(others(before));
    await until(async () => (await text('[data-testid=journal]')).includes('Le reste du rapport n’a pas bougé'), 'said in the journal');
    await shots('change', '[data-testid=journal]');
  });

  it('the same screens in English', async () => {
    await speak('en');
    await app.mustClick('Studies', NAV);
    if (!(await app.ev("!!document.querySelector('[data-testid=new-study-button]')")))
      await app.mustClick('Studies', "document.querySelector('[data-testid=study-run]')");
    asked.length = 0;
    await ask('I want to develop a health app');
    expect(await text('[data-testid=study-launch]')).toBe('Start without answering');
    await shots('en-questions', '[data-testid=launch-subject]');
    await press('[data-testid=open-team]');
    await has('[data-testid=extras-search]');
    // What is installed comes without the network.
    expect(await text('[data-testid=proposal] [data-testid=extras]')).toMatch(/Skill: legal-method \(installed\)/);
    await sleep(300);
    expect(asked).toEqual([]);
    await press('[data-testid=extras-search]');
    await until(async () => (await text('[data-testid=team-extras]')).includes('Words sent to'), 'searched');
    await until(async () => (await all('[data-testid=proposal] [data-testid=extras]')).join().includes('asks for a key'), 'offers');
    await shots('en-proposes', '[data-testid=advice]');
    expect((await text('[data-testid=step-launch]')).replaceAll('Modèle de test', '')).not.toMatch(/[éèàç]|installé|Ajouter/);
  });
});
