// An application whose architecture, screens and code are the model's. OpenLab only gives the agreed sheet, the addresses by which
// it will prove the result from outside, and the known packages. One file for each request: it holds in a context of a home
// computer. Nothing it writes is trusted: it runs in the same closed box, and what it says of its own tests is not enough.
import { tr } from '../../../i18n.mjs';
import { casesOf, dated } from './cases.mjs';
import { namesOf } from './forms.mjs';
import { wholeAnswer } from './level.mjs';
import { codeIn } from './modules.mjs';
import { appSheetText, tablesText } from './sheet.mjs';
import { skeleton } from './skeleton.mjs';

/** Made by OpenLab in every case: what installs, builds and starts it. */
const OURS = ['package.json', 'package-lock.json', 'app.json', 'vite.config.mjs', '.env.example', '.gitignore', 'server/start.mjs', 'shared/words.mjs'];
const PLACE = /^(?:server|web|shared|tests)\/(?:[\w-]+\/){0,3}[\w.-]+\.(?:mjs|js|jsx|css|html|json|svg|sql)$/;
const MOST = 18;
const ROUNDS = 6;
const SAME = 2;
const NODE = ['fs', 'path', 'http', 'crypto', 'sqlite', 'url', 'test', 'assert', 'assert/strict', 'os', 'util', 'stream', 'events', 'timers', 'buffer'];

export const commonFiles = (sheet, o) => Object.fromEntries(Object.entries(skeleton(sheet, o)).filter(([f]) => OURS.includes(f)));
export const goodPath = (f) => PLACE.test(f) && !f.includes('..') && !OURS.includes(f);

