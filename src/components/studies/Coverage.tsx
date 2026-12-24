// The questions of a study: which ones have their answer, from which sources. The code of the server decides it, no model.
// Until the report is written, the passages found are its first answer.
import React from 'react';
import { AlertTriangle, CheckCircle2, Circle, CircleDot } from 'lucide-react';
import type { ResearchCoverage, ResearchStudy } from '../../types';
import { tx } from '../../i18n';
import { panel } from '../ui';

type Ask = ResearchCoverage['asks'][number];

const STATES = () => ({
  covered: { icon: CheckCircle2, tone: 'text-[var(--success)]', name: tx('Réponse trouvée', 'Answer found') },
  partial: { icon: CircleDot, tone: 'text-[var(--warning)]', name: tx('À confirmer', 'To confirm') },
  disputed: { icon: AlertTriangle, tone: 'text-[var(--warning)]', name: tx('Sources en désaccord', 'Sources disagree') },
  none: { icon: Circle, tone: 'text-[var(--text-secondary)]', name: tx('Sans réponse', 'No answer') },
});

export const Cite: React.FC<{ n: number; study: ResearchStudy }> = ({ n, study }) => {
  const s = study.sources.find((x) => x.n === n);
  const look = 'inline-flex items-center justify-center min-w-6 min-h-6 px-1 text-xs';
  return s?.url ? (
    <a
      href={s.url}
      target="_blank"
      rel="noreferrer"
      title={s.title}
      aria-label={tx(`Source ${n} : ${s.title}`, `Source ${n}: ${s.title}`)}
      className={`${look} text-[var(--text-primary)] underline`}
    >
      [{n}]
    </a>
  ) : (
    <span title={s?.title} className={`${look} text-[var(--text-secondary)]`}>
      [{n}]
    </span>
  );
};

export const Coverage: React.FC<{ study: ResearchStudy }> = ({ study }) => {
  const { asks = [], gaps = [] } = study.report.coverage || {};
  const known = asks.filter((a): a is Ask & { state: NonNullable<Ask['state']> } => Boolean(a.state));
  if (!known.length) return null;
  const states = STATES();
  // The first answer leaves its place to the one of the report.
  const answered = study.report.sections?.some((s) => s.key === 'brief' && s.state === 'done' && !s.missing);
  const found = known.filter((a) => a.state === 'covered').length;
  const title = answered
    ? tx('Questions de l’étude', 'Questions of the study')
    : tx('Première réponse, en attendant le rapport', 'First answer, until the report');
  return (
    <section className={`${panel} bg-[var(--bg-main)] p-4 space-y-2`} data-testid="coverage" aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
        <span className="text-xs text-[var(--text-secondary)]">
          {tx(`${found} sur ${known.length} avec leur réponse`, `${found} of ${known.length} with their answer`)}
        </span>
      </div>
      <table className="w-full text-[13px] text-left">
        <thead className="sr-only">
          <tr>
            <th scope="col">Question</th>
            <th scope="col">{tx('Où on en est', 'Where it stands')}</th>
            <th scope="col">Sources</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {known.map((a) => {
            const { icon: Icon, tone, name } = states[a.state];
            const said = !answered && a.said?.[0];
            return (
              <tr key={`${a.part || ''}${a.q}`} data-state={a.state} className="align-top">
                <th scope="row" className="py-2 pr-3 font-normal text-[var(--text-primary)]">
                  {a.q}
                  {said && (
                    <span className="block pt-0.5 text-xs text-[var(--text-secondary)] line-clamp-3">
                      « {said.text} » [{said.n}]
                    </span>
                  )}
                </th>
                <td className="py-2 pr-3 w-52">
                  <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                    <Icon className={`w-4 h-4 shrink-0 ${tone}`} aria-hidden="true" /> {name}
                  </span>
                  <span className="block pl-5.5 text-xs text-[var(--text-secondary)]">{a.why}</span>
                </td>
                <td className="py-2 w-24">
                  {(a.cites || []).map((n) => (
                    <Cite key={n} n={n} study={study} />
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {gaps.map((g) => (
        <p key={`${g.a.text}${g.b.text}`} className="flex items-start gap-1.5 text-xs text-[var(--text-primary)]" data-testid="document-gap">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          {tx(
            `Vos documents ne donnent pas le même chiffre : « ${g.a.text} » [${g.a.n}], « ${g.b.text} » [${g.b.n}].`,
            `Your documents do not give the same figure: “${g.a.text}” [${g.a.n}], “${g.b.text}” [${g.b.n}].`
          )}
        </p>
      ))}
    </section>
  );
};
