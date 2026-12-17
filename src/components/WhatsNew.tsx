// Shown once to someone who already used OpenLab: what moved, what was copied, and that nothing was turned on.
import React, { useEffect, useState } from 'react';
import type { WorkspaceStatus } from '../types';
import { tx } from '../i18n';
import { api } from '../services/api';
import { useDialog } from './dialog';
import { btn } from './ui';

export const WhatsNew: React.FC<{ onClose: () => void; onMemory: () => void; onNewAgent: () => void }> = ({ onClose, onMemory, onNewAgent }) => {
  const dialog = useDialog(true, onClose);
  const [ws, setWs] = useState<WorkspaceStatus | null>(null);
  useEffect(() => {
    api
      .workspace()
      .then(setWs)
      .catch(() => {});
  }, []);
  const points: [string, React.ReactNode][] = [
    [tx('Des agents dans la barre latérale', 'Agents in the sidebar'), tx('Chacun a sa mission, sa mémoire et sa discussion dans Récents. Aucun n’a été créé pour vous.', 'Each one has its mission, its memory and its chat in Recents. None was created for you.')],
    [
      tx('Votre mémoire dans des fichiers', 'Your memory in files'),
      <>
        {tx('Vos objectifs et vos souvenirs sont aussi écrits en Markdown, dans un dossier que vous pouvez ouvrir et modifier.', 'Your goals and memories are also written in Markdown, in a folder you can open and edit.')}
        {ws?.enabled && <code className="block mt-1 text-xs break-all font-mono-code">{ws.path}</code>}
        {ws?.backup && (
          <span className="block mt-1">
            {tx('Base copiée avant :', 'Database copied first:')} <code className="text-xs break-all font-mono-code">{ws.backup}</code>
          </span>
        )}
      </>,
    ],
    [tx('Tout ce qui vous attend est dans Activité', 'Everything that waits for you is in Activity'), tx('Demandes d’accord, souvenirs proposés, erreurs, historique et autorisations.', 'Requests, proposed memories, errors, history and permissions.')],
    [tx('Rien n’a été activé', 'Nothing was turned on'), tx('Vos conversations, tâches et autorisations sont comme avant. Les vérifications et les messageries gardent leur réglage.', 'Your chats, tasks and permissions are as before. Checks and messaging apps keep their setting.')],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="new-title" data-testid="whats-new" className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg p-6 space-y-4">
        <h2 id="new-title" data-autofocus tabIndex={-1} className="text-lg font-semibold text-[var(--text-primary)] outline-none">
          {tx('Ce qui change dans OpenLab', 'What changes in OpenLab')}
        </h2>
        <dl className="space-y-3">
          {points.map(([t, d]) => (
            <div key={t}>
              <dt className="text-sm font-medium text-[var(--text-primary)]">{t}</dt>
              <dd className="text-[13px] text-[var(--text-secondary)]">{d}</dd>
            </div>
          ))}
        </dl>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx('Pour revenir à la mémoire d’avant : Mémoire › Fichiers › « Ne plus utiliser de fichiers ». Guide complet : Paramètres › Aide.', 'To go back to the memory as it was: Memory › Files › “Stop using files”. Full guide: Settings › Help.')}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button onClick={onMemory} className={btn.secondary}>
            {tx('Voir ma mémoire', 'See my memory')}
          </button>
          <button onClick={onNewAgent} className={btn.secondary}>
            {tx('Créer un agent', 'Create an agent')}
          </button>
          <button onClick={onClose} className={btn.primary} data-testid="whats-new-close">
            {tx('Continuer', 'Continue')}
          </button>
        </div>
      </div>
    </div>
  );
};
