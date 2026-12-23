// A prototype of an application or a site: a short study, a construction sheet that the user validates, then one artifact that
// is really shown and tried. See build/app.mjs.
import { tr } from '../../i18n.mjs';
import { askSheet, fill, pageOf, protoText, staticProblems, writeCode } from '../build/app.mjs';
import { sheetText } from '../build/sheet.mjs';

/** The parts and the steps of what is built from a sheet; `more`: the steps after the construction. */
export const fromSheet = (kit, title, more = []) => ({
  sections: [
    { key: 'result', title, code: true },
    { key: 'sheet', title: tr('Fiche de construction', 'Construction sheet'), code: true },
    { key: 'facts', title: tr('Ce qui est établi', 'What is established') },
    ...kit.own,
    { key: 'unknown', title: tr('Ce qu’on ne sait pas', 'What is not known') },
    { key: 'brief', title: tr('En bref', 'In short') },
  ],
  steps: [
    ...kit.team,
    kit.step('sheet', kit.member('designer', 'writer', 'analyst')),
    // Nothing is built before the user has validated the sheet.
    kit.step('build', kit.member('developer', 'writer', 'analyst'), { gate: true }),
    ...more,
    kit.write('facts', tr('Ce qui est établi', 'What is established')),
    ...kit.own.map((x) => kit.write(x.key, x.title)),
    kit.write('unknown', tr('Ce qu’on ne sait pas', 'What is not known')),
    kit.write('brief', tr('En bref', 'In short')),
  ],
});
export const askWho = [
  {
    id: 'who',
    text: ['Qui va s’en servir ?', 'Who will use it?'],
    hint: ['Par exemple : des bénévoles, sur leur téléphone', 'For example: volunteers, on their phone'],
  },
  {
    id: 'must',
    text: ['Que doit-on absolument pouvoir y faire ?', 'What must absolutely be possible in it?'],
    hint: ['Par exemple : s’inscrire à un créneau', 'For example: sign up for a slot'],
  },
];

export default {
  id: 'prototype-app',
  name: ['Prototype d’application ou de site', 'App or site prototype'],
  help: [
    'Une étude courte, une fiche que vous validez, puis des écrans qui marchent, avec des données d’exemple.',
    'A short study, a sheet that you validate, then screens that work, with sample data.',
  ],
  gives: ['Prototype, fiche de construction', 'Prototype, construction sheet'],
  words: {
    named: /\b(?:prototype|maquette|mock-?up|application|appli|app|site(?: web| internet)?|page web|website|web ?app|landing page)\b/,
    clear: /\b(?:prototype|maquette|mock-?up)\b/,
    maybe: /\b(?:creer|faire|lancer|developper|build|create|make) (?:une? |mon |ma |an? |my )?(?:petite? )?(?:application|appli|app|site|website)\b/,
  },
  ask: askWho,
  specialists: ['designer', 'developer'],
  level: 'quick',
  validate: true,
  limits: [
    'Un prototype montre une idée. Il n’a ni vraie base de données, ni comptes, ni garantie de sécurité.',
    'A prototype shows an idea. It has no real database, no accounts, and no guarantee of security.',
  ],

  plan: (_study, kit) => fromSheet(kit, 'Prototype', [kit.step('try', 'openlab')]),
  sheet: askSheet,
  code: {
    result: (study, kit) => protoText(study.report.build) || kit.notDone(),
    sheet: (study, kit) => (study.report.build?.sheet ? sheetText(study.report.build.sheet, study.report.build) : kit.notDone()),
  },

  async build(ctx) {
    const { sheet } = ctx.build;
    const written = ctx.local ? null : await writeCode(ctx, sheet);
    if (written) {
      ctx.artifact({ title: sheet.name, type: written.kind, content: written.code });
      ctx.keep({ by: 'model', kind: written.kind, wrong: staticProblems(written.code, sheet), tries: 0, trial: null, fallback: false });
      return;
    }
    const filled = await fill(ctx, sheet);
    ctx.artifact({ title: sheet.name, type: 'html', content: pageOf(sheet, filled.texts, filled.records) });
    ctx.keep({ by: 'template', kind: 'html', ...filled, wrong: [], tries: 0, trial: null, fallback: false });
  },
  checks: [],
};
