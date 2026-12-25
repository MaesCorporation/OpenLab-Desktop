// The files the user asks for in plain words. When a model answers without making them, OpenLab asks it once more:
// small models often write the content, or a program to run oneself, in place of the file.
import { tr } from '../i18n.mjs';
import { countAsked } from './size.mjs';

const word = (list) => `(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`;
const MAKE = new RegExp(
  word(
    'fais(?:-moi)?|fait(?:es)?|cr[ée]e[rsz]?|g[ée]n[èeé]re[rsz]?|produi(?:s|re|sez)|pr[ée]pare[rsz]?|exporte[rsz]?|enregistre[rsz]?|convertis|mets|make|create|generate|produce|prepare|export|save|convert|build|put' +
      // To give is to make only when a file follows: "give me a summary" asks for none.
      '|(?:donne[rsz]?|rends?|livre[rsz]?|give|deliver|return)(?:[- ]moi|\\s+me)?\\s+(?:(?:un|une|a|an)\\s+(?:fichier|file|tableur|classeur|spreadsheet|excel|csv|pdf|word)|(?:l[ea]s?|the|des|some|\\d+|deux|trois|quatre|cinq|six|two|three|four|five)\\s+(?:fichiers?|files?)|[\\p{L}\\p{N}][\\p{L}\\p{N}_.-]*\\.(?:xlsx|csv|pdf|docx))|(?:donne[rsz]?|rends?|livre[rsz]?)[- ](?:l[ea]s?|moi)(?=\\s+(?:en|au format)\\s)'
  ),
  'iu'
);
const KINDS = [
  ['xlsx', 'excel|xlsx'],
  ['csv', 'csv'],
  ['pdf', 'pdf'],
  ['docx', 'word|docx'],
  ['pptx', 'power\\s?point|pptx'],
];
const ARTICLE =
  'un|une|des|deux|trois|en|vers|a|an|as|into|to|in|two|three|\\d+|et|and|ou|or|,|format|fichiers?|files?|tableaux?|tableurs?|documents?|rapports?|report|table|classeur|sheet|spreadsheet';
const NAME = /[\p{L}\p{N}][\p{L}\p{N}_.-]*\.(xlsx|csv|pdf|docx|pptx)(?![\p{L}\p{N}])/giu;
/** A program or a text, by its name only: “a Python script litres.py”. Not a page or a drawing: those are often artifacts. */
export const PROGRAMS = { py: 'python', js: 'javascript', mjs: 'javascript' };
const PLAIN = /(?<![\p{L}\p{N}_./\\-])[\p{L}\p{N}][\p{L}\p{N}_-]*\.(py|js|mjs|ts|json|txt|sql|sh|ps1|xml|ya?ml)(?![\p{L}\p{N}])/giu;
/** Not files: what a page is written with. */
const LIBRARY = /^(?:node|deno|bun|express|next|nuxt|nest|react|vue|angular|ember|alpine|backbone|three|d3|p5|chart|discord|socket|moment)\.js$/i;
/** Before its name: it is read, changed or spoken of, not made. */
const READ = new RegExp(
  word(
    'd[eu]|des|dans|sur|avec|pour|depuis|selon|comme|vers|lis|lire|lance[rz]?|ex[ée]cute[rz]?|ouvre|ouvrir|utilise[rz]?|corrige[rz]?|modifie[rz]?|regarde[rz]?|explique[rz]?|r[ée]sume[rz]?|en|from|of|in|on|with|for|like|using|into|to|read|run|open|use|fix|edit|change|explain|check|look|summari[sz]e'
  ),
  'iu'
);

/** “Fais une présentation de 5 diapos”, or these words alone: slides are asked for, though no kind of file is named. */
const DECK = '(?:pr[ée]sentation|diaporama|slide ?deck|deck|presentation)';
const FEW = '(?:\\s+(?!(?:sur|about|on|pour|for|of|de|du|des|d|comment|how)(?![\\p{L}\\p{N}]))[\\p{L}\\p{N}’\'-]+){0,3}';
const SLIDES_MADE = new RegExp(`${MAKE.source}(?:[- ](?:moi|nous|me|us))?${FEW}\\s+(?:${DECK}(?=[^.;\\n]{0,40}\\s(?:diapositives?|diapos?|slides?)(?!\\p{L}))|(?:diapositives?|diapos?|slides?)(?!\\p{L})|[\\p{L}\\d]+-slide\\s+${DECK})`, 'iu');
const SLIDES_ALONE = new RegExp(`^\\s*(?:une|un|a|the)?\\s*${DECK}\\s+(?:de|of|en|in|with|avec)\\s+[\\p{L}\\d]+\\s+(?:diapositives?|diapos?|slides?)(?!\\p{L})`, 'iu');

