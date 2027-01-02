// « Abonnements », first in the choice of the model: what the user already pays for, through the official program of its
// maker. Each line says where it stands; nothing is downloaded nor opened without a click that says what and how much.
import React, { useEffect, useState } from 'react';
import { Check, ChevronRight, ExternalLink, Loader2 } from 'lucide-react';
import type { AIModel, Subscription, SubscriptionPlan } from '../types';
import { api, getCredentials } from '../services/api';
import { appStore, useAppStore } from '../store/appStore';
import { getLang, tx } from '../i18n';
import { btn } from './ui';

export const loadSubscriptions = (fresh = false) =>
  getCredentials().kind === 'app' ? api.subscriptions(fresh).then((r) => appStore.set({ subscriptions: r.subscriptions }), () => {}) : Promise.resolve();

/** Its models, as the others are described: neither free, nor billed by the token. */
export const subscriptionModels = (list: Subscription[]): AIModel[] =>
  list.flatMap((s) =>
    s.models.map((m) => ({
      fullId: m.id,
      id: m.id.split(':').slice(1).join(':'),
      name: m.name,
      providerId: s.id,
      providerName: s.name,
      isLocal: false,
      context: null,
      priceIn: null,
      priceOut: null,
      priceSource: 'subscription' as const,
      reasoning: m.levels.length ? { levels: m.levels, default: null } : null,
    }))
  );

const mega = (n: number) => `${(n / 1e6).toLocaleString(getLang() === 'fr' ? 'fr-FR' : 'en-US', { maximumFractionDigits: n < 1e7 ? 1 : 0 })} ${tx('Mo', 'MB')}`;
const label = (s: Subscription) =>
  ({
    ready: () => tx('Prêt', 'Ready'),
    connect: () => tx('À connecter', 'To connect'),
    install: () => tx('Installation en un clic', 'One-click install'),
    installing: () => tx('Installation…', 'Installing…'),
    connecting: () => (s.theirs ? tx('Vérification…', 'Checking…') : tx('Connexion dans votre navigateur…', 'Sign-in in your browser…')),
    expired: () => tx('Connexion expirée', 'Sign-in expired'),
    quota: () => tx('Quota épuisé', 'Quota used up'),
    unavailable: () => tx('Indisponible', 'Not available'),
  })[s.state]();
const hour = (at: number) => new Date(at).toLocaleTimeString(getLang() === 'fr' ? 'fr-FR' : 'en-US');
/** What to type in a terminal. */
const Command: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 2000)),
      () => {}
    );
  return (
    <div className="flex items-start gap-2 rounded-[var(--radius-control)] bg-[var(--bg-surface)] px-2 py-1.5">
      <code className="min-w-0 flex-1 break-all select-text font-mono-code text-[var(--text-primary)]">{text}</code>
      <button type="button" onClick={copy} className="shrink-0 underline underline-offset-2">
        {copied ? tx('Copié', 'Copied') : tx('Copier', 'Copy')}
      </button>
    </div>
  );
};
const busy = (s: Subscription) => s.state === 'installing' || s.state === 'connecting';

