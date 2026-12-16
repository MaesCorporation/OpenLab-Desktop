import React from 'react';
import type { ToolApproval } from '../types';
import { useSecureSurface } from '../extensions/registry';
import { ApprovalCard } from './proactive/ApprovalCard';

/** Questions of the chat in progress, above the composer. Those of runs without a user wait in Activity. */
export const ToolApprovals: React.FC<{ approvals: ToolApproval[]; onResolved: (id: string) => void }> = ({ approvals, onResolved }) => {
  useSecureSurface(approvals.length > 0);
  if (approvals.length === 0) return null;
  return (
    <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-40 w-[min(640px,calc(100vw-2rem))] space-y-2" aria-live="assertive">
      {approvals.map((a) => (
        <ApprovalCard key={a.id} approval={a} onResolved={onResolved} />
      ))}
    </div>
  );
};
