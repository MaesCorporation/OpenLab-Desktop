// One question, once, above the composer: nobody knows this model, or the way it works does not suit it.
import React from 'react';
import { tx } from '../i18n';
import { appStore, useAppStore } from '../store/appStore';
import { btn } from './ui';

export const RegimeNotice: React.FC<{ onRemember: (model: string, regime: 'strict' | 'libre') => void }> = ({ onRemember }) => {
  const used = useAppStore((s) => s.regimeUsed);
  const chosen = useAppStore((s) => s.regime);
  if (!used || chosen) return null;
  const unknown = used.askUser && !used.known && used.model;
  if (!unknown && !used.trouble) return null;
  const other = used.regime === 'strict' ? 'libre' : 'strict';
  const text = used.trouble
    ? used.regime === 'libre'
      ? tx('Ce modèle a du mal avec plusieurs outils. Passer en mode prudent, une commande à la fois ?', 'This model struggles with several tools. Switch to careful mode, one command at a time?')
      : tx('Ce modèle a du mal avec le mode prudent. Essayer le mode complet ?', 'This model struggles with careful mode. Try full mode?')
    : tx('OpenLab ne connaît pas ce modèle. Il démarre en mode prudent. Passer en mode complet ?', 'OpenLab does not know this model. It starts in careful mode. Switch to full mode?');
  const answer = (change: boolean) => {
    const regime = change ? other : used.regime;
    if (unknown) onRemember(used.model!, regime);
    appStore.set({ regime: used.trouble ? regime : '', regimeUsed: { ...used, known: true, askUser: false, trouble: undefined } });
  };
  return (
    <div role="status" data-testid="regime-notice" className="max-w-3xl mx-auto mb-2 px-4 py-2 flex flex-wrap items-center gap-2 rounded-[var(--radius-panel)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)]">
      <span className="flex-1 min-w-52">{text}</span>
      <button type="button" onClick={() => answer(false)} className={btn.ghost}>
        {tx('Non', 'No')}
      </button>
      <button type="button" onClick={() => answer(true)} className={btn.secondary}>
        {tx('Oui', 'Yes')}
      </button>
    </div>
  );
};
