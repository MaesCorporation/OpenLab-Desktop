// "My specialists": those the user keeps for the next studies. Made from a sentence, a document, an existing one or a
// file, tried before they are kept, and shared as a Markdown file.
import React, { useState } from 'react';
import { ArrowLeft, Copy, Download, FileUp, FlaskConical, Loader2, Paperclip, Pencil, Save, Search, Sparkles, Square, Trash2, X } from 'lucide-react';
import type { AIModel, ResearchCatalog, ResearchRole, ResearchSpecialist, SpecialistCase, SpecialistRef, SpecialistTrial } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { useAppStore } from '../../store/appStore';
import { toDocument } from '../../lib/attachments';
import { saveText } from '../agents/builder/advanced/ui';
import { Sure } from '../dialog';
import { ModelPicker } from '../ModelPicker';
import { btn, EmptyState, field, panel, Screen } from '../ui';
import { costText, money } from './shared';
import { CardFields } from './SpecialistCard';

type Doc = { name: string; content?: string; dataBase64?: string };
type Draft = ResearchRole & { id?: string; refs?: SpecialistRef[]; documents: Doc[]; cases: SpecialistCase[] };
const EMPTY: Draft = { role: 'custom', name: '', does: '', mission: '', documents: [], cases: [] };
const day = (d?: string) => (d ? new Date(d).toLocaleDateString(tx('fr-FR', 'en-US'), { dateStyle: 'medium' }) : '');
const label = 'block text-[13px] font-medium text-[var(--text-primary)]';
const note = 'text-xs text-[var(--text-secondary)]';
const CHECKS = () => ({
  contains: tx('contient', 'contains'),
  absent: tx('ne contient pas', 'does not contain'),
  equals: tx('est exactement', 'is exactly'),
  number: tx('donne le nombre', 'gives the number'),
});
const threeCases = (cases: SpecialistCase[]) => Array.from({ length: 3 }, (_x, i) => cases[i] || { question: '', check: 'contains' as const, expected: '' });

/** What the trial says, in one sentence: counted by the code. */
const verdict = (t: SpecialistTrial) =>
  ({
    better: tx(
      `Il aide : ${t.with} bonne(s) réponse(s) sur ${t.total} avec lui, ${t.without} sans lui.`,
      `It helps: ${t.with} right answer(s) out of ${t.total} with it, ${t.without} without it.`
    ),
    same: tx(
      `Il n’apporte rien sur ces questions : ${t.with} sur ${t.total}, avec ou sans lui.`,
      `It brings nothing on these questions: ${t.with} out of ${t.total}, with or without it.`
    ),
    worse: tx(
      `Il fait moins bien : ${t.with} sur ${t.total} avec lui, ${t.without} sans lui.`,
      `It does worse: ${t.with} out of ${t.total} with it, ${t.without} without it.`
    ),
    incomplete: tx('Une réponse a manqué : cet essai ne dit rien.', 'An answer was missing: this trial says nothing.'),
  })[t.verdict];

