// What a skill is, before it is installed: its text, its files, what it asks for, where it comes from.
// Helps to decide, and never says that a skill is safe.
import React, { useState } from 'react';
import { AlertTriangle, ChevronRight, ExternalLink, X } from 'lucide-react';
import type { SkillChange, SkillFile, SkillOrigin, SkillPreviewData } from '../../types';
import { useSecureSurface } from '../../extensions/registry';
import { toolLabel } from '../../lib/agentWarnings';
import { tx, txMap } from '../../i18n';
import { useDialog } from '../dialog';
import { btn } from '../ui';

const KINDS = txMap({
  skill: ['instructions', 'instructions'],
  script: ['script', 'script'],
  code: ['code, pas lancé par OpenLab', 'code, not run by OpenLab'],
  text: ['texte', 'text'],
  program: ['programme compilé, illisible', 'compiled program, cannot be read'],
  binary: ['fichier binaire', 'binary file'],
});
const CHANGES = txMap({ added: ['ajouté', 'added'], changed: ['modifié', 'changed'], removed: ['supprimé', 'removed'] });
const size = (n: number) => (n < 1024 ? `${n} ${tx('o', 'B')}` : `${Math.round(n / 1024)} ${tx('Ko', 'KB')}`);

export const originText = (o: SkillOrigin): string =>
  o.type === 'clawhub' ? `ClawHub · @${o.owner}/${o.slug}` : o.type === 'github' ? `GitHub · ${o.repo}${o.dir ? `/${o.dir}` : ''}` : o.type === 'folder' ? `${tx('Dossier', 'Folder')} · ${o.path}` : `${tx('Archive', 'Archive')} · ${o.file}`;

export const FileList: React.FC<{ files: SkillFile[]; openFirst?: boolean }> = ({ files, openFirst }) => (
  <ul className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]" data-testid="skill-files">
    {files.map((f, i) => (
      <li key={f.path}>
        {f.content === undefined ? (
          <p className="px-3 py-2 text-xs text-[var(--text-secondary)]">
            <code className="font-mono-code text-[var(--text-primary)] break-all">{f.path}</code> · {KINDS[f.kind]} · {size(f.size)}
          </p>
        ) : (
          <details open={openFirst && i === 0} className="group/file">
            <summary className="flex items-center gap-2 px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              <ChevronRight className="w-3.5 h-3.5 shrink-0 group-open/file:rotate-90" aria-hidden="true" />
              <code className="font-mono-code text-[var(--text-primary)] break-all">{f.path}</code>
              <span className="shrink-0">
                {KINDS[f.kind]} · {size(f.size)}
              </span>
            </summary>
            <pre tabIndex={0} className="max-h-80 overflow-auto px-3 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-main)] text-xs font-mono-code text-[var(--text-primary)] whitespace-pre-wrap break-words">
              {f.content}
              {f.cut && `\n… ${tx('(fichier coupé ici : il est plus long)', '(cut here: the file is longer)')}`}
            </pre>
          </details>
        )}
      </li>
    ))}
  </ul>
);

