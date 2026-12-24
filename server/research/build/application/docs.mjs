// The documents of an application, written by the code from what was really made and measured. No model writes a line of them:
// the only words of a model are those of the sheet, that the user agreed to.
import { tr } from '../../../i18n.mjs';
import { citesOf } from '../json.mjs';
import { levelWords } from './level.mjs';
import { modulesOf } from './modules.mjs';
import { realMissing } from './real.mjs';
import { PACKAGES } from './skeleton.mjs';
import { appSheetText, clashText, inWords } from './sheet.mjs';

const c = () => tr(' :', ':');
const list = (lines) => lines.map((l) => `- ${l}`).join('\n');
const code = (s) => `\`\`\`\n${s}\n\`\`\``;

/** Is it a complete local application? Only when everything was proved in this very run. @returns {string[]} what is missing */
export function missingOf(a, sheet) {
  const out = [];
  for (const x of (sheet.refused || []).filter((y) => y.yours)) out.push(tr(`« ${x.label} » n’est pas dans l’application : ${x.why}`, `“${x.label}” is not in the application: ${x.why}`));
  for (const x of sheet.clashes || []) out.push(clashText(x));
  for (const s of a.stopped || []) out.push(tr(`« ${s.what} » ne marche pas après ${s.tries} corrections, et n’est pas dans l’application. Changez la fiche pour le dire plus simplement ou le retirer`, `“${s.what}” does not work after ${s.tries} corrections, and is not in the application. Change the sheet to say it more simply or to take it out`));
  if (a.stuck) out.push(a.stuck);
  for (const x of (a.proof?.steps || []).filter((y) => !y.ok)) out.push(tr(`essayée de l’extérieur, ${x.said} : ${x.why}`, `tried from outside, ${x.said}: ${x.why}`));
  // Elsewhere, the examples were already run on the business file itself.
  if (a.level === 'free' && a.proof?.untried.length) out.push(tr(`pas vérifié par OpenLab : ${a.proof.untried.join(', ')}`, `not checked by OpenLab: ${a.proof.untried.join(', ')}`));
  if (a.closed) out.push(tr(`rien n’a pu être essayé : ${a.closed}`, `nothing could be tried: ${a.closed}`));
  else if (!a.tests) out.push(tr('les tests n’ont pas été lancés', 'the tests were not run'));
  else if (a.tests.failed) out.push(tr(`${a.tests.failed} test(s) en échec : ${a.tests.list.filter((t) => !t.ok).map((t) => t.test).slice(0, 3).join(' ; ')}`, `${a.tests.failed} failed test(s): ${a.tests.list.filter((t) => !t.ok).map((t) => t.test).slice(0, 3).join('; ')}`));
  if (!a.closed) {
    if (!a.built) out.push(a.network || tr('les écrans n’ont pas été construits', 'the screens were not built'));
    else if (!a.trial) out.push(tr('elle n’a pas été ouverte dans une vraie fenêtre : cela demande OpenLab installé sur un ordinateur', 'it was not opened in a real window: that needs OpenLab installed on a computer'));
    else if (a.trial.problems.length) out.push(...a.trial.problems);
  }
  if (!a.closed) out.push(...realMissing(sheet, a.real));
  if (a.upgrade) out.push(tr(`vos données n’ont pas passé à cette version : ${a.upgrade}`, `your data did not go through to this version: ${a.upgrade}`));
  if (sheet.plain) out.push(tr('la fiche est restée générale : rien n’y est propre à votre sujet', 'the sheet stayed general: nothing in it is proper to your subject'));
  return out;
}
export const levelName = (missing) => (missing.length ? tr('Application incomplète', 'Incomplete application') : tr('Application complète locale', 'Complete local application'));

/** The examples that the team added after the sheet: never said to be those of the person. @returns {string[]} */
export const addedText = (a) =>
  Object.values(a.added || {}).map((x) =>
    x.fixed
      ? tr(`« ${x.what} » : exemple ajouté par l’équipe, non validé par vous, et suivi par l’application : ${x.said}`, `“${x.what}”: example added by the team, not validated by you, and followed by the application: ${x.said}`)
      : tr(`« ${x.what} » : cas trouvé par l’équipe, non validé par vous, que l’application ne suit pas : ${x.said}`, `“${x.what}”: case found by the team, not validated by you, that the application does not follow: ${x.said}`)
  );

