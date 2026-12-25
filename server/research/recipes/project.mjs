// The whole project in several files, from the same sheet as a prototype: what a developer starts from. Its tests really run,
// in the closed box, before it is handed over.
import { tr } from '../../i18n.mjs';
import { askSheet, fill, LIMIT } from '../build/app.mjs';
import { actionsOf, sheetText } from '../build/sheet.mjs';
import { filesOf } from '../build/template.mjs';
import { askWho, fromSheet } from './prototype-app.mjs';

const readme = (sheet) =>
  `# ${sheet.name}

${sheet.goal}

${tr('Ouvrez `index.html` dans un navigateur. Aucune installation, aucun serveur.', 'Open `index.html` in a browser. Nothing to install, no server.')}

- \`index.html\`, \`style.css\` : ${tr('la page et son apparence', 'the page and its look')}
- \`app.js\` : ${tr('les écrans', 'the screens')}
- \`logic.js\` : ${tr('ce qui est fait des données, sans la page', 'what is done with the data, without the page')}
- \`data.js\` : ${tr('les données d’exemple, inventées', 'the sample data, invented')}
- \`test.js\` : ${tr('les tests, avec `node test.js`', 'the tests, with `node test.js`')}

## ${tr('Ce qu’on peut y faire', 'What can be done')}

${actionsOf(sheet)
  .map((a) => `- ${a}`)
  .join('\n')}

## ${tr('Limites', 'Limits')}

${LIMIT()}
`;

export default {
  id: 'project',
  name: ['Projet complet en plusieurs fichiers', 'Whole project in several files'],
  help: [
    'Le code d’une petite application, rangé en fichiers, avec ses tests, dans une archive.',
    'The code of a small application, in files, with its tests, in an archive.',
  ],
  gives: ['Archive ZIP', 'ZIP archive'],
  words: {
    named: /\b(?:projet (?:complet|web|de code)|code source|source code|(?:complete|whole|full) (?:code )?project)\b/,
    maybe: /\b(?:application|appli|app|site|website)\b[^.]{0,80}\b(?:plusieurs fichiers|code source|several files|multiple files|source code)\b/,
  },
  ask: askWho,
  specialists: ['designer', 'developer'],
  level: 'quick',
  validate: true,
  limits: [
    'Un point de départ, pas une application prête à servir : ni vraie base de données, ni comptes, ni garantie de sécurité.',
    'A starting point, not an application ready for use: no real database, no accounts, no guarantee of security.',
  ],

  plan: (_study, kit) => fromSheet(kit, tr('Projet', 'Project')),
  sheet: askSheet,
  code: {
    result: (study, kit) => study.report.build?.text || kit.notDone(),
    sheet: (study, kit) => (study.report.build?.sheet ? sheetText(study.report.build.sheet, study.report.build) : kit.notDone()),
  },

  async build(ctx) {
    const { sheet } = ctx.build;
    const { texts, records } = await fill(ctx, sheet);
    const files = { ...filesOf(sheet, texts, records), 'README.md': readme(sheet) };
    // One program: the closed box runs a text, the archive keeps them apart.
    const run = await ctx.run(['data.js', 'logic.js', 'test.js'].map((f) => files[f].replace(/^if \(typeof module.*$/m, '')).join('\n'));
    const passed = /(\d+) ok\s*$/.exec(run?.output || '')?.[1];
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const folder = tr('projet', 'project');
    for (const [name, body] of Object.entries(files)) zip.file(`${folder}/${name}`, body);
    ctx.data(`${folder}.zip`, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    ctx.keep({
      tests: passed ? Number(passed) : 0,
      ran: Boolean(run),
      text: [
        `${tr('Dans l’archive', 'In the archive')} \`${folder}.zip\`${tr(' :', ':')}\n\n${Object.keys(files)
          .map((f) => `- \`${f}\``)
          .join('\n')}`,
        passed
          ? tr(`Ses ${passed} tests ont été lancés dans la boîte fermée : tous réussis.`, `Its ${passed} tests were run in the closed box: all of them passed.`)
          : run
            ? tr('Ses tests ont été lancés dans la boîte fermée, et l’un d’eux échoue.', 'Its tests were run in the closed box, and one of them fails.')
            : tr('Ses tests n’ont pas été lancés : la boîte fermée n’est pas disponible.', 'Its tests were not run: the closed box is not available.'),
        LIMIT(),
      ].join('\n\n'),
    });
  },
  checks: [(ctx) => (ctx.build.ran && !ctx.build.tests ? [tr('Un test du projet échoue.', 'A test of the project fails.')] : [])],
};
