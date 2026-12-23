import { tx } from '../i18n';
import type { SandboxRun, ToolCallRecord } from '../types';

/** Run ids of the programs a message started, in order. */
export const runsOf = (tools: ToolCallRecord[] = []) =>
  tools.flatMap((t) => (t.name === 'sandbox_run' || t.name.startsWith('skill_exec_') ? /"run_id":\s*"([0-9a-f-]{36})"/.exec(t.output || '')?.[1] || [] : []));

export const languageName = (l: string) => ({ python: 'Python', javascript: 'JavaScript', shell: 'Shell' })[l] || l;

export const sizeOf = (n: number) =>
  n < 1000
    ? tx(`${n} octets`, `${n} bytes`)
    : n < 1e6
      ? `${Math.round(n / 1e3)} ${tx('Ko', 'KB')}`
      : `${(n / 1e6).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 1 })} ${tx('Mo', 'MB')}`;

export const extOf = (name: string) => (/\.([^./\\]+)$/.exec(name)?.[1] || '').toLowerCase();

export type FileFamily = 'sheet' | 'word' | 'pdf' | 'slides' | 'image' | 'sound' | 'film' | 'archive' | 'code' | 'web' | 'data' | 'base' | 'text' | 'other';
const FAMILIES: [FileFamily, RegExp][] = [
  ['sheet', /^(csv|tsv|xls[xmb]?|ods|numbers)$/],
  ['word', /^(docx?|docm|odt|rtf|pages)$/],
  ['pdf', /^pdf$/],
  ['slides', /^(pptx?|pptm|odp|key)$/],
  ['image', /^(png|jpe?g|webp|gif|svg|bmp|avif|ico|tiff?|heic|psd)$/],
  ['sound', /^(mp3|wav|ogg|m4a|flac|opus|aac|mid)$/],
  ['film', /^(mp4|webm|mov|m4v|avi|mkv)$/],
  ['archive', /^(zip|tar|tgz|gz|7z|rar|bz2|xz)$/],
  ['web', /^(html?|css)$/],
  ['data', /^(json|jsonl|ya?ml|xml|toml|ini|cfg|conf|env)$/],
  ['base', /^(db|sqlite3?|sql|parquet)$/],
  ['code', /^(py|ipynb|js|mjs|cjs|jsx|tsx?|rb|go|rs|java|c|h|cpp|hpp|cs|php|sh|ps1|bat|cmd|r|lua|swift|kt|vue)$/],
  ['text', /^(txt|md|markdown|log|srt|vtt|tex|ics|vcf|epub|eml)$/],
];
/** The family of a file, for its sign and its colour. */
export const familyOf = (name: string): FileFamily => FAMILIES.find(([, re]) => re.test(extOf(name)))?.[0] || 'other';

/** What kind of file it is, in plain words. */
export const typeName = (name: string) => {
  const ext = extOf(name);
  const kinds: [RegExp, string][] = [
    [/^xls[xm]?$/, 'Excel'],
    [/^docx?$/, 'Word'],
    [/^pptx?$/, 'PowerPoint'],
    [/^(png|jpe?g|webp|gif|svg|bmp|avif)$/, tx(`Image ${ext.toUpperCase()}`, `${ext.toUpperCase()} picture`)],
    [/^(csv|tsv)$/, tx(`Tableau ${ext.toUpperCase()}`, `${ext.toUpperCase()} table`)],
    [/^(mp3|wav|ogg|m4a|flac|opus)$/, tx(`Son ${ext.toUpperCase()}`, `${ext.toUpperCase()} sound`)],
    [/^(mp4|webm|mov|m4v)$/, tx(`Vidéo ${ext.toUpperCase()}`, `${ext.toUpperCase()} video`)],
    [/^(zip|tar|tgz|gz|7z|rar|bz2|xz)$/, tx(`Archive ${ext.toUpperCase()}`, `${ext.toUpperCase()} archive`)],
    [/^html?$/, tx('Page web', 'Web page')],
    [/^txt$/, tx('Texte', 'Text')],
    [/^(md|markdown)$/, 'Markdown'],
    [/^pdf$/, 'PDF'],
    [/^odt$/, tx('Texte OpenDocument', 'OpenDocument text')],
    [/^ods$/, tx('Classeur OpenDocument', 'OpenDocument spreadsheet')],
    [/^odp$/, tx('Présentation OpenDocument', 'OpenDocument presentation')],
    [/^rtf$/, tx('Texte RTF', 'RTF text')],
  ];
  const known = kinds.find(([re]) => re.test(ext))?.[1];
  if (known || !ext) return known || tx('Fichier', 'File');
  const family = familyOf(name);
  return family === 'code'
    ? tx(`Code ${ext.toUpperCase()}`, `${ext.toUpperCase()} code`)
    : family === 'data'
      ? tx(`Données ${ext.toUpperCase()}`, `${ext.toUpperCase()} data`)
      : tx(`Fichier ${ext.toUpperCase()}`, `${ext.toUpperCase()} file`);
};

export const wallsName = (kind: string) =>
  ({
    appcontainer: tx('Boîte fermée par Windows (AppContainer)', 'Box closed by Windows (AppContainer)'),
    bubblewrap: tx('Boîte fermée par Linux (bubblewrap)', 'Box closed by Linux (bubblewrap)'),
    seatbelt: tx('Boîte fermée par macOS (Seatbelt)', 'Box closed by macOS (Seatbelt)'),
  })[kind] || tx('Sans bac à sable, avec votre accord', 'Without a sandbox, with your agreement');

export const statusName = (r: Pick<SandboxRun, 'status' | 'message'>) =>
  ({
    running: tx('En cours…', 'Running…'),
    succeeded: tx('Terminé', 'Done'),
    failed: tx('Terminé avec une erreur', 'Ended with an error'),
    stopped: r.message || tx('Arrêté', 'Stopped'),
  })[r.status];

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name.split('/').pop() || name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
