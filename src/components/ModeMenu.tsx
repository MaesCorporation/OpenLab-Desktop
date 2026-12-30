// Plan, Ask or Auto, for this conversation: what each one does, in one sentence, and the limits of Auto.
import React, { useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import type { ConversationLimits, ExecutionMode } from '../types';
import { tx } from '../i18n';
import { appStore, useAppStore } from '../store/appStore';

export const modeLabel = (m: ExecutionMode) => ({ Auto: 'Auto', Demander: tx('Demander', 'Ask'), Plan: 'Plan' })[m];
const effect = (m: ExecutionMode) =>
  ({
    Auto: tx('Tout s’exécute sans autorisation. Vous pouvez arrêter à tout moment.', 'Everything runs without asking. You can stop it at any time.'),
    Demander: tx('Une question avant chaque action qui modifie quelque chose.', 'One question before each action that changes something.'),
    Plan: tx('Il lit et prépare un plan. Rien n’est modifié.', 'It reads and prepares a plan. Nothing is changed.'),
  })[m];

const Amount: React.FC<{ label: string; unit: string; value: number; onChange: (n: number) => void; testId: string }> = ({ label, unit, value, onChange, testId }) => (
  <label className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
    <span>{label}</span>
    <span className="flex items-center gap-1">
      <input
        type="number"
        min={0}
        step="any"
        defaultValue={value || ''}
        placeholder="—"
        data-testid={testId}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="w-16 px-1.5 py-1 text-right rounded-md bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
      />
      {unit}
    </span>
  </label>
);

export const ModeMenu: React.FC<{ value: ExecutionMode; onChange: (m: ExecutionMode) => void }> = ({ value, onChange }) => {
  const limits = useAppStore((s) => s.limits);
  const regime = useAppStore((s) => s.regime);
  const used = useAppStore((s) => s.regimeUsed);
  const inFolder = useAppStore((s) => s.inFolder);
  const { currency, eurPerUsd } = useAppStore((s) => s.usageDisplay);
  const [open, setOpen] = useState(Boolean(limits.modelUsd || limits.payments));
  const set = (patch: Partial<ConversationLimits>) => appStore.set({ limits: { ...appStore.get().limits, ...patch } });
  // Kept in dollars, like the prices; written in the currency of the user.
  const rate = currency === 'EUR' ? eurPerUsd || 1 : 1;
  return (
    <div className="absolute bottom-full right-0 mb-1.5 w-72 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-1 z-50" data-testid="mode-menu">
      <div role="menu" aria-label={tx('Mode d’exécution', 'Execution mode')}>
        {(['Auto', 'Demander', 'Plan'] as const).map((m) => (
          <button key={m} type="button" role="menuitemradio" aria-checked={value === m} data-mode={m} onClick={() => onChange(m)} className={`w-full flex items-start gap-2 text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] ${value === m ? 'bg-[var(--accent)]/10' : ''}`}>
            <span className="flex-1 min-w-0">
              <span className={`block text-[13px] ${value === m ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-primary)]'}`}>{modeLabel(m)}</span>
              <span className="block text-[11px] text-[var(--text-secondary)]">{effect(m)}</span>
            </span>
            {value === m && <Check className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />}
          </button>
        ))}
      </div>
      {inFolder && (
        <div className="mt-1 px-2.5 py-1.5 border-t border-[var(--border-subtle)]" data-testid="regime">
          <p className="pb-1 text-xs text-[var(--text-secondary)]">{tx('Façon de travailler', 'Way of working')}</p>
          <div role="radiogroup" aria-label={tx('Façon de travailler', 'Way of working')} className="flex gap-1">
            {(['', 'strict', 'libre'] as const).map((r) => (
              <button key={r || 'auto'} type="button" role="radio" aria-checked={regime === r} data-regime={r || 'auto'} onClick={() => appStore.set({ regime: r })} className={`flex-1 px-1.5 py-1 rounded-md text-xs border ${regime === r ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                {{ '': tx('Selon le modèle', 'By model'), strict: tx('Prudent', 'Careful'), libre: tx('Complet', 'Full') }[r]}
              </button>
            ))}
          </div>
          <p className="pt-1 text-[11px] text-[var(--text-secondary)]">
            {regime === 'strict'
              ? tx('Une seule commande à la fois : pour les petits modèles.', 'One command at a time: for small models.')
              : regime === 'libre'
                ? tx('Tous les outils, comme il veut : pour les grands modèles.', 'All the tools, as it likes: for large models.')
                : used
                  ? tx(`Ici : ${used.regime === 'strict' ? 'prudent' : 'complet'} (${used.reason}).`, `Here: ${used.regime === 'strict' ? 'careful' : 'full'} (${used.reason}).`)
                  : tx('Prudent pour un petit modèle, complet pour un grand.', 'Careful for a small model, full for a large one.')}
          </p>
        </div>
      )}
      <div className="mt-1 pt-1 border-t border-[var(--border-subtle)]">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="limits-toggle" className="w-full flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          <ChevronRight className={`w-3.5 h-3.5 ${open ? 'rotate-90' : ''}`} aria-hidden="true" /> {tx('Limites de cette discussion', 'Limits of this conversation')}
        </button>
        {open && (
          <div className="px-2.5 pb-2 pt-1 space-y-1.5">
            <Amount label={tx('Coût du modèle, au plus', 'Model cost, at most')} unit={currency === 'EUR' ? '€' : '$'} value={Math.round(limits.modelUsd * rate * 100) / 100} onChange={(n) => set({ modelUsd: n / rate })} testId="limit-model" />
            <Amount label={tx('Chaque paiement, au plus', 'Each payment, at most')} unit="€" value={limits.perPayment} onChange={(n) => set({ perPayment: n })} testId="limit-payment" />
            <Amount label={tx('Tous les paiements, au plus', 'All payments, at most')} unit="€" value={limits.payments} onChange={(n) => set({ payments: n })} testId="limit-payments" />
            <p className="text-[11px] text-[var(--text-secondary)]">
              {tx('Sans les deux plafonds de paiement, aucun argent ne part en Auto. Une commande a vos droits : OpenLab refuse les plus dangereuses, sans pouvoir toutes les reconnaître.', 'Without both payment caps, no money leaves in Auto. A command has your rights: OpenLab refuses the most dangerous ones, but cannot recognise them all.')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