/**
 * @param {string} asked the user's own words
 * @param {string[]} known files already joined: they are read, not made
 * @returns {{name:string, ext:string, count?:number}[]} `name` is empty when only the kind was said; `count`: its slides, or
 *   the most pages it can take
 */
export function wantedFiles(asked, known = []) {
  const text = String(asked || '').slice(0, 4000);
  const deck = !known.some((n) => /\.pptx?$/i.test(n)) && (SLIDES_MADE.test(text) || SLIDES_ALONE.test(text));
  const start = MAKE.exec(text) || (deck && { index: 0 });
  if (!start) return [];
  const rest = text.slice(start.index);
  const have = new Set(known.map((n) => n.toLowerCase()));
  const named = [...rest.matchAll(NAME)].filter(([n]) => !have.has(n.toLowerCase())).map(([name, ext]) => ({ name, ext: ext.toLowerCase() }));
  for (const m of rest.matchAll(PLAIN)) {
    // The few words that lead to it, from the last comma, “and”, or name.
    const lead = rest.slice(0, m.index).split(/[,;:.\n]|\s(?:et|and|puis|then)\s/i).at(-1);
    if (!have.has(m[0].toLowerCase()) && !LIBRARY.test(m[0]) && !READ.test(lead) && !named.some((f) => f.name === m[0])) named.push({ name: m[0], ext: m[1].toLowerCase() });
  }
  const said = KINDS.filter(
    ([ext, w]) =>
      !named.some((f) => f.ext === ext) &&
      !known.some((n) => n.toLowerCase().endsWith(`.${ext}`)) &&
      new RegExp(`(?:${word(ARTICLE)}|,)\\s*(?:${w})(?![\\p{L}\\p{N}]|\\.\\p{L})`, 'iu').test(rest.replace(NAME, ' '))
  ).map(([ext]) => ({ name: '', ext }));
  if (deck && ![...named, ...said].some((f) => f.ext === 'pptx')) said.push({ name: '', ext: 'pptx' });
  // The length said is the one of a file that is made: with one of this kind already joined, it could be about that one.
  return [...named, ...said].slice(0, 10).map((f) => {
    const count = known.some((n) => n.toLowerCase().endsWith(`.${f.ext}`)) ? 0 : countAsked(text, f.ext);
    return count ? { ...f, count } : f;
  });
}

// --- What a study must give, in plain words ---

const plain = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/’/g, "'")
    .toLowerCase();
const VERBS =
  '(?:fai(?:s|re|tes)|cree[rsz]?|genere[rsz]?|produi(?:s|re|sez)|prepare[rsz]?|developpe[rsz]?|construi(?:s|re|sez)|concevoir|concois|redige[rsz]?|ecri(?:s|re|vez)|donne[rsz]?|make|create|build|generate|develop|design|write|prepare|produce|give)';
/** From the verb to its object, nothing else: not “fais un rapport sur la création d'une application”. */
const OBJECT = new RegExp(`(?:^|[^\\p{L}])${VERBS}(?:[- ](?:moi|nous|me|us))?(?:\\s+(?!(?:sur|about|on|pour|for|of|de|du|des|d|comment|how)(?![\\p{L}\\p{N}]))[\\p{L}\\p{N}'-]+){0,4}\\s+(?:[dl]')?$`, 'u');
const ALONE = /^\s*(?:(?:un|une|le|la|les|mon|ma|a|an|the|my)\s+)?(?:(?:petite?|simple|small)\s+)?$/;
const WISH = /\b(?:je (?:veux|voudrais|souhaite|cherche)|j'aimerais|i (?:want|need|wish)|i(?: would|'d) like)\b/;
const POLITE = /\b(?:peux-tu|pouvez-vous|pourrais-tu|pourriez-vous|tu peux|can you|could you|please)\b/;
const QUESTION = /^\s*(?:comment|combien|pourquoi|quand|ou|quel(?:le)?s?|qui|que|faut-il|est-ce|vaut-il|how|what|why|when|where|which|who|should|is it|are)(?![\p{L}-])/u;

