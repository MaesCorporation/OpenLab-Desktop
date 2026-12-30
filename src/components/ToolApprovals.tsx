import React from 'react';
import type { ToolApproval } from '../types';
import { useSecureSurface } from '../extensions/registry';
import { ApprovalCard } from './proactive/ApprovalCard';

/** Questions of this conversation, above its composer. Those of runs without a user wait in Activity. */
export const ToolApprovals: React.FC<{ approvals: ToolApproval[]; onResolved: (id: string) => void }> = ({ approvals, onResolved }) => {
  useSecureSurface(approvals.length > 0);
  if (approvals.length === 0) return null;
  return (
    <div className="max-w-3xl mx-auto mb-2 space-y-2" aria-live="assertive">
      {approvals.map((a) => (
        <ApprovalCard key={a.id} approval={a} onResolved={onResolved} />
      ))}
    </div>
  );
};
