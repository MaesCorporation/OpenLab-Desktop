// Measured studies: the protocol is written first, the backend computes the verdict, and the opinion of a
// person is shown apart.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, FlaskConical, Lock, Play, Plus, Square, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react';
import type { AIModel, Study, StudyCase, StudyCheck, StudyMeasure, StudyResult, StudySummary } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { formatMoney } from '../../lib/format';
import { useAppStore } from '../../store/appStore';
import { Sure } from '../dialog';
import { ModelPicker } from '../ModelPicker';
import { MoneyField } from '../MoneyField';
import { fmtDate } from '../proactive/RunCard';
import { btn, EmptyState, field, panel } from '../ui';
import { download, Failure, row, rowButton } from './shared';

const STATE = txMap({ draft: ['Brouillon', 'Draft'], running: ['En cours', 'Running'], stopped: ['Arrêtée', 'Stopped'], done: ['Terminée', 'Finished'] });
const VERDICT = txMap({
  passed: ['Critères atteints', 'Criteria met'],
  failed: ['Critères non atteints', 'Criteria not met'],
  incomplete: ['Incomplet : des réponses manquent', 'Incomplete: some answers are missing'],
  unmeasured: ['Rien de mesurable, avis seulement', 'Nothing to measure, opinions only'],
});
const CHECK = txMap({
  contains: ['Contient', 'Contains'],
  absent: ['Ne contient pas', 'Does not contain'],
  equals: ['Est exactement', 'Is exactly'],
  number: ['Donne le nombre', 'Gives the number'],
  human: ['À juger par moi', 'For me to judge'],
});
const CHECKS: StudyCheck[] = ['contains', 'absent', 'equals', 'number', 'human'];
const TONE = { passed: 'text-[var(--success)]', failed: 'text-[var(--danger)]', incomplete: 'text-[var(--warning)]', unmeasured: 'text-[var(--text-secondary)]' };

const nb = (x: number, digits = 1) => x.toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: digits });
const percent = (x: number) => `${nb(x * 100)} %`;
const seconds = (ms: number) => `${nb(ms / 1000, ms < 1000 ? 2 : 1)} s`;

const blank = (model: string): Partial<Study> => ({
  title: '',
  question: '',
  protocol: '',
  instruction: '',
  useDocuments: false,
  models: model ? [model] : [],
  turns: 1,
  temperature: 0,
  cases: [{ id: 'q1', prompt: '', check: 'contains', expected: '', tolerance: 0 }],
  criteria: { minRate: 0.8, maxMedianMs: 0, maxCostUsd: 0 },
});

// --- The protocol ----------------------------------------------------------------------------------

const label = 'block text-[13px] font-medium text-[var(--text-primary)] space-y-1';
const help = 'block font-normal text-[var(--text-secondary)]';

