import React, { useState } from 'react';
import { Check, CheckCheck, X } from 'lucide-react';
import type { GrantRequest, ToolApproval } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { fmtDate } from './RunCard';

const TOOL_LABELS = txMap({
  connector_shell_exec: ['Exécuter une commande', 'Run a command'],
  connector_http_fetch: ['Requête HTTP', 'HTTP request'],
  connector_fs_read: ['Lire un fichier', 'Read a file'],
  connector_fs_list: ['Lister un dossier', 'List a folder'],
  sandbox_file: ['Créer un fichier', 'Make a file'],
  channel_send: ['Envoyer un message', 'Send a message'],
  sandbox_run: ['Exécuter un programme', 'Run a program'],
  code_write_file: ['Écrire un fichier', 'Write a file'],
  code_edit_file: ['Modifier un fichier', 'Edit a file'],
  code_delete_file: ['Supprimer un fichier', 'Delete a file'],
  code_shell: ['Lancer une commande', 'Run a command'],
});

export function toolLabel(tool: string) {
  if (TOOL_LABELS[tool]) return TOOL_LABELS[tool];
  if (tool.startsWith('browser_')) return tx('une action dans le navigateur d’OpenLab', 'an action in OpenLab’s browser');
  if (tool.startsWith('mcp__')) {
    const [, server, name] = tool.split('__');
    return tx(`Outil MCP « ${name} » (${server})`, `MCP tool “${name}” (${server})`);
  }
  if (tool.startsWith('skill_exec_')) return tx('Script de skill', 'Skill script');
  return tool;
}

/** What "actions of the same kind" means for this call, or '' when only the exact action can be allowed again. */
function similarLabel(a: ToolApproval): string {
  if (a.tool === 'connector_http_fetch') {
    try {
      return tx(`Toute requête ${a.args.method || 'GET'} vers ${new URL(String(a.args.url)).host}`, `Any ${a.args.method || 'GET'} request to ${new URL(String(a.args.url)).host}`);
    } catch {
      return '';
    }
  }
  if (a.tool.startsWith('connector_fs_')) return tx('Tout fichier du même dossier', 'Any file in the same folder');
  if (a.tool.startsWith('mcp__')) return tx('Cet outil, avec n’importe quels arguments', 'This tool, with any arguments');
  if (a.tool.startsWith('skill_exec_') && a.args.sha256) return tx('Ce script, avec n’importe quels arguments, tant qu’il ne change pas', 'This script, with any arguments, as long as it does not change');
  return '';
}

/** An act in a web page, described by the engine from the element itself (server/browser/risk.mjs). */
const pageAct = (a: ToolApproval) => String((a.args?._risk as { what?: string } | undefined)?.what || '').replace(/^./, (c) => c.toUpperCase());

/** The whole question, in one sentence. */
function sentence(a: ToolApproval): string {
  const text = (v: unknown, max = 120) => (typeof v === 'string' ? (v.length > max ? `${v.slice(0, max)}…` : v).replace(/\s+/g, ' ').trim() : '');
  const file = text(a.args?.path || a.args?.relativePath || a.args?.filePath || a.args?.name);
  if (a.args?.skill) return tx(`Lancer un script du skill « ${text(a.args.skill)} » ?`, `Run a script of the skill “${text(a.args.skill)}”?`);
  if (typeof a.args?.command === 'string') return tx(`Lancer « ${text(a.args.command)} » ?`, `Run “${text(a.args.command)}”?`);
  if (a.tool === 'code_delete_file') return tx(`Supprimer ${file} ?`, `Delete ${file}?`);
  if (/^code_|^connector_fs_write/.test(a.tool) && file) return tx(`Modifier ${file} ?`, `Change ${file}?`);
  const why = text(a.reason || pageAct(a), 240);
  return why ? `${why}${/[?.!]$/.test(why) ? '' : ' ?'}` : `${toolLabel(a.tool)} ?`;
}

