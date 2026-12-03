import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, ShieldOff, KeyRound } from 'lucide-react';
import { api, type AccountStatus } from '../services/api';
import { AccountSetupForm, RecoveryCodeNotice } from './AccountGate';

import { tx } from '../i18n';
const input =
  'w-full px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]';
const btn = 'px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]';

/** Settings › Compte: local account (app lock). */
export const AccountSecurityPanel: React.FC<{ onLocked: () => void }> = ({ onLocked }) => {
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [creating, setCreating] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [form, setForm] = useState<'none' | 'password' | 'code' | 'disable'>('none');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = () => api.authStatus().then(setStatus).catch(() => {});
  useEffect(() => {
    refresh();
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  if (!status) return null;

  if (recoveryCode) {
    return (
      <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
        <RecoveryCodeNotice
          code={recoveryCode}
          onDone={() => {
            setRecoveryCode('');
            setCreating(false);
            refresh();
          }}
        />
      </div>
    );
  }

  return (
    <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-2">
            {status.enabled ? <ShieldCheck className="w-4 h-4 text-[var(--success)]" /> : <ShieldOff className="w-4 h-4 text-[var(--text-muted)]" />}
            {tx('Verrouillage par mot de passe', 'Password lock')}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {status.enabled
              ? tx(
                  `Compte local « ${status.username} »${status.email ? ` (${status.email})` : ''}. Vos clés API sont chiffrées avec votre mot de passe. Les conversations restent lisibles sur ce disque.`,
                  `Local account “${status.username}”${status.email ? ` (${status.email})` : ''}. Your API keys are encrypted with your password. Conversations stay readable on this disk.`
                )
              : tx(
                  'OpenLab s’ouvre sans mot de passe. Créez un compte local pour le verrouiller et chiffrer vos clés API avec votre mot de passe.',
                  'OpenLab opens without a password. Create a local account to lock it and encrypt your API keys with your password.'
                )}
          </p>
        </div>
        {status.enabled && (
          <button
            className={`${btn} flex items-center gap-1.5 shrink-0`}
            onClick={async () => {
              await api.lockNow();
              onLocked();
            }}
            title="Ctrl+L"
          >
            <Lock className="w-3.5 h-3.5" /> Verrouiller
          </button>
        )}
      </div>

      {!status.enabled &&
        (creating ? (
          <AccountSetupForm onCreated={setRecoveryCode} />
        ) : (
          <button className={btn} onClick={() => setCreating(true)}>
            {tx('Protéger par un mot de passe', 'Protect with a password')}
          </button>
        ))}

      {status.enabled && (
        <>
          <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
            {tx('Verrouiller automatiquement après', 'Lock automatically after')}
            <select
              value={status.autoLockMinutes}
              onChange={(e) =>
                run(async () => {
                  await api.setAutoLock(Number(e.target.value));
                  refresh();
                })
              }
              className="bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-lg px-2 py-1 text-xs text-[var(--text-primary)]"
            >
              {[5, 15, 30, 60, 240].map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : `${m / 60} h`} {tx('d’inactivité', 'of inactivity')}
                </option>
              ))}
              <option value={0}>{tx('Jamais', 'Never')}</option>
            </select>
          </label>

          <div className="flex flex-wrap gap-2">
            <button className={btn} onClick={() => setForm(form === 'password' ? 'none' : 'password')}>
              {tx('Changer le mot de passe', 'Change the password')}
            </button>
            <button className={`${btn} flex items-center gap-1`} onClick={() => setForm(form === 'code' ? 'none' : 'code')}>
              <KeyRound className="w-3.5 h-3.5" /> {tx('Nouveau code de secours', 'New recovery code')}
            </button>
            <button className={`${btn} text-[var(--danger)]`} onClick={() => setForm(form === 'disable' ? 'none' : 'disable')}>
              {tx('Désactiver le verrouillage', 'Turn off the lock')}
            </button>
          </div>

          {form !== 'none' && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  if (form === 'password') {
                    await api.changePassword(current, next);
                    setMessage(tx('Mot de passe modifié.', 'Password changed.'));
                  } else if (form === 'code') {
                    setRecoveryCode((await api.newRecoveryCode(current)).recoveryCode);
                  } else {
                    await api.disableAccount(current);
                    setMessage(tx('Verrouillage désactivé. Vos clés API sont de nouveau protégées par le système.', 'Lock turned off. Your API keys are protected by the system again.'));
                    refresh();
                  }
                  setCurrent('');
                  setNext('');
                  setForm('none');
                });
              }}
            >
              <input
                type="password"
                className={input}
                placeholder={tx('Mot de passe actuel', 'Current password')}
                aria-label={tx('Mot de passe actuel', 'Current password')}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
                required
              />
              {form === 'password' && (
                <input
                  type="password"
                  className={input}
                  placeholder={tx('Nouveau mot de passe', 'New password')}
                  aria-label={tx('Nouveau mot de passe', 'New password')}
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              )}
              <button type="submit" className={btn}>
                {tx('Valider', 'Confirm')}
              </button>
            </form>
          )}
        </>
      )}
      {message && <p role="status" className="text-xs text-[var(--success)]">{message}</p>}
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
};
