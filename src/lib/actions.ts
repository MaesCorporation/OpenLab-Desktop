// What OpenLab really did, in plain words, from the calls it recorded: never from what the model says.
import { languageName } from './sandbox';
import type { ToolCallRecord } from '../types';
import { tx } from '../i18n';

export interface ActionLine {
  text: string;
  state: 'ok' | 'failed' | 'refused' | 'stopped';
  links: { title: string; url: string }[];
  /** Why it failed or was refused, whether the user agreed, whether it was tried again. */
  notes: string[];
}

const parse = (s: string): any => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
export const webLink = (url: unknown): string => {
  try {
    const u = new URL(String(url));
    return ['http:', 'https:'].includes(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
};
export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const short = (s: unknown, n = 120) => {
  const t = String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

/** A duration as people say it. */
export const spell = (ms: number) => {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return tx(`${s} seconde${s > 1 ? 's' : ''}`, `${s} second${s > 1 ? 's' : ''}`);
  const m = Math.floor(s / 60);
  return `${m} min${s % 60 ? ` ${s % 60} s` : ''}`;
};

/** The page a call read, with its title when it gave one. null for anything else. */
export function pageOf(tc: ToolCallRecord): { title: string; url: string } | null {
  if (!['connector_http_fetch', 'browser_open'].includes(tc.name) || !/^(GET|)$/i.test(String(tc.args?.method || ''))) return null;
  const url = webLink(tc.args?.url);
  return url ? { url, title: short(parse(tc.output || '')?.title, 70) || hostOf(url) } : null;
}

function what(tc: ToolCallRecord, out: any): string {
  const a = tc.args as Record<string, any>;
  const q = (s: unknown) => tx(`« ${short(s)} »`, `“${short(s)}”`);
  const site = a.url ? hostOf(String(a.url)) : '';
  switch (tc.name) {
    case 'connector_web_search': {
      const n = Array.isArray(out?.results) ? out.results.length : null;
      return (
        tx(`Recherche sur le web : ${q(a.query)}`, `Web search: ${q(a.query)}`) +
        (n === null ? '' : tx(`, ${n} résultat${n > 1 ? 's' : ''}`, `, ${n} result${n === 1 ? '' : 's'}`))
      );
    }
    case 'connector_http_fetch':
      return tx(`Page lue : ${site}`, `Page read: ${site}`);
    case 'code_read_file':
      return tx(`Lire ${short(a.path)}`, `Read ${short(a.path)}`) + (a.offset ? tx(`, ligne ${a.offset}`, `, line ${a.offset}`) : '');
    case 'code_search':
      return tx(`Chercher ${q(a.pattern)}`, `Search ${q(a.pattern)}`);
    case 'code_list_files':
      return tx('Lister les fichiers', 'List the files') + (a.glob || a.path ? ` : ${short(a.glob || a.path)}` : '');
    case 'code_output_read':
      return tx('Relire une sortie', 'Read an output again');
    case 'code_edit_file':
      return tx(`Modifier ${short(a.path)}`, `Edit ${short(a.path)}`);
    case 'code_write_file':
      return tc.view?.kind === 'diff' && tc.view.status === 'created' ? tx(`Créer ${short(a.path)}`, `Create ${short(a.path)}`) : tx(`Écrire ${short(a.path)}`, `Write ${short(a.path)}`);
    case 'code_delete_file':
      return tx(`Supprimer ${short(a.path)}`, `Delete ${short(a.path)}`);
    case 'acp_tool':
      return short(a.title) || tx('Action du programme', 'Action of the program');
    case 'code_github_state':
      return tx('GitHub : vérifications et relectures lues', 'GitHub: checks and reviews read');
    case 'code_github_push':
      return tx('Branche envoyée sur GitHub', 'Branch sent to GitHub');
    case 'code_github_pr':
      return tx(`Pull request : ${short(a.title)}`, `Pull request: ${short(a.title)}`);
    case 'connector_fs_read':
      return tx(`Fichier consulté : ${short(a.path)}`, `File read: ${short(a.path)}`);
    case 'connector_fs_list':
      return tx(`Dossier consulté : ${short(a.path || a.dir || '')}`, `Folder read: ${short(a.path || a.dir || '')}`);
    case 'code_shell':
    case 'connector_shell_exec':
      return tx(`Commande : ${short(a.command)}`, `Command: ${short(a.command)}`);
    case 'sandbox_file':
      return tx(`Fichier créé : ${short(a.name)}`, `File made: ${short(a.name)}`);
    case 'media_look':
      return tx(`Regardé de plus près : ${short(a.file)}${a.from ? ` (${a.from}${a.to ? `–${a.to}` : ''})` : ''}`, `Looked at closer: ${short(a.file)}${a.from ? ` (${a.from}${a.to ? `–${a.to}` : ''})` : ''}`);
    case 'sandbox_run':
      return tx(`Programme exécuté dans la boîte : ${short(a.why) || languageName(a.language)}`, `Program run in the box: ${short(a.why) || languageName(a.language)}`);
    case 'connector_sqlite_query':
      return tx(`Base de données interrogée : ${short(a.sql || a.query)}`, `Database read: ${short(a.sql || a.query)}`);
    case 'browser_open':
      return tx(`Page ouverte dans le navigateur : ${site}`, `Page opened in the browser: ${site}`);
    case 'browser_snapshot':
      return tx('Page lue dans le navigateur', 'Page read in the browser');
    case 'browser_click':
      return tx(`Clic dans la page${a._risk?.what ? ` : ${short(a._risk.what)}` : ''}`, `Click in the page${a._risk?.what ? `: ${short(a._risk.what)}` : ''}`);
    case 'browser_type':
      return tx('Texte écrit dans la page', 'Text typed in the page');
    case 'browser_select':
      return tx(`Choix dans une liste : ${short(a.value)}`, `Choice in a list: ${short(a.value)}`);
    case 'browser_scroll':
      return tx('Défilement de la page', 'Page scrolled');
    case 'browser_back':
      return tx('Retour à la page précédente', 'Back to the previous page');
    case 'browser_wait':
      return tx('Attente de la page', 'Waited for the page');
    case 'browser_screenshot':
      return tx('Capture de la page', 'Picture of the page');
    case 'browser_tabs':
      return tx('Liste des onglets du navigateur', 'List of the browser’s tabs');
    case 'browser_close':
      return tx('Onglet du navigateur fermé', 'Browser tab closed');
    case 'delegate_task':
      return tx(`Travail confié à un assistant : ${q(a.task || a.goal || a.instructions)}`, `Work given to a helper: ${q(a.task || a.goal || a.instructions)}`);
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tc.name);
  if (mcp) return tx(`Plug-in ${mcp[1]} : ${mcp[2].replace(/_/g, ' ')}`, `Plug-in ${mcp[1]}: ${mcp[2].replace(/_/g, ' ')}`);
  if (tc.name.startsWith('memory_')) return tx('Mémoire d’OpenLab', 'OpenLab’s memory') + ` : ${tc.name.slice(7).replace(/_/g, ' ')}`;
  if (tc.name.startsWith('skill_')) return tx('Compétence utilisée', 'Skill used') + ` : ${short(a.name || a.skill || tc.name.replace(/^skill_(exec_)?/, ''))}`;
  return tx(`Outil utilisé : ${tc.name.replace(/_/g, ' ')}`, `Tool used: ${tc.name.replace(/_/g, ' ')}`);
}

export function describeAction(tc: ToolCallRecord): ActionLine {
  const out = parse(tc.output || '');
  // A program that ended badly did not succeed because it was started.
  const ended = tc.name === 'sandbox_run' && out?.status && out.status !== 'succeeded';
  const state = tc.guard ? 'stopped' : tc.isError ? (out?.denied ? 'refused' : 'failed') : ended ? 'failed' : 'ok';
  const found = tc.name === 'connector_web_search' && Array.isArray(out?.results) ? out.results : [];
  const own = !tc.isError && !tc.guard && tc.args?.url ? [{ title: hostOf(String(tc.args.url)), url: tc.args.url }] : [];
  const links = [...found, ...own]
    .map((r: any) => ({ title: short(r.title, 90) || hostOf(String(r.url)), url: webLink(r.url) }))
    .filter((l, i, all) => l.url && all.findIndex((x) => x.url === l.url) === i)
    .slice(0, 8);
  const why = short(out?.said || out?.error?.message || out?.error || out?.message || (ended ? tx('le programme s’est terminé avec une erreur', 'the program ended with an error') : ''), 220);
  const notes = [
    state === 'refused' && (tc.asked ? tx('Vous avez refusé.', 'You refused.') : tx(`Refusé : ${why}`, `Refused: ${why}`)),
    state === 'failed' && tx(`Échec : ${why || 'sans explication'}`, `Failed: ${why || 'no explanation'}`),
    state === 'stopped' && tx(`Non envoyé par OpenLab : ${why || 'déjà fait'}`, `Not sent by OpenLab: ${why || 'already done'}`),
    state !== 'refused' && tc.asked && tx('Avec votre accord.', 'With your agreement.'),
    tc.retry && state !== 'stopped' && tx('Nouvel essai.', 'Tried again.'),
  ].filter(Boolean) as string[];
  return { text: what(tc, out), state, links, notes };
}