/** What happens if the user says yes, in their words. */
function consequence(a: ToolApproval): string {
  let host = '';
  try {
    host = new URL(String(a.args?.url)).host;
  } catch {
    // no address
  }
  const box = a.args?._box as { isolation?: string } | undefined;
  const closed = box && box.isolation !== 'none';
  if (a.tool === 'sandbox_run')
    return closed
      ? tx(
          'Le programme reste dans sa boîte : ni vos fichiers, ni vos mots de passe. Il pourra envoyer à ces sites ce qui est dans la boîte.',
          'The program stays in its box: neither your files nor your passwords. It will be able to send to these sites what is in the box.'
        )
      : tx(
          'Cet ordinateur ne peut pas fermer la boîte. Le programme aura vos droits : il pourra lire vos fichiers et aller sur Internet. OpenLab ne peut pas l’annuler ensuite.',
          'This computer cannot close the box. The program will have your rights: it can read your files and reach the Internet. OpenLab cannot undo it afterwards.'
        );
  if (a.tool.startsWith('skill_exec_') && closed)
    return tx(
      'Ce script a été écrit par quelqu’un d’autre. Il s’exécute dans une boîte fermée : il ne voit pas vos fichiers et ne joint que les sites annoncés par le skill.',
      'This script was written by someone else. It runs in a closed box: it does not see your files and reaches only the sites the skill declared.'
    );
  if (a.args?._risk && !a.tool.startsWith('skill_exec_')) return tx('L’agent agira sur ce site en votre nom. OpenLab ne peut pas l’annuler ensuite. Une capture de la page sera gardée dans le journal du navigateur.', 'The agent will act on this site on your behalf. OpenLab cannot undo it afterwards. A picture of the page will be kept in the browser journal.');
  if (a.toolClass === 'egress') return tx(`Il lira ${host}. Ce site verra l’adresse demandée, qui peut contenir une de vos informations.`, `It will read ${host}. That site will see the address asked for, which may hold some of your information.`);
  if (a.tool === 'connector_shell_exec') return tx('Cette commande s’exécute sur votre ordinateur, avec vos droits. OpenLab ne peut pas l’annuler ensuite.', 'This command runs on your computer, with your rights. OpenLab cannot undo it afterwards.');
  if (a.tool === 'connector_http_fetch') return tx(`Ces données sont envoyées à ${host}. OpenLab ne peut pas les reprendre.`, `This data is sent to ${host}. OpenLab cannot take it back.`);
  if (a.tool.startsWith('skill_exec_')) return tx('Ce script a été écrit par quelqu’un d’autre. Il s’exécute sur votre ordinateur avec vos droits : il peut lire vos fichiers et aller sur Internet.', 'This script was written by someone else. It runs on your computer with your rights: it can read your files and reach the Internet.');
  if (a.toolClass === 'read') return tx('Il lit seulement : rien n’est modifié.', 'It only reads: nothing is changed.');
  return tx('Cette action peut modifier quelque chose en dehors d’OpenLab.', 'This action may change something outside OpenLab.');
}

const button = 'flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface)] disabled:opacity-50';
const select = 'px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]';

