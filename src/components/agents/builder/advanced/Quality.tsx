// Trying it before relying on it, and measuring it the same way at each version. The code compares: no model gives a mark.
import React, { useEffect, useState } from 'react';
import { ClipboardList, FlaskConical, Lock, Play, Plus, Snowflake, Square, Trophy, X } from 'lucide-react';
import type { AgentCase, AgentEvaluation } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { money } from '../../../studies/shared';
import { btn, field } from '../../../ui';
import { MessageMarkdown } from '../../../MessageMarkdown';
import { Trial } from '../SimpleTab';
import { chip } from './Brain';
import { FileLink } from './files';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Bar, Group, note } from './ui';

const CHECKS = () => ({
  contains: tx('contient', 'contains'),
  absent: tx('ne contient pas', 'does not contain'),
  equals: tx('est exactement', 'is exactly'),
  number: tx('donne le nombre', 'gives the number'),
});

const Scenarios: React.FC<SectionProps> = (p) => {
  const { o, change } = useOptions(p);
  const list = o.scenarios;
  const patch = (i: number, c: Partial<AgentCase>) => change({ scenarios: list.map((x, k) => (k === i ? { ...x, ...c } : x)) });
  return (
    <Group
      id="scenarios"
      icon={ClipboardList}
      value={list.length ? tx(`${list.length} question(s)`, `${list.length} question(s)`) : tx('aucun', 'none')}
      title={tx('Scénarios de test', 'Test scenarios')}
      help={tx('Une question, et ce que la réponse doit contenir.', 'A question, and what the answer must contain.')}
    >
      <ol className="space-y-3" aria-label={tx('Scénarios', 'Scenarios')}>
        {list.map((c, i) => (
          <li key={i} className="space-y-1.5" data-testid="scenario">
            <div className="flex gap-1.5">
              <input
                value={c.question}
                maxLength={2000}
                onChange={(e) => patch(i, { question: e.target.value })}
                placeholder={tx('Quelle est la capitale de la France ?', 'What is the capital of France?')}
                aria-label={`${tx('Question', 'Question')} ${i + 1}`}
                className={field}
              />
              <button
                type="button"
                aria-label={tx(`Retirer la question ${i + 1}`, `Remove question ${i + 1}`)}
                onClick={() => change({ scenarios: list.filter((_, k) => k !== i) })}
                className={btn.icon}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex gap-1.5">
              <select
                value={c.check}
                onChange={(e) => patch(i, { check: e.target.value as AgentCase['check'] })}
                aria-label={`${tx('Comparaison', 'Comparison')} ${i + 1}`}
                className={`${field} !w-44`}
              >
                {Object.entries(CHECKS()).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                value={c.expected}
                maxLength={500}
                onChange={(e) => patch(i, { expected: e.target.value })}
                placeholder={tx('réponse attendue', 'expected answer')}
                aria-label={`${tx('Réponse attendue', 'Expected answer')} ${i + 1}`}
                className={field}
              />
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        disabled={list.length >= 30}
        data-testid="add-scenario"
        onClick={() => change({ scenarios: [...list, { question: '', check: 'contains', expected: '' }] })}
        className={btn.ghost}
      >
        <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une question', 'Add a question')}
      </button>
    </Group>
  );
};

/** The set that does not move, and what each version made of it. */
const Frozen: React.FC<SectionProps> = ({ agentId, spec, dirty }) => {
  const [evaluation, setEvaluation] = useState<AgentEvaluation | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  useEffect(() => {
    void act(async () => setEvaluation((await api.agentBuilder(agentId)).evaluation));
  }, [agentId]);
  const ready = spec.options.scenarios.filter((c) => c.question.trim() && c.expected.trim());
  const same =
    evaluation &&
    JSON.stringify(evaluation.cases.map((c) => [c.question, c.check, c.expected])) ===
      JSON.stringify(ready.map((c) => [c.question.trim(), c.check, c.expected.trim()]));
  const last = evaluation?.results[0];
  // The best run of each version, newest version first.
  const marks = [...new Map([...(evaluation?.results || [])].reverse().map((r) => [r.version, r])).values()].sort((a, b) => b.version - a.version);
  const run = () =>
    running
      ? void api.stopTrial(agentId)
      : void act(async () => {
          setRunning(true);
          try {
            setEvaluation((await api.evaluateAgent(agentId)).evaluation);
          } finally {
            setRunning(false);
          }
        });
  return (
    <div data-testid="adv-eval" className="space-y-2.5">
      <Group
        id="frozen"
        icon={Snowflake}
        value={last ? tx(`${last.ok} sur ${last.total}`, `${last.ok} out of ${last.total}`) : evaluation ? tx('gelée', 'frozen') : tx('pas encore', 'not yet')}
        title={tx('Étude gelée', 'Frozen set')}
        help={tx(
          'Les scénarios figés, posés à l’identique à chaque version enregistrée. Le code compare, aucun modèle ne note.',
          'The scenarios, frozen, asked the same way at each saved version. The code compares, no model gives a mark.'
        )}
      >
        {evaluation && (
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-primary)]">
            <span className="flex-1">
              {tx(`${evaluation.cases.length} question(s)`, `${evaluation.cases.length} question(s)`)}
              <span className={`block ${note}`}>
                {tx('gelées le', 'frozen on')} {new Date(evaluation.frozen_at).toLocaleDateString(tx('fr-FR', 'en-US'), { dateStyle: 'medium' })} ·{' '}
                {evaluation.hash}
              </span>
            </span>
            <span className={chip}>{tx('Figée', 'Frozen')}</span>
          </p>
        )}
        {last && (
          <div data-testid="eval-result" className="space-y-2 text-[13px] text-[var(--text-primary)]">
            <p>
              {tx(
                `Version ${last.version} : ${last.ok} bonne(s) réponse(s) sur ${last.total}`,
                `Version ${last.version}: ${last.ok} right answer(s) out of ${last.total}`
              )}
              {last.costUsd ? ` · ${money(last.costUsd)}` : ''}
            </p>
            <Bar max={last.total} value={last.ok} label={tx('Bonnes réponses', 'Right answers')} />
            <details>
              <summary className={`py-1 cursor-pointer ${note}`}>{tx('Voir chaque réponse', 'See each answer')}</summary>
              <ol className="space-y-2">
                {evaluation!.cases.map((c, i) => {
                  const a = last.answers[i];
                  return (
                    <li key={i} className="text-xs">
                      <span className={a?.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>{a?.ok ? tx('Juste', 'Right') : tx('Faux', 'Wrong')}</span>{' '}
                      <span className="text-[var(--text-primary)]">{c.question}</span>
                      <span className={`block ${note}`}>
                        {tx('Attendu', 'Expected')}
                        {tx(' :', ':')} {CHECKS()[c.check]} {tx(`« ${c.expected} »`, `“${c.expected}”`)}
                      </span>
                      <div className="prose-chat prose-small max-h-40 overflow-y-auto break-words" tabIndex={0}>
                        <MessageMarkdown content={a?.error || a?.answer || ''} />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </details>
          </div>
        )}
        {!evaluation && (
          <p className={note}>
            {ready.length
              ? tx('Gelez vos scénarios pour mesurer chaque version de la même façon.', 'Freeze your scenarios to measure each version the same way.')
              : tx('Écrivez d’abord un scénario, plus haut.', 'First write a scenario, above.')}
          </p>
        )}
        {evaluation && !same && ready.length > 0 && (
          <p className={note}>
            {tx(
              'Vos scénarios ont changé depuis. Les geler de nouveau remet les résultats à zéro.',
              'Your scenarios changed since. Freezing them again starts the results over.'
            )}
          </p>
        )}
        {dirty && evaluation && (
          <p className="text-xs text-[var(--warning)]">
            {tx(
              'L’évaluation porte sur la dernière version enregistrée, pas sur vos changements en cours.',
              'The evaluation is about the last saved version, not about your changes under way.'
            )}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {evaluation && (
            <button type="button" onClick={run} className={btn.secondary} data-testid="eval-run">
              {running ? tx('Arrêter', 'Stop') : tx('Lancer l’évaluation', 'Run the evaluation')}
            </button>
          )}
          {!same && ready.length > 0 && (
            <button
              type="button"
              onClick={() => void act(async () => setEvaluation((await api.freezeAgent(agentId, ready)).evaluation))}
              className={evaluation ? btn.ghost : btn.secondary}
              data-testid="eval-freeze"
            >
              <Lock className="w-4 h-4" aria-hidden="true" /> {evaluation ? tx('Geler les nouveaux', 'Freeze the new ones') : tx('Geler', 'Freeze')}
            </button>
          )}
        </div>
        {running && (
          <p role="status" className={note}>
            {tx('Il répond aux questions…', 'It is answering the questions…')}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
      </Group>
      <Group
        id="marks"
        icon={Trophy}
        title={tx('Résultats par version', 'Results by version')}
        help={tx('La même étude, version après version.', 'The same set, version after version.')}
        value={marks.length ? tx(`${marks.length} version(s) mesurée(s)`, `${marks.length} version(s) measured`) : tx('aucun', 'none')}
      >
        {marks.length ? (
          <table className="w-full text-[13px] text-[var(--text-primary)]">
            <thead>
              <tr className={note}>
                {[tx('Version', 'Version'), tx('Bonnes réponses', 'Right answers'), tx('Modèle', 'Model')].map((t) => (
                  <th key={t} scope="col" className="py-1 text-left font-normal">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {marks.map((r) => (
                <tr key={r.version} className="border-t border-[var(--border-subtle)]">
                  <td className="py-1.5">v{r.version}</td>
                  <td className="py-1.5">{tx(`${r.ok} sur ${r.total}`, `${r.ok} out of ${r.total}`)}</td>
                  <td className="py-1.5 break-all text-[var(--text-secondary)]">{r.model.split(':').slice(1).join(':') || r.model}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={note}>{tx('Les versions se comparent ici après une première évaluation.', 'Versions are compared here after a first evaluation.')}</p>
        )}
      </Group>
    </div>
  );
};

export const Quality: React.FC<SectionProps> = (p) => {
  const { spec, trial, testing, onTest, onStop, agentId } = p;
  const usual = spec.task.prompt || spec.mission;
  const [prompt, setPrompt] = useState('');
  return (
    <>
      <Group
        id="trial"
        icon={FlaskConical}
        value={trial ? tx('essai fini', 'trial done') : tx('pas encore essayé', 'not tried yet')}
        title={tx('Essai réel', 'Real trial')}
        help={tx(
          'Il travaille pour de vrai avec les réglages affichés, en bac à sable : rien n’est envoyé, payé ni supprimé, et rien n’est gardé.',
          'It really works with the settings shown, in the sandbox: nothing is sent, paid or deleted, and nothing is kept.'
        )}
      >
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          aria-label={tx('Demande pour l’essai', 'Request for the trial')}
          placeholder={usual || tx('Une demande', 'A request')}
          className={field}
        />
        <button
          type="button"
          onClick={() => (testing ? onStop() : onTest(prompt.trim() || undefined))}
          disabled={!testing && !(prompt.trim() || usual)}
          className={btn.secondary}
          data-testid="adv-test"
        >
          {testing ? <Square className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
          {testing ? tx('Arrêter l’essai', 'Stop the trial') : tx('Essayer maintenant', 'Try now')}
        </button>
        {testing && (
          <p role="status" className={note}>
            {tx('Il travaille…', 'It is working…')}
          </p>
        )}
        {trial && <Trial trial={trial} />}
      </Group>
      <Scenarios {...p} />
      {agentId ? (
        <Frozen {...p} />
      ) : (
        <p className={`px-1 ${note}`}>
          {tx(
            'L’étude gelée et la comparaison des versions s’ouvrent une fois l’agent créé.',
            'The frozen set and the comparison of versions open once the agent is created.'
          )}
        </p>
      )}
      <FileLink files={['TESTS']} />
    </>
  );
};