/** What OpenLab must find at the door, whatever is behind. */
const door = (sheet) =>
  tr(
    `Tu choisis l’architecture, l’interface et le code. OpenLab prouve ensuite l’application de l’extérieur : seul ceci est imposé.
- Node 22, sans autre paquet que react et react-dom, pour les écrans (Vite construit web/ dans dist/). La base est node:sqlite (DatabaseSync), dans le fichier app.db du dossier reçu.
- server/app.mjs exporte openApp({ data }) : rend { server, close }, où server est un http.Server qui n’écoute pas encore, et close ferme aussi la base. Il donne les fichiers de dist/ (index.html pour /), avec la politique script-src 'self' : aucun script dans la page.
- app.json contient les tables, leurs champs et les rôles : lis-le plutôt que de les recopier.
- Adresses JSON : GET /api/records/<table>?q= rend { rows, total } ; POST /api/records/<table> rend 201 { record } ; GET, PUT et DELETE /api/records/<table>/<id> rendent { record } ou { ok: true }, 404 si la ligne n’existe pas. record a id, chaque champ (null si vide), _computed: { clé: valeur } et _actions: [{ key, label, ask }] (celles possibles maintenant). Un lien est l’id de l’autre ligne ; une date est 'AAAA-MM-JJ'.
- Une saisie refusée rend 422 { error, fields: { champ: raison }, rules: [nom exact de chaque règle qui refuse] }, et n’écrit rien. Un champ obligatoire vide est refusé. Une ligne dont une autre dépend ne s’efface pas : 409.
- POST /api/records/<table>/<id>/actions/<clé> avec { value } fait une action et rend { record }. GET /api/home rend { figures: [{ label, value }] }.${sheet.roles.length ? `\n- Comptes : POST /api/first { name, password } crée le premier compte (rôle « ${sheet.roles[0].key} ») et le connecte ; POST /api/sign-in { name, password } ; POST /api/people { name, password, role }. Cookie session, HttpOnly. Mots de passe hachés (scrypt). 401 sans compte, 403 sans le droit.` : ''}
- Écrans : #/ est l’accueil, #/<table> une liste, #/<table>/new son formulaire, #/<table>/<id> une ligne. Dans un formulaire, chaque champ a name="<clé du champ>", et un bouton type="submit".${sheet.roles.length ? ' Sans compte, la page montre un formulaire avec name et password.' : ''} Lisible sur un téléphone de 390 pixels, sans défilement de côté. Aucun bouton sans effet, états vides et erreurs dits simplement.
- tests/*.test.mjs avec node:test, sans ouvrir de port (server.emit('connection', …) ou les fonctions seules).`,
    `You choose the architecture, the interface and the code. OpenLab then proves the application from outside: only this is imposed.
- Node 22, with no package but react and react-dom, for the screens (Vite builds web/ into dist/). The database is node:sqlite (DatabaseSync), in the file app.db of the folder received.
- server/app.mjs exports openApp({ data }): returns { server, close }, where server is an http.Server that does not listen yet, and close also closes the database. It gives the files of dist/ (index.html for /), with the policy script-src 'self': no script in the page.
- app.json holds the tables, their fields and the roles: read it rather than copy them.
- JSON addresses: GET /api/records/<table>?q= returns { rows, total }; POST /api/records/<table> returns 201 { record }; GET, PUT and DELETE /api/records/<table>/<id> return { record } or { ok: true }, 404 when the line does not exist. record has id, each field (null when empty), _computed: { key: value } and _actions: [{ key, label, ask }] (those possible now). A link is the id of the other line; a date is 'YYYY-MM-DD'.
- A refused entry returns 422 { error, fields: { field: reason }, rules: [exact name of each rule that refuses] }, and writes nothing. An empty required field is refused. A line that another one needs is not deleted: 409.
- POST /api/records/<table>/<id>/actions/<key> with { value } does an action and returns { record }. GET /api/home returns { figures: [{ label, value }] }.${sheet.roles.length ? `\n- Accounts: POST /api/first { name, password } creates the first account (role “${sheet.roles[0].key}”) and signs it in; POST /api/sign-in { name, password }; POST /api/people { name, password, role }. Cookie session, HttpOnly. Hashed passwords (scrypt). 401 without an account, 403 without the right.` : ''}
- Screens: #/ is the first one, #/<table> a list, #/<table>/new its form, #/<table>/<id> a line. In a form, each field has name="<key of the field>", and there is a button type="submit".${sheet.roles.length ? ' Without an account, the page shows a form with name and password.' : ''} Readable on a phone of 390 pixels, without scrolling sideways. No button without an effect, empty states and errors said simply.
- tests/*.test.mjs with node:test, without opening a port (server.emit('connection', …) or the functions alone).`
  );

