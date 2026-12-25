// A complete application, in several files, that runs on the user's computer and keeps their data: a short study, a sheet that
// the user agrees to, then its making, really tried from the tests to a real window. See build/application/.
import { appProgress, appText, archive, makeApplication } from '../build/application/make.mjs';
import { remake } from '../build/application/mend.mjs';
import { slugOf } from '../build/application/skeleton.mjs';
import { appSheetText, askAppSheet, cleanAppSheet, sentencesChanged } from '../build/application/sheet.mjs';
import { askWho, fromSheet } from './prototype-app.mjs';
import { tr } from '../../i18n.mjs';

export default {
  id: 'application-complete',
  name: ['Application complète', 'Complete application'],
  help: [
    'Une vraie application pour votre ordinateur, qui garde vos données : une étude courte, une fiche que vous validez, puis sa construction et ses essais.',
    'A real application for your computer, that keeps your data: a short study, a sheet that you validate, then its construction and its trials.',
  ],
  gives: ['Prête à ouvrir sur votre ordinateur, avec tous ses fichiers et des images de ses écrans', 'Ready to open on your computer, with all its files and pictures of its screens'],
  words: {
    named: /\b(?:application|appli|app|logiciel|software|outil|tool)s? (?:complete?|entiere?|reelle?|vraie?|qui (?:garde|enregistre|sauvegarde))|\b(?:complete|full|real|working) (?:application|app|software|tool)\b|\b(?:vraie?|veritable) (?:petite? )?(?:application|appli|app|logiciel)\b/,
    over: ['prototype-app'],
    clear: /\b(?:application|appli|app|logiciel) complete?\b|\b(?:complete|full) (?:application|app|software)\b/,
  },
  ask: askWho,
  specialists: ['designer', 'developer'],
  // Suggested on the launch screen, with this reason; it joins on a click.
  suggests: [{ role: 'requirements', why: ['Redit votre besoin avec vos mots et dit ce qui ne sera pas fait, avant de construire.', 'Says your need again in your words and what will not be done, before building.'] }],
  level: 'quick',
  validate: true,
  limits: [
    'Une application web locale, pour un seul ordinateur. Elle n’est pas prête à être publiée : ses limites sont écrites avec elle.',
    'A local web application, for a single computer. It is not ready to be published: its limits are written with it.',
  ],
  plan: (study, kit) => {
    const p = fromSheet(kit, tr('Application', 'Application'));
    // The work of the product manager is the sheet itself: no note beside it, and no part of its own.
    const pm = study.team.find((m) => m.role === 'requirements')?.key;
    if (!pm) return p;
    const other = (x) => !(x.kind === 'work' && x.member === pm) && ![x.key, x.section].includes(`by-${pm}`);
    return { sections: p.sections.filter(other), steps: p.steps.filter(other) };
  },
  sheet: askAppSheet,
  sheets: { clean: cleanAppSheet, text: appSheetText, changed: sentencesChanged },
  code: {
    result: (study, kit) => appText(study.report.build) || kit.notDone(),
    sheet: (study, kit) => (study.report.build?.sheet ? appSheetText(study.report.build.sheet, study.report.build) : kit.notDone()),
  },
  progress: (build) => appProgress(build.app),
  /** Made, and something is missing: said as incomplete, never as ready. */
  part: (build) => Boolean(build.app?.done && build.app.missing?.length),
  async build(ctx) {
    if (!ctx.apps) throw Object.assign(new Error(tr('Les applications ne se construisent pas ici.', 'Applications are not made here.')), { final: true });
    // There is a version in use: another one takes its place only when nothing that worked is lost.
    if (ctx.build.guard) return remake(ctx, ctx.apps, makeApplication, async (apps, name) => ctx.data(`${slugOf(ctx.build.sheet.name)}.zip`, await archive(apps, name, slugOf(ctx.build.sheet.name), ctx.secrets())));
    await makeApplication(ctx, ctx.apps);
  },
  checks: [],
};