const StudyForm: React.FC<{ projectId: string; study: Partial<Study>; models: AIModel[]; hasDocuments: boolean; onSaved: (s: Study) => void; onCancel: () => void }> = ({ projectId, study, models, hasDocuments, onSaved, onCancel }) => {
  const [s, setS] = useState(study);
  const [error, setError] = useState('');
  const set = (patch: Partial<Study>) => setS({ ...s, ...patch });
  const cases = s.cases || [];
  const criteria = s.criteria!;
  const change = (i: number, patch: Partial<StudyCase>) => set({ cases: cases.map((c, n) => (n === i ? { ...c, ...patch } : c)) });
  const add = () => {
    let n = cases.length + 1;
    while (cases.some((c) => c.id === `q${n}`)) n++;
    set({ cases: [...cases, { id: `q${n}`, prompt: '', check: 'contains', expected: '', tolerance: 0 }] });
  };
  const picked = s.models || [];
  const online = picked.filter((m) => models.find((x) => x.fullId === m)?.isLocal === false);
  return (
    <form
      className="space-y-5"
      data-testid="study-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        try {
          onSaved((await api.saveStudy(projectId, s)).study);
        } catch (err: any) {
          setError(err.message || String(err));
        }
      }}
    >
      <label className={label}>
        {tx('Titre', 'Title')}
        <input autoFocus value={s.title || ''} onChange={(e) => set({ title: e.target.value })} className={`${field} font-normal`} data-testid="study-title" />
      </label>
      <label className={label}>
        {tx('Question de l’étude', 'Question of the study')}
        <span className={help}>{tx('Ce que vous voulez savoir à la fin.', 'What you want to know at the end.')}</span>
        <input value={s.question || ''} onChange={(e) => set({ question: e.target.value })} className={`${field} font-normal`} data-testid="study-question" />
      </label>
      <label className={label}>
        {tx('Protocole', 'Protocol')}
        <span className={help}>{tx('Comment vous mesurez, et pourquoi ces questions.', 'How you measure, and why these questions.')}</span>
        <textarea rows={3} value={s.protocol || ''} onChange={(e) => set({ protocol: e.target.value })} className={`${field} font-normal`} />
      </label>

      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Questions posées aux modèles', 'Questions asked to the models')}</legend>
        <p className="text-[13px] text-[var(--text-secondary)]">{tx('La réponse attendue s’écrit maintenant, avant les réponses. Séparez plusieurs formes acceptées par « | ».', 'The expected answer is written now, before the answers. Separate several accepted forms with “|”.')}</p>
        {cases.map((c, i) => (
          <div key={c.id} className={`${panel} p-3 space-y-2`} data-testid="study-case">
            <div className="flex items-start gap-2">
              <textarea rows={2} value={c.prompt} onChange={(e) => change(i, { prompt: e.target.value })} placeholder={tx(`Question ${i + 1}`, `Question ${i + 1}`)} aria-label={tx(`Question ${i + 1}`, `Question ${i + 1}`)} className={field} />
              <button type="button" disabled={cases.length < 2} onClick={() => set({ cases: cases.filter((_, n) => n !== i) })} aria-label={tx(`Retirer la question ${i + 1}`, `Remove question ${i + 1}`)} title={tx('Retirer', 'Remove')} className={btn.icon}>
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={c.check} onChange={(e) => change(i, { check: e.target.value as StudyCheck })} aria-label={tx(`Règle de la question ${i + 1}`, `Rule of question ${i + 1}`)} className={`${field} !w-auto`}>
                {CHECKS.map((k) => (
                  <option key={k} value={k}>
                    {CHECK[k]}
                  </option>
                ))}
              </select>
              {c.check !== 'human' && <input value={c.expected} onChange={(e) => change(i, { expected: e.target.value })} placeholder={tx('Réponse attendue', 'Expected answer')} aria-label={tx(`Réponse attendue ${i + 1}`, `Expected answer ${i + 1}`)} className={`${field} !w-auto flex-1 min-w-40`} />}
              {c.check === 'number' && (
                <label className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
                  ±
                  <input type="number" min={0} step="any" value={c.tolerance} onChange={(e) => change(i, { tolerance: Number(e.target.value) })} aria-label={tx(`Tolérance ${i + 1}`, `Tolerance ${i + 1}`)} className={`${field} !w-24`} />
                </label>
              )}
            </div>
          </div>
        ))}
        <button type="button" onClick={add} className={btn.secondary} data-testid="add-case">
          <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une question', 'Add a question')}
        </button>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Modèles comparés', 'Models compared')}</legend>
        {picked.map((m, i) => (
          <div key={m} className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <ModelPicker label={tx(`Modèle ${i + 1}`, `Model ${i + 1}`)} models={models} value={m} empty={{ label: tx('Choisir un modèle', 'Choose a model') }} onChange={(v) => set({ models: v ? [...new Set(picked.map((x, n) => (n === i ? v : x)))] : picked.filter((_, n) => n !== i) })} />
            </div>
          </div>
        ))}
        {picked.length < 6 && <ModelPicker key={picked.length} label={picked.length ? tx('Ajouter un modèle', 'Add a model') : tx('Modèle 1', 'Model 1')} models={models} value="" empty={{ label: tx('Choisir un modèle', 'Choose a model') }} onChange={(v) => v && set({ models: [...new Set([...picked, v])] })} />}
        {online.length > 0 && <p className="text-[13px] text-[var(--warning)]">{tx('Modèle en ligne : chaque réponse peut coûter de l’argent, et les questions partent chez le fournisseur.', 'Online model: each answer can cost money, and the questions go to the provider.')}</p>}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Critères de réussite', 'Criteria')}</legend>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="text-[13px] text-[var(--text-primary)] space-y-1">
            {tx('Réponses justes, au moins (%)', 'Right answers, at least (%)')}
            <input type="number" min={0} max={100} value={Math.round(criteria.minRate * 1000) / 10} onChange={(e) => set({ criteria: { ...criteria, minRate: Number(e.target.value) / 100 } })} className={field} />
          </label>
          <label className="text-[13px] text-[var(--text-primary)] space-y-1">
            {tx('Temps médian, au plus (s)', 'Median time, at most (s)')}
            <input type="number" min={0} step="any" value={criteria.maxMedianMs ? criteria.maxMedianMs / 1000 : ''} placeholder={tx('sans limite', 'no limit')} onChange={(e) => set({ criteria: { ...criteria, maxMedianMs: Math.round(Number(e.target.value) * 1000) } })} className={field} />
          </label>
          <div className="text-[13px] text-[var(--text-primary)] space-y-1">
            <span className="block">{tx('Coût par modèle, au plus', 'Cost for each model, at most')}</span>
            <MoneyField usd={criteria.maxCostUsd} onChange={(maxCostUsd) => set({ criteria: { ...criteria, maxCostUsd } })} ariaLabel={tx('Coût par modèle, au plus', 'Cost for each model, at most')} />
          </div>
        </div>
      </fieldset>

      <details className="group">
        <summary className="min-h-6 text-[13px] font-medium text-[var(--text-primary)] cursor-pointer">{tx('Plus de réglages', 'More settings')}</summary>
        <div className="mt-3 space-y-4">
          <label className={label}>
            {tx('Consigne donnée aux modèles', 'Instruction given to the models')}
            <textarea rows={2} value={s.instruction || ''} onChange={(e) => set({ instruction: e.target.value })} placeholder={tx('Par exemple : réponds en une phrase.', 'For example: answer in one sentence.')} className={`${field} font-normal`} />
          </label>
          <div className="flex flex-wrap gap-4">
            <label className="text-[13px] text-[var(--text-primary)] space-y-1">
              {tx('Passages par question', 'Turns for each question')}
              <input type="number" min={1} max={20} value={s.turns} onChange={(e) => set({ turns: Number(e.target.value) })} className={`${field} !w-28 block`} />
            </label>
            <label className="text-[13px] text-[var(--text-primary)] space-y-1">
              {tx('Température', 'Temperature')}
              <input type="number" min={0} max={2} step={0.1} value={s.temperature} onChange={(e) => set({ temperature: Number(e.target.value) })} className={`${field} !w-28 block`} />
            </label>
          </div>
          <label className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
            <input type="checkbox" checked={s.useDocuments || false} onChange={(e) => set({ useDocuments: e.target.checked })} className="accent-[var(--accent)]" />
            {tx('Donner aux modèles les extraits utiles des documents du projet', 'Give the models the useful extracts of the project’s documents')}
            {!hasDocuments && <span className="text-[var(--text-secondary)]">({tx('aucun document pour le moment', 'no document yet')})</span>}
          </label>
        </div>
      </details>
      <Failure message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={btn.secondary}>
          {tx('Annuler', 'Cancel')}
        </button>
        <button type="submit" disabled={!s.title?.trim()} className={btn.primary} data-testid="study-save">
          {tx('Enregistrer l’étude', 'Save the study')}
        </button>
      </div>
    </form>
  );
};

