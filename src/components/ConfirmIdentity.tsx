// "Is it you?", before who can reach OpenLab or how it locks is changed, even while it is unlocked.
import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { api, onConfirmIdentity } from '../services/api';
import { tx } from '../i18n';
import { useDialog } from './dialog';
import { btn, field } from './ui';

export const ConfirmIdentity: React.FC = () => {
  const [open, setOpen] = useState(false);
  const answer = useRef<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    onConfirmIdentity(
      () =>
        new Promise<boolean>((resolve) => {
          answer.current?.(false);
          answer.current = resolve;
          setOpen(true);
        })
    );
    return () => onConfirmIdentity(null);
  }, []);
  const done = (ok: boolean) => {
    setOpen(false);
    answer.current?.(ok);
    answer.current = null;
  };
  return open ? <Dialog onDone={done} /> : null;
};

const Dialog: React.FC<{ onDone: (ok: boolean) => void }> = ({ onDone }) => {
  const dialog = useDialog(true, () => onDone(false));
  const [system, setSystem] = useState(false);
  useEffect(() => {
    api
      .authStatus()
      .then((s) => setSystem(s.systemUnlock))
      .catch(() => {});
  }, []);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const check = async (p: { password?: string; system?: boolean }) => {
    setBusy(true);
    setError('');
    try {
      await api.confirmIdentity(p);
      onDone(true);
    } catch (e: any) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4">
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        data-testid="confirm-identity"
        className="w-full max-w-sm rounded-[var(--radius-dialog)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg"
      >
        <form onSubmit={(e) => (e.preventDefault(), void check({ password }))} className="p-5 space-y-3">
          <h2 id="confirm-title" className="text-base font-semibold text-[var(--text-primary)]">
            {tx('Confirmez que c’est vous', 'Confirm that it is you')}
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {tx(
              'Cette action touche à la sécurité d’OpenLab. Vous ne serez pas redemandé pendant 5 minutes.',
              'This action concerns the security of OpenLab. You will not be asked again for 5 minutes.'
            )}
          </p>
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Mot de passe d’OpenLab', 'OpenLab password')}</span>
            <input
              type="password"
              autoFocus
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={field}
            />
          </label>
          {error && (
            <p role="alert" className="text-xs text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {system && (
              <button type="button" disabled={busy} onClick={() => void check({ system: true })} className={`${btn.ghost} mr-auto`}>
                <Fingerprint className="w-4 h-4" aria-hidden="true" /> {tx('Empreinte ou PIN', 'Fingerprint or PIN')}
              </button>
            )}
            <button type="button" onClick={() => onDone(false)} className={btn.secondary}>
              {tx('Annuler', 'Cancel')}
            </button>
            <button type="submit" disabled={busy} className={btn.primary}>
              {tx('Confirmer', 'Confirm')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
