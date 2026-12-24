// A sentence of the report beside what was read of its source: the passage, the verdict in plain words, the source.
import React from 'react';
import { X } from 'lucide-react';
import type { Components, Options } from 'react-markdown';
import type { ReportCheck, ResearchSource } from '../../types';
import { tx } from '../../i18n';
import { useDialog } from '../dialog';
import { btn } from '../ui';

interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}
const SIGN = /(⟦(?:\d+|\/)⟧)/;
const blank = (n: Node) => n.type === 'text' && !/[\p{L}\p{N}]/u.test(n.value || '');

/** Nothing of the signs stays in what is shown. */
const clean = (n: Node): Node => ({
  ...n,
  ...(n.value ? { value: n.value.replace(/⟦(?:\d+|\/)⟧/g, '') } : {}),
  // An address written as it is swallows the sign that follows it.
  ...(typeof n.properties?.href === 'string' ? { properties: { ...n.properties, href: n.properties.href.replace(/(?:⟦|%E2%9F%A6).*$/i, '') } } : {}),
  ...(n.children ? { children: n.children.map(clean) } : {}),
});

/** From “⟦3⟧…⟦/⟧” to one element for the sentence. Its links stay outside: a button holds no link. */
export function openable(node: Node): Node {
  if (!node.children) return node;
  const all = node.children.flatMap((n) =>
    n.type === 'text'
      ? String(n.value)
          .split(SIGN)
          .filter(Boolean)
          .map((value) => ({ type: 'text', value }))
      : [n]
  );
  const sign = (n: Node) => (n.type === 'text' ? /^⟦(\d+|\/)⟧$/.exec(n.value || '')?.[1] : undefined);
  const out: Node[] = [];
  for (let i = 0; i < all.length; i++) {
    const at = sign(all[i]);
    if (at === undefined) out.push(openable(all[i]));
    if (at === undefined || at === '/') continue;
    const inside: Node[] = [];
    while (i + 1 < all.length && sign(all[i + 1]) === undefined) inside.push(clean(all[++i]));
    const from = inside.findIndex((n) => n.tagName !== 'a' && !blank(n));
    if (from < 0) {
      out.push(...inside);
      continue;
    }
    const link = inside.findIndex((n, k) => k > from && n.tagName === 'a');
    const to = link < 0 ? inside.length : link;
    out.push(
      ...inside.slice(0, from),
      { type: 'element', tagName: 'span', properties: { dataCheck: at }, children: inside.slice(from, to) },
      ...inside.slice(to)
    );
  }
  return { ...node, children: out };
}
export const SENTENCES: Options['rehypePlugins'] = [() => (tree: any) => openable(tree) as any];

export const sentenceParts = (open: (i: number) => void): Components => ({
  span({ node, children, ...rest }) {
    const at = (node as Node | undefined)?.properties?.dataCheck;
    if (at === undefined) return <span {...rest}>{children}</span>;
    return (
      <span
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        title={tx('Voir le passage lu', 'See the passage that was read')}
        data-testid="report-sentence"
        // Selecting words to copy them is not a click.
        onClick={() => !window.getSelection()?.toString() && open(Number(at))}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          open(Number(at));
        }}
        className="cursor-pointer rounded-sm underline decoration-dotted decoration-[var(--text-muted)] underline-offset-4 hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {children}
      </span>
    );
  },
});