const Trial: React.FC<{ draft: Draft; onCases: (c: SpecialistCase[]) => void; models: AIModel[]; before: SpecialistTrial | null }> = ({
  draft,
  onCases,
  models,
  before,
}) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [model, setModel] = useState('');
  const [result, setResult] = useState<SpecialistTrial | null>(before);
  const [running, setRunning] = useState('');
  const [error, setError] = useState('');
  const cases = threeCases(draft.cases);
  const ready = cases.every((c) => c.question.trim() && c.expected.trim());
  const used = models.find((m) => m.fullId === (model || defaults.any));
  const unknown = Boolean(used && !used.isLocal && (used.priceIn === null || used.priceOut === null));
  const usd = used && !used.isLocal && !unknown ? (6 * (1000 * (used.priceIn || 0) + 400 * (used.priceOut || 0))) / 1e6 : 0;
  const put = (i: number, patch: Partial<SpecialistCase>) => onCases(cases.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  const run = async () => {
    const key = Math.random().toString(36).slice(2);
    setRunning(key);
    setError('');
    setResult(null);
    try {
      const { role: _r, ...card } = draft;
      setResult((await api.trySpecialist({ ...card, cases, model, key })).trial);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setRunning('');
    }
  };
  return (
    <fieldset className={`${panel} p-4 space-y-3`} data-testid="spec-trial">
      <legend className={`${label} px-1`}>{tx('L’essayer avant de le garder (facultatif)', 'Try it before keeping it (optional)')}</legend>
      <p className={note}>
        {tx(
          'Trois questions dont vous connaissez la réponse, posées avec et sans lui. Le code compare, aucun modèle ne note. Rien n’est cherché sur le web pendant l’essai.',
          'Three questions whose answer you know, asked with and without it. The code compares, no model gives a mark. Nothing is searched on the web during the trial.'
        )}
      </p>
      <ol className="space-y-2">
        {cases.map((c, i) => (
          <li key={i} className="grid gap-2 md:grid-cols-[1fr_11rem_1fr]">
            <input
              value={c.question}
              maxLength={1000}
              placeholder={tx(`Question ${i + 1}`, `Question ${i + 1}`)}
              aria-label={tx(`Question ${i + 1}`, `Question ${i + 1}`)}
              onChange={(e) => put(i, { question: e.target.value })}
              className={field}
              data-testid="case-question"
            />
            <select
              value={c.check}
              aria-label={tx(`La réponse ${i + 1}`, `Answer ${i + 1}`)}
              onChange={(e) => put(i, { check: e.target.value as SpecialistCase['check'] })}
              className={field}
            >
              {Object.entries(CHECKS()).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <input
              value={c.expected}
              maxLength={300}
              placeholder={tx('Réponse attendue (plusieurs : a | b)', 'Expected answer (several: a | b)')}
              aria-label={tx(`Réponse attendue ${i + 1}`, `Expected answer ${i + 1}`)}
              onChange={(e) => put(i, { expected: e.target.value })}
              className={field}
              data-testid="case-expected"
            />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full max-w-xs">
          <ModelPicker label={tx('Modèle de l’essai', 'Model of the trial')} models={models} value={model} onChange={setModel} empty="default" />
        </div>
        {running ? (
          <button type="button" onClick={() => void api.stopSpecialistTrial(running)} className={btn.secondary} data-testid="trial-stop">
            <Square className="w-4 h-4" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
          </button>
        ) : (
          <button
            type="button"
            disabled={!ready || !used || !draft.name.trim() || !draft.mission.trim()}
            onClick={run}
            className={btn.secondary}
            data-testid="trial-run"
          >
            <FlaskConical className="w-4 h-4" aria-hidden="true" /> {tx('Lancer l’essai', 'Run the trial')}
          </button>
        )}
        <span className={`${note} pb-1.5`} data-testid="trial-cost">
          {tx('6 appels au modèle', '6 calls to the model')} · {costText({ usd, unknown })}
        </span>
      </div>
      {running && (
        <p role="status" className={`flex items-center gap-2 ${note}`}>
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {tx('Il répond aux questions…', 'It is answering the questions…')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      {result && (
        <div className="text-[13px] text-[var(--text-primary)] space-y-1" role="status" data-testid="trial-result" data-verdict={result.verdict}>
          <p className={result.verdict === 'better' ? '' : 'text-[var(--warning)]'}>{verdict(result)}</p>
          <p className={note}>
            {[day(result.at), models.find((m) => m.fullId === result.model)?.name, result.costUsd ? money(result.costUsd) : ''].filter(Boolean).join(' · ')}
          </p>
          <details>
            <summary className={`min-h-6 py-1 cursor-pointer w-fit ${note}`}>{tx('Voir chaque réponse', 'See each answer')}</summary>
            <ol className="space-y-2 list-decimal pl-5 text-xs">
              {result.answers.map((a, i) => (
                <li key={i}>
                  {(['with', 'without'] as const).map((side) => (
                    <p key={side} className="break-words">
                      <span className="font-medium">
                        {side === 'with' ? tx('Avec', 'With') : tx('Sans', 'Without')} ({a[side].ok ? tx('juste', 'right') : tx('faux', 'wrong')})
                        {tx(' :', ':')}
                      </span>{' '}
                      {a[side].error || a[side].answer}
                    </p>
                  ))}
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
    </fieldset>
  );
};

const Editor: React.FC<{
  start: Draft;
  /** Addresses that came with a file: they wait for the user. */
  found: SpecialistRef[];
  ignored: string[];
  trial: SpecialistTrial | null;
  models: AIModel[];
  onSaved: (list: ResearchSpecialist[]) => void;
  onCancel: () => void;
}> = ({ start, found: first, ignored, trial, models, onSaved, onCancel }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [draft, setDraft] = useState(start);
  const [found, setFound] = useState(first);
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const refs = draft.refs || [];
  const act = async (what: string, run: () => Promise<void>) => {
    setBusy(what);
    setError('');
    setSaid('');
    try {
      await run();
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy('');
    }
  };
  const candidates = [...refs, ...found.filter((f) => !refs.some((r) => r.url === f.url))];
  const { role: _r, ...card } = draft;
  const cases = draft.cases.filter((c) => c.question.trim() || c.expected.trim());
  return (
    <div className="space-y-4" data-testid="spec-editor">
      {ignored.length > 0 && (
        <p role="status" className="text-xs text-[var(--warning)]" data-testid="spec-ignored">
          {tx(
            `Laissé de côté dans ce fichier : ${ignored.join(', ')}. Un fichier ne donne jamais d’outil ni d’autorisation.`,
            `Left aside in this file: ${ignored.join(', ')}. A file never gives a tool or a permission.`
          )}
        </p>
      )}
      <CardFields card={draft} onChange={setDraft} />
      <fieldset className={`${panel} p-4 space-y-2`} data-testid="spec-documents">
        <legend className={`${label} px-1`}>{tx('Ses documents (facultatif)', 'Its documents (optional)')}</legend>
        <p className={note}>
          {tx(
            'Il n’en lit que les passages utiles à chaque étude. Ils restent sur cet ordinateur ; ces passages vont au modèle choisi.',
            'It only reads the passages useful to each study. They stay on this computer; these passages go to the chosen model.'
          )}
        </p>
        <ul className="space-y-1">
          {draft.documents.map((d) => (
            <li key={d.name} className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
              <span className="min-w-0 break-words">{d.name}</span>
              <button
                type="button"
                onClick={() => setDraft({ ...draft, documents: draft.documents.filter((x) => x !== d) })}
                aria-label={tx(`Retirer ${d.name}`, `Remove ${d.name}`)}
                className={btn.icon}
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {draft.documents.length < 5 && (
          <label className={`${btn.secondary} cursor-pointer w-fit focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent)]`}>
            {busy === 'doc' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Paperclip className="w-4 h-4" aria-hidden="true" />}
            {tx('Ajouter un document', 'Add a document')}
            <input
              type="file"
              className="sr-only"
              data-testid="spec-doc-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f)
                  void act('doc', async () => {
                    const d = await toDocument(f, defaults.any || '', setSaid);
                    setSaid('');
                    setDraft((x) => ({ ...x, documents: [...x.documents.filter((y) => y.name !== d.name), d] }));
                  });
              }}
            />
          </label>
        )}
      </fieldset>
      <fieldset className={`${panel} p-4 space-y-2`} data-testid="spec-refs">
        <legend className={`${label} px-1`}>{tx('Ses pages de référence (facultatif)', 'Its reference pages (optional)')}</legend>
        <p className={note}>
          {tx(
            'Trouvées par une vraie recherche, jamais écrites par un modèle. Cochez celles que vous gardez : il les ouvrira dans chaque étude qui a le web.',
            'Found by a real search, never written by a model. Tick those you keep: it will open them in each study that has the web.'
          )}
        </p>
        <ul className="space-y-1">
          {candidates.map((r) => (
            <li key={r.url}>
              <label className="flex items-start gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={refs.some((x) => x.url === r.url)}
                  onChange={(e) => {
                    if (!e.target.checked) setFound((l) => [...l.filter((x) => x.url !== r.url), r]);
                    setDraft({ ...draft, refs: e.target.checked ? [...refs, r] : refs.filter((x) => x.url !== r.url) });
                  }}
                  className="mt-1 accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  {r.title}
                  <span className={`block break-all ${note}`}>
                    {r.url}
                    {r.found && ` · ${tx(`trouvée le ${day(r.found)}`, `found on ${day(r.found)}`)}`}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <button
          type="button"
          disabled={Boolean(busy) || !draft.name.trim()}
          onClick={() =>
            void act('refs', async () => {
              const r = await api.findSpecialistRefs({ name: draft.name, does: draft.does, mission: draft.mission });
              setFound((l) => [...l, ...r.found.filter((x) => !l.some((y) => y.url === x.url))]);
              if (!r.found.length) setSaid(r.error || tx('La recherche n’a rien trouvé.', 'The search found nothing.'));
            })
          }
          className={btn.secondary}
          data-testid="spec-find-refs"
        >
          {busy === 'refs' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Search className="w-4 h-4" aria-hidden="true" />}
          {tx('Chercher des pages sur le web', 'Search pages on the web')}
        </button>
      </fieldset>
      <Trial draft={draft} onCases={(c) => setDraft({ ...draft, cases: c })} models={models} before={trial} />
      {said && (
        <p role="status" className={note}>
          {said}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]" data-testid="spec-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" onClick={onCancel} className={btn.secondary}>
          {tx('Annuler', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={Boolean(busy) || !draft.name.trim() || !draft.mission.trim()}
          onClick={() => void act('save', async () => onSaved((await api.saveSpecialist({ ...card, cases })).specialists))}
          className={btn.primary}
          data-testid="spec-save"
        >
          <Save className="w-4 h-4" aria-hidden="true" /> {tx('Garder ce spécialiste', 'Keep this specialist')}
        </button>
      </div>
    </div>
  );
};

export const MySpecialists: React.FC<{ catalog: ResearchCatalog; onCatalog: (c: ResearchCatalog) => void; models: AIModel[]; onBack: () => void }> = ({
  catalog,
  onCatalog,
  models,
  onBack,
}) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [editing, setEditing] = useState<{ draft: Draft; found: SpecialistRef[]; ignored: string[]; trial: SpecialistTrial | null } | null>(null);
  const [wish, setWish] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const mine = catalog.mine || [];
  const put = (list: ResearchSpecialist[]) => onCatalog({ ...catalog, mine: list });
  const edit = (draft: Draft, more: { found?: SpecialistRef[]; ignored?: string[]; trial?: SpecialistTrial | null } = {}) =>
    setEditing({ draft, found: more.found || [], ignored: more.ignored || [], trial: more.trial || null });
  const act = async (what: string, run: () => Promise<void>) => {
    setBusy(what);
    setError('');
    try {
      await run();
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy('');
    }
  };
  const file = (accept: string, testId: string, what: string, Icon: typeof FileUp, text: string, onFile: (f: File) => Promise<void>) => (
    <label className={`${btn.secondary} cursor-pointer w-fit focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent)]`}>
      {busy === what ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Icon className="w-4 h-4" aria-hidden="true" />} {text}
      <input
        type="file"
        accept={accept || undefined}
        className="sr-only"
        data-testid={testId}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void act(what, () => onFile(f));
        }}
      />
    </label>
  );
  return (
    <Screen
      title={
        editing
          ? editing.draft.id
            ? tx('Modifier un spécialiste', 'Change a specialist')
            : tx('Nouveau spécialiste', 'New specialist')
          : tx('Mes spécialistes', 'My specialists')
      }
      context={
        editing
          ? tx(
              'Relisez tout avant de le garder. Une fiche ne donne ni outil ni autorisation.',
              'Read everything before keeping it. A card gives no tool and no permission.'
            )
          : tx(
              'Ceux que vous gardez pour vos prochaines études. OpenLab peut aussi les proposer.',
              'Those you keep for your next studies. OpenLab can also suggest them.'
            )
      }
      actions={
        <button type="button" onClick={editing ? () => setEditing(null) : onBack} className={btn.secondary} data-testid="specialists-back">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {editing ? tx('Mes spécialistes', 'My specialists') : tx('Études', 'Studies')}
        </button>
      }
      width="max-w-5xl"
      testId="my-specialists"
    >
      {editing ? (
        <Editor
          key={editing.draft.id || 'new'}
          start={editing.draft}
          found={editing.found}
          ignored={editing.ignored}
          trial={editing.trial}
          models={models}
          onCancel={() => setEditing(null)}
          onSaved={(list) => (put(list), setEditing(null), setWish(''))}
        />
      ) : (
        <>
          <section className={`${panel} p-4 space-y-3`} aria-label={tx('En créer un', 'Create one')}>
            <label htmlFor="my-spec-wish" className={label}>
              {tx('De quel spécialiste avez-vous besoin ?', 'Which specialist do you need?')}
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="my-spec-wish"
                value={wish}
                maxLength={200}
                onChange={(e) => setWish(e.target.value)}
                placeholder={tx('Quelqu’un qui connaît les aides aux associations', 'Someone who knows the grants for associations')}
                className={`${field} flex-1 basis-64 !w-auto`}
              />
              <button
                type="button"
                disabled={Boolean(busy) || wish.trim().length < 5}
                onClick={() => void act('wish', async () => edit({ ...EMPTY, ...(await api.describeSpecialist(wish.trim(), defaults.any || '')).specialist }))}
                className={btn.primary}
                data-testid="my-spec-create"
              >
                {busy === 'wish' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}{' '}
                {tx('Créer la fiche', 'Create the card')}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={note}>{tx('Ou partir :', 'Or start from:')}</span>
              {file('', 'my-spec-document', 'document', Paperclip, tx('d’un document', 'a document'), async (f) => {
                const document = await toDocument(f, defaults.any || '');
                edit({ ...EMPTY, ...(await api.describeSpecialist(wish.trim(), defaults.any || '', document)).specialist, documents: [document] });
              })}
              <select
                value=""
                aria-label={tx('Partir d’un spécialiste existant', 'Start from an existing specialist')}
                onChange={(e) => {
                  const x = catalog.experts.find((r) => r.role === e.target.value);
                  if (x) edit({ ...EMPTY, ...x, role: 'custom' });
                }}
                className={`${field} !w-auto`}
                data-testid="my-spec-model"
              >
                <option value="">{tx('d’un spécialiste existant…', 'an existing specialist…')}</option>
                {catalog.experts.map((x) => (
                  <option key={x.role} value={x.role}>
                    {x.name}
                  </option>
                ))}
              </select>
              {file('.md,.markdown,text/markdown', 'my-spec-import', 'import', FileUp, tx('d’un fichier reçu', 'a file you were given'), async (f) => {
                const r = await api.importSpecialist(await f.text());
                edit({ ...EMPTY, ...r.card, role: 'custom', cases: r.cases }, { found: r.found, ignored: r.ignored });
              })}
              <button type="button" onClick={() => edit(EMPTY)} className={btn.ghost} data-testid="my-spec-blank">
                {tx('d’une fiche vide', 'an empty card')}
              </button>
            </div>
          </section>
          {error && (
            <p role="alert" className="text-[13px] text-[var(--danger)]">
              {error}
            </p>
          )}
          {mine.length ? (
            <ul className="grid gap-3 md:grid-cols-2" data-testid="my-spec-list">
              {mine.map((x) => (
                <li key={x.id} className={`${panel} bg-[var(--bg-main)] p-3 space-y-2`} data-spec={x.id}>
                  <p className="text-[13px] font-medium text-[var(--text-primary)]">{x.name}</p>
                  <p className={note}>{x.does}</p>
                  <p className={note}>
                    {[
                      x.method ? tx(`méthode en ${x.method.length} étapes`, `method in ${x.method.length} steps`) : tx('fiche simple', 'simple card'),
                      x.documents.length ? tx(`${x.documents.length} document(s)`, `${x.documents.length} document(s)`) : '',
                      x.refs?.length ? tx(`${x.refs.length} page(s) de référence`, `${x.refs.length} reference page(s)`) : '',
                      tx(`modifié le ${day(x.updated_at)}`, `changed on ${day(x.updated_at)}`),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className={note}>{x.trial ? verdict(x.trial) : tx('Pas encore essayé.', 'Not tried yet.')}</p>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const { trial, created_at: _c, updated_at: _u, ...draft } = x;
                        edit({ ...draft, role: 'custom', documents: x.documents.map((d) => ({ name: d.name })) }, { trial });
                      }}
                      aria-label={tx(`Modifier ${x.name}`, `Change ${x.name}`)}
                      className={btn.ghost}
                      data-testid="my-spec-edit"
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" /> {tx('Modifier', 'Change')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void act('copy', async () => put((await api.duplicateSpecialist(x.id)).specialists))}
                      aria-label={tx(`Dupliquer ${x.name}`, `Duplicate ${x.name}`)}
                      title={tx('Dupliquer', 'Duplicate')}
                      className={btn.icon}
                      data-testid="my-spec-copy"
                    >
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void act('export', async () => {
                          const { file: f } = await api.exportSpecialist(x.id);
                          saveText(f.name, f.content);
                        })
                      }
                      aria-label={tx(`Exporter ${x.name}, sans ses documents`, `Export ${x.name}, without its documents`)}
                      title={tx('Exporter, sans ses documents', 'Export, without its documents')}
                      className={btn.icon}
                      data-testid="my-spec-export"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <Sure
                      label={tx('Supprimer', 'Delete')}
                      ariaLabel={tx(`Supprimer ${x.name}`, `Delete ${x.name}`)}
                      icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                      iconOnly
                      consequence={tx(
                        `${x.name} et ses documents gardés ici disparaissent. Les études déjà faites ne changent pas.`,
                        `${x.name} and its documents kept here go away. The studies already made do not change.`
                      )}
                      onConfirm={() => act('delete', async () => put((await api.deleteSpecialist(x.id)).specialists))}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={tx('Aucun spécialiste gardé pour le moment', 'No specialist kept yet')} />
          )}
        </>
      )}
    </Screen>
  );
};
