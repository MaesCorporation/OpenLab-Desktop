// GitHub in the panel of a session of code: connected once, then one line for the branch, its pull request and its
// checks. Merging is asked twice, and only here.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, CircleDashed, ExternalLink, GitPullRequest, Loader2, X } from 'lucide-react';
import type { CodeSession, GitHubState } from '../types';
import { api, getCredentials } from '../services/api';
import { tx } from '../i18n';
import { btn, field } from './ui';

/** The page of GitHub where a key is made, with the four rights that are needed already chosen. */
const NEW_KEY = 'https://github.com/settings/personal-access-tokens/new?name=OpenLab&contents=write&pull_requests=write&actions=read&checks=read';
const link = 'underline underline-offset-2 text-[var(--text-primary)]';

const Connect: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <p className="text-xs text-[var(--text-secondary)]">
        <button type="button" onClick={() => setOpen(true)} className={link} data-testid="github-connect">
          {tx('Connecter GitHub', 'Connect GitHub')}
        </button>{' '}
        {tx('pour envoyer cette branche et ouvrir une pull request.', 'to send this branch and open a pull request.')}
      </p>
    );
  return (
    <form
      className="space-y-1.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          await api.githubConnect(key);
          setKey('');
          onDone();
        } catch (err: any) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-xs text-[var(--text-secondary)]">
        <a href={NEW_KEY} target="_blank" rel="noreferrer noopener" className={link}>
          {tx('Créez une clé sur GitHub', 'Make a key on GitHub')}
        </a>
        {tx(', limitée aux dépôts de votre choix, puis collez-la ici. Elle est gardée chiffrée sur cet ordinateur.', ', for the repositories you choose, then paste it here. It is kept encrypted on this computer.')}
      </p>
      <div className="flex gap-1.5">
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} aria-label={tx('Clé GitHub', 'GitHub key')} placeholder="github_pat_…" className={`${field} !py-1 text-xs`} />
        <button type="submit" disabled={busy || !key.trim()} className={`${btn.secondary} shrink-0`}>
          {tx('Connecter', 'Connect')}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
    </form>
  );
};