/** What was found, said as it is: the code never judges the meaning, a model can be wrong. */
export const verdictText = ({ verdict, why }: Pick<ReportCheck, 'verdict' | 'why'>): [string, string] =>
  verdict === 'confirmed'
    ? [
        tx('Confirmée', 'Confirmed'),
        tx('Le vérificateur, un modèle, a lu ce passage : il dit la même chose.', 'The checker, a model, read this passage: it says the same thing.'),
      ]
    : verdict === 'contradicted'
      ? [
          tx('Contredite', 'Contradicted'),
          why === 'quantity'
            ? tx(
                'OpenLab a comparé cette quantité avec le chiffre vérifié : elle dit autre chose. La phrase a été retirée du rapport.',
                'OpenLab compared this quantity with the checked figure: it says something else. The sentence was taken out of the report.'
              )
            : tx(
                'Le vérificateur, un modèle, a lu ce passage : il dit autre chose. La phrase a été retirée du rapport.',
                'The checker, a model, read this passage: it says something else. The sentence was taken out of the report.'
              ),
        ]
      : verdict === 'found'
        ? [
            tx('Retrouvée', 'Found'),
            why === 'computed'
              ? tx(
                  'Ce chiffre vient du programme de l’étude : voir « Chiffres calculés ».',
                  'This figure comes from the program of the study: see “Worked out figures”.'
                )
              : tx(
                  'OpenLab a retrouvé les mots et les chiffres dans ce passage. Aucun modèle n’a jugé le sens : à vous de lire.',
                  'OpenLab found the words and the figures in this passage. No model judged the meaning: read it yourself.'
                ),
          ]
        : [
            tx('Non vérifiée', 'Not verified'),
            {
              none: tx('Aucune source n’est citée pour cette phrase.', 'No source is cited for this sentence.'),
              unread: tx('Le texte de la source n’a pas pu être lu.', 'The text of the source could not be read.'),
              figure: tx('Le chiffre n’est pas dans le passage qui parle de ce sujet.', 'The figure is not in the passage that speaks of this subject.'),
              places: tx(
                'Les chiffres sont à plusieurs endroits des sources, et aucun modèle n’a confirmé la phrase.',
                'The figures are in several places of the sources, and no model confirmed the sentence.'
              ),
              words: tx('Le passage le plus proche ne parle pas vraiment de cela.', 'The closest passage does not really speak of this.'),
              language: tx(
                'La source est dans une autre langue, et aucun modèle ne l’a comparée avec la phrase.',
                'The source is in another language, and no model compared it with the sentence.'
              ),
              absent: tx(
                'Le vérificateur, un modèle, a lu ce passage : il n’en parle pas.',
                'The checker, a model, read this passage: it does not speak of it.'
              ),
              disagree: tx(
                'Le vérificateur, un modèle, n’a pas donné le même avis sur ce chiffre selon la phrase. À vous de lire ce passage.',
                'The checker, a model, did not judge this figure the same way in each sentence. Read this passage yourself.'
              ),
              nowhere: tx(
                'Cette phrase n’a pas de source, et OpenLab n’a trouvé aucun passage qui en parle.',
                'This sentence has no source, and OpenLab found no passage that speaks of it.'
              ),
              unjudged: tx(
                'OpenLab a trouvé ce passage, mais aucun modèle ne l’a comparé avec la phrase.',
                'OpenLab found this passage, but no model compared it with the sentence.'
              ),
              quantity: '',
              computed: '',
              '': '',
            }[why],
          ];

const INK: Record<ReportCheck['verdict'], string> = {
  confirmed: 'text-[var(--success)]',
  found: 'text-[var(--text-primary)]',
  contradicted: 'text-[var(--danger)]',
  unverified: 'text-[var(--warning)]',
};

export const Passage: React.FC<{ check: ReportCheck; sources: ResearchSource[]; onClose: () => void }> = ({ check, sources, onClose }) => {
  const ref = useDialog(true, onClose);
  const [verdict, meaning] = verdictText(check);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={tx('Passage lu', 'Passage that was read')}
        data-testid="report-passage"
        data-verdict={check.verdict}
        className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg"
      >
        <header className="flex items-start gap-2 p-4 border-b border-[var(--border-subtle)]">
          <div className="flex-1 min-w-0 space-y-1">
            <p className={`text-sm font-medium ${INK[check.verdict]}`}>{verdict}</p>
            <p className="text-[13px] text-[var(--text-secondary)]">{meaning}</p>
          </div>
          <button type="button" onClick={onClose} data-autofocus aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm text-[var(--text-primary)]" tabIndex={0}>
          <p className="font-medium">{check.text}</p>
          {check.read.map((r) => {
            const source = sources.find((s) => s.n === r.n);
            const title = `[${r.n}] ${source?.title || tx('Source', 'Source')}`;
            return (
              <figure key={r.n} className="space-y-1.5">
                <blockquote className="border-l-2 border-[var(--border-strong)] pl-3 leading-relaxed whitespace-pre-wrap break-words text-[var(--text-secondary)]">
                  {r.text}
                </blockquote>
                <figcaption className="text-xs">
                  {source?.url ? (
                    <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-center min-h-6 underline text-[var(--info)] break-words">
                      {title}
                    </a>
                  ) : (
                    <span className="text-[var(--text-secondary)]">{title}</span>
                  )}
                </figcaption>
              </figure>
            );
          })}
        </div>
      </div>
    </div>
  );
};