// --- The results -----------------------------------------------------------------------------------

const Measure: React.FC<{ m: StudyMeasure; name: string }> = ({ m, name }) => {
  const display = useAppStore((x) => x.usageDisplay);
  const said = (r: StudyMeasure['reasons'][number]) =>
    r.kind === 'rate'
      ? tx(`${percent(r.value!)} de réponses justes, ${percent(r.limit)} demandés`, `${percent(r.value!)} right answers, ${percent(r.limit)} asked for`)
      : r.kind === 'latency'
        ? tx(`temps médian ${seconds(r.value!)}, ${seconds(r.limit)} au plus`, `median time ${seconds(r.value!)}, ${seconds(r.limit)} at most`)
        : tx(`coût ${formatMoney(r.value, display)}, ${formatMoney(r.limit, display)} au plus`, `cost ${formatMoney(r.value, display)}, ${formatMoney(r.limit, display)} at most`);
  const facts: [string, string][] = [
    [tx('Justes', 'Right'), m.rate === null ? '—' : `${m.passed} / ${m.checked}`],
    [tx('Intervalle à 95 %', '95% interval'), m.interval ? `${percent(m.interval[0])} – ${percent(m.interval[1])}` : '—'],
    [tx('Temps médian', 'Median time'), m.medianMs === null ? '—' : seconds(m.medianMs)],
    [tx('Coût', 'Cost'), formatMoney(m.costUsd, display)],
    [tx('Réponses', 'Answers'), `${m.done} / ${m.wanted}`],
  ];
  return (
    <li className={`${panel} p-4 space-y-3`} data-testid="study-measure" data-verdict={m.verdict}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h4 className="text-sm font-medium text-[var(--text-primary)] break-all">{name}</h4>
        <span className={`text-sm font-medium ${TONE[m.verdict]}`}>{VERDICT[m.verdict]}</span>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-[var(--text-secondary)]">{k}</dt>
            <dd className="text-sm text-[var(--text-primary)] tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {m.reasons.length > 0 && (
        <ul className="text-[13px] text-[var(--text-secondary)]">
          {m.reasons.map((r) => (
            <li key={r.kind} className="flex items-center gap-1.5">
              {r.ok ? <Check className="w-3.5 h-3.5 shrink-0 text-[var(--success)]" aria-label={tx('Atteint', 'Met')} /> : <X className="w-3.5 h-3.5 shrink-0 text-[var(--danger)]" aria-label={tx('Non atteint', 'Not met')} />}
              {said(r)}
            </li>
          ))}
        </ul>
      )}
      {m.fragile && (
        <p className="text-[13px] text-[var(--warning)]">
          {tx(`Résultat fragile : avec ${m.questions} question${m.questions > 1 ? 's' : ''} seulement, quelques-unes de plus pourraient changer le verdict.`, `Fragile result: with only ${m.questions} question${m.questions > 1 ? 's' : ''}, a few more could change the verdict.`)}
        </p>
      )}
      {m.human.wanted > 0 && (
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(`Votre avis, à part du verdict : ${m.human.good} bonne(s), ${m.human.bad} mauvaise(s), ${m.human.wanted - m.human.good - m.human.bad} à juger.`, `Your opinion, apart from the verdict: ${m.human.good} good, ${m.human.bad} bad, ${m.human.wanted - m.human.good - m.human.bad} to judge.`)}
        </p>
      )}
    </li>
  );
};

