// The real application, with a real model, from the need to the result, as a person would: every button of the way is pressed.
// Each step says what it did, and a picture is kept. Nothing is called good that was not played.
//
//   OPENLAB_E2E_BINARY=<application> node tests/bench/parcours.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//        [--clicks 1]  how many gaps are corrected at each place
//        [--only salles,budget,jouet,boulangerie,sante,limites] [--minutes 45]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string', default: '' },
    minutes: { type: 'string', default: '45' },
    clicks: { type: 'string', default: '1' },
  },
});
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY || '');
const { Driver, sleep } = await import('../e2e/driver.mjs');
const NEEDS = {
  salles: ['Gérer les réservations de salles d’une association', 'atelier'],
  budget: ['Suivre mes dépenses avec un budget', 'atelier'],
  jouet: ['Que dois-je respecter pour vendre un jouet en ligne ?', 'deep'],
  boulangerie: ['Un business plan pour une boulangerie', 'deep'],
  sante: ['Une appli pour suivre sa santé : étude, business plan, présentation, puis maquette', 'project'],
};
// Requests that were never used while the code was written: --only livres,heures…
Object.assign(NEEDS, {
  livres: ['Gérer les emprunts de livres d’une petite bibliothèque de quartier', 'atelier'],
  heures: ['Suivre les heures de bénévolat de chaque personne d’un club', 'atelier'],
  toilettage: ['Planifier les rendez-vous d’un salon de toilettage pour chiens', 'atelier'],
  vehicules: ['Suivre l’entretien de mes véhicules et ce que cela me coûte', 'atelier'],
  traiteur: ['Organiser les commandes d’un petit traiteur et leurs livraisons', 'atelier'],
  frais: ['Suivre les notes de frais d’une équipe, avec un plafond par mois et par personne', 'atelier'],
});
fs.mkdirSync(o.out, { recursive: true });

function tour(name) {
  const app = new Driver();
  app.shots = path.resolve(o.out, 'ecrans');
  const steps = [];
  let clicks = 0;
  let shot = 0;
  const has = (s) => app.ev(`!!document.querySelector(${JSON.stringify(s)})`);
  const text = (s) => app.ev(`document.querySelector(${JSON.stringify(s)})?.innerText || ''`);
  const press = async (s) => {
    const ok = await app.ev(
      `(() => { const e = document.querySelector(${JSON.stringify(s)}); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; })()`
    );
    if (!ok) throw new Error(`rien à presser : ${s}`);
    clicks++;
    await sleep(500);
  };
  const until = async (what, why, minutes = Number(o.minutes)) => {
    const end = Date.now() + minutes * 60_000;
    while (Date.now() < end) {
      if (await what()) return;
      await sleep(2000);
    }
    throw new Error(`trop long : ${why}`);
  };
  const step = async (said, work) => {
    const at = Date.now();
    let why = '';
    let more = '';
    try {
      more = (await work()) || '';
    } catch (err) {
      why = String(err.message || err).slice(0, 300);
    }
    const file = `${name}-${String(++shot).padStart(2, '0')}`;
    await app.shot(file).catch(() => {});
    steps.push({
      said,
      ok: !why,
      ...(why ? { why } : {}),
      ...(more ? { more: String(more).slice(0, 600) } : {}),
      s: Math.round((Date.now() - at) / 1000),
      clicks,
      shot: `${file}.png`,
    });
    console.log(`${why ? 'ÉCHEC' : 'ok'} ${name} | ${said}${why ? ` | ${why}` : ''}${more ? ` | ${String(more).slice(0, 160)}` : ''}`);
    return !why;
  };
  const study = async () => {
    const { studies } = await app.api('/api/research');
    return studies[0] && (await app.api(`/api/research/${studies[0].id}`)).study;
  };
  const connect = async (url = o.url) => {
    const saved = await app.api('/api/providers', { id: 'bench', name: 'Bench', type: 'ollama', base_url: url, enabled: true, config: { kind: 'local' } });
    if (saved.error) throw new Error(saved.error);
  };
  return { app, steps, has, text, press, until, step, study, connect, clicks: () => clicks, reset: () => (clicks = 0) };
}
const open = async (t) => {
  await t.app.start();
  await t.app.welcome();
  await t.app.size(1280, 800);
  await t.app.theme('light');
  await t.connect();
  const { settings } = await t.app.api('/api/bootstrap');
  await t.app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: `bench:${o.model}` } });
  await t.app.send('Page.reload');
  await t.app.ready();
  await t.app.mustClick('Études');
  await sleep(800);
  t.reset();
};
/** From the need to the launch: the entry is the one its words point to, a question is answered, and it starts. */
async function launch(t, need, entry) {
  await t.step('écrire le besoin : la bonne entrée est proposée', async () => {
    await t.app.fill('[data-testid=need]', need);
    await sleep(300);
    const got = await t.app.ev("document.querySelector('input[name=entry]:checked')?.value");
    if (got !== entry) throw new Error(`entrée proposée : ${got}`);
  });
  await t.step('continuer : les questions du modèle', async () => {
    await t.press('[data-testid=start-go]');
    await sleep(1500);
    await t.until(async () => !(await t.has('[data-testid=questions-busy]')), 'les questions', 4);
    return t.text('[data-testid=advice-questions]');
  });
  if (await t.has('[data-testid=advice-questions] label')) await t.step('répondre à une question', () => t.press('[data-testid=advice-questions] label'));
  await t.step('voir qui fait le travail, puis fermer', async () => {
    await t.press('[data-testid=who-works-open]');
    const said = await t.text('[data-testid=who-panel]');
    await t.app.shot(`${entry}-panneau`);
    await t.press('[data-testid=who-works-open]');
    return said.replace(/\s+/g, ' ');
  });
  return t.step('lancer', async () => {
    await t.press('[data-testid=study-launch]');
    await sleep(1500);
    // A second series may come: answered by the launch itself.
    await t.until(async () => (await t.has('[data-testid=study-launch]:not([disabled])')) || (await t.study()), 'le départ', 3);
    if (!(await t.study())) await t.press('[data-testid=study-launch]');
    await t.until(async () => Boolean(await t.study()), 'le départ', 3);
    return `${t.clicks()} clics depuis l’accueil`;
  });
}
const over = async (t) => ['done', 'stopped'].includes((await t.study())?.status);
const page = (t) =>
  t.step('le bilan d’une page et le coût', async () => {
    if (!(await t.has('[data-testid=study-bilan]'))) throw new Error('pas de bilan');
    await t.press('[data-testid=study-cost] summary');
    return t.text('[data-testid=study-bilan]');
  });
