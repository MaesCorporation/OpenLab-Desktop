// An application made without the closed box nor the registry of npm: the programs are run by the Node of the tests, in a folder
// of theirs, and the screens are a page of one line. What the box and a real window change is in tests/e2e/application.test.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const run = (folder, args, { heard = () => {}, signal } = {}) =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, args, { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'], signal });
    let output = '';
    const take = (d) => {
      output += d;
      heard(String(d));
    };
    p.stdout.setEncoding('utf8').on('data', take);
    p.stderr.setEncoding('utf8').on('data', take);
    p.on('error', () => {});
    p.on('close', (c) => resolve({ status: c === 0 ? 'succeeded' : 'failed', output }));
  });

/** @param {{closed?:string, local?:boolean, packages?:boolean}} o  packages: false leaves the real answer of `missing()` */
export function without(o = {}) {
  const runs = [];
  const sandbox = {
    settings: () => ({ enabled: true }),
    check: async () => ({ ok: !o.closed, why: o.closed || '' }),
    localOnly: () => Boolean(o.local),
    door: '',
    boxOf: () => 'box',
    _container: () => 'box',
    project: async ({ folder, args, hosts, heard, signal }) => {
      const what = args[1];
      runs.push({ what, files: args.slice(2), hosts });
      const say = (x) => (heard(`${JSON.stringify(x)}\n`), { status: 'succeeded', output: '' });
      if (what === 'install') return say({ installed: 20, fetched: hosts.length ? 20 : 0, scripts: [] });
      if (what === 'build') {
        const dist = path.join(folder, 'application', 'dist');
        fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
        fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>x</title>');
        return say({ built: 1 });
      }
      return run(folder, args, { heard, signal });
    },
  };
  const launch = ({ folder, args, serve, signal }) =>
    new Promise((resolve) => {
      const proc = spawn(process.execPath, args, { cwd: folder, stdio: ['pipe', 'pipe', 'pipe'] });
      signal?.addEventListener('abort', () => proc.kill(), { once: true });
      proc.on('close', () => resolve({ stopped: '' }));
      serve({ proc, stop: () => proc.kill() });
    });
  return { runs, options: { sandbox, launch, window: null, ...(o.window ? { window: o.window } : {}), openFolder: o.openFolder || null } };
}

/** Two linked tables and what the business does with them, as a model answers. */
export const LOANS = {
  name: 'Prêts de matériel',
  goal: 'Savoir qui a emprunté quoi, et quand cela revient.',
  tables: [
    { one: 'matériel', many: 'matériels', fields: [{ label: 'Nom', type: 'text', required: true }, { label: 'État', type: 'choice', choices: ['Bon', 'À réparer'] }] },
    {
      one: 'prêt',
      many: 'prêts',
      fields: [
        { label: 'Matériel', type: 'link', to: 'matériels', required: true },
        { label: 'Emprunteur', type: 'text', required: true },
        { label: 'Sortie', type: 'date', required: true },
        { label: 'Retour prévu', type: 'date' },
        { label: 'Suivi', type: 'choice', choices: ['Sorti', 'Rendu'] },
      ],
    },
  ],
  screens: [{ title: 'Accueil', kind: 'home' }, { title: 'Calendrier', kind: 'agenda', table: 'prêts' }],
  roles: [],
  out: ['Envoyer des rappels'],
};
export const LOANS_BUSINESS = {
  rules: [{ table: 'prêts', label: 'Retour après sortie', how: 'retour_prevu ne peut pas être avant sortie' }],
  computed: [{ table: 'prêts', label: 'Jours de retard', type: 'number', how: 'jours depuis retour_prevu si suivi vaut Sorti' }],
  actions: [{ table: 'prêts', label: 'Marquer rendu', how: 'suivi devient Rendu' }],
  indicators: [{ label: 'Prêts en retard', type: 'number', how: 'prêts sortis dont retour_prevu est passé' }],
};
const lent = (sortie, retour_prevu) => ({ materiel: 1, emprunteur: 'Camille', sortie, retour_prevu });
/** What it must accept and refuse, as someone who was not shown the rules writes it. */
export const REAL = [
  { said: 'Un prêt d’une semaine', table: 'prets', record: lent('2026-06-15', '2026-06-22'), others: { materiels: [{ id: 1 }] }, refused: false },
  { said: 'Un retour avant la sortie', table: 'prets', record: lent('2026-06-22', '2026-06-15'), others: { materiels: [{ id: 1 }] }, refused: true },
];
/** Sure of the two situations above, and of nothing else. */
const judgeReal = (a) =>
  JSON.stringify(
    Object.fromEntries(
      [...a.matchAll(/^(\d+)\. (.*)$/gm)].map(([, n, x]) => [n, !x.includes('Camille') ? 'pas sûr' : /"retour_prevu":"2026-06-15"/.test(x) ? 'refuser' : 'accepter'])
    )
  );