/** The names to use, and the examples that will judge. */
const wanted = (sheet, parts) => {
  const names = namesOf(sheet.tables, sheet.computed);
  return parts
    .map(({ kind, part }) => {
      const cases = dated((part.form ? casesOf(kind, part, names) : part.judges?.list) || [], kind, part, names).slice(0, 4);
      return `- ${kind}${part.table ? ` ${part.table}` : ''}${part.key ? `, key "${part.key}"` : ''}, "${part.label}": ${part.how}${cases.map((c) => `\n    ${JSON.stringify(c)}`).join('')}`;
    })
    .join('\n');
};
/** What is wrong before anything runs: only what the box would answer too late, or with obscure words. */
export function wrongImports(file, code) {
  const out = [];
  for (const [, alone, named] of code.matchAll(/^\s*(?:import\s*['"]([^'"]+)['"]|(?:import|export)\b[^'";=]*?\bfrom\s*['"]([^'"]+)['"])/gm)) {
    const from = alone || named;
    if (/^\.{1,2}\//.test(from)) continue;
    if (file.startsWith('web/') ? /^react(?:-dom)?(?:\/[\w-]+)?$/.test(from) : NODE.includes(from.replace(/^node:/, ''))) continue;
    out.push(tr(`${file} : « ${from} » n’est pas disponible ici`, `${file}: “${from}” is not available here`));
  }
  return out;
}

/**
 * @param {object} p  read, write, keep and state: those of make.mjs; `check`: tries everything, and says what is wrong
 * @returns {Promise<string>} '' when everything is proved; otherwise why it stops
 */
export async function makeFree(ctx, { sheet, parts, context, read, write, keep, state, check }) {
  const file = () => state().free || { plan: null, done: [], rounds: 0 };
  const save = (patch) => keep({ free: { ...file(), ...patch } });
  // What a step may read, in characters: the rest of the context is for its answer.
  const reads = Math.floor((context || 16_000) * 1.6);
  const common = `${tr(`Application « ${sheet.name} »`, `Application “${sheet.name}”`)}\n${appSheetText({ ...sheet, rules: [], computed: [], actions: [], indicators: [], choices: [], refused: [], clashes: [] }).replace(/\n+[^\n]*$/, '')}\n\n${tr('Tables et champs', 'Tables and fields')} :\n${tablesText(sheet)}\n\n${tr('Ce qu’elle doit faire ; les exemples valent un jour où nous sommes le 2026-06-15', 'What it must do; the examples hold on a day that is 2026-06-15')} :\n${wanted(sheet, parts)}\n\n${door(sheet)}`;

  if (!file().plan) {
    const plan = await ctx.json(
      `${common}\n\n${tr(`Donne le plan : les fichiers, dans l’ordre où les écrire (${MOST} au plus, chacun court), ceux dont les autres dépendent d’abord. Réponds seulement en JSON :`, `Give the plan: the files, in the order to write them (${MOST} at most, each one short), those the others need first. Answer only in JSON:`)} {"idea":"…","files":[{"path":"server/app.mjs","does":"…","exports":"openApp({ data })","needs":["server/db.mjs"]}]}`,
      (v) => (Array.isArray(v?.files) && v.files.some((f) => goodPath(String(f?.path))) ? v : null),
      { raw: true, sources: false, notes: false, figures: false, cite: false, judge: false, maxTokens: Math.floor(Math.min(8000, (context || 16_000) / 2)) }
    );
    if (!plan) return tr('aucun plan lisible', 'no readable plan');
    const text = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 300);
    const files = plan.files.filter((f) => goodPath(String(f?.path))).slice(0, MOST).map((f) => ({ path: f.path, does: text(f.does), exports: text(f.exports), needs: (Array.isArray(f.needs) ? f.needs : []).map(String).filter(goodPath) }));
    for (const [path, does] of [['server/app.mjs', 'openApp'], ['web/index.html', '<div id="root">, <script type="module" src="./main.jsx">'], ['tests/server.test.mjs', 'node:test']]) if (!files.some((f) => f.path === path || (path.startsWith('tests/') && /^tests\/.*\.test\.mjs$/.test(f.path)))) files.push({ path, does, exports: '', needs: [] });
    save({ plan: { idea: text(plan.idea), files }, done: [] });
    ctx.tell(tr(`Plan du modèle : ${files.length} fichiers. ${text(plan.idea)}`, `Plan of the model: ${files.length} files. ${text(plan.idea)}`));
  }
  const { plan } = file();
  const map = plan.files.map((f) => `- ${f.path} : ${f.does}${f.exports ? ` ; exporte ${f.exports}` : ''}`).join('\n');
  /** The files that matter for this one, whole as long as they fit, then only what they export. */
  const beside = (path, first = []) => {
    const own = plan.files.find((f) => f.path === path);
    const order = [...new Set([...first, ...(own?.needs || []), ...file().done])].filter((f) => f !== path);
    let left = reads - common.length - map.length;
    return order
      .map((f) => {
        const code = read(f) || '';
        const shown = code.length < left ? code : code.split('\n').filter((l) => /^export\b/.test(l)).join('\n').slice(0, Math.max(0, Math.min(800, left)));
        left -= shown.length;
        return shown && `${f}\n\`\`\`\n${shown}\n\`\`\``;
      })
      .filter(Boolean)
      .join('\n\n');
  };
  const writeOne = async (path, more = '', first = []) => {
    const task = `${common}\n\n${tr('Fichiers de l’application', 'Files of the application')} :\n${map}\n\n${beside(path, first)}\n\n${more || tr(`Écris le fichier ${path}, entier, en accord avec les autres.`, `Write the file ${path}, whole, that agrees with the others.`)} ${tr('Réponds avec un seul bloc de code, sans explication.', 'Answer with a single block of code, without an explanation.')}`;
    const answer = await wholeAnswer(ctx, task, context, { judge: false });
    if (answer === null) return tr(`${path} : réponse coupée faute de place`, `${path}: answer cut for lack of room`);
    const code = codeIn(answer);
    if (code.trim().length < 2) return tr(`${path} : rien d’écrit`, `${path}: nothing written`);
    write(path, code);
    if (!file().done.includes(path)) save({ done: [...file().done, path] });
    return '';
  };
  for (const f of plan.files) {
    if (file().done.includes(f.path) && read(f.path) !== null) continue;
    const why = await writeOne(f.path);
    if (why) return why;
    ctx.tell(tr(`Écrit par le modèle : ${f.path}`, `Written by the model: ${f.path}`));
  }

  const seen = {};
  for (let round = file().rounds; ; round++) {
    const problems = plan.files.flatMap((f) => wrongImports(f.path, read(f.path) || ''));
    if (!problems.length) problems.push(...(await check()));
    if (!problems.length) return '';
    const sign = problems[0].replace(/\d+|\{.*/g, '#').slice(0, 120);
    seen[sign] = (seen[sign] || 0) + 1;
    if (round >= ROUNDS || seen[sign] > SAME) return problems[0].slice(0, 300);
    save({ rounds: round + 1 });
    keep({ errors: (state().errors || 0) + 1 });
    ctx.tell(tr(`Correction ${round + 1} : ${problems[0].slice(0, 300)}`, `Correction ${round + 1}: ${problems[0].slice(0, 300)}`), 'check');
    const said = problems.slice(0, 4).map((p) => `- ${p.slice(0, 700)}`).join('\n');
    const pick = await ctx.json(
      `${common}\n\n${map}\n\n${beside('', ['server/app.mjs'])}\n\n${tr('L’application a été essayée. Ce qui ne va pas', 'The application was tried. What is wrong')} :\n${said}\n\n${seen[sign] > 1 ? tr('La correction précédente n’a rien changé : la cause est ailleurs. ', 'The previous correction changed nothing: the cause is elsewhere. ') : ''}${tr('Quels fichiers faut-il changer (deux au plus), et pourquoi ? Réponds seulement en JSON', 'Which files have to change (two at most), and why? Answer only in JSON')} : {"files":["server/app.mjs"],"cause":"…"}`,
      (v) => (Array.isArray(v?.files) && v.files.some((f) => goodPath(String(f))) ? v : null),
      { raw: true, sources: false, notes: false, figures: false, cite: false, judge: false, maxTokens: Math.floor(Math.min(6000, (context || 16_000) / 3)) }
    );
    for (const path of (pick?.files || ['server/app.mjs']).map(String).filter(goodPath).slice(0, 2)) {
      if (!plan.files.some((f) => f.path === path)) save({ plan: { ...file().plan, files: [...file().plan.files, { path, does: '', exports: '', needs: [] }] } });
      const why = await writeOne(path, `${tr('Ce qui ne va pas', 'What is wrong')} :\n${said}\n${String(pick?.cause || '').slice(0, 500)}\n\n${path}\n\`\`\`\n${read(path) || ''}\n\`\`\`\n\n${tr(`Corrige ${path} et rends-le entier.`, `Correct ${path} and give it back whole.`)}`);
      if (why) return why;
    }
  }
}
