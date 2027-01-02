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
/** For a large model: what is expected, never with what to make it. */
const FREE = {
  app: () =>
    tr(
      'Livrable : une application complète et utilisable, dans le dossier. Tu choisis librement la technique qui la sert le mieux : bibliothèques, 3D, animation, serveur, base de données. Vise le niveau d’un vrai produit, sans te limiter à une démo. Si elle se construit, construis-la (dist/index.html) ou laisse son serveur tourner en arrière-plan : OpenLab l’affiche. Prévois l’écran vide, les erreurs et les petits écrans. Teste sa logique et lance les tests.',
      'Deliverable: a complete, usable application, in the folder. You freely choose the technique that serves it best: libraries, 3D, animation, server, database. Aim for a real product, not a demo. If it has to be built, build it (dist/index.html) or leave its server running in the background: OpenLab shows it. Handle the empty screen, the errors and small screens. Test its logic and run the tests.'
    ),
  site: () => tr('Livrable : un site web complet dans le dossier, lisible sur téléphone. Tu choisis librement la technique : bibliothèques, 3D, animation. S’il se construit, construis-le (dist/index.html) : OpenLab l’affiche. Textes réels, jamais de faux latin. Dis ce que l’utilisateur doit remplacer (adresse, photos).', 'Deliverable: a complete web site in the folder, readable on a phone. You freely choose the technique: libraries, 3D, animation. If it has to be built, build it (dist/index.html): OpenLab shows it. Real texts, never filler. Say what the user must replace (address, pictures).'),
};
/** Something with a screen is asked for, in words: no tile was chosen. */
const SCREEN = /(?<!\p{L})(?:applis?|apps?|applications?|web ?apps?|sites?|pages? (?:web|html|d['’]accueil)|web ?sites?|landing|interfaces?|dashboards?|tableaux? de bord|portfolios?|jeux?|games?|maquettes?|mock-?ups?|formulaires?|design|html|css|ui|front-?end)(?!\p{L})/iu;
const MAKES = /(?<!\p{L})(?:fai[st]|faire|crée[rsz]?|créer|cré|génère|construi[st]?|construire|développe|code|refai[st]|refaire|améliore|embelli[st]?|moche|joli|beau|belle|moderne|make|build|create|design|redesign|improve|ugly|beautiful|modern|je (?:veux|voudrais)|j['’]aimerais|i (?:want|need))(?!\p{L})/iu;
const LOOK = () =>
  tr(
    `Apparence : elle compte autant que le fonctionnement. Le projet ou l’utilisateur a déjà un style : suis-le. Sinon :
- Avant d’écrire, décide d’un parti pris propre à ce sujet et à son public : une ambiance, 4 à 6 couleurs en variables CSS, une police de caractère pour les titres et une lisible pour le texte, une échelle d’espaces.
- Évite l’allure passe-partout : dégradé violet-bleu, tout en cartes blanches arrondies identiques, émojis comme icônes (dessine des SVG), tout centré, gris pâle sur blanc.
- Un élément fort par écran, une hiérarchie nette, des alignements tenus, un contraste lisible. Survol, focus, vide, erreur et chargement sont dessinés aussi. Mouvement discret.
- De vrais textes et des exemples crédibles, jamais de faux latin.
- Si tu peux, regarde une capture à 1440 px et à 390 px de large avec tes outils, corrige ce qui est laid, débordant ou vide, puis regarde encore.`,
    `Looks: they matter as much as the workings. The project or the user already has a style: follow it. Otherwise:
- Before writing, decide on a direction of its own for this subject and its audience: a mood, 4 to 6 colours as CSS variables, a typeface with character for titles and a readable one for text, a scale of spaces.
- Avoid the generic look: purple-blue gradient, everything in identical white rounded cards, emojis as icons (draw SVGs), everything centred, pale grey on white.
- One strong element for each screen, a clear hierarchy, alignments that hold, a readable contrast. Hover, focus, empty, error and loading are designed too. Discreet motion.
- Real texts and believable examples, never filler.
- If you can, look at a capture 1440 px wide and one 390 px wide with your tools, fix what is ugly, overflowing or empty, then look again.`
  );
/**
 * @param {{free?:boolean}} [o] `free`: a large model, which chooses its technique
 * @param {string} [words] the request, when what is made may have a screen: how it looks is then part of it
 */
export const kindText = (kind, words = '', { free = false } = {}) => {
  const text = (free && Object.hasOwn(FREE, kind || '') && FREE[kind]) || KINDS.get(kind);
  const screen = words && (['app', 'site', 'design'].includes(kind) || (!kind && SCREEN.test(words) && MAKES.test(words)));
  return [typeof text === 'function' ? text() : '', screen ? LOOK() : ''].filter(Boolean).join('\n\n');
};