export const GitHubBox: React.FC<{ id: string; s: CodeSession; onChange: (s: Partial<CodeSession>) => void }> = ({ id, s, onChange }) => {
  const [g, setG] = useState<GitHubState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [sure, setSure] = useState<'' | 'push' | 'merge'>('');
  const [title, setTitle] = useState<string | null>(null);
  const ours = /^(?:https?:\/\/|git@|ssh:\/\/git@)github\.com[:/]/i.test(s.git.remote);
  const load = useCallback(() => api.codeGitHub(id).then((r) => (setG(r.github), setError('')), (e) => setError(e.message)), [id]);
  // Read again when the branch or its commits changed here.
  useEffect(() => {
    if (ours) void load();
  }, [load, ours, s.git.branch, s.git.ahead, s.git.changed]);
  const running = g?.checks?.some((c) => c.state === 'running');
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [running, load]);
  if (!ours || getCredentials().kind !== 'app') return null;
  if (!g) return error ? <p role="alert" className="text-xs text-[var(--danger)]">{error}</p> : null;
  if (!g.connected) return <Connect onDone={load} />;

  const act = async (action: string, more: object = {}) => {
    setBusy(action);
    setError('');
    setSure('');
    try {
      const r = await api.codeGitHubDo(id, { action, ...more });
      setG(r.github);
      setTitle(null);
      onChange({ git: r.git });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const pr = g.pr;
  const main = g.branch === g.base;
  const count = (state: string) => g.checks?.filter((c) => c.state === state).length || 0;
  const failed = g.checks?.filter((c) => c.state === 'failed') || [];
  const asked = g.reviews?.filter((r) => r.state === 'changes_requested').length || 0;
  return (
    <section aria-label="GitHub" data-testid="github-box" className="pt-2 space-y-1.5 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
      <p className="flex items-center gap-1.5 min-w-0">
        <GitPullRequest className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {pr ? (
          <a href={pr.url} target="_blank" rel="noreferrer noopener" title={pr.title} className="min-w-0 truncate text-[var(--text-primary)] hover:underline">
            #{pr.number} {pr.title}
          </a>
        ) : (
          <span className="min-w-0 truncate">{g.repo}</span>
        )}
        {pr && <span className="shrink-0">{pr.draft ? tx('brouillon', 'draft') : tx('ouverte', 'open')}</span>}
        <span className="ml-auto shrink-0">{g.sent ? tx('À jour sur GitHub', 'Up to date on GitHub') : tx('À envoyer', 'To send')}</span>
      </p>
      {g.merged && <p className="text-[var(--success)]">{tx(`Pull request #${g.merged} fusionnée.`, `Pull request #${g.merged} merged.`)}</p>}
      {Boolean(g.checks?.length) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="github-checks">
          {count('ok') > 0 && (
            <span className="flex items-center gap-1 text-[var(--success)]">
              <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx(`${count('ok')} réussies`, `${count('ok')} passed`)}
            </span>
          )}
          {failed.map((c) => (
            <a key={c.name} href={c.url} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 min-w-0 text-[var(--danger)] hover:underline">
              <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">{c.name}</span>
            </a>
          ))}
          {count('running') > 0 && (
            <span className="flex items-center gap-1">
              <CircleDashed className="w-3.5 h-3.5" aria-hidden="true" /> {tx(`${count('running')} en cours`, `${count('running')} running`)}
            </span>
          )}
        </p>
      )}
      {(failed.length > 0 || asked > 0) && <p>{tx('Demandez dans la discussion : « corrige ce qui échoue sur GitHub ». Le modèle lit les journaux et les relectures.', 'Ask in the conversation: “fix what fails on GitHub”. The model reads the logs and the reviews.')}</p>}
      {s.folder.access === 'write' && (
        <div className="flex flex-wrap gap-1.5">
          {!g.sent && (
            <button type="button" disabled={Boolean(busy)} onClick={() => (main && sure !== 'push' ? setSure('push') : act('push', { sure: main }))} className={btn.secondary} data-testid="github-push">
              {busy === 'push' && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {sure === 'push' ? tx(`Envoyer sur ${g.base}, la branche principale ?`, `Send to ${g.base}, the main branch?`) : tx('Envoyer la branche', 'Send the branch')}
            </button>
          )}
          <button type="button" disabled={Boolean(busy)} onClick={() => act('update')} className={btn.ghost}>
            {tx('Mettre à jour ici', 'Update here')}
          </button>
          {!pr && g.sent && !main && title === null && (
            <button type="button" disabled={Boolean(busy)} onClick={() => setTitle('')} className={btn.secondary} data-testid="github-pr">
              {tx('Ouvrir une pull request', 'Open a pull request')}
            </button>
          )}
          {pr && !pr.draft && (
            <button type="button" disabled={Boolean(busy)} onClick={() => (sure === 'merge' ? act('merge', { number: pr.number, head: pr.head }) : setSure('merge'))} className={sure === 'merge' ? btn.primary : btn.ghost} data-testid="github-merge">
              {sure === 'merge' ? tx(`Fusionner #${pr.number} dans ${g.base} ?`, `Merge #${pr.number} into ${g.base}?`) : tx('Fusionner…', 'Merge…')}
            </button>
          )}
          {sure && (
            <button type="button" onClick={() => setSure('')} className={btn.ghost}>
              {tx('Annuler', 'Cancel')}
            </button>
          )}
        </div>
      )}
      {title !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act('pr', { title, body: '' });
          }}
          className="flex gap-1.5"
        >
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} aria-label={tx('Titre de la pull request', 'Title of the pull request')} placeholder={tx('Ce que fait cette branche', 'What this branch does')} className={`${field} !py-1 text-xs`} />
          <button type="submit" disabled={Boolean(busy) || !title.trim()} className={`${btn.secondary} shrink-0`}>
            {tx('Ouvrir en brouillon', 'Open as a draft')}
          </button>
        </form>
      )}
      {error && <p role="alert" className="text-[var(--danger)] whitespace-pre-wrap">{error}</p>}
      <p>
        {tx(`Connecté : ${g.login}`, `Connected: ${g.login}`)} ·{' '}
        <button type="button" onClick={() => api.githubDisconnect().then(load)} className="underline underline-offset-2">
          {tx('Déconnecter', 'Disconnect')}
        </button>
      </p>
    </section>
  );
};
