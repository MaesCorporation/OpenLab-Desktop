import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, Loader2, KeyRound, Copy, Check, Fingerprint } from 'lucide-react';
import { api, type AccountStatus } from '../services/api';
import { OpenLabLogo } from './OpenLabLogo';
import { useTx } from '../i18n';
import { LanguageChoice } from './LanguageChoice';

const input =
  'w-full px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const primary =
  'w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--radius-control)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-medium disabled:opacity-60';
const link = 'text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2';

const Shell: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <div className="min-h-screen w-full flex items-center justify-center p-4 bg-[var(--bg-main)] text-[var(--text-primary)]">
    <div className="w-full max-w-sm p-6 rounded-[var(--radius-panel)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] space-y-4">
      <div className="flex items-center gap-2.5">
        <OpenLabLogo size={26} />
        <h1 className="text-lg font-semibold flex items-center gap-2">
          {icon}
          {title}
        </h1>
      </div>
      {children}
    </div>
  </div>
);

const Field: React.FC<{ id: string; label: string; children: React.ReactNode }> = ({ id, label, children }) => (
  <div className="space-y-1">
    <label htmlFor={id} className="block text-xs text-[var(--text-muted)]">
      {label}
    </label>
    {children}
  </div>
);

/** Shows a recovery code once, and requires the user to confirm they saved it. */
export const RecoveryCodeNotice: React.FC<{ code: string; onDone: () => void }> = ({ code, onDone }) => {
  const tx = useTx();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        {tx('Voici votre ', 'This is your ')}
        <strong>{tx('code de secours', 'recovery code')}</strong>
        {tx(
          '. Il est affiché une seule fois. Il permet de choisir un nouveau mot de passe si vous oubliez le vôtre. Notez-le et rangez-le en lieu sûr.',
          '. It is shown only once. It lets you choose a new password if you forget yours. Write it down and keep it somewhere safe.'
        )}
      </p>
      <div className="flex items-center gap-2 p-3 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)]">
        <code className="flex-1 font-mono-code text-sm tracking-wider break-all" data-testid="recovery-code">
          {code}
        </code>
        <button
          onClick={() => {
            navigator.clipboard.writeText(code);
            setCopied(true);
          }}
          aria-label={tx('Copier le code de secours', 'Copy the recovery code')}
          className="p-1.5 rounded-lg hover:bg-[var(--bg-surface)]"
        >
          {copied ? <Check className="w-4 h-4 text-[var(--success)]" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
      <label className="flex items-start gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
        {tx(
          'J’ai noté mon code de secours. Sans lui ni mot de passe, les clés API enregistrées seront perdues.',
          'I saved my recovery code. Without it or the password, the saved API keys will be lost.'
        )}
      </label>
      <button className={primary} disabled={!saved} onClick={onDone}>
        {tx('Continuer', 'Continue')}
      </button>
    </div>
  );
};

/** Account creation form, shared by the first-launch screen and Settings. */
export const AccountSetupForm: React.FC<{ onCreated: (recoveryCode: string) => void }> = ({ onCreated }) => {
  const tx = useTx();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError(tx('Les mots de passe ne correspondent pas.', 'The passwords do not match.'));
    setBusy(true);
    setError('');
    try {
      const r = await api.setupAccount({ username, email: email || undefined, password });
      onCreated(r.recoveryCode);
    } catch (err: any) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field id="acc-user" label={tx('Pseudo', 'Username')}>
        <input id="acc-user" className={input} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
      </Field>
      <Field id="acc-mail" label={tx('E-mail (facultatif, utilisable pour se connecter)', 'Email (optional, can be used to sign in)')}>
        <input id="acc-mail" type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </Field>
      <Field id="acc-pw" label={tx('Mot de passe (8 caractères minimum)', 'Password (at least 8 characters)')}>
        <input id="acc-pw" type="password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
      </Field>
      <Field id="acc-pw2" label={tx('Confirmer le mot de passe', 'Confirm the password')}>
        <input id="acc-pw2" type="password" className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
      </Field>
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      <button type="submit" className={primary} disabled={busy}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} {tx('Créer mon compte', 'Create my account')}
      </button>
    </form>
  );
};

