import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, ShieldOff, KeyRound } from 'lucide-react';
import { api, type AccountStatus } from '../services/api';
import { AccountSetupForm, RecoveryCodeNotice } from './AccountGate';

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
            Verrouillage par mot de passe
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {status.enabled
              ? `Compte local « ${status.username} »${status.email ? ` (${status.email})` : ''}. Vos clés API sont chiffrées avec votre mot de passe. Les conversations restent lisibles sur ce disque.`
              : 'OpenLab s’ouvre sans mot de passe. Créez un compte local pour le verrouiller et chiffrer vos clés API avec votre mot de passe.'}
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
            Protéger par un mot de passe
          </button>
        ))}

      {status.enabled && (
        <>
          <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
            Verrouiller automatiquement après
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
                  {m < 60 ? `${m} min` : `${m / 60} h`} d’inactivité
                </option>
              ))}
              <option value={0}>Jamais</option>
            </select>
          </label>

          <div className="flex flex-wrap gap-2">
            <button className={btn} onClick={() => setForm(form === 'password' ? 'none' : 'password')}>
              Changer le mot de passe
            </button>
            <button className={`${btn} flex items-center gap-1`} onClick={() => setForm(form === 'code' ? 'none' : 'code')}>
              <KeyRound className="w-3.5 h-3.5" /> Nouveau code de secours
            </button>
            <button className={`${btn} text-[var(--danger)]`} onClick={() => setForm(form === 'disable' ? 'none' : 'disable')}>
              Désactiver le verrouillage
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
                    setMessage('Mot de passe modifié.');
                  } else if (form === 'code') {
                    setRecoveryCode((await api.newRecoveryCode(current)).recoveryCode);
                  } else {
                    await api.disableAccount(current);
                    setMessage('Verrouillage désactivé. Vos clés API sont de nouveau protégées par le système.');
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
                placeholder="Mot de passe actuel"
                aria-label="Mot de passe actuel"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
                required
              />
              {form === 'password' && (
                <input
                  type="password"
                  className={input}
                  placeholder="Nouveau mot de passe"
                  aria-label="Nouveau mot de passe"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              )}
              <button type="submit" className={btn}>
                Valider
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
