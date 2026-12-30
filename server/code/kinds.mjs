// What was asked for by one of the five tiles of Code. Given with the message, never in the instructions.
import { tr } from '../i18n.mjs';

const KINDS = new Map(Object.entries({
  app: () =>
    tr(
      'Livrable : une application complète et utilisable, dans le dossier. Sauf demande contraire : HTML, CSS et JavaScript sans étape de construction, page index.html, données gardées dans le navigateur. Prévois l’écran vide, les erreurs et les petits écrans. Mets la logique dans un fichier à part, avec quelques tests (node --test), et lance-les.',
      'Deliverable: a complete, usable application, in the folder. Unless asked otherwise: HTML, CSS and JavaScript without a build step, page index.html, data kept in the browser. Handle the empty screen, the errors and small screens. Put the logic in a file of its own, with a few tests (node --test), and run them.'
    ),
  site: () => tr('Livrable : un site web dans le dossier, page index.html, sans étape de construction, lisible sur téléphone. Textes réels, jamais de faux latin. Dis ce que l’utilisateur doit remplacer (adresse, photos).', 'Deliverable: a web site in the folder, page index.html, without a build step, readable on a phone. Real texts, never filler. Say what the user must replace (address, pictures).'),
  design: () => tr('Livrable : une maquette visuelle dans le dossier, en HTML et CSS ou en SVG, page index.html. Un seul parti pris clair : couleurs, typographie, espace. Aucune donnée ni fonction inventée comme vraie.', 'Deliverable: a visual mock-up in the folder, in HTML and CSS or SVG, page index.html. One clear direction: colours, type, space. No data nor feature presented as real when it is not.'),
  slides: () => tr('Livrable : une présentation .pptx, faite avec l’outil sandbox_file s’il est là, sinon une page index.html à faire défiler. Une idée par diapositive, un titre qui dit la conclusion, les chiffres avec leur source.', 'Deliverable: a .pptx presentation, made with the sandbox_file tool when it is there, else an index.html page to scroll. One idea for each slide, a title that says the conclusion, figures with their source.'),
  report: () => tr('Livrable : un rapport .docx, fait avec l’outil sandbox_file s’il est là, sinon un fichier .md dans le dossier. La conclusion d’abord. Chaque chiffre a sa source ou son calcul.', 'Deliverable: a .docx report, made with the sandbox_file tool when it is there, else a .md file in the folder. The conclusion first. Each figure has its source or its calculation.'),
}));
export const kindText = (kind) => {
  const text = KINDS.get(kind);
  return typeof text === 'function' ? text() : '';
};
