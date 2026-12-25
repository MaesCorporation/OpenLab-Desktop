// A prototype, from its sheet to a page that works. A local model fills the template of OpenLab; a model online writes the
// interface. Either way the code looks at what comes out before and after it is really shown.
import { tr } from '../../i18n.mjs';
import { applyEdits, editsOf } from '../edits.mjs';
import { shownOf } from '../facts.mjs';
import { fold } from '../text.mjs';
import { provisional } from './json.mjs';
import { actionsOf, ACCENTS, boasts, cleanRecords, cleanSheet, KINDS } from './sheet.mjs';
import { cleanTexts, pageOf, SAMPLE } from './template.mjs';

/** The construction sheet, from the short study. A model that answers nothing usable leaves a simple sheet, to be changed. */
export async function askSheet(ctx, { site = false } = {}) {
  const kinds = Object.entries(KINDS())
    .map(([k, v]) => `"${k}" (${v})`)
    .join(', ');
  const wish = [
    site &&
      tr('C’est un site : ses écrans sont ses pages, dont une d’informations.', 'It is a website: its screens are its pages, one of them for information.'),
    ctx.answer('who') && tr(`Pour : ${ctx.answer('who')}.`, `For: ${ctx.answer('who')}.`),
    ctx.answer('must') && tr(`Indispensable : ${ctx.answer('must')}.`, `Must have: ${ctx.answer('must')}.`),
  ]
    .filter(Boolean)
    .join(' ');
  const last = ctx.sources().at(-1)?.n || 0;
  return ctx
    .json(
      tr(
        `${wish}\nÉcris la fiche de construction d’un prototype : un seul but, 3 à 5 écrans, une seule sorte de données, et les grands choix avec leur raison. Reste simple : l’essentiel pour montrer l’idée.
Sortes d’écran possibles : ${kinds}. « list » montre les données, « form » en ajoute.
Types de champ possibles : "text", "number", "date", "yesno", "choice" (avec "choices"). Le premier champ est le nom.
Dans « cites », mets les numéros des sources du dossier qui justifient le choix ; [] s’il n’y en a pas.
Réponds seulement en JSON :
{"name":"nom court","goal":"une phrase","who":"pour qui","site":false,"accent":"blue|green|violet|orange|teal","data":{"one":"nom au singulier","many":"nom au pluriel","fields":[{"label":"…","type":"text"},{"label":"…","type":"choice","choices":["…","…"]}]},"screens":[{"title":"…","kind":"list","why":"…","cites":[1]}],"choices":[{"what":"…","why":"…","cites":[2]}]}`,
        `${wish}\nWrite the construction sheet of a prototype: one goal, 3 to 5 screens, one kind of data, and the big choices with their reason. Keep it simple: the essential to show the idea.
Possible kinds of screen: ${kinds}. “list” shows the data, “form” adds some.
Possible types of field: "text", "number", "date", "yesno", "choice" (with "choices"). The first field is the name.
In “cites”, put the numbers of the sources of the file that support the choice; [] if there is none.
Answer only in JSON:
{"name":"short name","goal":"one sentence","who":"for whom","site":false,"accent":"blue|green|violet|orange|teal","data":{"one":"singular noun","many":"plural noun","fields":[{"label":"…","type":"text"},{"label":"…","type":"choice","choices":["…","…"]}]},"screens":[{"title":"…","kind":"list","why":"…","cites":[1]}],"choices":[{"what":"…","why":"…","cites":[2]}]}`
      ).trim(),
      (v) => (Array.isArray(v?.screens) && v.screens.length ? v : null),
      { about: ctx.study.question, maxTokens: 3000, cite: false }
    )
    .then((raw) => cleanSheet(raw, ctx.study.question, last));
}

