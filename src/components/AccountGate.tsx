import React, { useState } from 'react';
import { Lock, ShieldCheck, Loader2, KeyRound, Copy, Check } from 'lucide-react';
import { api } from '../services/api';
import { OpenLabLogo } from './OpenLabLogo';

const input =
  'w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';
const primary =
  'w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-medium disabled:opacity-60';
const link = 'text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2';

const Shell: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <div className="min-h-screen w-full flex items-center justify-center p-4 bg-[var(--bg-main)] text-[var(--text-primary)]">
    <div className="w-full max-w-sm p-6 rounded-2xl bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] space-y-4">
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
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        Voici votre <strong>code de secours</strong>. Il est affiché une seule fois. Il permet de choisir un nouveau mot de
        passe si vous oubliez le vôtre. Notez-le et rangez-le en lieu sûr.
      </p>
      <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)]">
        <code className="flex-1 font-mono-code text-sm tracking-wider break-all" data-testid="recovery-code">
          {code}
        </code>
        <button
          onClick={() => {
            navigator.clipboard.writeText(code);
            setCopied(true);
          }}
          aria-label="Copier le code de secours"
          className="p-1.5 rounded-lg hover:bg-[var(--bg-surface)]"
        >
          {copied ? <Check className="w-4 h-4 text-[var(--success)]" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
      <label className="flex items-start gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
        J’ai noté mon code de secours. Sans lui ni mot de passe, les clés API enregistrées seront perdues.
      </label>
      <button className={primary} disabled={!saved} onClick={onDone}>
        Continuer
      </button>
    </div>
  );
};

/** Account creation form, shared by the first-launch screen and Settings. */
export const AccountSetupForm: React.FC<{ onCreated: (recoveryCode: string) => void }> = ({ onCreated }) => {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError('Les mots de passe ne correspondent pas.');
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
      <Field id="acc-user" label="Pseudo">
        <input id="acc-user" className={input} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
      </Field>
      <Field id="acc-mail" label="E-mail (facultatif, utilisable pour se connecter)">
        <input id="acc-mail" type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </Field>
      <Field id="acc-pw" label="Mot de passe (8 caractères minimum)">
        <input id="acc-pw" type="password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
      </Field>
      <Field id="acc-pw2" label="Confirmer le mot de passe">
        <input id="acc-pw2" type="password" className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
      </Field>
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      <button type="submit" className={primary} disabled={busy}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Créer mon compte
      </button>
    </form>
  );
};

/** First launch on the desktop: create a local account or continue without one. */
export const AccountSetupScreen: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState('');
  if (recoveryCode) {
    return (
      <Shell title="Compte créé" icon={<ShieldCheck className="w-4 h-4 text-[var(--success)]" />}>
        <RecoveryCodeNotice code={recoveryCode} onDone={onDone} />
      </Shell>
    );
  }
  return (
    <Shell title="Protéger OpenLab" icon={<Lock className="w-4 h-4" />}>
      <p className="text-sm text-[var(--text-secondary)]">
        Créez un compte local pour verrouiller OpenLab par un mot de passe. Vos clés API seront chiffrées avec ce mot de
        passe. Rien n’est envoyé sur Internet. Vous pourrez l’activer ou le désactiver plus tard dans Paramètres › Compte.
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
        Continuer sans mot de passe
      </button>
    </Shell>
  );
};

/** Lock screen: login, password recovery, last-resort reset. */
export const LockScreen: React.FC<{ onUnlocked: () => void; canRecover: boolean; username?: string }> = ({ onUnlocked, canRecover, username = '' }) => {
  const [mode, setMode] = useState<'login' | 'recover' | 'reset' | 'newCode'>('login');
  const [identifier, setIdentifier] = useState(username);
  const [password, setPassword] = useState('');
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
      <Shell title="Nouveau code de secours" icon={<KeyRound className="w-4 h-4" />}>
        <RecoveryCodeNotice code={newCode} onDone={onUnlocked} />
      </Shell>
    );
  }

  if (mode === 'recover') {
    return (
      <Shell title="Mot de passe oublié" icon={<KeyRound className="w-4 h-4" />}>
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
          <Field id="rc-id" label="Pseudo ou e-mail">
            <input id="rc-id" className={input} value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
          </Field>
          <Field id="rc-code" label="Code de secours">
            <input id="rc-code" className={`${input} font-mono-code`} value={code} onChange={(e) => setCode(e.target.value)} required />
          </Field>
          <Field id="rc-pw" label="Nouveau mot de passe">
            <input id="rc-pw" type="password" className={input} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" required />
          </Field>
          {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
          <button type="submit" className={primary} disabled={busy}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Changer le mot de passe
          </button>
        </form>
        <div className="flex justify-between">
          <button className={link} onClick={() => setMode('login')}>
            Retour
          </button>
          <button className={link} onClick={() => setMode('reset')}>
            J’ai aussi perdu le code
          </button>
        </div>
      </Shell>
    );
  }

  if (mode === 'reset') {
    return (
      <Shell title="Réinitialiser le compte" icon={<Lock className="w-4 h-4 text-[var(--danger)]" />}>
        <p className="text-sm text-[var(--text-secondary)]">
          Sans mot de passe ni code de secours, les <strong>clés API enregistrées sont perdues</strong> : personne ne peut les
          déchiffrer. Le compte local sera supprimé ; vos conversations, projets et artéfacts sont conservés. Vous
          devrez saisir à nouveau vos clés API.
        </p>
        <Field id="reset-confirm" label="Tapez RÉINITIALISER pour confirmer">
          <input id="reset-confirm" className={input} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
        <button
          className="w-full px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium disabled:opacity-50"
          disabled={confirmText !== 'RÉINITIALISER' || busy}
          onClick={() =>
            run(async () => {
              await api.resetForgottenAccount();
              onUnlocked();
            })
          }
        >
          Supprimer le compte et les clés API
        </button>
        <button className={link} onClick={() => setMode('login')}>
          Annuler
        </button>
      </Shell>
    );
  }

  return (
    <Shell title="OpenLab est verrouillé" icon={<Lock className="w-4 h-4" />}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.login(identifier, password);
            setPassword('');
            onUnlocked();
          });
        }}
      >
        <Field id="lk-id" label="Pseudo ou e-mail">
          <input id="lk-id" className={input} value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
        </Field>
        <Field id="lk-pw" label="Mot de passe">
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
        {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
        <button type="submit" className={primary} disabled={busy}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />} Déverrouiller
        </button>
      </form>
      {canRecover && (
        <button className={`${link} block mx-auto`} onClick={() => setMode('recover')}>
          Mot de passe oublié ?
        </button>
      )}
    </Shell>
  );
};