/**
 * Which result does this request want? The words that name a result are in the file of each recipe
 * (server/research/recipes): `named`, looked for as what is to be made, `clear`, that cannot mean anything else, and `maybe`.
 * @param {string} asked
 * @param {{id:string, words?:{named?:RegExp, clear?:RegExp, maybe?:RegExp}}[]} recipes
 * @returns {{recipe:string, recipes:string[], sure:boolean, all?:string[]} | null} `recipe`: only when there is no doubt. Else one
 *   question is asked, between `recipes` and the usual report. `all`: several are named without a doubt. null: a study like any other.
 */
export function wantedResult(asked, recipes) {
  const text = plain(asked).slice(0, 4000);
  const asks = QUESTION.test(text) && !POLITE.test(text);
  const found = recipes.flatMap(({ id, words = {} }) => {
    const m = !asks && words.named?.exec(text);
    const before = m ? text.slice(0, m.index) : '';
    const made = Boolean(m) && OBJECT.test(before);
    if (made || (m && ALONE.test(before))) return [{ id, at: m.index, over: words.over, clear: Boolean(words.clear?.test(text)), sure: (made && !WISH.test(before)) || Boolean(words.clear?.test(text)) }];
    return words.maybe?.test(text) ? [{ id, at: 9999, sure: false }] : [];
  });
  // “A complete application” names one thing, not a prototype beside it, unless the prototype is named too.
  const hits = found.filter((h) => h.clear || !found.some((x) => x.over?.includes(h.id)));
  if (!hits.length) return null;
  const sure = hits.filter((h) => h.sure);
  hits.sort((a, b) => Number(b.sure) - Number(a.sure) || a.at - b.at);
  return {
    recipe: sure.length === 1 ? sure[0].id : '',
    recipes: hits.map((h) => h.id).slice(0, 3),
    sure: sure.length === 1,
    ...(sure.length > 1 ? { all: sure.map((h) => h.id) } : {}),
  };
}

/** What each tool that can make files said of them. */
const toldBy = (executed) =>
  executed
    .filter((t) => !t.isError && /^(sandbox_|skill_exec_|mcp__|connector_fs_write|code_propose_edit|delegate_task$)/.test(t.name))
    .map((t) => {
      try {
        const r = JSON.parse(t.output);
        return { names: [r.file, ...[...(r.files || []), ...(r.joined_files || [])].map((f) => f.name)].filter((n) => typeof n === 'string'), words: `${t.args?.path || ''}` };
      } catch {
        return { names: [], words: `${t.output}` };
      }
    });
/** The names of the files made so far. */
export const filesMade = (executed) => [...new Set(toldBy(executed).flatMap((t) => t.names))];

/** Those no tool made. */
export function owedFiles(wanted, executed) {
  const made = toldBy(executed)
    .flatMap((t) => [...t.names, t.words])
    .join('\n')
    .toLowerCase();
  return wanted.filter((f) => !made.includes(`.${f.ext}`));
}

/** The programs that ran to the end and made no file: a calculation, not the making of a document. */
export const ranWell = (executed) =>
  executed
    .filter((t) => t.name === 'sandbox_run' && !t.isError && /"status":\s*"succeeded"/.test(t.output) && !filesMade([t]).length)
    .map((t) => ({ language: t.args?.language, code: String(t.args?.code || '') }));
export const failedProgram = (t) => t.name === 'sandbox_run' && (t.isError || /"status":\s*"(failed|stopped)"/.test(t.output));

/** Said to the model once OpenLab made them itself. */
export const nowThere = (names, from) =>
  tr(
    `[OpenLab] ${names.join(', ')} : créé${names.length > 1 ? 's' : ''} par OpenLab${from ? `, à partir de ${from}` : ''}. N’écris plus de programme pour cela. Termine ta réponse en une ou deux phrases, en nommant les fichiers.`,
    `[OpenLab] ${names.join(', ')}: made by OpenLab${from ? `, from ${from}` : ''}. Write no more program for that. End your answer in one or two sentences, naming the files.`
  );