/** One request for consent. On the computer, the call is shown exactly as it will run. */
export const ApprovalCard: React.FC<{ approval: ToolApproval; onResolved: (id: string) => void }> = ({ approval: a, onResolved }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lasting, setLasting] = useState<GrantRequest | null>(null);
  const onComputer = Boolean((window as any).electronAPI);
  const canAllow = a.canAllow !== false;
  // Asked while the user was elsewhere, or for the program of somebody else: what it would do is said at once.
  const plain = Boolean(a.runId || a.args?.skill);
  const similar = similarLabel(a);
  const limits = (a.args?._box as { limits?: { seconds: number; memoryMb: number; diskMb: number } } | undefined)?.limits;

  const answer = async (decision: 'allow' | 'deny', grant?: GrantRequest) => {
    setBusy(true);
    setError('');
    try {
      await api.resolveApproval(a.id, decision, grant);
      onResolved(a.id);
    } catch (e: any) {
      // Answered elsewhere, or too late: there is nothing left to answer.
      if (/introuvable|expirée|not found|expired/i.test(e.message || '')) onResolved(a.id);
      else setError(e.message || String(e));
      setBusy(false);
    }
  };

  return (
    <div role="alertdialog" aria-labelledby={`${a.id}-title`} data-testid="approval" className="px-4 py-3 rounded-[var(--radius-panel)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-sm space-y-2">
      <p id={`${a.id}-title`} className="text-[13px] font-medium text-[var(--text-primary)] break-words">
        {sentence(a)}
      </p>
      {plain && <p className="text-[13px] text-[var(--text-secondary)]">{consequence(a)}</p>}
      {a.runId && a.expiresAt && (
        <p className="text-xs text-[var(--text-secondary)]">{tx(`Sans réponse avant le ${fmtDate(a.expiresAt)}, l’action est refusée.`, `Denied if not answered by ${fmtDate(a.expiresAt)}.`)}</p>
      )}
      <details className="text-xs text-[var(--text-secondary)]">
        <summary className="cursor-pointer select-none w-fit hover:text-[var(--text-primary)]">{tx('Voir le détail', 'See the details')}</summary>
        <div className="pt-2 space-y-2">
          {!plain && <p>{consequence(a)}</p>}
          <pre className="max-h-48 overflow-auto p-2.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] font-mono-code text-[var(--text-primary)] whitespace-pre-wrap break-all">
            {typeof a.args?.command === 'string'
              ? `${a.args.command}${a.args.cwd ? `\n\n(${tx('dossier :', 'folder:')} ${String(a.args.cwd)})` : ''}`
              : a.tool === 'sandbox_run' && typeof a.args?.code === 'string'
                ? a.args.code
                : JSON.stringify(a.args, null, 2)}
          </pre>
          {limits && (
            <p data-testid="sandbox-limits">
              {tx(
                `Limites : ${limits.seconds} secondes, ${limits.memoryMb} Mo de mémoire, ${limits.diskMb} Mo sur le disque.`,
                `Limits: ${limits.seconds} seconds, ${limits.memoryMb} MB of memory, ${limits.diskMb} MB on the disk.`
              )}
            </p>
          )}
        </div>
      </details>
      {!canAllow && (
        <p className="text-xs text-[var(--warning)]">{tx('Cette action s’accepte sur l’ordinateur.', 'This action can only be allowed on the computer.')}</p>
      )}

      {lasting && (
        <div className="p-3 rounded-lg border border-[var(--border-subtle)] space-y-2 text-xs text-[var(--text-secondary)]" data-testid="grant-form">
          <label className="flex items-center gap-2">
            <input type="radio" checked={lasting.breadth === 'exact'} onChange={() => setLasting({ ...lasting, breadth: 'exact' })} className="accent-[var(--accent)]" />
            {tx('Exactement cette action', 'Exactly this action')}
          </label>
          {similar && (
            <label className="flex items-center gap-2">
              <input type="radio" checked={lasting.breadth === 'similar'} onChange={() => setLasting({ ...lasting, breadth: 'similar' })} className="accent-[var(--accent)]" />
              {similar}
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <select aria-label={tx('Où', 'Where')} value={lasting.scope} onChange={(e) => setLasting({ ...lasting, scope: e.target.value as GrantRequest['scope'] })} className={select}>
              {a.runId && <option value="task">{tx('Pour cette tâche', 'For this task')}</option>}
              {a.agentId && <option value="agent">{tx(`Pour ${a.agentName}`, `For ${a.agentName}`)}</option>}
              <option value="project">{tx('Pour ce projet', 'For this project')}</option>
              <option value="global">{tx('Partout', 'Everywhere')}</option>
            </select>
            <select aria-label={tx('Combien de temps', 'How long')} value={lasting.days} onChange={(e) => setLasting({ ...lasting, days: Number(e.target.value) })} className={select}>
              {[1, 7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {d} {d > 1 ? tx('jours', 'days') : tx('jour', 'day')}
                </option>
              ))}
            </select>
            <select
              aria-label={tx('Combien de fois', 'How many times')}
              value={lasting.maxUses || 0}
              onChange={(e) => setLasting({ ...lasting, maxUses: Number(e.target.value) || undefined })}
              className={select}
            >
              <option value={0}>{tx('Sans limite de nombre', 'Any number of times')}</option>
              {[5, 20, 100].map((n) => (
                <option key={n} value={n}>
                  {tx(`${n} fois`, `${n} times`)}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button onClick={() => answer('deny')} disabled={busy} className={button}>
          <X className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Refuser', 'Deny')}
        </button>
        {onComputer && canAllow && !a.args?._risk && a.tool !== 'connector_shell_exec' && (
          <button
            onClick={() => setLasting(lasting ? null : { breadth: 'exact', scope: a.runId ? 'task' : 'global', days: 30 })}
            aria-expanded={Boolean(lasting)}
            disabled={busy}
            className={button}
          >
            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Autoriser aussi la suite…', 'Also allow the next ones…')}
          </button>
        )}
        {canAllow && (
          <button
            onClick={() => answer('allow', lasting || undefined)}
            disabled={busy}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" /> {lasting ? tx('Autoriser', 'Allow') : tx('Autoriser une fois', 'Allow once')}
          </button>
        )}
      </div>
    </div>
  );
};
