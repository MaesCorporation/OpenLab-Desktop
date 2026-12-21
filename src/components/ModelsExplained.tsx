// What a model is, for someone who has never chosen one. Read in less than a minute, in the first start and from
// everywhere a model is chosen.
import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { tx } from '../i18n';
import { useDialog } from './dialog';
import { btn } from './ui';

const Part: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-1">
    <h3 className="text-sm font-medium text-[var(--text-primary)]">{title}</h3>
    <div className="text-[13px] leading-relaxed text-[var(--text-secondary)] space-y-1">{children}</div>
  </section>
);

export const ModelsText: React.FC = () => {
  const words: [string, string][] = [
    [tx('Paramètres', 'Parameters'), tx('la taille du cerveau. 4B veut dire 4 milliards.', 'the size of the brain. 4B means 4 billion.')],
    [
      tx('Quantification (Q4, Q8)', 'Quantization (Q4, Q8)'),
      tx(
        'le modèle compressé pour tenir dans moins de mémoire, avec une petite perte de précision.',
        'the model compressed to fit in less memory, with a small loss of accuracy.'
      ),
    ],
    [
      tx('Contexte', 'Context'),
      tx('la quantité de texte que le modèle peut garder en tête pendant une discussion.', 'how much text the model can keep in mind during a chat.'),
    ],
    ['Vision', tx('le modèle sait lire une image.', 'the model can read a picture.')],
    [
      tx('Outils', 'Tools'),
      tx(
        'le modèle sait se servir de la recherche, de vos fichiers ou du navigateur, avec votre accord.',
        'the model can use the search, your files or the browser, with your consent.'
      ),
    ],
    [
      'Open source',
      tx(
        'le modèle est publié : chacun peut le télécharger et le faire tourner chez soi.',
        'the model is published: anyone can download it and run it at home.'
      ),
    ],
  ];
  return (
    <div className="space-y-4" data-testid="models-explained">
      <Part title={tx('C’est quoi, un modèle ?', 'What is a model?')}>
        <p>
          {tx(
            'Le « cerveau » qui répond. OpenLab est l’application autour : agents, projets, navigateur, mémoire, OpenNova. Vous pouvez changer de cerveau sans changer d’application.',
            'The “brain” that answers. OpenLab is the application around it: agents, projects, browser, memory, OpenNova. You can change the brain without changing the application.'
          )}
        </p>
      </Part>
      <Part title={tx('Sur l’ordinateur ou en ligne ?', 'On the computer or online?')}>
        <p>
          <strong className="font-medium text-[var(--text-primary)]">{tx('Sur l’ordinateur (local) :', 'On the computer (local):')}</strong>{' '}
          {tx(
            'vos données restent chez vous, c’est gratuit après le téléchargement, et c’est limité par votre machine.',
            'your data stays with you, it is free after the download, and it is limited by your machine.'
          )}
        </p>
        <p>
          <strong className="font-medium text-[var(--text-primary)]">{tx('En ligne (API) :', 'Online (API):')}</strong>{' '}
          {tx(
            'le modèle tourne chez un fournisseur. Il est souvent plus puissant, se paie à l’usage, et vos messages partent chez ce fournisseur.',
            'the model runs at a provider. It is often more powerful, is paid by use, and your messages go to that provider.'
          )}
        </p>
      </Part>
      <Part title={tx('Pourquoi plusieurs tailles ?', 'Why several sizes?')}>
        <p>
          {tx(
            'Plus un modèle est gros, plus il est en général capable, mais plus il demande de mémoire et plus il est lent sur une petite machine. C’est pourquoi OpenLab regarde votre ordinateur avant de proposer.',
            'The bigger a model, the more capable it usually is, but the more memory it needs and the slower it is on a small machine. That is why OpenLab looks at your computer before suggesting.'
          )}
        </p>
      </Part>
      <Part title={tx('Par où commencer ?', 'Where to start?')}>
        <p>
          {tx(
            'Si vous débutez, prenez le modèle recommandé pour votre ordinateur. Vous pourrez en changer à tout moment, rien n’est définitif.',
            'If you are starting, take the model recommended for your computer. You can change it at any time, nothing is final.'
          )}
        </p>
      </Part>
      <details>
        <summary className="min-h-6 text-[13px] font-medium text-[var(--text-secondary)] cursor-pointer">
          {tx('Les mots que vous croiserez', 'The words you will come across')}
        </summary>
        <dl className="mt-2 space-y-1.5 text-[13px] text-[var(--text-secondary)]">
          {words.map(([word, means]) => (
            <div key={word}>
              <dt className="inline font-medium text-[var(--text-primary)]">{word} : </dt>
              <dd className="inline">{means}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
};

/** "What is a model?", wherever one is chosen. */
export const ModelsHelp: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [open, setOpen] = useState(false);
  const ref = useDialog(open, () => setOpen(false));
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="models-help"
        className={`inline-flex items-center gap-1 min-h-6 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2 ${className}`}
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" /> {tx('C’est quoi, un modèle ?', 'What is a model?')}
      </button>
      {open && (
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={tx('Les modèles, simplement', 'Models, simply')}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg p-6 space-y-4 text-left">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">{tx('Les modèles, simplement', 'Models, simply')}</h2>
            <ModelsText />
            <div className="flex justify-end">
              <button type="button" onClick={() => setOpen(false)} className={btn.primary}>
                {tx('J’ai compris', 'Got it')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