const Answer: React.FC<{ r: StudyResult; name: string; onRate: (rating: string) => void }> = ({ r, name, onRate }) => (
  <li className="py-2 border-b border-[var(--border-subtle)] last:border-0 text-[13px]" data-testid="study-answer">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {r.error ? (
        <span className="text-[var(--warning)]">{tx('Erreur', 'Error')}</span>
      ) : r.passed === null ? (
        <span className="text-[var(--text-secondary)]">{tx('À juger', 'To judge')}</span>
      ) : (
        <span className={r.passed ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>{r.passed ? tx('Juste', 'Right') : tx('Fausse', 'Wrong')}</span>
      )}
      <span className="text-[var(--text-primary)] break-all">{name}</span>
      <span className="text-xs text-[var(--text-secondary)]">
        {tx(`passage ${r.turn}`, `turn ${r.turn}`)} · {seconds(r.latency_ms)}
        {r.sources.length > 0 && ` · ${tx('extraits de', 'extracts of')} ${r.sources.map((s) => s.title).join(', ')}`}
      </span>
      {r.passed === null && !r.error && (
        <span className="ml-auto flex">
          {(
            [
              ['good', ThumbsUp, tx('Bonne réponse', 'Good answer')],
              ['bad', ThumbsDown, tx('Mauvaise réponse', 'Bad answer')],
            ] as const
          ).map(([id, Icon, text]) => (
            <button key={id} type="button" aria-pressed={r.rating === id} aria-label={text} title={text} onClick={() => onRate(r.rating === id ? '' : id)} className={`${btn.icon} ${r.rating === id ? 'bg-[var(--bg-surface-hover)] !text-[var(--text-primary)]' : ''}`}>
              <Icon className="w-4 h-4" aria-hidden="true" />
            </button>
          ))}
        </span>
      )}
    </div>
    <p className="mt-1 text-[var(--text-primary)] whitespace-pre-wrap break-words">{r.error || r.answer || tx('Le modèle n’a rien répondu.', 'The model answered nothing.')}</p>
  </li>
);

const StudyPage: React.FC<{ id: string; models: AIModel[]; hasDocuments: boolean; version: number; onBack: () => void; onOpen: (id: string) => void }> = ({ id, models, hasDocuments, version, onBack, onOpen }) => {
  const [s, setS] = useState<Study | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let here = true;
    api
      .study(id)
      .then((r) => here && setS(r.study))
      .catch((e) => here && setError(e.message || String(e)));
    return () => {
      here = false;
    };
  }, [id, version]);
  const act = (fn: () => Promise<void>) => async () => {
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const name = (m: string) => {
    const known = models.find((x) => x.fullId === m);
    return known ? `${known.name} · ${known.providerName}` : m;
  };
  if (!s) return <Failure message={error} />;
  if (editing)
    return (
      <StudyForm
        projectId={s.project_id}
        study={s}
        models={models}
        hasDocuments={hasDocuments}
        onCancel={() => setEditing(false)}
        onSaved={(next) => {
          setS(next);
          setEditing(false);
        }}
      />
    );
  const done = s.results.filter((r) => !r.error).length;
  const left = s.wanted - done;
  const running = s.status === 'running';
  return (
    <div className="space-y-5" data-testid="study" data-status={s.status}>
      <div className="space-y-2">
        <button onClick={onBack} className={`${btn.ghost} -ml-2`}>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Toutes les études', 'All studies')}
        </button>
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 basis-64 min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-primary)] break-words">{s.title}</h2>
            <p className="text-[13px] text-[var(--text-secondary)]">{s.question}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!s.frozen_at && (
              <button onClick={() => setEditing(true)} className={btn.secondary}>
                {tx('Modifier', 'Edit')}
              </button>
            )}
            <button onClick={act(async () => onOpen((await api.studyAction(s.id, 'duplicate')).study.id))} className={btn.secondary}>
              <Copy className="w-4 h-4" aria-hidden="true" /> {tx('Dupliquer', 'Duplicate')}
            </button>
            {running ? (
              <button onClick={act(async () => setS((await api.studyAction(s.id, 'stop')).study))} className={btn.danger}>
                <Square className="w-4 h-4" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
              </button>
            ) : (
              left > 0 && (
                <button onClick={act(async () => setS((await api.studyAction(s.id, 'start')).study))} disabled={Boolean(s.missing)} className={btn.primary} data-testid="study-start">
                  <Play className="w-4 h-4" aria-hidden="true" /> {done ? tx(`Continuer (${left} réponse${left > 1 ? 's' : ''})`, `Go on (${left} answer${left > 1 ? 's' : ''})`) : tx(`Lancer (${left} réponse${left > 1 ? 's' : ''})`, `Run (${left} answer${left > 1 ? 's' : ''})`)}
                </button>
              )
            )}
          </div>
        </div>
      </div>
      <Failure message={error} />
      {s.missing && <p className="text-[13px] text-[var(--warning)]">{s.missing}</p>}
      {!s.frozen_at && !s.missing && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Au premier lancement, les questions, les réponses attendues et les critères sont figés.', 'At the first run, the questions, the expected answers and the criteria are frozen.')}</p>}
      {running && (
        <p role="status" className="text-[13px] text-[var(--text-secondary)]">
          {tx(`Réponse ${done + 1} sur ${s.wanted} en cours…`, `Answer ${Math.min(done + 1, s.wanted)} of ${s.wanted}…`)}
        </p>
      )}
      {s.message && <p className="text-[13px] text-[var(--warning)]">{s.message}</p>}

      {s.measures.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Verdict', 'Verdict')}</h3>
          <p className="text-[13px] text-[var(--text-secondary)]">{tx('Calculé par OpenLab à partir des réponses gardées. Aucun modèle ne donne de note.', 'Computed by OpenLab from the stored answers. No model gives a mark.')}</p>
          <ul className="space-y-2">
            {s.measures.map((m) => (
              <Measure key={m.model} m={m} name={name(m.model)} />
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]">
          {s.frozen_at && <Lock className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />}
          {tx('Protocole', 'Protocol')}
        </h3>
        {s.protocol && <p className="text-[13px] text-[var(--text-primary)] whitespace-pre-wrap">{s.protocol}</p>}
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(`${s.cases.length} question(s), ${s.turns} passage(s), température ${s.temperature}`, `${s.cases.length} question(s), ${s.turns} turn(s), temperature ${s.temperature}`)}
          {s.useDocuments && tx(', avec les documents du projet', ', with the documents of the project')}
        </p>
        {s.frozen_at && (
          <p className="text-xs text-[var(--text-secondary)] break-all">
            {tx(`Figé le ${fmtDate(s.frozen_at)}. Empreinte :`, `Frozen on ${fmtDate(s.frozen_at)}. Hash:`)} <code className="font-mono-code">{s.frozen_hash.slice(0, 16)}</code>
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Questions et réponses', 'Questions and answers')}</h3>
        {s.cases.map((c, i) => {
          const answers = s.results.filter((r) => r.case_id === c.id);
          return (
            <details key={c.id} className={`${panel} px-3 py-2`}>
              <summary className="min-h-6 text-[13px] text-[var(--text-primary)] cursor-pointer">
                {i + 1}. {c.prompt}
                <span className="ml-2 text-xs text-[var(--text-secondary)]">
                  {CHECK[c.check]}
                  {c.check !== 'human' && ` « ${c.expected} »`}
                  {c.tolerance > 0 && ` ± ${c.tolerance}`}
                </span>
              </summary>
              {answers.length === 0 ? (
                <p className="py-2 text-[13px] text-[var(--text-secondary)]">{tx('Pas encore de réponse.', 'No answer yet.')}</p>
              ) : (
                <ul>
                  {answers.map((r) => (
                    <Answer key={r.id} r={r} name={name(r.model)} onRate={(rating) => act(async () => setS((await api.rateAnswer(s.id, r.id, rating)).study))()} />
                  ))}
                </ul>
              )}
            </details>
          );
        })}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {s.frozen_at && (
          <>
            <button
              onClick={act(async () => {
                const r = await api.studyReport(s.id);
                download(r.filename, r.markdown, 'text/markdown');
              })}
              className={btn.secondary}
              data-testid="study-report"
            >
              {tx('Exporter le rapport', 'Export the report')}
            </button>
            <button
              onClick={act(async () => {
                const r = await api.studyReport(s.id);
                download(r.filename.replace(/\.md$/, '.json'), JSON.stringify(r.data, null, 1));
              })}
              className={btn.secondary}
            >
              {tx('Exporter les données brutes', 'Export the raw data')}
            </button>
          </>
        )}
        <Sure
          label={tx('Supprimer l’étude', 'Delete the study')}
          icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
          consequence={tx('Le protocole et toutes les réponses seront effacés, sans retour possible.', 'The protocol and all the answers will be erased, for good.')}
          onConfirm={async () => {
            await api.deleteStudy(s.id);
            onBack();
          }}
        />
      </div>
    </div>
  );
};

export const Studies: React.FC<{ projectId: string; studies: StudySummary[]; models: AIModel[]; hasDocuments: boolean; version: number }> = ({ projectId, studies, models, hasDocuments, version }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const byDefault = useAppStore((s) => s.modelDefaults.any);
  if (open) return <StudyPage key={open} id={open} models={models} hasDocuments={hasDocuments} version={version} onBack={() => setOpen(null)} onOpen={setOpen} />;
  if (creating)
    return (
      <StudyForm
        projectId={projectId}
        study={blank(byDefault)}
        models={models}
        hasDocuments={hasDocuments}
        onCancel={() => setCreating(false)}
        onSaved={(s) => {
          setCreating(false);
          setOpen(s.id);
        }}
      />
    );
  const create = (
    <button onClick={() => setCreating(true)} className={btn.secondary} data-testid="new-study">
      <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvelle étude', 'New study')}
    </button>
  );
  if (!studies.length)
    return (
      <EmptyState icon={<FlaskConical className="w-7 h-7" />} title={tx('Aucune étude dans ce projet', 'No study in this project')} action={create}>
        {tx('Posez les mêmes questions à un ou plusieurs modèles, avec des critères écrits d’avance. OpenLab calcule le verdict.', 'Ask one or more models the same questions, with criteria written beforehand. OpenLab computes the verdict.')}
      </EmptyState>
    );
  return (
    <div className="space-y-3">
      {create}
      <ul data-testid="project-studies">
        {studies.map((s) => (
          <li key={s.id} className={row}>
            <button onClick={() => setOpen(s.id)} className={rowButton} data-testid="study-line">
              <FlaskConical className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-[var(--text-primary)] truncate">{s.title}</span>
                <span className="block text-xs text-[var(--text-secondary)] truncate">{s.question}</span>
              </span>
              <span className="shrink-0 text-right text-xs text-[var(--text-secondary)]">
                {s.status === 'done' && s.measures.length === 1 ? <span className={`block ${TONE[s.measures[0].verdict]}`}>{VERDICT[s.measures[0].verdict]}</span> : <span className="block">{STATE[s.status]}</span>}
                <span className="block">
                  {s.done} / {s.wanted}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