/** A program given to the user to run, in place of the files: not an answer, once the files are there. */
export const programForUser = (asked, text) =>
  /```(?:python|py|js|javascript|bash|sh|shell|powershell)\b/i.test(text) && !/\b(?:scripts?|programmes?|programs?|code)\b/i.test(asked);
export const unreadable = () =>
  tr(
    '[OpenLab] Ta dernière réponse n’a pas pu être lue. Recommence : écris ta réponse à l’utilisateur, ou appelle un seul outil.',
    '[OpenLab] Your last answer could not be read. Start again: write your answer to the user, or call one tool only.'
  );
/** The model said nothing at the end, but its files are there. */
export const filesReady = (names, unfinished) =>
  unfinished
    ? tr(
        `Le modèle n’a pas pu finir sa réponse. Voici ce qui a été créé : ${names.join(', ')}.`,
        `The model could not finish its answer. Here is what was made: ${names.join(', ')}.`
      )
    : tr(`Voici vos fichiers : ${names.join(', ')}.`, `Here are your files: ${names.join(', ')}.`);
/** Said to the user, when the answer does not name them. */
export const madeHere = (names, from) =>
  tr(
    `OpenLab a créé lui-même ${names.join(', ')}${from ? `, avec le contenu de ${from}` : ''}.`,
    `OpenLab made ${names.join(', ')} itself${from ? `, with the content of ${from}` : ''}.`
  );

/**
 * A call written in the answer instead of being made, as small models do: {"action": "sandbox_file", "name": …}.
 * Only for the tools of the closed box, which reach nothing outside of it: words never send, delete or pay.
 * @returns {{name:string, args:object}|null}
 */
export function calledInWords(text) {
  const t = String(text || '');
  const blocks = [
    ...t.matchAll(/```(?:json|tool_call|tool_code)?\s*(\{[\s\S]*?\})\s*```/g),
    ...t.matchAll(/<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g),
  ].map((m) => m[1]);
  // The way the Qwen models write it: <function=sandbox_file><parameter=name>a.py</parameter>…</function>.
  const tagged = /<function=(sandbox_(?:file|run))>([\s\S]*?)(?:<\/function>|<\/tool_call>|$)/.exec(t);
  if (tagged) {
    const args = Object.fromEntries([...tagged[2].matchAll(/<parameter=(\w+)>\r?\n?([\s\S]*?)\r?\n?<\/parameter>/g)].map((m) => [m[1], m[2]]));
    if (args.content || args.code) return { name: tagged[1], args };
  }
  if (/^\s*\{[\s\S]*\}\s*$/.test(t)) blocks.push(t);
  for (const b of blocks) {
    const r = parsed(b);
    const name = [r?.action, r?.tool, r?.tool_name, r?.function?.name, r?.function, r?.name].find((n) => /^sandbox_(file|run)$/.test(n));
    if (!name) continue;
    const { action, tool, tool_name, function: fn, ...rest } = r;
    const inside = r.arguments ?? r.parameters ?? r.args ?? r.input ?? r.action_input ?? fn?.arguments ?? rest;
    const args = typeof inside === 'string' ? parsed(inside) : inside;
    if (args && typeof args === 'object' && (args.content || args.code)) return { name, args };
  }
  return null;
}
const parsed = (s) => {
  // Lines written as such inside a text: not JSON, and easy to read.
  for (const x of [s, s.replace(/"(?:[^"\\]|\\.)*"/g, (q) => q.replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t'))])
    try {
      return JSON.parse(x);
    } catch {
      // the other way
    }
  return null;
};
/** Said to the user when all was tried. */
export const neverMade = (owed) => {
  const list = owed.map((f) => f.name || `.${f.ext}`).join(', ');
  return tr(
    `**Vérifié par OpenLab :** ${list} n’a pas été créé, quoi qu’en dise cette réponse. Demandez-le de nouveau, ou choisissez un modèle plus capable.`,
    `**Checked by OpenLab:** ${list} was not made, whatever this answer says. Ask for it again, or choose a more capable model.`
  );
};

export const askAgain = (owed) => {
  const list = owed.map((f) => f.name || `.${f.ext}`).join(', ');
  const scripts = owed.filter((f) => PROGRAMS[f.ext]).map((f) => f.name);
  const end = scripts.length
    ? tr(`Pour ${scripts.join(', ')}, « content » est le programme lui-même. N’écris pas de lien.`, `For ${scripts.join(', ')}, “content” is the program itself. Write no link.`)
    : tr('N’écris ni programme à lancer, ni lien.', 'Write no program to run and no link.');
  return tr(
    `[Rappel d’OpenLab] L’utilisateur a demandé de vrais fichiers et ils n’existent pas encore : ${list}. Crée-les maintenant avec l’outil sandbox_file, un appel par fichier (« name » et « content »), puis dis en une phrase ce qu’ils contiennent. ${end}`,
    `[Reminder from OpenLab] The user asked for real files and they do not exist yet: ${list}. Make them now with the sandbox_file tool, one call per file (“name” and “content”), then say in one sentence what they hold. ${end}`
  );
};
