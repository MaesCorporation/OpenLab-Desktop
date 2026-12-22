// The files the user asks for in plain words. When a model answers without making them, OpenLab asks it once more:
// small models often write the content, or a program to run oneself, in place of the file.
import { tr } from '../i18n.mjs';

const word = (list) => `(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`;
const MAKE = new RegExp(
  word(
    'fais(?:-moi)?|fait(?:es)?|cr[ée]e[rsz]?|g[ée]n[èeé]re[rsz]?|produi(?:s|re|sez)|pr[ée]pare[rsz]?|exporte[rsz]?|enregistre[rsz]?|convertis|mets|make|create|generate|produce|prepare|export|save|convert|build|put' +
      // To give is to make only when a file follows: "give me a summary" asks for none.
      '|(?:donne[rsz]?|rends?|livre[rsz]?|give|deliver|return)(?:[- ]moi|\\s+me)?\\s+(?:un|une|a|an)\\s+(?:fichier|file|tableur|classeur|spreadsheet|excel|csv|pdf|word)|(?:donne[rsz]?|rends?|livre[rsz]?)[- ](?:l[ea]s?|moi)(?=\\s+(?:en|au format)\\s)'
  ),
  'iu'
);
const KINDS = [
  ['xlsx', 'excel|xlsx'],
  ['csv', 'csv'],
  ['pdf', 'pdf'],
  ['docx', 'word|docx'],
];
const ARTICLE =
  'un|une|des|deux|trois|en|vers|a|an|as|into|to|in|two|three|\\d+|et|and|ou|or|,|format|fichiers?|files?|tableaux?|tableurs?|documents?|rapports?|report|table|classeur|sheet|spreadsheet';
const NAME = /[\p{L}\p{N}][\p{L}\p{N}_.-]*\.(xlsx|csv|pdf|docx)(?![\p{L}\p{N}])/giu;

/**
 * @param {string} asked the user's own words
 * @param {string[]} known files already joined: they are read, not made
 * @returns {{name:string, ext:string}[]} `name` is empty when only the kind was said
 */
export function wantedFiles(asked, known = []) {
  const text = String(asked || '').slice(0, 4000);
  const start = MAKE.exec(text);
  if (!start) return [];
  const rest = text.slice(start.index);
  const have = new Set(known.map((n) => n.toLowerCase()));
  const named = [...rest.matchAll(NAME)].filter(([n]) => !have.has(n.toLowerCase())).map(([name, ext]) => ({ name, ext: ext.toLowerCase() }));
  const said = KINDS.filter(
    ([ext, w]) =>
      !named.some((f) => f.ext === ext) &&
      !known.some((n) => n.toLowerCase().endsWith(`.${ext}`)) &&
      new RegExp(`(?:${word(ARTICLE)}|,)\\s*(?:${w})(?![\\p{L}\\p{N}]|\\.\\p{L})`, 'iu').test(rest.replace(NAME, ' '))
  ).map(([ext]) => ({ name: '', ext }));
  return [...named, ...said].slice(0, 10);
}

/** Those no tool made. */
export function owedFiles(wanted, executed) {
  const out = executed
    .filter((t) => !t.isError && /^(sandbox_|skill_exec_|mcp__|connector_fs_write)/.test(t.name))
    .map((t) => {
      try {
        const r = JSON.parse(t.output);
        return [r.file, ...(r.files || []).map((f) => f.name), t.args?.path].filter(Boolean).join('\n');
      } catch {
        return `${t.output}`;
      }
    });
  const made = out.join('\n').toLowerCase();
  return wanted.filter((f) => !made.includes(`.${f.ext}`));
}

export const failedProgram = (t) => t.name === 'sandbox_run' && (t.isError || /"status":\s*"(failed|stopped)"/.test(t.output));

/** Said to the model once OpenLab made them itself. */
export const nowThere = (names, from) =>
  tr(
    `[OpenLab] ${names.join(', ')} : créé${names.length > 1 ? 's' : ''} par OpenLab${from ? `, à partir de ${from}` : ''}. N’écris plus de programme pour cela. Termine ta réponse en une ou deux phrases, en nommant les fichiers.`,
    `[OpenLab] ${names.join(', ')}: made by OpenLab${from ? `, from ${from}` : ''}. Write no more program for that. End your answer in one or two sentences, naming the files.`
  );
/** Said to the user, when the answer does not name them. */
export const madeHere = (names, from) =>
  tr(
    `OpenLab a créé lui-même ${names.join(', ')}${from ? `, avec le contenu de ${from}` : ''}.`,
    `OpenLab made ${names.join(', ')} itself${from ? `, with the content of ${from}` : ''}.`
  );

export const askAgain = (owed) => {
  const list = owed.map((f) => f.name || `.${f.ext}`).join(', ');
  return tr(
    `[Rappel d’OpenLab] L’utilisateur a demandé de vrais fichiers et ils n’existent pas encore : ${list}. Crée-les maintenant avec l’outil sandbox_file, un appel par fichier (« name » et « content »), puis dis en une phrase ce qu’ils contiennent. N’écris ni programme à lancer, ni lien.`,
    `[Reminder from OpenLab] The user asked for real files and they do not exist yet: ${list}. Make them now with the sandbox_file tool, one call per file (“name” and “content”), then say in one sentence what they hold. Write no program to run and no link.`
  );
};