/** Who says that a line does what it must: said plainly, by name when it is only the model. */
function judged(sheet, a) {
  const all = ['rules', 'computed', 'actions', 'indicators'].flatMap((k) => sheet[k].map((p) => ({ ...p, unread: a.unread?.[k]?.some((x) => x.label === p.label && x.table === p.table) })));
  const say = (l) => l.map((p) => tr(`« ${p.label} »`, `“${p.label}”`)).join(', ');
  const [code, agreed, unread, alone] = [all.filter((p) => p.form), all.filter((p) => !p.form && p.judges), all.filter((p) => p.unread), all.filter((p) => !p.form && !p.judges && !p.unread)];
  return [
    code.length && tr(`${code.length} ligne(s) de la fiche sur ${all.length} sont exécutées par du code commun d’OpenLab, avec des exemples calculés par le code.`, `${code.length} of ${all.length} lines of the sheet are carried out by common code of OpenLab, with examples worked out by the code.`),
    agreed.length && tr(`Écrites par le modèle, et vérifiées avec les exemples de la fiche${a.auto ? ', que personne n’a relus' : ' que vous avez validée'} : ${say(agreed)}.`, `Written by the model, and checked with the examples of the sheet${a.auto ? ', that nobody read' : ' that you validated'}: ${say(agreed)}.`),
    unread.length && tr(`Vérifiées avec des exemples du modèle que vous n’avez pas lus : ${say(unread)}. À relire.`, `Checked with examples of the model that you have not read: ${say(unread)}. To be read again.`),
    alone.length && tr(`Vérifiées seulement avec les cas du modèle qui les a écrites : ${say(alone)}. À relire en premier.`, `Checked only with the cases of the model that wrote them: ${say(alone)}. To be read again first.`),
    ...addedText(a),
  ].filter(Boolean);
}