/** The numbers of the sources in a page, and which ones they are on the screen that informs. */
function sourced(ctx, sheet, texts) {
  if (!ctx.byFacts) return texts;
  const used = new Set();
  // Only the screens that show them have points.
  const shows = (i) => ['home', 'info'].includes(sheet.screens[i].kind);
  const plain = (t) => t.replace(/\[S(\d+)\]/g, (_all, n) => (used.add(Number(n)), `[${n}]`));
  const out = texts.map((t, i) => ({
    ...t,
    intro: plain(t.intro),
    button: t.button.replace(/\s*\[S\d+\]/g, ''),
    points: shows(i) ? t.points.map((p) => ({ title: plain(p.title), text: plain(p.text) })) : [],
  }));
  const names = ctx
    .sources()
    .filter((x) => used.has(x.n))
    .map((x) => `[${x.n}] ${x.title}`)
    .join(' ; ');
  if (!names) return out;
  const at = ['info', 'home'].map((k) => sheet.screens.findIndex((s) => s.kind === k)).find((i) => i >= 0);
  if (at === undefined) out[0].intro = `${out[0].intro} Sources : ${names}`;
  else out[at].points.push({ title: 'Sources', text: names });
  return out;
}
/** The marks of facts in a program: their value in plain words, that close no string. */
const inCode = (ctx, code) =>
  ctx.byFacts
    ? code.replace(/\{\{\s*(?:faits?|facts?|manque|missing)\s*:[^{}\n]*\}\}/gi, (m) =>
        ctx
          .settle(m, { loose: true })
          .replace(/\[S(\d+)\]/g, '[$1]')
          .replace(/['"`]/g, '’')
      )
    : code;

/** What a local model fills: words and sample lines. Whatever it answers, there is something right to show. */
export async function fill(ctx, sheet) {
  const kinds = KINDS();
  const plain = { sources: false, notes: false, figures: false };
  // From the facts of a study: its figures can be shown, with their source, and nothing else.
  const real = ctx.byFacts
    ? tr(
        '\nLes « points » donnent d’abord les faits de l’étude utiles à la personne qui s’en sert. Ne présente jamais comme sûr un fait marqué « hypothèse » ou « non vérifié ».',
        '\nThe “points” give first the facts of the study that help the person who uses it. Never give as sure a fact marked “hypothesis” or “not verified”.'
      )
    : '';
  const texts = await ctx.json(
    `${tr(
      `Écris les textes courts d’un prototype, « ${sheet.name} ». But : ${sheet.goal}\nPour chaque écran : « intro », une phrase simple qui dit ce qu’on y fait ; « button », 1 à 3 mots pour son bouton principal ; « points », 2 à 4 informations utiles, seulement pour un écran d’accueil ou d’informations.\nN’invente ni avis, ni client, ni chiffre, ni promesse.\nÉcrans : ${sheet.screens.map((s) => `${s.id} = ${s.title} (${kinds[s.kind]})`).join(' ; ')}\nRéponds seulement en JSON : {"screens":[{"id":"s1","intro":"…","button":"…","points":[{"title":"…","text":"…"}]}]}`,
      `Write the short texts of a prototype, “${sheet.name}”. Goal: ${sheet.goal}\nFor each screen: “intro”, one simple sentence that says what is done there; “button”, 1 to 3 words for its main button; “points”, 2 to 4 useful pieces of information, only for a home or information screen.\nInvent no review, client, figure or promise.\nScreens: ${sheet.screens.map((s) => `${s.id} = ${s.title} (${kinds[s.kind]})`).join('; ')}\nAnswer only in JSON: {"screens":[{"id":"s1","intro":"…","button":"…","points":[{"title":"…","text":"…"}]}]}`
    )}${real}`,
    (v) => (Array.isArray(v?.screens) ? v.screens : null),
    { ...plain, facts: true, maxTokens: 2000 }
  );
  const records = await ctx.json(
    tr(
      `Invente 8 exemples réalistes de « ${sheet.data.many} » pour un prototype : des noms ordinaires, jamais une vraie personne ni une vraie marque.\nChaque ligne est une liste, dans cet ordre : ${sheet.data.fields.map((f) => `${f.label} (${f.choices ? f.choices.join(' / ') : { text: 'texte', number: 'nombre', date: 'AAAA-MM-JJ', yesno: 'true ou false' }[f.type]})`).join(', ')}\nRéponds seulement en JSON : {"rows":[["…","…"]]}`,
      `Invent 8 realistic examples of “${sheet.data.many}” for a prototype: ordinary names, never a real person nor a real brand.\nEach line is a list, in this order: ${sheet.data.fields.map((f) => `${f.label} (${f.choices ? f.choices.join(' / ') : { text: 'text', number: 'number', date: 'YYYY-MM-DD', yesno: 'true or false' }[f.type]})`).join(', ')}\nAnswer only in JSON: {"rows":[["…","…"]]}`
    ),
    (v) => (Array.isArray(v) ? v : Array.isArray(v?.rows) ? v.rows : null),
    { ...plain, loose: true, maxTokens: 2500 }
  );
  const known = [
    ctx.study.question,
    ...ctx
      .facts()
      .filter((f) => f.value !== null)
      .map(shownOf),
  ].join(' | ');
  return { texts: sourced(ctx, sheet, cleanTexts(texts, sheet, known)), records: cleanRecords(records, sheet.data) };
}
/** The same without a model: what is always right. */
export const plainFill = (sheet, question) => ({ texts: cleanTexts(null, sheet, question), records: cleanRecords(null, sheet.data) });
export { pageOf };

/** The page in an answer: its longest block of code. */
export function codeIn(answer) {
  const blocks = [...String(answer).matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((m) => m[1]);
  const code = (blocks.sort((a, b) => b.length - a.length)[0] || (/^\s*(?:<!doctype|<html|import |export )/i.test(answer) ? String(answer) : '')).trim();
  if (/<!doctype html|<html[\s>]/i.test(code)) return { kind: 'html', code };
  return /export\s+default/.test(code) ? { kind: 'react', code } : null;
}

const RULES = () =>
  tr(
    `Règles :
- Un seul composant React dans un bloc \`\`\`jsx, avec « export default function App() ». Les hooks de React sont déjà là ; seul import possible : lucide-react. Tailwind est disponible.
- Chaque écran a un seul conteneur avec data-screen="<titre exact de l’écran>". Le bouton de l’écran ouvert porte aria-current="page".
- Chaque bouton fait vraiment quelque chose dans la page. Pas de <form> ni d’onSubmit : le cadre fermé ne les laisse pas partir, utilise onClick.
- Rien n’est cherché ailleurs : ni adresse web, ni image distante, ni fetch, ni localStorage.
- Écris « ${SAMPLE()} » en haut de la page. 8 lignes d’exemple, sans vraie personne ni vraie marque.
- Aucun texte provisoire, aucun faux avis, aucun chiffre présenté comme vrai.
- La page tient sur un téléphone de 390 pixels sans défiler de côté. Textes lisibles, étiquette sur chaque champ.`,
    `Rules:
- A single React component in a \`\`\`jsx block, with “export default function App()”. The hooks of React are already there; the only possible import: lucide-react. Tailwind is available.
- Each screen has one container with data-screen="<exact title of the screen>". The button of the open screen has aria-current="page".
- Each button really does something in the page. No <form> nor onSubmit: the closed frame does not let them go, use onClick.
- Nothing is fetched elsewhere: no web address, no distant image, no fetch, no localStorage.
- Write “${SAMPLE()}” at the top of the page. 8 sample lines, without a real person nor a real brand.
- No provisional text, no false review, no figure shown as true.
- The page fits a phone of 390 pixels without scrolling sideways. Readable texts, a label on each field.`
  );

/** A model online writes the whole interface. null: nothing usable. */
export async function writeCode(ctx, sheet) {
  const answer = await ctx.ask(
    `${tr('Écris le prototype décrit par cette fiche, validée par l’utilisateur.', 'Write the prototype described by this sheet, validated by the user.')}\n${JSON.stringify({ name: sheet.name, goal: sheet.goal, who: sheet.who, accent: ACCENTS[sheet.accent], screens: sheet.screens.map(({ title, kind }) => ({ title, kind })), data: sheet.data, actions: actionsOf(sheet) }, null, 1)}\n\n${RULES()}\n- ${tr('Langue de la page : français.', 'Language of the page: English.')}`,
    { raw: true, sources: false, notes: false, figures: false, facts: true, maxTokens: 16_000 }
  );
  return codeIn(inCode(ctx, answer));
}

/** What is wrong before anything is shown. The template never needs it. */
export function staticProblems(code, sheet) {
  const words = [...code.matchAll(/>([^<>{}]{3,300})</g), ...code.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.){3,300})\1/g)].map((m) => m[2] ?? m[1]);
  const out = [];
  const bad = words.find((w) => provisional(w));
  if (bad) out.push(tr(`Texte provisoire : « ${bad.trim().slice(0, 80)} ».`, `Provisional text: “${bad.trim().slice(0, 80)}”.`));
  const praise = words.find((w) => boasts(w));
  if (praise)
    out.push(tr(`Avis ou promesse sans source : « ${praise.trim().slice(0, 80)} ».`, `Review or promise without a source: “${praise.trim().slice(0, 80)}”.`));
  if (!/donn[ée]es d[’']exemple|sample data|example data/i.test(code))
    out.push(tr(`Il manque la mention « ${SAMPLE()} ».`, `The line “${SAMPLE()}” is missing.`));
  const away = [...code.matchAll(/https?:\/\/[^\s'"`)<>]+/g)]
    .map((m) => m[0])
    .find((u) => !/^https?:\/\/(?:www\.w3\.org|example\.(?:com|org)|exemple\.fr)/.test(u));
  if (away || /\bfetch\s*\(|XMLHttpRequest|WebSocket/.test(code))
    out.push(tr('La page va chercher quelque chose ailleurs : tout doit être dedans.', 'The page fetches something elsewhere: everything must be inside.'));
  if (/\b(?:localStorage|sessionStorage|indexedDB)\b/.test(code))
    out.push(
      tr('La page veut enregistrer dans le navigateur : ce cadre ne le permet pas.', 'The page wants to save in the browser: this frame does not allow it.')
    );
  if (/<form[\s>]|onSubmit/.test(code))
    out.push(tr('Un formulaire <form> ne part jamais dans ce cadre : un bouton avec onClick.', 'A <form> never goes in this frame: a button with onClick.'));
  const missing = sheet.screens.filter((s) => !fold(code).includes(fold(s.title))).map((s) => s.title);
  if (missing.length) out.push(tr(`Écran absent : ${missing.join(', ')}.`, `Screen missing: ${missing.join(', ')}.`));
  return out;
}

const list = (v, max, size) =>
  (Array.isArray(v) ? v : [])
    .filter((x) => typeof x === 'string')
    .slice(0, max)
    .map((x) => x.slice(0, size));
/** What the screen says it saw: only what is expected is kept. */
export const cleanTrial = (r) => ({
  errors: list(r?.errors, 10, 400),
  screens: list(r?.screens, 20, 80),
  words: list(r?.words, 10, 60),
  dead: list(r?.dead, 20, 140),
  wide: (Array.isArray(r?.wide) ? r.wide : [])
    .slice(0, 10)
    .map((w) => ({ screen: String(w?.screen || '').slice(0, 80), by: Math.max(0, Math.round(Number(w?.by)) || 0) })),
  buttons: Math.max(0, Math.round(Number(r?.buttons)) || 0),
});
/** A trial in plain words. `broken`: the display itself failed. */
export function trialProblems(t, sheet) {
  const opened = t.screens.map(fold);
  const shut = sheet.screens.filter((s) => !opened.includes(fold(s.title))).map((s) => s.title);
  return {
    broken: t.errors.length > 0 || !t.screens.length,
    problems: [
      ...t.errors.map((e) => tr(`Erreur d’affichage : ${e}`, `Display error: ${e}`)),
      ...(shut.length ? [tr(`Écran jamais ouvert : ${shut.join(', ')}.`, `Screen never opened: ${shut.join(', ')}.`)] : []),
      ...t.dead.map((d) => tr(`Bouton sans effet : ${d}.`, `Button without an effect: ${d}.`)),
      ...t.wide.map((w) =>
        tr(
          `Plus large qu’un téléphone${w.screen ? `, écran « ${w.screen} »` : ''} : ${w.by} pixels de trop.`,
          `Wider than a phone${w.screen ? `, screen “${w.screen}”` : ''}: ${w.by} pixels too many.`
        )
      ),
      ...t.words.map((w) => tr(`Texte anormal à l’écran : « ${w} ».`, `Odd text on the screen: “${w}”.`)),
    ],
  };
}

/** Only the changed lines come back; all of them are put in place, or none. @returns {Promise<string>} the page, changed or not */
export async function repair(ctx, code, problems) {
  let refused = '';
  for (let n = 0; n < 2; n++) {
    const answer = await ctx.ask(
      [
        tr(
          'Ce prototype a été affiché pour de vrai et essayé. Corrige ce qui suit, sans rien changer d’autre.',
          'This prototype was really shown and tried. Correct what follows, without changing anything else.'
        ),
        problems.map((p) => `- ${p}`).join('\n'),
        tr(
          'Réponds seulement avec les lignes qui changent, en blocs. « AVANT » recopie des lignes entières de la page, exactement, assez pour ne se trouver qu’une fois :',
          'Answer only with the lines that change, in blocks. “BEFORE” copies whole lines of the page, exactly, enough of them to be found only once:'
        ),
        '<<<<<<< AVANT\n…\n=======\n…\n>>>>>>> APRÈS',
        refused,
        `# ${tr('La page', 'The page')}\n${code}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      { raw: true, sources: false, notes: false, figures: false, maxTokens: 6000 }
    );
    const out = applyEdits(code, editsOf(answer));
    if (out.ok) return inCode(ctx, out.text);
    refused = {
      none: tr('Ta réponse précédente n’avait aucun bloc.', 'Your previous answer had no block.'),
      empty: tr(
        `Dans ta réponse précédente, le bloc ${out.at + 1} ne disait pas quelles lignes changer.`,
        `In your previous answer, block ${out.at + 1} did not say which lines to change.`
      ),
      missing: tr(
        `Dans ta réponse précédente, les lignes « AVANT » du bloc ${out.at + 1} ne sont pas dans la page.`,
        `In your previous answer, the “BEFORE” lines of block ${out.at + 1} are not in the page.`
      ),
      several: tr(
        `Dans ta réponse précédente, les lignes « AVANT » du bloc ${out.at + 1} se trouvent plusieurs fois : prends-en plus.`,
        `In your previous answer, the “BEFORE” lines of block ${out.at + 1} are found several times: take more of them.`
      ),
    }[out.why];
  }
  return code;
}

/** What the trial on the screen showed. */
export const triedText = (trial) =>
  trial?.state === 'done'
    ? trial.problems.length
      ? `${tr('Essayé pour de vrai par OpenLab. Il reste à corriger :', 'Really tried by OpenLab. Still to be corrected:')}\n\n${trial.problems.map((p) => `- ${p}`).join('\n')}`
      : tr(
          `Essayé pour de vrai par OpenLab, à la largeur d’un téléphone : ${trial.screens} écrans ouverts, ${trial.buttons} boutons essayés, tous agissent, aucune erreur d’affichage.`,
          `Really tried by OpenLab, at the width of a phone: ${trial.screens} screens opened, ${trial.buttons} buttons tried, all of them act, no display error.`
        )
    : tr(
        'Pas encore essayé à l’écran : OpenLab l’essaie dès que cette étude est ouverte.',
        'Not tried on the screen yet: OpenLab tries it as soon as this study is open.'
      );

/** The prototype in the report: what it is, what its trial showed, and where it stops. */
export function protoText(build) {
  if (!build?.artifact_id) return '';
  const { sheet, trial, by, wrong = [] } = build;
  return [
    tr(
      `**${sheet.name}** : ${sheet.screens.map((s) => s.title).join(', ')}. Il est dans la Bibliothèque.`,
      `**${sheet.name}**: ${sheet.screens.map((s) => s.title).join(', ')}. It is in the Library.`
    ),
    by === 'template'
      ? tr(
          'Le modèle a écrit les textes et les exemples ; les écrans viennent d’un gabarit d’OpenLab.',
          'The model wrote the texts and the examples; the screens come from a template of OpenLab.'
        )
      : tr('Le modèle a écrit toute l’interface.', 'The model wrote the whole interface.'),
    build.fallback &&
      tr(
        'L’interface écrite par le modèle ne s’affichait pas : OpenLab l’a remplacée par son gabarit.',
        'The interface written by the model could not be shown: OpenLab replaced it with its template.'
      ),
    triedText(trial),
    wrong.length && trial?.state !== 'done' && `${tr('Vu dans le code :', 'Seen in the code:')}\n\n${wrong.map((p) => `- ${p}`).join('\n')}`,
    LIMIT(),
  ]
    .filter(Boolean)
    .join('\n\n');
}
export const LIMIT = () =>
  tr(
    'Un prototype montre une idée. Il n’a ni vraie base de données, ni comptes, ni garantie de sécurité, et ses données sont inventées.',
    'A prototype shows an idea. It has no real database, no accounts, no guarantee of security, and its data are invented.'
  );