const One: React.FC<{ s: Subscription; selected: string; filter: string; onSelect: (id: string) => void }> = ({ s, selected, filter, onSelect }) => {
  const [open, setOpen] = useState(s.models.some((m) => m.id === selected));
  const [plan, setPlan] = useState<SubscriptionPlan | null>(null);
  const [error, setError] = useState('');
  const shown = open || Boolean(filter.trim()) || busy(s);
  const models = s.models.filter((m) => `${s.name} ${m.name}`.toLowerCase().includes(filter.trim().toLowerCase()));
  useEffect(() => {
    if (shown && s.state === 'install' && !plan && !error) api.subscriptionPlan(s.id).then(setPlan, (e) => setError(e.message));
  }, [shown, s.state, s.id, plan, error]);
  if (filter.trim() && !models.length && !s.name.toLowerCase().includes(filter.trim().toLowerCase())) return null;
  const act = (what: 'start' | 'cancel' | 'remove') =>
    api.subscriptionDo(s.id, what).then(
      (r) => (appStore.set({ subscriptions: r.subscriptions }), setError('')),
      (e) => setError(e.message)
    );
  const tone = { ready: 'text-[var(--success)]', expired: 'text-[var(--warning)]', quota: 'text-[var(--warning)]' }[s.state as string] || 'text-[var(--text-secondary)]';
  return (
    <div data-subscription={s.id} data-state={s.state} className="py-0.5">
      <button type="button" aria-expanded={shown} onClick={() => setOpen(!open)} className="w-full flex items-center gap-1 px-1 py-1 rounded text-left text-xs hover:bg-[var(--bg-surface-hover)]">
        <ChevronRight className={`w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)] ${shown ? 'rotate-90' : ''}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-[var(--text-primary)]">{s.name}</span>
        {busy(s) && <Loader2 className="w-3 h-3 shrink-0 animate-spin" aria-hidden="true" />}
        <span className={`shrink-0 ${tone}`} aria-live="polite">
          {label(s)}
        </span>
      </button>
      {shown && (
        <div className="pl-5 pr-1 pb-1 space-y-1.5 text-xs text-[var(--text-secondary)]">
          {s.why && <p role={s.checkedAt ? 'alert' : undefined}>{s.why}</p>}
          {s.command && <Command text={s.command} />}
          {Boolean(s.checkedAt) && s.state !== 'ready' && <p>{tx(`Vérifié à ${hour(s.checkedAt!)}.`, `Checked at ${hour(s.checkedAt!)}.`)}</p>}
          {models.map((m) => (
            <button key={m.id} type="button" role="option" aria-selected={m.id === selected} data-model={m.id} disabled={s.state !== 'ready'} aria-disabled={s.state !== 'ready'} onClick={() => onSelect(m.id)} className={`w-full flex items-center gap-2 px-1 py-1 rounded-[var(--radius-control)] text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-60 ${m.id === selected ? 'bg-[var(--bg-surface-hover)]' : ''}`}>
              <Check className={`w-3.5 h-3.5 shrink-0 ${m.id === selected ? '' : 'invisible'}`} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">{tx('abonnement', 'subscription')}</span>
            </button>
          ))}
          {/* Said by the program itself; when it says nothing, nothing is shown. */}
          {s.quota?.meters.map((m) => (
            <p key={m.label}>{tx(`Quota ${m.label} : ${m.used} % utilisés`, `Quota ${m.label}: ${m.used}% used`)}</p>
          ))}
          {s.state === 'install' && (
            <>
              <p>
                {s.theirs
                  ? tx('Claude Code est sur cet ordinateur. Il manque un petit adaptateur, fait par le projet ACP.', 'Claude Code is on this computer. A small adapter, made by the ACP project, is missing.')
                  : tx(`Programme officiel : ${s.by}.`, `Official program: ${s.by}.`)}{' '}
                {plan && (plan.total ? tx(`${mega(plan.total)} à télécharger.`, `${mega(plan.total)} to download.`) : tx('Déjà sur cet ordinateur.', 'Already on this computer.'))}
              </p>
              {Boolean(plan?.files.length) && (
                <details>
                  <summary className="cursor-pointer w-fit">{tx('Source et empreintes', 'Source and checksums')}</summary>
                  <p className="pt-1">{s.source}</p>
                  {plan!.files.map((f) => (
                    <p key={f.name} title={f.sha512} className="text-[11px] break-all">
                      {f.name} · {mega(f.size)} · SHA-512 <span className="font-mono-code">{f.sha512.slice(0, 24)}…</span>
                    </p>
                  ))}
                </details>
              )}
              <p>
                {s.theirs
                  ? tx('OpenLab utilise votre programme et sa connexion, sans y toucher.', 'OpenLab uses your program and its sign-in, without touching them.')
                  : tx('La connexion se fait ensuite dans votre navigateur, chez eux. OpenLab ne voit ni mot de passe ni jeton.', 'You then sign in in your browser, on their site. OpenLab sees neither password nor token.')}
              </p>
            </>
          )}
          {s.state === 'installing' && s.total ? (
            <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * (s.received || 0)) / s.total)} aria-label={tx('Téléchargement', 'Download')} className="h-1 rounded bg-[var(--bg-surface)] overflow-hidden">
              <div className="h-full bg-[var(--accent)]" style={{ width: `${(100 * (s.received || 0)) / s.total}%` }} />
            </div>
          ) : null}
          {s.state === 'quota' && <p>{tx('OpenLab ne passe jamais à une API payante à sa place.', 'OpenLab never switches to a paid API in its place.')}</p>}
          {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
          <p className="flex flex-wrap items-center gap-2">
            {['install', 'connect', 'expired'].includes(s.state) && (
              <button type="button" onClick={() => act('start')} disabled={s.state === 'install' && !plan} className={btn.secondary} data-testid={`${s.id}-start`}>
                {s.theirs ? tx('Vérifier et utiliser', 'Check and use') : s.state === 'install' ? tx('Installer et connecter', 'Install and connect') : tx('Connecter', 'Connect')}
              </button>
            )}
            {busy(s) && (
              <button type="button" onClick={() => act('cancel')} className={btn.secondary}>
                {tx('Annuler', 'Cancel')}
              </button>
            )}
            {s.more && (
              <a href={s.more} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline underline-offset-2">
                {s.state === 'unavailable' ? tx('En savoir plus', 'Learn more') : tx('Leur documentation', 'Their documentation')} <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
            {['ready', 'quota', 'connect', 'expired'].includes(s.state) && (
              <button type="button" onClick={() => act('remove')} className="underline underline-offset-2">
                {tx('Retirer d’OpenLab', 'Remove from OpenLab')}
              </button>
            )}
          </p>
        </div>
      )}
    </div>
  );
};

export const SubscriptionList: React.FC<{ selected: string; filter: string; onSelect: (id: string) => void }> = ({ selected, filter, onSelect }) => {
  const list = useAppStore((s) => s.subscriptions);
  useEffect(() => void loadSubscriptions(), []);
  if (!list.length) return null;
  return (
    <div role="group" aria-label={tx('Abonnements', 'Subscriptions')} data-testid="subscriptions">
      <p className="sticky top-0 z-10 px-2 py-1 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)]">{tx('Abonnements', 'Subscriptions')}</p>
      {list.map((s) => (
        <One key={s.id} s={s} selected={selected} filter={filter} onSelect={onSelect} />
      ))}
    </div>
  );
};
