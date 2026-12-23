import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, ShieldOff, KeyRound } from 'lucide-react';
import { api, type AccountStatus, type LockEntry } from '../services/api';
import { AccountSetupForm, lockDelays, RecoveryCodeNotice } from './AccountGate';

import { tx } from '../i18n';
const input =
  'w-full px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]';
const btn = 'px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]';

function lockEvent(e: LockEntry): string {
  const by: Record<string, string> = {
    password: tx('avec le mot de passe', 'with the password'),
    system: tx('par l’ordinateur', 'by the computer'),
    kept: tx('session gardée sur cet ordinateur', 'session kept on this computer'),
    recovery: tx('avec le code de secours', 'with the recovery code'),
    device: tx('depuis un appareil appairé', 'from a paired device'),
    idle: tx('sans activité', 'no activity'),
    user: tx('à votre demande', 'at your request'),
  };
  const what: Record<LockEntry['event'], string> = {
    created: tx('Compte créé', 'Account created'),
    unlocked: tx('Déverrouillé', 'Unlocked'),
    locked: tx('Verrouillé', 'Locked'),
    refused: tx('Refusé', 'Refused'),
    confirmed: tx('Identité confirmée', 'Identity confirmed'),
    settings: tx('Réglages du verrou changés', 'Lock settings changed'),
    password: tx('Mot de passe changé', 'Password changed'),
    recovery: tx('Nouveau code de secours', 'New recovery code'),
  };
  return [what[e.event], by[e.by]].filter(Boolean).join(', ');
}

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

  const [journal, setJournal] = useState<LockEntry[]>([]);

  const loadJournal = () =>
    api
      .lockJournal()
      .then((r) => setJournal(r.entries))
      .catch(() => {});
  const refresh = () =>
    api
      .authStatus()
      .then((s) => {
        setStatus(s);
        if (s.enabled) void loadJournal();
      })
      .catch(() => {});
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

  const lock = (p: Parameters<typeof api.setLock>[0]) => run(async () => (setStatus(await api.setLock(p)), loadJournal()));

  if (!status) return null;
  const delays = lockDelays(tx);
  // -1: at each start, without any other delay. An older choice of delay is shown as it is until it is changed.
  const delay = status.stayOpen ? status.autoLockMinutes : status.autoLockMinutes ? 1000 + status.autoLockMinutes : -1;
  const known = delays.some((d) => d.value === delay);

  if (recoveryCode) {
    return (
      <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)]">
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
    <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-3">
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
            <Lock className="w-3.5 h-3.5" /> {tx('Verrouiller', 'Lock')}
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
            {tx('Demander le mot de passe', 'Ask for the password')}
            <select
              data-testid="lock-delay"
              value={delay}
              onChange={(e) => {
                const v = Number(e.target.value);
                void lock(v === -1 ? { stayOpen: false, autoLockMinutes: 0 } : { stayOpen: true, autoLockMinutes: v });
              }}
              className="bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-lg px-2 py-1 text-xs text-[var(--text-primary)]"
            >
              {!known && (
                <option value={delay}>
                  {status.stayOpen ? '' : tx('À chaque lancement, et ', 'At each start, and ')}
                  {tx(`après ${status.autoLockMinutes} min sans activité`, `after ${status.autoLockMinutes} min of inactivity`)}
                </option>
              )}
              {delays.map((d) => (
                <option key={d.value} value={d.value} disabled={d.value !== -1 && !status.canStay}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          {!status.canStay && (
            <p className="text-xs text-[var(--text-secondary)]">
              {tx(
                'Le coffre de ce système n’est pas disponible : OpenLab ne garde rien, et le mot de passe est demandé à chaque démarrage.',
                'The vault of this system is not available: OpenLab keeps nothing, and the password is asked at each start.'
              )}
            </p>
          )}
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input type="checkbox" checked={status.lockOnSleep} onChange={(e) => void lock({ lockOnSleep: e.target.checked })} data-testid="lock-sleep" className="accent-[var(--accent)]" />
            {tx('Verrouiller aussi quand l’ordinateur se met en veille, se verrouille ou ferme votre session', 'Also lock when the computer sleeps, is locked or closes your session')}
          </label>
          {status.canCheck && (
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input type="checkbox" checked={status.systemUnlock} onChange={(e) => void lock({ systemUnlock: e.target.checked })} data-testid="lock-system" className="accent-[var(--accent)]" />
              {tx('Ouvrir avec l’empreinte, le visage ou le code PIN de cet ordinateur. Le mot de passe marche toujours.', 'Open with the fingerprint, face or PIN of this computer. The password always works.')}
            </label>
          )}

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
      {status.enabled && journal.length > 0 && (
        <details data-testid="lock-journal">
          <summary className="text-xs text-[var(--text-secondary)] cursor-pointer">{tx('Journal du verrouillage', 'Lock journal')}</summary>
          <ul className="mt-2 max-h-48 overflow-y-auto space-y-1 text-xs text-[var(--text-secondary)]" tabIndex={0}>
            {journal.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-32 shrink-0">{new Date(e.at).toLocaleString(tx('fr-FR', 'en-US'), { dateStyle: 'short', timeStyle: 'short' })}</span>
                <span className="text-[var(--text-primary)]">{lockEvent(e)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {message && <p role="status" className="text-xs text-[var(--success)]">{message}</p>}
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
};