const Change: React.FC<{ c: SkillChange }> = ({ c }) => (
  <details className="group/change" open={c.kind === 'script' || c.kind === 'skill'}>
    <summary className="flex items-center gap-2 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer list-none [&::-webkit-details-marker]:hidden">
      <ChevronRight className="w-3.5 h-3.5 shrink-0 group-open/change:rotate-90" aria-hidden="true" />
      <code className="font-mono-code text-[var(--text-primary)] break-all">{c.path}</code>
      <span>
        {KINDS[c.kind]} · {CHANGES[c.change]}
      </span>
    </summary>
    {c.lines ? (
      <pre tabIndex={0} data-testid="skill-diff" className="max-h-72 overflow-auto p-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code">
        {c.lines.map((l, i) => (
          <div key={i} className={`whitespace-pre-wrap break-words ${l.t === '+' ? 'text-[var(--success)]' : l.t === '-' ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
            {l.t} {l.text}
          </div>
        ))}
      </pre>
    ) : (
      c.change !== 'removed' && <p className="text-xs text-[var(--text-secondary)]">{tx('Pas de comparaison possible : lisez le fichier en entier plus bas.', 'No comparison possible: read the whole file below.')}</p>
    )}
  </details>
);

const Part: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-1.5">
    <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{title}</h3>
    {children}
  </section>
);

interface Props {
  preview: SkillPreviewData;
  onInstall: () => Promise<void>;
  onClose: () => void;
}

export const SkillPreview: React.FC<Props> = ({ preview: p, onInstall, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useDialog(true, onClose);
  // What decides a security question is never restyled by a theme or an extension.
  useSecureSurface(true);
  const u = p.update;
  const asks: [string, string][] = [
    [tx('Outils', 'Tools'), p.tools.map(toolLabel).join(', ')],
    [tx('Outils qu’OpenLab n’a pas', 'Tools OpenLab does not have'), p.otherTools.join(', ')],
    [tx('Programmes', 'Programs'), [...p.requires.bins, p.requires.anyBins.length ? tx(`un de : ${p.requires.anyBins.join(', ')}`, `one of: ${p.requires.anyBins.join(', ')}`) : ''].filter(Boolean).join(', ')],
    [tx('Clés ou réglages', 'Keys or settings'), [...p.requires.env, ...p.optionalEnv.map((e) => `${e} ${tx('(facultatif)', '(optional)')}`)].join(', ')],
    [tx('Sites cités par ses scripts', 'Sites mentioned by its scripts'), p.risk.hosts.join(', ')],
    [tx('Compatibilité', 'Compatibility'), p.compatibility],
  ];
  const shown = asks.filter(([, v]) => v);
  const added = u ? [...u.demands.bins, ...u.demands.env, ...u.demands.tools.map(toolLabel), ...u.demands.hosts] : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={tx(`Lire le skill ${p.name}`, `Read the skill ${p.name}`)}
        data-testid="skill-preview"
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-[var(--radius-dialog)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg"
      >
        <header className="shrink-0 px-5 pt-4 pb-3 flex items-start gap-3 border-b border-[var(--border-subtle)]">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {p.name} {p.version && <span className="text-[13px] font-normal text-[var(--text-secondary)]">{p.version}</span>}
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)]">{p.description}</p>
          </div>
          <button onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
          {u && (
            <Part title={u.same ? tx('Rien n’a changé', 'Nothing changed') : tx(`Ce qui change depuis la version ${u.from || tx('installée', 'installed')}`, `What changes since version ${u.from || 'installed'}`)}>
              {u.same ? (
                <p className="text-[13px] text-[var(--text-secondary)]">{tx('La version installée est déjà celle de la source.', 'The installed version is already the one of the source.')}</p>
              ) : (
                <div className="space-y-1" data-testid="skill-update">
                  {u.sensitive && <p className="text-[13px] text-[var(--warning)]">{tx('Du code a changé. Les accords durables donnés à ses scripts seront oubliés.', 'Code changed. The lasting consents given to its scripts will be forgotten.')}</p>}
                  {added.length > 0 && <p className="text-[13px] text-[var(--warning)]">{tx(`Nouvelles demandes : ${added.join(', ')}.`, `New requests: ${added.join(', ')}.`)}</p>}
                  {u.changes.map((c) => (
                    <Change key={c.path} c={c} />
                  ))}
                </div>
              )}
            </Part>
          )}

          <div data-testid="skill-risk" data-level={p.risk.level} className={`rounded-[var(--radius-control)] border px-3 py-2.5 space-y-2 ${p.risk.level === 'high' ? 'border-[var(--danger)]' : p.risk.level === 'medium' ? 'border-[var(--warning)]' : 'border-[var(--border-subtle)]'}`}>
            <p className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
              {p.risk.level !== 'low' && <AlertTriangle className={`w-4 h-4 shrink-0 ${p.risk.level === 'high' ? 'text-[var(--danger)]' : 'text-[var(--warning)]'}`} aria-hidden="true" />}
              {p.risk.label}
            </p>
            {p.risk.items.length > 0 && (
              <ul className="space-y-1.5">
                {p.risk.items.map((i) => (
                  <li key={i.kind} data-sign={i.kind} className="text-[13px] text-[var(--text-primary)]">
                    <span className={i.level === 'high' ? 'text-[var(--danger)]' : ''}>{i.text}</span>
                    {i.where.length > 0 && (
                      <span className="block text-xs text-[var(--text-secondary)]">
                        {i.where.slice(0, 4).map((w, n) => (
                          <span key={n} className="block truncate">
                            <code className="font-mono-code">
                              {w.file}
                              {w.line ? `:${w.line}` : ''}
                            </code>
                            {w.text && <code className="font-mono-code"> {w.text}</code>}
                          </span>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-[var(--text-secondary)]">{tx('OpenLab cherche des signes connus : c’est une aide à la lecture, pas une garantie. N’installez que ce que vous avez lu, d’un auteur que vous connaissez.', 'OpenLab looks for known signs: this helps you read, it guarantees nothing. Only install what you have read, from an author you know.')}</p>
          </div>

          {p.namesake && <p className="text-[13px] text-[var(--warning)]">{tx(`Un autre skill installé porte déjà ce nom (${originText(p.namesake)}). Vérifiez que celui-ci n’est pas une imitation.`, `Another installed skill already has this name (${originText(p.namesake)}). Check that this one is not an imitation.`)}</p>}

          <Part title={tx('Provenance', 'Source')}>
            <p className="text-[13px] text-[var(--text-primary)] break-words">
              {originText(p.origin)}{' '}
              {p.origin.url && (
                <a href={p.origin.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline">
                  {tx('voir', 'view')} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </p>
            {p.scan && (
              <p className="text-[13px] text-[var(--text-secondary)]" data-testid="skill-scan">
                {tx('Avis de', 'Opinion of')} {p.scan.by} : {{ clean: tx('rien de signalé', 'nothing reported'), suspicious: tx('suspect', 'suspicious'), malicious: tx('malveillant', 'malicious'), unknown: tx('pas encore analysé', 'not analysed yet') }[p.scan.status]}
                {p.scan.warnings && p.scan.status === 'clean' && ` ${tx('(avec des réserves)', '(with reservations)')}`}. {p.scan.summary}
              </p>
            )}
            <p className="text-xs text-[var(--text-secondary)] break-all">
              {p.license && `${tx('Licence', 'License')} : ${p.license} · `}
              {p.origin.sha && `commit ${p.origin.sha} · `}sha256 {p.hash}
            </p>
          </Part>

          {shown.length > 0 && (
            <Part title={tx('Ce qu’il demande', 'What it asks for')}>
              <dl className="text-[13px] space-y-0.5" data-testid="skill-asks">
                {shown.map(([k, v]) => (
                  <div key={k} className="flex gap-3">
                    <dt className="w-40 shrink-0 text-[var(--text-secondary)]">{k}</dt>
                    <dd className="min-w-0 break-words text-[var(--text-primary)]">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-[var(--text-secondary)]">{tx('Il n’obtient rien de lui-même : les outils restent ceux que vous cochez pour chaque agent.', 'It gets nothing by itself: the tools stay those you tick for each agent.')}</p>
            </Part>
          )}
          {p.missing.length > 0 && (
            <Part title={tx('Il lui manquera', 'It will lack')}>
              <p className="text-[13px] text-[var(--text-primary)]">{p.missing.join(', ')}.</p>
              {p.install.length > 0 && <p className="text-xs text-[var(--text-secondary)]">{tx('Selon son auteur :', 'According to its author:')} {p.install.map((i) => i.how).join(' ; ')}. {tx('OpenLab n’installe rien à votre place.', 'OpenLab installs nothing for you.')}</p>}
            </Part>
          )}

          <Part title={tx(`Ses fichiers (${p.files.length})`, `Its files (${p.files.length})`)}>
            <FileList files={p.files} openFirst={!u} />
          </Part>
        </div>

        <footer className="shrink-0 px-5 py-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-3">
          <p role={error ? 'alert' : undefined} className={`flex-1 min-w-52 text-xs ${error ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
            {error ||
              (u ? tx('Rien n’est lancé. Les agents qui ont ce skill recevront la version affichée ici.', 'Nothing runs. The agents that have this skill will get the version shown here.') : '') ||
              tx('Rien n’est lancé à l’installation, et aucun agent ne s’en sert tant que vous ne le lui donnez pas.', 'Nothing runs when it is installed, and no agent uses it until you give it to one.')}
          </p>
          <button onClick={onClose} className={btn.secondary}>
            {tx('Annuler', 'Cancel')}
          </button>
          {!u?.same && (
            <button
              data-testid="skill-install"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await onInstall();
                } catch (e: any) {
                  setError(e.message || String(e));
                  setBusy(false);
                }
              }}
              className={btn.primary}
            >
              {u ? tx('Mettre à jour', 'Update') : tx('Installer', 'Install')}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};
