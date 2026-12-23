// The security panel of a skill, the same before it is installed, before it is given and once an agent has it:
// where it comes from, who wrote it, what is in it and what it could do. It never says that a skill is safe.
import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { SkillAbout, SkillPreviewData } from '../../types';
import { tx } from '../../i18n';
import { originText } from './SkillPreview';

export type Facts = Pick<SkillAbout, 'hash' | 'scripts' | 'hosts' | 'folders' | 'can' | 'author' | 'origin' | 'version' | 'license' | 'scan'>;
/** What was read before it is installed, in the same shape. */
export const factsOf = (p: SkillPreviewData): Facts => ({
  ...p.risk,
  hash: p.hash,
  author: p.author,
  origin: p.origin,
  version: p.version,
  license: p.license,
  scan: p.scan,
});

const OPINION = () => ({
  clean: tx('rien de signalé', 'nothing reported'),
  suspicious: tx('suspect', 'suspicious'),
  malicious: tx('malveillant', 'malicious'),
  unknown: tx('pas encore analysé', 'not analysed yet'),
});

export const SkillFacts: React.FC<{ about: Facts }> = ({ about: a }) => {
  const none = tx('aucun', 'none');
  const rows: [string, React.ReactNode][] = [
    [
      tx('Provenance', 'Source'),
      a.origin ? (
        <React.Fragment key="origin">
          {originText(a.origin)}{' '}
          {a.origin.url && (
            <a href={a.origin.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline">
              {tx('voir', 'view')} <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
        </React.Fragment>
      ) : (
        tx('cet ordinateur', 'this computer')
      ),
    ],
    [tx('Auteur', 'Author'), a.author || tx('inconnu', 'unknown')],
    [
      tx('Version épinglée', 'Pinned version'),
      [a.version, a.origin?.sha && `commit ${a.origin.sha.slice(0, 12)}`].filter(Boolean).join(' · ') ||
        tx('sans numéro : l’empreinte en tient lieu', 'no number: the fingerprint stands for it'),
    ],
    [
      tx('Empreinte', 'Fingerprint'),
      <code key="hash" className="font-mono-code break-all">
        sha256 {a.hash}
      </code>,
    ],
    [tx('Scripts', 'Scripts'), a.scripts.join(', ') || none],
    [tx('Sites contactés', 'Sites it reaches'), a.hosts.join(', ') || tx('aucun trouvé dans ses scripts', 'none found in its scripts')],
    [tx('Dossiers lus', 'Folders it reads'), a.folders.join(', ') || tx('aucun cité', 'none mentioned')],
    [tx('Actions possibles', 'What it could do'), a.can.join(' ; ')],
    ...(a.license ? [[tx('Licence', 'License'), a.license] as [string, string]] : []),
    ...(a.scan
      ? [
          [
            `${tx('Avis de', 'Opinion of')} ${a.scan.by}`,
            <span key="scan" data-testid="skill-scan">
              {OPINION()[a.scan.status]}
              {a.scan.warnings && a.scan.status === 'clean' && ` ${tx('(avec des réserves)', '(with reservations)')}`}. {a.scan.summary}
            </span>,
          ] as [string, React.ReactNode],
        ]
      : []),
  ];
  return (
    <div data-testid="skill-facts">
      <dl className="text-[13px] space-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col sm:flex-row sm:gap-3">
            <dt className="w-36 shrink-0 text-[var(--text-secondary)]">{k}</dt>
            <dd className="min-w-0 break-words text-[var(--text-primary)]">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-[var(--text-secondary)]">
        {tx(
          'OpenLab lit ses fichiers et montre ce qu’il y trouve. Il ne garantit pas qu’il est sans danger.',
          'OpenLab reads its files and shows what it finds. It does not guarantee that it is harmless.'
        )}
      </p>
    </div>
  );
};
