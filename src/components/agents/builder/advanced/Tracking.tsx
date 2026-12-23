// What it did, what it cost, what went wrong, and the ways to stop it. What it thought is never mixed with what it did.
import React, { useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, Ban, Download, ListVideo, OctagonX, Pause, Play, RotateCcw } from 'lucide-react';
import type { AgentReplay, AgentTracking } from '../../../../types';
import { api } from '../../../../services/api';
import { tx, txMap } from '../../../../i18n';
import { toolLabel } from '../../../../lib/agentWarnings';
import { Sure } from '../../../dialog';
import { MessageMarkdown } from '../../../MessageMarkdown';
import { duration, money } from '../../../studies/shared';
import { btn, panel } from '../../../ui';
import { ago } from '../../shared';
import type { SectionProps } from './types';
import { Bar, Group, note, saveText, Setting } from './ui';

const STATE = txMap({
  queued: ['en attente', 'waiting'],
  running: ['en cours', 'under way'],
  succeeded: ['réussi', 'succeeded'],
  failed: ['en échec', 'failed'],
  cancelled: ['arrêté', 'stopped'],
  interrupted: ['interrompu', 'interrupted'],
  waiting_approval: ['attend votre réponse', 'waits for your answer'],
});
const FAILED = ['failed', 'cancelled', 'interrupted'];

