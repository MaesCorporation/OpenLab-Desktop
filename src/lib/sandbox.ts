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
  ];
  return kinds.find(([re]) => re.test(ext))?.[1] || ext.toUpperCase() || tx('Fichier', 'File');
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