/** @param {{sheet:object, a:object, sources:object[], date:string}} p  a: what the construction kept (make.mjs) */
export function documents({ sheet, a, sources, date }) {
  const missing = missingOf(a, sheet);
  const dead = new Set((a.stopped || []).map((s) => s.file));
  const packages = PACKAGES();
  const live = modulesOf(sheet).filter((m) => !dead.has(m.file));
  const words = (kind) => live.filter((m) => m.kind === kind).map((m) => m.part);
  const nameOf = (key) => sheet.tables.find((t) => t.key === key)?.many;
  const part = (x) => `**${x.label}**${x.table ? ` (${nameOf(x.table)})` : ''}${c()} ${inWords(x.how, sheet.tables)}`;
  const section = (title, lines) => (lines.length ? `## ${title}\n\n${list(lines)}` : '');
  const used = citesOf(sheet.choices.flatMap((x) => x.cites));

  const readme = [
    `# ${sheet.name}`,
    sheet.goal,
    `**${levelName(missing)}**, ${tr('version', 'version')} ${a.version}, ${date}.${missing.length ? ` ${tr('Voir', 'See')} LIMITS.md.` : ''}`,
    `## ${tr('La lancer', 'Start it')}`,
    a.built
      ? tr(
          'Il faut Node 22.13 ou plus récent (https://nodejs.org), sur Windows, Mac ou Linux. Rien d’autre à installer. Dans ce dossier :',
          'It needs Node 22.13 or later (https://nodejs.org), on Windows, Mac or Linux. Nothing else to install. In this folder:'
        )
      : tr(
          'Il faut Node 22.13 ou plus récent (https://nodejs.org). Les écrans ne sont pas encore construits : la première fois seulement, lancez `npm ci --ignore-scripts` puis `npm run build`. Ensuite :',
          'It needs Node 22.13 or later (https://nodejs.org). The screens are not built yet: the first time only, run `npm ci --ignore-scripts` then `npm run build`. Then:'
        ),
    code('npm start'),
    tr(
      'Puis ouvrez l’adresse affichée, http://127.0.0.1:4300 en général. Pour l’arrêter : Ctrl + C.',
      'Then open the address shown, usually http://127.0.0.1:4300. To stop it: Ctrl + C.'
    ),
    sheet.roles.length
      ? tr('À la première ouverture, vous créez le compte de la personne qui gère l’application. Aucun mot de passe n’est connu d’avance.', 'At the first opening, you create the account of the person who manages the application. No password is known in advance.')
      : '',
    `## ${tr('Vos données', 'Your data')}`,
    list([
      tr('Elles sont dans le dossier `data/`, dans un seul fichier, `app.db`. Elles ne quittent pas cet ordinateur.', 'They are in the folder `data/`, in a single file, `app.db`. They do not leave this computer.'),
      tr('Une copie se fait toute seule chaque jour où vous l’ouvrez, dans `data/backups/` ; les sept dernières sont gardées. « Copie de mes données » en donne une à ranger ailleurs.', 'A copy is made by itself each day you open it, in `data/backups/`; the last seven are kept. “Copy of my data” gives you one to keep elsewhere.'),
      tr('Pour revenir à une copie : arrêtez l’application, mettez la copie à la place de `data/app.db`, relancez.', 'To go back to a copy: stop the application, put the copy in place of `data/app.db`, start it again.'),
      tr('Nouvelle version : gardez votre dossier `data/` et mettez-le dans le nouveau dossier. La base s’adapte seule, après une copie.', 'New version: keep your folder `data/` and put it in the new folder. The database adapts by itself, after a copy.'),
      tr('Les exemples sont inventés, marqués « exemple », et s’enlèvent en un clic.', 'The examples are invented, marked “example”, and go away in one click.'),
    ]),
    section(tr('Ce qu’elle fait', 'What it does'), [
      ...sheet.tables.map((t) => tr(`${t.many} : ajouter, voir, modifier, supprimer, rechercher, filtrer, trier`, `${t.many}: add, see, change, delete, search, filter, sort`)),
      ...words('rules').map(part),
      ...words('computed').map(part),
      ...words('actions').map(part),
      ...words('indicators').map(part),
    ]),
    `## ${tr('Pour les développeurs', 'For developers')}`,
    code('npm test\nnpm ci --ignore-scripts\nnpm run build'),
    tr('`npm test` ne demande aucun paquet. Voir ARCHITECTURE.md, DECISIONS.md, TESTS.md et LIMITS.md.', '`npm test` needs no package. See ARCHITECTURE.md, DECISIONS.md, TESTS.md and LIMITS.md.'),
  ];

  const architecture = [
    '# Architecture',
    tr(
      'Une seule description, `app.json`, dit les données, les écrans et les rôles. Le serveur et les écrans la lisent tous les deux.',
      'A single description, `app.json`, says the data, the screens and the roles. The server and the screens both read it.'
    ),
    list([
      `\`shared/validate.mjs\`${c()} ${tr('ce qu’une saisie doit être. Le même fichier sert dans le formulaire et sur le serveur.', 'what an entry must be. The same file is used in the form and on the server.')}`,
      `\`server/\`${c()} ${tr('le serveur (`app.mjs`), la base SQLite et ses migrations (`db.mjs`, `migrations/`), les comptes (`people.mjs`), les exemples à part (`examples.json`).', 'the server (`app.mjs`), the SQLite database and its migrations (`db.mjs`, `migrations/`), the accounts (`people.mjs`), the examples apart (`examples.json`).')}`,
      `\`business/\`${c()} ${tr('ce qui est propre à ce métier : règles, valeurs calculées, actions, chiffres de l’accueil. Chaque fichier reçoit des données et rend des données, sans toucher au reste.', 'what is proper to this trade: rules, computed values, actions, figures of the first screen. Each file receives data and gives back data, without touching the rest.')}`,
      `\`web/\`${c()} ${tr('les écrans, en React. `texts.mjs` : les phrases propres à ce métier.', 'the screens, in React. `texts.mjs`: the sentences proper to this trade.')}`,
      `\`dist/\`${c()} ${tr('les écrans construits par Vite, que le serveur donne.', 'the screens built by Vite, that the server gives.')}`,
      `\`tests/\`${c()} ${tr('les tests, sans aucun paquet à installer.', 'the tests, with no package to install.')}`,
    ]),
    `## ${tr('Base de données', 'Database')}`,
    sheet.tables.map((t) => `### ${t.key}\n\n${list(t.fields.map((f) => `\`${f.key}\`${c()} ${f.label}, ${f.type}${f.to ? ` → \`${f.to}\`` : ''}${f.required ? `, ${tr('obligatoire', 'required')}` : ''}`))}`).join('\n\n'),
    `## ${tr('Adresses du serveur', 'Addresses of the server')}`,
    `| ${tr('Adresse', 'Address')} | ${tr('Ce qu’elle fait', 'What it does')} |\n| --- | --- |\n${[
      ['GET /api/records/<table>?q=&is.<champ>=&sort=&dir=&page=', tr('liste, recherche, filtre, tri', 'list, search, filter, sort')],
      ['POST /api/records/<table>', tr('ajouter', 'add')],
      ['GET, PUT, DELETE /api/records/<table>/<id>', tr('lire, modifier, supprimer', 'read, change, delete')],
      ['POST /api/records/<table>/<id>/actions/<action>', tr('faire une action', 'do an action')],
      ['GET /api/home, /api/backup', tr('chiffres de l’accueil, copie des données', 'figures of the first screen, copy of the data')],
    ]
      .map(([x, y]) => `| \`${x}\` | ${y} |`)
      .join('\n')}`,
  ];

  const decisions = [
    `# ${tr('Décisions', 'Decisions')}`,
    `## ${tr('La fiche', 'The sheet')}`,
    appSheetText(sheet, { validated: true, auto: a.auto }).replace(/\[S(\d+)\]/g, '[$1]'),
    used.length ? `### Sources\n\n${list(sources.filter((s) => used.includes(s.n)).map((s) => `[${s.n}] ${s.title}${s.url ? `, ${s.url}` : ''}`))}` : '',
    `## ${tr('Les choix techniques', 'The technical choices')}`,
    list([
      tr('Une application web locale : la même sur Windows, Mac et Linux, sans rien à publier.', 'A local web application: the same on Windows, Mac and Linux, with nothing to publish.'),
      tr('SQLite de Node, sans paquet : un seul fichier, facile à copier.', 'The SQLite of Node, without a package: a single file, easy to copy.'),
      tr(`Quatre paquets, aux versions exactes, pour construire les écrans seulement : ${Object.entries(packages).map(([k, v]) => `${k} ${v}`).join(', ')}.`, `Four packages, at exact versions, only to build the screens: ${Object.entries(packages).map(([k, v]) => `${k} ${v}`).join(', ')}.`),
      tr('Le serveur n’écoute que 127.0.0.1 : aucun autre ordinateur ne l’atteint.', 'The server only listens on 127.0.0.1: no other computer reaches it.'),
      tr('Ce qui est commun à toute application vient d’un gabarit d’OpenLab. Un modèle a écrit seulement `business/`, `web/texts.mjs` et `server/examples.json`.', 'What is common to every application comes from a template of OpenLab. A model wrote only `business/`, `web/texts.mjs` and `server/examples.json`.'),
      sheet.roles.length ? tr('Mots de passe gardés hachés (scrypt), session de douze heures, droits vérifiés par le serveur.', 'Passwords kept hashed (scrypt), a session of twelve hours, rights checked by the server.') : tr('Pas de comptes : la fiche n’en demande pas.', 'No accounts: the sheet asks for none.'),
    ]),
  ];

  const tests = [
    '# Tests',
    a.tests
      ? tr(`Lancés le ${date} dans une boîte fermée, avec Node ${a.tests.node || process.versions.node} : ${a.tests.passed} réussis, ${a.tests.failed} en échec${a.tests.skipped ? `, ${a.tests.skipped} sans objet ici` : ''}. Pour les relancer : \`npm test\`.`, `Run on ${date} in a closed box, with Node ${a.tests.node || process.versions.node}: ${a.tests.passed} passed, ${a.tests.failed} failed${a.tests.skipped ? `, ${a.tests.skipped} not applicable here` : ''}. To run them again: \`npm test\`.`)
      : tr('Ils n’ont pas été lancés ici. Pour les lancer : `npm test`.', 'They were not run here. To run them: `npm test`.'),
    a.tests ? list(a.tests.list.map((t) => `${t.ok ? '✓' : '✗'} ${t.test.replace(/^business\/(\S+) \| /, '`business/$1` : ')}${t.skip !== undefined ? ` (${tr('sans objet', 'not applicable')})` : ''}${t.ok ? '' : ` — ${t.why}`}`)) : '',
    `## ${tr('Dans une vraie fenêtre', 'In a real window')}`,
    a.trial
      ? `${list(a.trial.steps.map((s) => `${s.ok ? '✓' : '✗'} ${s.said}${s.why ? ` — ${s.why}` : ''}`))}\n\n${tr(`${a.trial.buttons} boutons pressés, ${a.trial.screens} écrans ouverts. Les images sont dans \`captures/\`.`, `${a.trial.buttons} buttons pressed, ${a.trial.screens} screens opened. The pictures are in \`captures/\`.`)}`
      : tr('Pas faite.', 'Not done.'),
    a.fixed ? `## ${tr('Corrections', 'Corrections')}\n\n${tr(`${a.fixed} erreur(s) trouvée(s) par ces tests ont été corrigées pendant la construction.`, `${a.fixed} error(s) found by these tests were corrected during the construction.`)}` : '',
  ];

  const limits = [
    `# ${tr('Limites', 'Limits')}`,
    missing.length
      ? `${tr('Cette application est **incomplète** :', 'This application is **incomplete**:')}\n\n${list(missing)}`
      : tr('Démarrage, conservation des données et tests ont été prouvés sur l’ordinateur où elle a été faite.', 'Start, keeping of the data and tests were proved on the computer where it was made.'),
    sheet.out.length ? `## ${tr('Hors périmètre, décidé dans la fiche', 'Out of scope, decided in the sheet')}\n\n${list(sheet.out)}` : '',
    `## ${tr('À savoir', 'To know')}`,
    list([
      ...judged(sheet, a),
      tr(`Essayée sur ${{ win32: 'Windows', darwin: 'Mac', linux: 'Linux' }[process.platform] || process.platform} seulement.`, `Tried on ${{ win32: 'Windows', darwin: 'Mac', linux: 'Linux' }[process.platform] || process.platform} only.`),
      tr('Dans OpenLab, elle tourne dans une boîte fermée, sans réseau. Lancée hors d’OpenLab, elle a les mêmes droits que vous sur cet ordinateur, comme tout programme.', 'In OpenLab, it runs in a closed box, without a network. Started outside OpenLab, it has the same rights as you on this computer, like any program.'),
      tr('Faite pour quelques milliers de lignes par liste, pas pour des millions.', 'Made for a few thousand lines per list, not for millions.'),
      tr('Un seul ordinateur : pas de partage entre plusieurs postes, pas d’accès depuis un téléphone.', 'A single computer: not shared between several, not reached from a phone.'),
      tr('Les données ne sont pas chiffrées : qui ouvre votre session de l’ordinateur peut lire le fichier.', 'The data are not encrypted: whoever opens your session on the computer can read the file.'),
    ]),
    `## ${tr('Ce qui manque pour la publier', 'What is missing to publish it')}`,
    tr('Rien de ceci n’a été fait ni vérifié :', 'None of this was done nor checked:'),
    list([
      tr('un hébergement, une connexion chiffrée (HTTPS) et une revue de sécurité par une personne ;', 'a hosting, an encrypted connection (HTTPS) and a security review by a person;'),
      tr('des sauvegardes hors de l’ordinateur, essayées en les remettant ;', 'backups outside the computer, tried by restoring them;'),
      tr('une surveillance, des journaux, et la mise à jour des paquets ;', 'monitoring, logs, and the update of the packages;'),
      tr('un essai par les vraies personnes, avec de vraies quantités de données.', 'a trial by the real people, with real amounts of data.'),
    ]),
  ];
  const free = a.level === 'free';
  const plan = a.free?.plan;
  if (free) {
    const at = readme.findIndex((x) => x.startsWith(`## ${tr('Vos données', 'Your data')}`));
    readme[at + 1] = tr('Elles sont dans le dossier `data/`, et ne quittent pas cet ordinateur. Copiez ce dossier, application arrêtée, pour en garder une copie : rien ne le fait à votre place.', 'They are in the folder `data/`, and do not leave this computer. Copy this folder, application stopped, to keep a copy: nothing does it for you.');
    // Without packages, nothing is installed nor built.
    const dev = readme.indexOf(code('npm test\nnpm ci --ignore-scripts\nnpm run build'));
    if (!a.packages && dev >= 0) readme[dev] = code('npm test');
    architecture.splice(1, architecture.length, plan?.idea || '', list((plan?.files || []).map((f) => `\`${f.path}\`${c()} ${f.does}${f.exports ? ` (${f.exports})` : ''}`)));
    decisions.splice(-1, 1, list([tr('L’architecture, les écrans et le code ont été choisis et écrits par le modèle. OpenLab a fourni `package.json`, puis a prouvé le résultat de l’extérieur, par la carte `openlab.json`.', 'The architecture, the screens and the code were chosen and written by the model. OpenLab gave `package.json`, then proved the result from outside, through the map `openlab.json`.')]));
  }
  if (a.proof) tests.push(`## ${tr('De l’extérieur, par OpenLab', 'From outside, by OpenLab')}\n\n${list([...a.proof.steps.map((x) => `${x.ok ? '✓' : '✗'} ${x.said}${x.why ? ` — ${x.why}` : ''}`), ...(a.proof.untried.length ? [tr(`Pas essayé ainsi : ${a.proof.untried.join(', ')}`, `Not tried this way: ${a.proof.untried.join(', ')}`)] : [])])}`);
  if (a.power) decisions.push(`## ${tr('Façon de construire', 'Way of building')}\n\n${list([`${levelWords(a.power.level)}${c()} ${a.power.why}`, ...(a.downs || []).map((x) => `${levelWords(x.from)} → ${levelWords(x.to)}${c()} ${x.why}`)])}`);
  const join = (parts) => `${parts.filter(Boolean).join('\n\n')}\n`;
  return { 'README.md': join(readme), 'ARCHITECTURE.md': join(architecture), 'DECISIONS.md': join(decisions), 'TESTS.md': join(tests), 'LIMITS.md': join(limits) };
}