/** First launch on the desktop: create a local account or continue without one. */
export const AccountSetupScreen: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const tx = useTx();
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState('');
  if (recoveryCode) {
    return (
      <Shell title={tx('Compte créé', 'Account created')} icon={<ShieldCheck className="w-4 h-4 text-[var(--success)]" />}>
        <RecoveryCodeNotice code={recoveryCode} onDone={onDone} />
      </Shell>
    );
  }
  return (
    <Shell title={tx('Protéger OpenLab', 'Protect OpenLab')} icon={<Lock className="w-4 h-4" />}>
      <LanguageChoice />
      <p className="text-sm text-[var(--text-secondary)]">
        {tx(
          'Créez un compte local pour verrouiller OpenLab par un mot de passe. Vos clés API seront chiffrées avec ce mot de passe. Rien n’est envoyé sur Internet. Vous pourrez l’activer ou le désactiver plus tard dans Paramètres › Compte.',
          'Create a local account to lock OpenLab with a password. Your API keys will be encrypted with this password. Nothing is sent over the Internet. You can turn it on or off later in Settings › Account.'
        )}
      </p>
      <AccountSetupForm onCreated={setRecoveryCode} />
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      <button
        className={`${link} block mx-auto`}
        onClick={async () => {
          try {
            await api.skipAccountSetup();
            onDone();
          } catch (e: any) {
            setError(e.message || String(e));
          }
        }}
      >
        {tx('Continuer sans mot de passe', 'Continue without a password')}
      </button>
    </Shell>
  );
};

/** When the password is asked again. -1: at each start. */
export const lockDelays = (tx: (fr: string, en: string) => string) => [
  { value: -1, label: tx('À chaque lancement', 'At each start') },
  { value: 15, label: tx('Après 15 minutes sans activité', 'After 15 minutes of inactivity') },
  { value: 60, label: tx('Après 1 heure sans activité', 'After 1 hour of inactivity') },
  { value: 480, label: tx('Après 8 heures sans activité', 'After 8 hours of inactivity') },
  { value: 0, label: tx('Jamais sur cet ordinateur', 'Never on this computer') },
];

