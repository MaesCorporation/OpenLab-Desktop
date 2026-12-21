// The language, on the very first screen: the one of the system is already chosen, both are in sight, and
// everything follows at once.
import React from 'react';
import { getLang, LANGS, setLang, useTx, type Lang } from '../i18n';

export const LanguageChoice: React.FC<{ onChange?: (lang: Lang) => void }> = ({ onChange }) => {
  const tx = useTx();
  return (
    <div role="radiogroup" aria-label={tx('Langue', 'Language')} className="flex gap-1 p-1 rounded-lg bg-[var(--bg-surface)]" data-testid="language-choice">
      {LANGS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          lang={l.id}
          aria-checked={getLang() === l.id}
          data-lang={l.id}
          onClick={() => {
            setLang(l.id);
            onChange?.(l.id);
          }}
          className={`flex-1 py-1.5 rounded-md text-sm ${getLang() === l.id ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm font-medium' : 'text-[var(--text-secondary)]'}`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
};
