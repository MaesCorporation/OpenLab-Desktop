import React, { useState } from 'react';
import { ShieldAlert, Check, X, CheckCheck } from 'lucide-react';
import type { ToolApproval } from '../types';
import { api } from '../services/api';
import { useSecureSurface } from '../extensions/registry';

import { tx, txMap } from '../i18n';
const TOOL_LABELS = txMap({
  connector_shell_exec: ['Exécuter une commande', 'Run a command'],
  connector_http_fetch: ['Requête HTTP', 'HTTP request'],
  connector_fs_read: ['Lire un fichier', 'Read a file'],
  connector_fs_list: ['Lister un dossier', 'List a folder'],
  code_propose_edit: ['Modifier un fichier', 'Edit a file'],
});

function describe(a: ToolApproval) {
  if (TOOL_LABELS[a.tool]) return TOOL_LABELS[a.tool];
  if (a.tool.startsWith('mcp__')) {
    const [, server, tool] = a.tool.split('__');
    return tx(`Outil MCP « ${tool} » (${server})`, `MCP tool “${tool}” (${server})`);
  }
  if (a.tool.startsWith('skill_exec_')) return tx('Script de skill', 'Skill script');
  return a.tool;
}

interface ToolApprovalsProps {
  approvals: ToolApproval[];
  onResolved: (id: string) => void;
}

/**
 * Approval cards for pending tool calls. The command/arguments are shown
 * exactly as they will be executed.
 */
export const ToolApprovals: React.FC<ToolApprovalsProps> = ({ approvals, onResolved }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  useSecureSurface(approvals.length > 0);
  if (approvals.length === 0) return null;

  const answer = async (id: string, decision: 'allow' | 'always' | 'deny') => {
    setBusyId(id);
    try {
      await api.resolveApproval(id, decision);
    } catch {
      // already resolved or expired: just drop the card
    } finally {
      setBusyId(null);
      onResolved(id);
    }
  };

  return (
    <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-40 w-[min(640px,calc(100vw-2rem))] space-y-2" aria-live="assertive">
      {approvals.map((a) => (
        <div
          key={a.id}
          role="alertdialog"
          aria-labelledby={`${a.id}-title`}
          className="p-4 rounded-2xl bg-[var(--bg-sidebar)] border border-amber-500/40 shadow-2xl space-y-3"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[var(--warning)] shrink-0" aria-hidden="true" />
            <span id={`${a.id}-title`} className="text-sm font-medium text-[var(--text-primary)]">
              {tx(`Autoriser : ${describe(a)} ?`, `Allow: ${describe(a)}?`)}
            </span>
            <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)]">
              {tx('Mode', 'Mode')} {a.executionMode}
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] font-mono-code">{a.tool}</div>
          <pre className="max-h-48 overflow-auto p-2.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code text-[var(--text-primary)] whitespace-pre-wrap break-all">
            {a.tool === 'connector_shell_exec' && typeof a.args?.command === 'string'
              ? `${a.args.command}${a.args.cwd ? `\n\n(dossier : ${String(a.args.cwd)})` : ''}`
              : JSON.stringify(a.args, null, 2)}
          </pre>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              onClick={() => answer(a.id, 'deny')}
              disabled={busyId === a.id}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface)]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Refuser', 'Deny')}
            </button>
            <button
              onClick={() => answer(a.id, 'always')}
              disabled={busyId === a.id}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface)]"
              title={tx('Ne plus demander pour cet outil (modifiable dans Plug-ins)', 'Stop asking for this tool (can be changed in Plug-ins)')}
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Toujours autoriser', 'Always allow')}
            </button>
            <button
              onClick={() => answer(a.id, 'allow')}
              disabled={busyId === a.id}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)]"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Autoriser une fois', 'Allow once')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