const again = (t) =>
  t.step('fermer OpenLab, le rouvrir, et retrouver le travail', async () => {
    await t.app.quit?.();
    await t.app.start();
    await t.app.ready();
    await t.app.mustClick('Études');
    await sleep(1000);
    const said = await t.text('[data-testid=study-list]');
    if (!said) throw new Error('la liste est vide');
    await t.press('[data-study]');
    await sleep(1000);
    return said.replace(/\s+/g, ' ');
  });

async function workshop(t, need) {
  if (!(await launch(t, need, 'atelier'))) return;
  if (
    !(await t.step('la fiche à valider', async () => {
      await t.until(async () => t.has('[data-testid=app-sheet], [data-testid=app-agree]'), 'la fiche');
      return t.text('[data-testid=app-real]');
    }))
  )
    return;
  for (let n = 0; n < Number(o.clicks) && (await t.has('[data-testid=app-real] [data-do=mend]')); n++)
    await t.step('un écart sur la fiche : « Corriger »', async () => {
      await t.press('[data-testid=app-real] [data-do=mend]');
      // The code may find the rule at once: what counts is what it says at the end.
      await t.until(
        async () => {
          const b = (await t.study()).report.build;
          return !b.want && (b.changed?.length > 0 || b.note);
        },
        'la fiche corrigée',
        15
      );
      await sleep(1500);
      return `${await t.text('[data-testid=sheet-changed]')} ${await t.text('[data-testid=sheet-note]')}`;
    });
  if (
    !(await t.step('construire', async () => {
      const box = "[...document.querySelectorAll('[data-testid=app-network] input, input[data-testid=app-network]')]";
      await t.app.ev(`${box}.forEach((x) => { if (!x.checked) x.click(); }); true`);
      await t.press('[data-testid=app-agree]');
      await sleep(3000);
      await t.until(() => over(t), 'la construction');
      const { application: a } = await t.study();
      return `complète : ${a?.complete} ; ${(a?.missing || []).join(' ; ')}`;
    }))
  )
    return;
  for (let n = 0; n < Number(o.clicks) && (await t.has('[data-testid=app-gaps] [data-do=mend]')); n++)
    await t.step('un écart après la construction : « Corriger »', async () => {
      await t.press('[data-testid=app-gaps] [data-do=mend]');
      await sleep(4000);
      await t.until(() => over(t), 'la correction');
      return t.text('[data-testid=app-mended]');
    });
  if (await t.has('[data-testid=app-gaps] [data-do=meant]'))
    await t.step('« C’est voulu »', async () => {
      const n = (await t.study()).application.gaps.length;
      await t.press('[data-testid=app-gaps] [data-do=meant]');
      await sleep(1500);
      const left = (await t.study()).application.gaps.length;
      if (left !== n - 1) throw new Error(`${n} écarts avant, ${left} après`);
    });
  await t.step('ouvrir l’application, puis l’arrêter', async () => {
    if (!(await t.has('[data-testid=app-open]:not([disabled])'))) throw new Error('rien à ouvrir');
    await t.press('[data-testid=app-open]');
    await t.until(async () => (await t.study()).application.running, 'son ouverture', 2);
    await t.until(async () => t.has('[data-testid=app-stop]'), 'le bouton « Arrêter »', 1);
    await t.press('[data-testid=app-stop]');
  });
  await t.step('demander un changement en une phrase', async () => {
    await t.app.fill('[data-testid=app-wish]', 'ajoute un numéro de téléphone');
    await sleep(300);
    await t.press('[data-testid=app-ask]');
    await t.until(async () => (await t.study()).awaiting === 'sheet', 'la fiche changée', 15);
    await sleep(1000);
    const said = `${await t.text('[data-testid=sheet-changed]')} ${await t.text('[data-testid=sheet-note]')}`;
    await t.press('[data-testid=app-agree]');
    await sleep(3000);
    await t.until(() => over(t), 'la nouvelle version');
    const s = await t.study();
    return `${said} → version ${s.application.version}, ${s.application.mended?.ok === false ? 'ancienne gardée' : 'nouvelle'}`;
  });
  await page(t);
  await again(t);
}
async function deep(t, need) {
  if (!(await launch(t, need, 'deep'))) return;
  await t.step('mettre en pause, puis reprendre', async () => {
    await sleep(8000);
    const { id } = await t.study();
    await t.app.api(`/api/research/${id}/pause`, {}, 'POST');
    await t.until(async () => (await t.study()).status === 'paused', 'la pause', 3);
    await t.app.api(`/api/research/${id}/start`, {}, 'POST');
    await t.until(async () => (await t.study()).status === 'running', 'la reprise', 1);
  });
  if (
    !(await t.step('le travail va à sa fin', async () => {
      await t.until(() => over(t), 'l’étude');
      const s = await t.study();
      return `${s.status} ; ${s.files.map((f) => f.name).join(', ')} ; ${s.events
        .filter((e) => e.kind === 'error')
        .map((e) => e.body)
        .join(' | ')}`;
    }))
  )
    return;
  await t.step('les fichiers remis existent', async () => {
    const s = await t.study();
    const files = [...s.files.map((f) => f.name), ...(s.outcomes || []).flatMap((x) => x.files.map((f) => f.name)), ...s.results.kept];
    if (!files.length && !s.markdown) throw new Error('rien n’a été remis');
    return files.join(', ') || `rapport de ${s.markdown.length} caractères`;
  });
  await page(t);
  await again(t);
}
async function project(t, need) {
  if (!(await launch(t, need, 'project'))) return;
  if (!(await t.step('l’étude', () => t.until(() => over(t), 'l’étude')))) return;
  for (let n = 1; n < 5; n++) {
    await sleep(1500);
    if (!(await t.has('[data-testid=path-next]'))) break;
    const name = await t.text('[data-testid=path-next]');
    const ok = await t.step(name, async () => {
      const { path: was } = await t.study();
      const at = async () => (await t.study()).path.steps.find((x) => x.recipe === was.next);
      await t.press('[data-testid=path-next]');
      const stood = async (l) => l.includes((await at()).state);
      await t.until(async () => !(await stood(['waiting'])), 'le départ', 2);
      await t.until(async () => stood(['done', 'part', 'failed', 'sheet']), name);
      if (await stood(['sheet'])) {
        await sleep(1500);
        await t.app.shot(`sante-fiche-${n}`);
        await t.press('[data-testid=sheet-validate], [data-testid=app-agree]');
        await sleep(3000);
        await t.until(async () => stood(['done', 'part', 'failed']), name);
      }
      if (await stood(['failed'])) throw new Error('étape pas aboutie');
      const s = (await t.app.api(`/api/research/${(await at()).id}`)).study;
      return `${s.path.steps.map((x) => `${x.name} : ${x.state}`).join(', ')} ; ${s.results.kept.join(', ')} ${s.events
        .filter((e) => e.kind === 'error')
        .map((e) => e.body)
        .join(' | ')}`;
    });
    if (!ok) break;
  }
  await t.step('corriger un chiffre : les étapes qui le disent sont signalées', async () => {
    const s = await t.study();
    const home = s.path.steps[0].id;
    const { facts } = await t.app.api(`/api/research/${s.path.steps[1].id}/facts`);
    for (const f of facts.filter((x) => typeof x.value === 'number').slice(0, 12)) {
      await t.app.api(`/api/research/${home}/fact`, { n: f.n, value: f.value * 2 + 1, why: 'Vérifié' });
      const due = (await t.study()).path.steps.filter((x) => x.due).map((x) => x.name);
      if (due.length) return `${f.text || f.n} → ${due.join(', ')}`;
    }
    throw new Error('aucune étape signalée');
  });
  await page(t);
  await again(t);
}
/** Without a model, then with one that says its free limit is reached. */
async function limits(t) {
  await t.app.start();
  await t.app.welcome();
  await t.app.size(1280, 800);
  await t.app.mustClick('Études');
  await sleep(800);
  await t.step('sans modèle : on propose d’en ajouter un', async () => {
    await t.app.fill('[data-testid=need]', NEEDS.jouet[0]);
    await t.press('[data-testid=start-go]');
    await sleep(1000);
    if (!(await t.has('[data-testid=study-add-model]'))) throw new Error('aucun bouton pour ajouter un modèle');
    return t.text('[data-testid=study-no-model]');
  });
  const server = http.createServer((q, r) => {
    const list = q.url.endsWith('/api/tags') || q.url.endsWith('/models');
    r.writeHead(list ? 200 : 429, { 'Content-Type': 'application/json' });
    r.end(JSON.stringify(list ? { data: [{ id: 'grand-modele:free' }] } : { error: { message: 'Rate limit exceeded: free-models-per-day', code: 429 } }));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  await t.step('limite gratuite atteinte : dit simplement, sans perdre le travail', async () => {
    await t.app.api('/api/providers', {
      id: 'gratuit',
      name: 'Gratuit',
      type: 'openai-compat',
      base_url: `http://127.0.0.1:${server.address().port}`,
      enabled: true,
      api_key: 'essai',
      config: {},
    });
    const made = await t.app.api('/api/research', {
      question: NEEDS.jouet[0],
      level: 'quick',
      team: [
        { role: 'researcher', model: 'gratuit:grand-modele:free' },
        { role: 'writer', model: 'gratuit:grand-modele:free' },
      ],
      use: { web: false },
    });
    if (made.error) throw new Error(made.error);
    await t.until(async () => ['done', 'stopped', 'paused'].includes((await t.study()).status), 'l’arrêt', 8);
    const s = await t.study();
    return `${s.status} ; ${s.note} ; ${s.events
      .filter((e) => e.kind === 'error')
      .map((e) => e.body)
      .slice(0, 2)
      .join(' | ')}`;
  });
  server.close();
}

const names = o.only ? o.only.split(',') : [...Object.keys(NEEDS), 'limites'];
for (const name of names) {
  const t = tour(name);
  const [need, entry] = NEEDS[name] || [];
  try {
    if (name === 'limites') await limits(t);
    else {
      await open(t);
      await { atelier: workshop, deep, project }[entry](t, need);
    }
  } catch (err) {
    t.steps.push({ said: 'arrêt du parcours', ok: false, why: err.message, clicks: t.clicks() });
    console.log(`ÉCHEC ${name} | ${err.message}`);
  }
  const last = await t.study().catch(() => null);
  fs.writeFileSync(
    path.join(o.out, `${name}.json`),
    `${JSON.stringify({ name, need, entry, model: o.model, at: new Date().toISOString(), steps: t.steps, errors: t.app.errors, measure: last?.measure, study: last }, null, 1)}\n`
  );
  await t.app.dispose().catch((err) => console.error(err.message));
}