/** What a tool was asked, without what OpenLab adds for itself. A step says what it is, then who does it. */
const given = (input: string, type: string) => {
  try {
    if (type === 'block') {
      const { text, model } = JSON.parse(input) as { text?: string; model?: string };
      return [text, model?.split(':').slice(1).join(':')].filter(Boolean).join(' · ');
    }
    const all = Object.entries(JSON.parse(input) as Record<string, unknown>).filter(
      ([k, v]) => !k.startsWith('_') && !['cwd', 'sha256'].includes(k) && v !== ''
    );
    return all.map(([k, v]) => `${k}${tx(' :', ':')} ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n');
  } catch {
    return input;
  }
};
const DONE = txMap({
  model: ['réponse du modèle', 'answer of the model'],
  approval: ['accord demandé', 'consent asked for'],
});

const Replay: React.FC<{ agentId: string; run: string }> = ({ agentId, run }) => {
  const [r, setR] = useState<AgentReplay | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .replayRun(agentId, run)
      .then(setR)
      .catch((e) => setError(e.message));
  }, [agentId, run]);
  if (error) return <p className="text-xs text-[var(--danger)]">{error}</p>;
  if (!r) return null;
  const long = 'max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-[var(--text-secondary)]';
  return (
    <div className={`${panel} p-3 space-y-4 text-xs`} data-testid="replay">
      <section>
        <h4 className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{tx('Ce qu’il a fait', 'What it did')}</h4>
        {r.actions.length ? (
          <ol className="space-y-2" data-testid="replay-actions">
            {r.actions.map((a) => (
              <li key={a.seq}>
                <span className="text-[var(--text-primary)]">
                  {a.seq}.{' '}
                  {a.type === 'model' ? a.name.split(':').slice(1).join(':') : a.type === 'block' ? tx(`étape ${a.name}`, `step ${a.name}`) : toolLabel(a.name)}
                </span>
                <span className={note}>
                  {' '}
                  {a.type !== 'block' && `· ${DONE[a.type as keyof typeof DONE] || (a.acts ? tx('action', 'action') : tx('lecture', 'reading'))}`}
                  {a.ms !== null && ` · ${duration(a.ms)}`}
                </span>
                {a.input && <p className={long}>{given(a.input, a.type)}</p>}
                {a.error && <span className="block text-[var(--danger)]">{a.error}</span>}
                {a.output && (
                  <details>
                    <summary className={`cursor-pointer ${note}`}>{tx('Résultat', 'Result')}</summary>
                    <pre className={long}>{a.output}</pre>
                  </details>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className={note}>{tx('Aucun outil : il a répondu directement.', 'No tool: it answered directly.')}</p>
        )}
      </section>
      <section>
        <h4 className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{tx('Ce qu’il a pensé', 'What it thought')}</h4>
        <p className={`mb-1.5 ${note}`}>{tx('Ses réflexions, pas des actes : rien ici n’a été fait.', 'Its thoughts, not deeds: nothing here was done.')}</p>
        {r.thoughts.length ? (
          <ol className="space-y-2" data-testid="replay-thoughts">
            {r.thoughts.map((t, i) => (
              <li key={i}>
                <pre className={`${long} italic`}>{t.text}</pre>
              </li>
            ))}
          </ol>
        ) : (
          <p className={note}>{tx('Son modèle n’a rien montré de sa réflexion.', 'Its model showed nothing of its thinking.')}</p>
        )}
      </section>
      {(r.run.error || r.run.output) && (
        <section>
          <h4 className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{tx('Sa réponse', 'Its answer')}</h4>
          {r.run.error && <p className="text-[var(--danger)]">{r.run.error}</p>}
          {r.run.output && (
            <div className="prose-chat prose-small max-h-96 overflow-y-auto break-words" tabIndex={0} data-testid="replay-answer">
              <MessageMarkdown content={r.run.output} />
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export const Tracking: React.FC<SectionProps> = ({ agentId, stamp, onTaken }) => {
  const [t, setT] = useState<AgentTracking | null>(null);
  const [open, setOpen] = useState('');
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (agentId)
      api
        .agentTracking(agentId)
        .then(setT)
        .catch((e) => setError(e.message));
  }, [agentId, stamp, turn]);
  const act = async (fn: () => Promise<string>) => {
    setError('');
    setSaid('');
    try {
      setSaid(await fn());
      setTurn((n) => n + 1);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  if (!agentId)
    return (
      <p className={note}>
        {tx('Le suivi commence avec le premier travail de l’agent, une fois créé.', 'Tracking starts with the first work of the agent, once created.')}
      </p>
    );
  if (!t) return error ? <p className="text-xs text-[var(--danger)]">{error}</p> : null;
  const paused = t.status === 'paused';
  const { cap, spent, reached } = t.budget;
  const figure = (label: string, value: string, help = '') => (
    <div>
      <dt className={note}>{label}</dt>
      <dd className="text-base font-semibold text-[var(--text-primary)]">{value}</dd>
      {help && <dd className={note}>{help}</dd>}
    </div>
  );
  return (
    <>
      <Group
        id="service"
        fixed
        title={paused ? tx('En pause', 'Paused') : tx('En service', 'At work')}
        help={
          paused
            ? tx('Il ne travaille plus de lui-même.', 'It no longer works by itself.')
            : tx('La pause arrête ses horaires et ses vérifications, sans rien perdre.', 'A pause stops its schedules and checks, without losing anything.')
        }
      >
        <div className="flex flex-wrap gap-2">
          <Setting id="pause">
            <button
              type="button"
              data-testid="track-pause"
              onClick={() =>
                void act(async () => {
                  onTaken(await api.changeAgent(agentId, paused ? 'resume' : 'pause'));
                  return paused ? tx('Il reprend.', 'It resumes.') : tx('En pause.', 'Paused.');
                })
              }
              className={btn.secondary}
            >
              {paused ? <Play className="w-4 h-4" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
              {paused ? tx('Reprendre', 'Resume') : tx('Mettre en pause', 'Pause')}
            </button>
          </Setting>
          <Setting id="halt">
            <Sure
              label={tx('Arrêt d’urgence', 'Emergency stop')}
              ariaLabel={tx('Arrêt d’urgence', 'Emergency stop')}
              icon={<OctagonX className="w-3.5 h-3.5" aria-hidden="true" />}
              confirm={tx('Tout arrêter', 'Stop everything')}
              consequence={tx(
                'Ses travaux en cours s’arrêtent, il passe en pause, et ses permissions d’agir seul sont retirées. Ce qui est déjà envoyé ou payé ne se rattrape pas.',
                'Its work under way stops, it is paused, and its permissions to act alone are taken back. What is already sent or paid cannot be undone.'
              )}
              onConfirm={() =>
                act(async () => {
                  const r = await api.haltAgent(agentId);
                  onTaken(r);
                  return tx(
                    `Arrêté : ${r.stopped} travail(aux) en cours, permissions retirées.`,
                    `Stopped: ${r.stopped} piece(s) of work under way, permissions taken back.`
                  );
                })
              }
            />
          </Setting>
        </div>
        {said && (
          <p role="status" className={note}>
            {said}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
      </Group>
      <Group
        id="figures"
        icon={BarChart3}
        help={tx('Travaux, temps et coût.', 'Work, time and cost.')}
        value={`${tx(`${t.total} travail(aux)`, `${t.total} piece(s) of work`)} · ${money(t.costUsd)}`}
        title={tx(`Les ${t.days} derniers jours`, `The last ${t.days} days`)}>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {figure(tx('Travaux', 'Work done'), String(t.total), tx(`${t.ok} réussi(s)`, `${t.ok} succeeded`))}
          {figure(tx('Temps moyen', 'Average time'), t.averageMs === null ? '—' : duration(t.averageMs))}
          {figure(tx('Coût', 'Cost'), money(t.costUsd))}
          {figure(tx('Budget du mois', 'Monthly budget'), cap ? `${money(spent)} / ${money(cap)}` : tx('sans limite', 'no limit'))}
        </dl>
        {cap > 0 && <Bar max={cap} value={Math.min(spent, cap)} label={tx('Budget du mois utilisé', 'Monthly budget used')} bad={reached} />}
        {reached && <p className="text-xs text-[var(--danger)]">{tx('Budget atteint : il s’est arrêté.', 'Budget reached: it stopped.')}</p>}
        {t.tasks.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-[var(--text-primary)]">
              <thead>
                <tr className={note}>
                  {[
                    tx('Tâche', 'Task'),
                    tx('Fois', 'Times'),
                    tx('Réussies', 'Succeeded'),
                    tx('Temps moyen', 'Average time'),
                    tx('Coût par fois', 'Cost each time'),
                  ].map((h) => (
                    <th key={h} scope="col" className="py-1 pr-3 text-left font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.tasks.map((x) => (
                  <tr key={`${x.kind}-${x.name}`} className="border-t border-[var(--border-subtle)]">
                    <td className="py-1.5 pr-3">{x.name}</td>
                    <td className="py-1.5 pr-3">{x.runs}</td>
                    <td className="py-1.5 pr-3">{x.ok}</td>
                    <td className="py-1.5 pr-3">{x.averageMs === null ? '—' : duration(x.averageMs)}</td>
                    <td className="py-1.5 pr-3">{money(x.eachUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Group>
      <Group
        id="errors"
        icon={AlertTriangle}
        help={tx('Ce qui a échoué, et combien de fois.', 'What failed, and how many times.')}
        value={t.errors.length || tx('aucune', 'none')}
        title={tx('Erreurs fréquentes', 'Frequent errors')}>
        {t.errors.length ? (
          <ul className="space-y-1.5 text-[13px]">
            {t.errors.map((e) => (
              <li key={e.message} className="flex gap-3">
                <span className="shrink-0 text-[var(--danger)]">{e.count} ×</span>
                <span className="flex-1 min-w-0 break-words text-[var(--text-primary)]">
                  {e.message} <span className={note}>· {ago(e.last)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={note}>{tx('Aucune.', 'None.')}</p>
        )}
      </Group>
      <Group
        id="refused"
        icon={Ban}
        value={t.refused.length || tx('aucune', 'none')}
        title={tx('Actions refusées', 'Refused actions')}
        help={tx('Par vous, ou par les limites que vous avez fixées.', 'By you, or by the limits you set.')}
      >
        {t.refused.length ? (
          <ul className="space-y-1.5 text-[13px]">
            {t.refused.map((r, i) => (
              <li key={i} className="break-words text-[var(--text-primary)]">
                {toolLabel(r.tool) || r.tool} {r.what && <span className="text-[var(--text-secondary)]">{r.what}</span>}
                <span className={`block ${note}`}>{[ago(r.at), r.reason].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={note}>{tx('Aucune.', 'None.')}</p>
        )}
      </Group>
      <Group
        id="runs"
        icon={ListVideo}
        value={t.runs.length ? tx(`${t.runs.length} travail(aux)`, `${t.runs.length} piece(s) of work`) : tx('vide', 'empty')}
        title={tx('Journal', 'Journal')}
        help={tx(
          'Chaque travail se rejoue ici pas à pas. Le rejouer ne refait rien.',
          'Each piece of work can be played back here step by step. Playing it back does nothing again.'
        )}
      >
        {t.runs.length ? (
          <ol className="divide-y divide-[var(--border-subtle)]">
            {t.runs.map((r) => (
              <li key={r.id} className="py-2.5 space-y-2" data-testid="track-run">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1 min-w-48">
                    <span className="block text-[13px] text-[var(--text-primary)]">{r.title}</span>
                    <span className={`block ${note}`}>
                      <span className={r.status === 'failed' ? 'text-[var(--danger)]' : ''}>{STATE[r.status] || r.status}</span>
                      {` · ${ago(r.at)}`}
                      {r.ms !== null && ` · ${duration(r.ms)}`}
                      {r.costUsd ? ` · ${money(r.costUsd)}` : ''}
                    </span>
                  </span>
                  {FAILED.includes(r.status) && (
                    <button
                      type="button"
                      onClick={() => void act(async () => (await api.runAgain(agentId, r.id), tx('Relancé.', 'Started again.')))}
                      className={btn.ghost}
                      data-testid="run-again"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" /> {tx('Reprendre', 'Start again')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(open === r.id ? '' : r.id)}
                    aria-expanded={open === r.id}
                    className={btn.ghost}
                    data-testid="run-replay"
                  >
                    {open === r.id ? tx('Fermer', 'Close') : tx('Rejouer', 'Play back')}
                  </button>
                </div>
                {open === r.id && <Replay agentId={agentId} run={r.id} />}
              </li>
            ))}
          </ol>
        ) : (
          <p className={note}>{tx('Aucun travail pour l’instant.', 'No work so far.')}</p>
        )}
        <Setting id="report">
          <button
            type="button"
            data-testid="track-report"
            onClick={() =>
              void act(async () => {
                const f = await api.agentReport(agentId);
                saveText(f.name, f.content);
                return tx(`Exporté : ${f.name}`, `Exported: ${f.name}`);
              })
            }
            className={btn.ghost}
          >
            <Download className="w-4 h-4" aria-hidden="true" /> {tx('Exporter le suivi (.md)', 'Export the tracking (.md)')}
          </button>
        </Setting>
      </Group>
    </>
  );
};