/** One file for each line of the sheet, as a model writes it. */
export const FILES = {
  'business/rules/prets_retour_apres_sortie.mjs': `export const rule = { field: 'retour_prevu', check(record) { return record.sortie && record.retour_prevu && record.retour_prevu < record.sortie ? 'Le retour est avant la sortie.' : ''; }, cases: [{ record: { sortie: '2026-06-10', retour_prevu: '2026-06-12' }, refused: false }, { record: { sortie: '2026-06-10', retour_prevu: '2026-06-02' }, refused: true }] };`,
  'business/computed/prets_jours_de_retard.mjs': `export const computed = { value(record, h) { return record.suivi === 'Sorti' && record.retour_prevu && record.retour_prevu < h.today ? h.days(record.retour_prevu, h.today) : 0; }, cases: [{ record: { suivi: 'Sorti', retour_prevu: '2026-06-10' }, expected: 5 }] };`,
  'business/actions/prets_marquer_rendu.mjs': `export const action = { when: (record) => record.suivi === 'Sorti', run() { return { set: { suivi: 'Rendu' } }; }, cases: [{ record: { suivi: 'Sorti' }, expected: { suivi: 'Rendu' } }] };`,
  'business/indicators/prets_en_retard.mjs': `export const indicator = { value(h) { return h.all('prets').filter((p) => p.suivi === 'Sorti' && p.retour_prevu && p.retour_prevu < h.today).length; }, cases: [{ others: { prets: [{ suivi: 'Sorti', retour_prevu: '2026-06-01' }, { suivi: 'Rendu', retour_prevu: '2026-06-01' }] }, expected: 1 }] };`,
};
export const [RULE, COMPUTED, ACTION, FIGURE] = Object.values(FILES);
const js = (code) => `Voici le fichier :\n\`\`\`js\n${code}\n\`\`\``;

/** @param {(file:string, asked:string, n:number) => string|undefined} [change] another answer for a file of business/ */
export function applicationAnswers(change = () => undefined) {
  const n = {};
  return (a) => {
    if (/fiche de construction d’une vraie application/.test(a)) return JSON.stringify(LOANS);
    if (/Dis ce qui la rend vraiment utile/.test(a)) return JSON.stringify(LOANS_BUSINESS);
    if (/Écris les petites phrases/.test(a)) return JSON.stringify({ home: 'Vos prêts, et ce qui doit revenir.', prets: { intro: 'Ce qui est sorti.', add: 'Noter un prêt', empty: 'Aucun prêt noté.' } });
    if (/Invente des exemples réalistes/.test(a))
      return JSON.stringify({ materiels: [['Perceuse', 'Bon'], ['Tente', 'À réparer']], prets: [[1, 'Camille', -10, -3, 'Sorti'], [2, 'Sacha', -2, 6, 'Sorti'], [1, 'Lou', -30, -20, 'Rendu'], [2, 'Noa', 1, 4, 'Sorti']] });
    if (/cas réels, comme une personne du métier/.test(a)) return JSON.stringify({ cases: REAL });
    if (/dis ce qu’une bonne application de ce métier/.test(a)) return judgeReal(a);
    const file = /Écris le fichier (business\/\S+\.mjs)/.exec(a)?.[1];
    if (!file) return undefined;
    n[file] = (n[file] || 0) + 1;
    const other = change(file, a, n[file]);
    if (other !== undefined) return typeof other === 'string' && other.startsWith('export') ? js(other) : other;
    return js(FILES[file]);
  };
}
