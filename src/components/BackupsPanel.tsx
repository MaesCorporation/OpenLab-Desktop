import React, { useEffect, useState } from 'react';
import { DatabaseBackup, RotateCcw, Loader2 } from 'lucide-react';
import { api } from '../services/api';

import { tx, txMap } from '../i18n';
interface Backup {
  name: string;
  reason: string;
  size: number;
  createdAt: string;
}

const REASONS = txMap({
  daily: ['Quotidienne', 'Daily'],
  manual: ['Manuelle', 'Manual'],
  'before-restore': ['Avant restauration', 'Before restore'],
});

function label(reason: string) {
  if (reason.startsWith('pre-v')) return tx(`Avant mise à jour (schéma ${reason.slice(5)})`, `Before update (schema ${reason.slice(5)})`);
  return REASONS[reason] || reason;
}

/** Local database backups: list, create, restore (applied at the next start). */
export const BackupsPanel: React.FC = () => {
  const [backups, setBackups] = useState<Backup[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const bridge = (window as any).electronAPI;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    run(async () => setBackups((await api.listBackups()).backups));
  }, []);

  return (
    <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Sauvegardes de vos données', 'Backups of your data')}</h3>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {tx(
              'Une sauvegarde est faite chaque jour et avant chaque mise à jour de la base. Elles restent sur cet ordinateur.',
              'A backup is made every day and before each database update. Backups stay on this computer.'
            )}
          </p>
        </div>
        <button
          onClick={() => run(async () => setBackups((await api.createBackup()).backups))}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] shrink-0"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DatabaseBackup className="w-3.5 h-3.5" aria-hidden="true" />}
          {tx('Sauvegarder maintenant', 'Back up now')}
        </button>
      </div>
      {message && (
        <p role="status" className="text-xs text-[var(--success)]">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      {backups.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">{tx('Aucune sauvegarde pour l’instant.', 'No backups yet.')}</p>
      ) : (
        <ul className="space-y-1.5 max-h-64 overflow-y-auto">
          {backups.map((b) => (
            <li
              key={b.name}
              className="flex items-center justify-between gap-3 px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)]"
            >
              <div className="min-w-0">
                <div className="text-xs text-[var(--text-primary)]">
                  {new Date(b.createdAt).toLocaleString(tx('fr-FR', 'en-US'))} · {label(b.reason)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">{(b.size / 1024 / 1024).toFixed(2)} Mo</div>
              </div>
              <button
                onClick={() =>
                  run(async () => {
                    const ok = window.confirm(
                      tx(
                        `Restaurer la sauvegarde du ${new Date(b.createdAt).toLocaleString(tx('fr-FR', 'en-US'))} ?\n\nLes données actuelles seront conservées dans une sauvegarde « Avant restauration ». OpenLab va redémarrer.`,
                        `Restore the backup from ${new Date(b.createdAt).toLocaleString(tx('fr-FR', 'en-US'))}?\n\nThe current data will be kept in a “Before restore” backup. OpenLab will restart.`
                      )
                    );
                    if (!ok) return;
                    await api.restoreBackup(b.name);
                    if (bridge?.relaunch) bridge.relaunch();
                    else setMessage(tx('Restauration programmée : redémarrez OpenLab pour l’appliquer.', 'Restore scheduled: restart OpenLab to apply it.'));
                  })
                }
                disabled={busy}
                className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                aria-label={tx(
                  `Restaurer la sauvegarde du ${new Date(b.createdAt).toLocaleString(tx('fr-FR', 'en-US'))}`,
                  `Restore the backup from ${new Date(b.createdAt).toLocaleString(tx('fr-FR', 'en-US'))}`
                )}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Restaurer
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