/** Lock screen: login, password recovery, last-resort reset. */
export const LockScreen: React.FC<{ onUnlocked: () => void; canRecover: boolean; username?: string; status?: AccountStatus | null }> = ({ onUnlocked, canRecover, username = '', status: before }) => {
  const tx = useTx();
  const [mode, setMode] = useState<'login' | 'recover' | 'reset' | 'newCode'>('login');
  const [identifier, setIdentifier] = useState(username);
  const [password, setPassword] = useState('');
  // Offered ticked: comfort first, one click to refuse it.
  const [stay, setStay] = useState(true);
  const [status, setStatus] = useState(before);
  const [delay, setDelay] = useState(before?.stayOpen ? before.autoLockMinutes : 0);
  useEffect(() => {
    // What was chosen since, or a session still kept after OpenLab's engine restarted.
    api
      .authStatus()
      .then((s) => (s.unlocked ? onUnlocked() : setStatus(s)))
      .catch(() => {});
  }, []);
  const offers = canRecover && status?.canStay;
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [newCode, setNewCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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

  if (mode === 'newCode') {
    return (
      <Shell title={tx('Nouveau code de secours', 'New recovery code')} icon={<KeyRound className="w-4 h-4" />}>
        <RecoveryCodeNotice code={newCode} onDone={onUnlocked} />
      </Shell>
    );
  }

  if (mode === 'recover') {
    return (
      <Shell title={tx('Mot de passe oublié', 'Forgot password')} icon={<KeyRound className="w-4 h-4" />}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              setNewCode(await api.recoverAccount(identifier, code, newPassword));
              setMode('newCode');
            });
          }}
        >
          <Field id="rc-id" label={tx('Pseudo ou e-mail', 'Username or email')}>
            <input id="rc-id" className={input} value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
          </Field>
          <Field id="rc-code" label={tx('Code de secours', 'Recovery code')}>
            <input id="rc-code" className={`${input} font-mono-code`} value={code} onChange={(e) => setCode(e.target.value)} required />
          </Field>
          <Field id="rc-pw" label={tx('Nouveau mot de passe', 'New password')}>
            <input id="rc-pw" type="password" className={input} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" required />
          </Field>
          {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
          <button type="submit" className={primary} disabled={busy}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {tx('Changer le mot de passe', 'Change the password')}
          </button>
        </form>
        <div className="flex justify-between">
          <button className={link} onClick={() => setMode('login')}>
            {tx('Retour', 'Back')}
          </button>
          <button className={link} onClick={() => setMode('reset')}>
            {tx('J’ai aussi perdu le code', 'I also lost the code')}
          </button>
        </div>
      </Shell>
    );
  }

  if (mode === 'reset') {
    return (
      <Shell title={tx('Réinitialiser le compte', 'Reset the account')} icon={<Lock className="w-4 h-4 text-[var(--danger)]" />}>
        <p className="text-sm text-[var(--text-secondary)]">
          {tx('Sans mot de passe ni code de secours, les ', 'Without the password or the recovery code, ')}
          <strong>{tx('clés API enregistrées sont perdues', 'the saved API keys are lost')}</strong>
          {tx(
            ' : personne ne peut les déchiffrer. Le compte local sera supprimé ; vos conversations, projets et artéfacts sont conservés. Vous devrez saisir à nouveau vos clés API.',
            ': nobody can decrypt them. The local account will be deleted; your conversations, projects and artifacts are kept. You will need to enter your API keys again.'
          )}
        </p>
        <Field id="reset-confirm" label={tx('Tapez RÉINITIALISER pour confirmer', 'Type RESET to confirm')}>
          <input id="reset-confirm" className={input} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
        <button
          className="w-full px-4 py-2.5 rounded-[var(--radius-control)] bg-red-600 hover:bg-red-500 text-white text-sm font-medium disabled:opacity-50"
          disabled={confirmText !== tx('RÉINITIALISER', 'RESET') || busy}
          onClick={() =>
            run(async () => {
              await api.resetForgottenAccount();
              onUnlocked();
            })
          }
        >
          {tx('Supprimer le compte et les clés API', 'Delete the account and the API keys')}
        </button>
        <button className={link} onClick={() => setMode('login')}>
          {tx('Annuler', 'Cancel')}
        </button>
      </Shell>
    );
  }

  return (
    <Shell title={tx('OpenLab est verrouillé', 'OpenLab is locked')} icon={<Lock className="w-4 h-4" />}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.login(identifier, password, offers ? { stay, ...(stay ? { autoLockMinutes: delay } : {}) } : undefined);
            setPassword('');
            onUnlocked();
          });
        }}
      >
        <Field id="lk-id" label={tx('Pseudo ou e-mail', 'Username or email')}>
          <input id="lk-id" className={input} value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
        </Field>
        <Field id="lk-pw" label={tx('Mot de passe', 'Password')}>
          <input
            id="lk-pw"
            type="password"
            className={input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
            required
          />
        </Field>
        {offers && (
          <div className="space-y-2">
            <label className="flex items-start gap-2 text-sm text-[var(--text-primary)] cursor-pointer">
              <input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} data-testid="stay-open" className="mt-1 accent-[var(--accent)]" />
              <span>
                {tx('Rester déverrouillé sur cet ordinateur', 'Stay unlocked on this computer')}
                <span className="block text-xs text-[var(--text-secondary)]">
                  {tx(
                    'Toute personne qui utilise votre session de cet ordinateur ouvrira OpenLab. Votre mot de passe n’est jamais enregistré, et il reste demandé avant les actions sensibles.',
                    'Anyone who uses your session on this computer will open OpenLab. Your password is never saved, and it is still asked before sensitive actions.'
                  )}
                </span>
              </span>
            </label>
            {stay && (
              <Field id="lk-delay" label={tx('Redemander le mot de passe', 'Ask for the password again')}>
                <select id="lk-delay" className={input} value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
                  {lockDelays(tx)
                    .slice(1)
                    .map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                </select>
              </Field>
            )}
          </div>
        )}
        {canRecover && status && !status.canStay && (
          <p className="text-xs text-[var(--text-secondary)]">
            {tx('Le coffre de ce système n’est pas disponible : le mot de passe est demandé à chaque démarrage.', 'The vault of this system is not available: the password is asked at each start.')}
          </p>
        )}
        {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
        <button type="submit" className={primary} disabled={busy}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />} {tx('Déverrouiller', 'Unlock')}
        </button>
      </form>
      {canRecover && status?.systemUnlock && (
        <button
          type="button"
          disabled={busy}
          data-testid="unlock-system"
          onClick={() => run(async () => (await api.unlockWithSystem(), onUnlocked()))}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-sm font-medium"
        >
          <Fingerprint className="w-4 h-4" aria-hidden="true" /> {tx('Empreinte, visage ou code PIN', 'Fingerprint, face or PIN')}
        </button>
      )}
      {canRecover && (
        <button className={`${link} block mx-auto`} onClick={() => setMode('recover')}>
          {tx('Mot de passe oublié ?', 'Forgot your password?')}
        </button>
      )}
    </Shell>
  );
};
