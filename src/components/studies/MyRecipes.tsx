// "My recipes": kinds of study the user keeps and shares as files. A recipe is only data: everything in it is shown before
// it is kept, and what is missing on this computer is replaced by the user, never silently.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Copy, Download, FileUp, Loader2, Pencil, Play, Plus, Save, Sparkles, Trash2, X } from 'lucide-react';
import type { ResearchCatalog, ResearchSharedRecipe, RecipeDraft } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { useAppStore } from '../../store/appStore';
import { saveText } from '../agents/builder/advanced/ui';
import { Sure } from '../dialog';
import { btn, EmptyState, field, panel, Screen } from '../ui';

const label = 'block text-[13px] font-medium text-[var(--text-primary)]';
const note = 'text-xs text-[var(--text-secondary)]';
const EMPTY: ResearchSharedRecipe = {
  name: '',
  description: '',
  language: 'fr',
  questions: [],
  parts: [{ title: '', asks: [] }],
  facts: [],
  specialists: [],
  sources: [],
  format: 'report',
  checks: ['sourced'],
  version: '1',
  author: '',
};
const CHECKS = () => ({
  sourced: tx('Chaque partie cite une source', 'Each part cites a source'),
  facts: tx('Chaque fait nécessaire est trouvé', 'Each fact needed is found'),
  figures: tx('Signaler les phrases non vérifiées', 'Report the sentences not verified'),
  short: tx('Des parties courtes', 'Short parts'),
});
const linesOf = (s: string) => s.split('\n');

type Source = { id: string; name: string };

const Editor: React.FC<{
  start: RecipeDraft;
  catalog: ResearchCatalog;
  sources: Source[];
  onSaved: () => void;
  onCancel: () => void;
}> = ({ start, catalog, sources, onSaved, onCancel }) => {
  const [r, setR] = useState<ResearchSharedRecipe>({ ...EMPTY, ...start.recipe });
  /** What to put in the place of each missing name: '' takes it out. Nothing is chosen until the user does. */
  const [swap, setSwap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (patch: Partial<ResearchSharedRecipe>) => setR((x) => ({ ...x, ...patch }));
  const missing = start.missing;
  const gone = (kind: string) => missing.filter((m) => m.kind === kind).map((m) => m.name);
  const people = [...catalog.experts.map((x) => ({ id: x.role, name: x.name })), ...(catalog.mine || []).map((x) => ({ id: x.name, name: x.name }))];
  const choicesOf = (kind: string) => (kind === 'source' ? sources : people);
  const waiting = missing.filter((m) => swap[`${m.kind}:${m.name}`] === undefined);
  const final = (kind: string, list: string[]) => [...new Set(list.map((n) => (gone(kind).includes(n) ? swap[`${kind}:${n}`] || '' : n)).filter(Boolean))];
  const has = (kind: 'specialists' | 'sources', id: string, name: string) =>
    r[kind].some((n) => [id.toLowerCase(), name.toLowerCase()].includes(n.toLowerCase()));
  const tick = (kind: 'specialists' | 'sources', id: string, name: string, on: boolean) =>
    put({ [kind]: on ? [...r[kind], id] : r[kind].filter((n) => ![id.toLowerCase(), name.toLowerCase()].includes(n.toLowerCase())) });
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await api.saveRecipe({
        ...r,
        ...(start.id ? { id: start.id } : {}),
        parts: r.parts.filter((p) => p.title.trim()),
        questions: r.questions.filter((q) => q.text.trim()),
        specialists: final('specialist', r.specialists),
        sources: final('source', r.sources),
      });
      onSaved();
    } catch (e: any) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };
  const part = (i: number, patch: Partial<ResearchSharedRecipe['parts'][number]>) => put({ parts: r.parts.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const question = (i: number, text: string) => {
    const next = [0, 1].map((k) => (k === i ? { ...r.questions[k], text } : r.questions[k] || { text: '' }));
    put({ questions: next });
  };
  const boxes = (kind: 'specialists' | 'sources', list: Source[], legend: string) => (
    <fieldset className={`${panel} p-4 space-y-2`} data-testid={`recipe-${kind}`}>
      <legend className={`${label} px-1`}>{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {list.map((x) => (
          <label key={x.id} className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={has(kind, x.id, x.name)}
              onChange={(e) => tick(kind, x.id, x.name, e.target.checked)}
              className="accent-[var(--accent)]"
            />
            {x.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div className="space-y-4" data-testid="recipe-editor">
      {start.left.length > 0 && (
        <div className={`${panel} p-4 space-y-1`} role="status" data-testid="recipe-left">
          <p className={label}>{tx('Retiré de l’étude, et donc pas dans la recette', 'Taken out of the study, so not in the recipe')}</p>
          <ul className={`list-disc pl-5 ${note}`}>
            {start.left.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <p className={note}>{tx('Tout ce qui sera gardé est ci-dessous : relisez-le.', 'All that will be kept is below: read it.')}</p>
        </div>
      )}
      {missing.length > 0 && (
        <fieldset className={`${panel} !border-[var(--warning)] p-4 space-y-2`} data-testid="recipe-missing">
          <legend className={`${label} px-1`}>{tx('Pas sur cet ordinateur', 'Not on this computer')}</legend>
          {missing.map((m) => {
            const key = `${m.kind}:${m.name}`;
            const list = choicesOf(m.kind);
            const proposed = list.find((c) => c.id === m.suggestion);
            return (
              <label key={key} className="block text-[13px] text-[var(--text-primary)]">
                {m.kind === 'source' ? tx('Source', 'Source') : tx('Spécialiste', 'Specialist')} « {m.name} »
                {proposed && <span className={note}> {tx(`(proposé : ${proposed.name})`, `(proposed: ${proposed.name})`)}</span>}
                <select
                  value={swap[key] ?? '?'}
                  onChange={(e) => setSwap({ ...swap, [key]: e.target.value })}
                  className={`${field} mt-1 max-w-md`}
                  data-testid="recipe-swap"
                >
                  <option value="?" disabled>
                    {tx('Choisissez…', 'Choose…')}
                  </option>
                  <option value="">{tx('Retirer de la recette', 'Take out of the recipe')}</option>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {tx('Remplacer par', 'Replace with')} {c.name}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          {tx('Nom', 'Name')}
          <input value={r.name} maxLength={80} onChange={(e) => put({ name: e.target.value })} className={`${field} mt-1.5`} data-testid="recipe-name" />
        </label>
        <label className={label}>
          {tx('Description', 'Description')}
          <input value={r.description} maxLength={400} onChange={(e) => put({ description: e.target.value })} className={`${field} mt-1.5`} />
        </label>
        <label className={label}>
          {tx('Auteur (facultatif)', 'Author (optional)')}
          <input value={r.author} maxLength={80} onChange={(e) => put({ author: e.target.value })} className={`${field} mt-1.5`} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            {tx('Version', 'Version')}
            <input value={r.version} maxLength={20} onChange={(e) => put({ version: e.target.value })} className={`${field} mt-1.5`} />
          </label>
          <label className={label}>
            {tx('Langue', 'Language')}
            <select value={r.language} onChange={(e) => put({ language: e.target.value as 'fr' | 'en' })} className={`${field} mt-1.5`}>
              <option value="fr">Français</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
      </div>
      <fieldset className={`${panel} p-4 space-y-2`}>
        <legend className={`${label} px-1`}>{tx('Questions posées avant de lancer (deux au plus)', 'Questions asked before the launch (two at most)')}</legend>
        {[0, 1].map((i) => (
          <input
            key={i}
            value={r.questions[i]?.text || ''}
            maxLength={200}
            onChange={(e) => question(i, e.target.value)}
            aria-label={tx(`Question ${i + 1}`, `Question ${i + 1}`)}
            placeholder={tx(`Question ${i + 1} (facultative)`, `Question ${i + 1} (optional)`)}
            className={field}
          />
        ))}
      </fieldset>
      <fieldset className={`${panel} p-4 space-y-3`} data-testid="recipe-parts">
        <legend className={`${label} px-1`}>{tx('Parties : chacune cherchée, écrite et vérifiée', 'Parts: each one searched, written and checked')}</legend>
        {r.parts.map((p, i) => (
          <div key={i} className="flex items-start gap-2">
            <div className="flex-1 min-w-0 space-y-1">
              <input
                value={p.title}
                maxLength={90}
                onChange={(e) => part(i, { title: e.target.value })}
                aria-label={tx(`Titre de la partie ${i + 1}`, `Title of part ${i + 1}`)}
                className={field}
                data-testid="recipe-part-title"
              />
              <textarea
                value={p.asks.join('\n')}
                rows={2}
                maxLength={800}
                onChange={(e) => part(i, { asks: linesOf(e.target.value) })}
                aria-label={tx(`Questions de la partie ${i + 1}, une par ligne`, `Questions of part ${i + 1}, one per line`)}
                placeholder={tx('Ses questions, une par ligne', 'Its questions, one per line')}
                className={`${field} !text-xs`}
              />
            </div>
            <button
              type="button"
              disabled={r.parts.length < 2}
              onClick={() => put({ parts: r.parts.filter((_p, k) => k !== i) })}
              aria-label={tx(`Retirer la partie ${i + 1}`, `Remove part ${i + 1}`)}
              className={btn.icon}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" disabled={r.parts.length >= 12} onClick={() => put({ parts: [...r.parts, { title: '', asks: [] }] })} className={btn.secondary}>
          <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une partie', 'Add a part')}
        </button>
      </fieldset>
      <label className={label}>
        {tx('Faits nécessaires, un par ligne (facultatif)', 'Facts needed, one per line (optional)')}
        <textarea
          value={r.facts.join('\n')}
          rows={3}
          onChange={(e) => put({ facts: linesOf(e.target.value) })}
          className={`${field} mt-1.5`}
          data-testid="recipe-facts"
        />
      </label>
      {boxes('specialists', people, tx('Spécialistes mis dans l’équipe', 'Specialists put in the team'))}
      {boxes('sources', sources, tx('Sources cochées au lancement, en plus du web', 'Sources ticked at the launch, besides the web'))}
      <fieldset className={`${panel} p-4 space-y-2`}>
        <legend className={`${label} px-1`}>{tx('Format et contrôles', 'Format and checks')}</legend>
        <label className="block text-[13px] text-[var(--text-primary)]">
          {tx('Ce qui est remis', 'What is handed over')}
          <select value={r.format} onChange={(e) => put({ format: e.target.value as 'report' | 'slides' })} className={`${field} mt-1 max-w-md`}>
            <option value="report">{tx('Rapport (Word, PDF)', 'Report (Word, PDF)')}</option>
            <option value="slides">{tx('Rapport et présentation', 'Report and slides')}</option>
          </select>
        </label>
        {Object.entries(CHECKS()).map(([id, name]) => (
          <label key={id} className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={r.checks.includes(id)}
              onChange={(e) => put({ checks: e.target.checked ? [...r.checks, id] : r.checks.filter((c) => c !== id) })}
              className="accent-[var(--accent)]"
            />
            {name}
          </label>
        ))}
      </fieldset>
      {waiting.length > 0 && (
        <p className="text-xs text-[var(--warning)]">{tx('Choisissez un remplacement pour ce qui manque.', 'Choose a replacement for what is missing.')}</p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]" data-testid="recipe-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" onClick={onCancel} className={btn.secondary}>
          {tx('Annuler', 'Cancel')}
        </button>
        <button type="button" disabled={busy || !r.name.trim() || waiting.length > 0} onClick={save} className={btn.primary} data-testid="recipe-save">
          <Save className="w-4 h-4" aria-hidden="true" /> {tx('Garder cette recette', 'Keep this recipe')}
        </button>
      </div>
    </div>
  );
};

export const MyRecipes: React.FC<{
  catalog: ResearchCatalog;
  onCatalog: (c: ResearchCatalog) => void;
  /** A finished study to make a recipe from. */
  from?: string;
  onBack: () => void;
  onTry: (recipeId: string) => void;
}> = ({ catalog, onCatalog, from, onBack, onTry }) => {
  const model = useAppStore((s) => s.modelDefaults.any || '');
  const [mine, setMine] = useState<(ResearchSharedRecipe & { id: string })[] | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [editing, setEditing] = useState<RecipeDraft | null>(null);
  const [wish, setWish] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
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
  const load = async () => {
    const r = await api.myRecipes();
    setMine(r.recipes);
    if (r.sources) setSources(r.sources);
    // The launch screen reads them from the catalogue.
    onCatalog({ ...catalog, recipes: [...(catalog.recipes || []).filter((x) => !x.shared), ...r.shown] });
  };
  useEffect(() => {
    void act('load', async () => {
      await load();
      if (from) setEditing(await api.recipeFromStudy(from));
    });
  }, []);
  return (
    <Screen
      title={editing ? (editing.id ? tx('Modifier une recette', 'Change a recipe') : tx('Nouvelle recette', 'New recipe')) : tx('Mes recettes', 'My recipes')}
      context={
        editing
          ? tx(
              'Relisez tout avant de la garder. Une recette ne donne ni outil ni autorisation.',
              'Read everything before keeping it. A recipe gives no tool and no permission.'
            )
          : tx(
              'Des études prêtes à refaire, à partager par fichier : ni serveur, ni compte.',
              'Studies ready to be made again, shared by file: no server, no account.'
            )
      }
      actions={
        <button type="button" onClick={editing ? () => setEditing(null) : onBack} className={btn.secondary} data-testid="recipes-back">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {editing ? tx('Mes recettes', 'My recipes') : tx('Études', 'Studies')}
        </button>
      }
      width="max-w-5xl"
      testId="my-recipes"
    >
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]" data-testid="recipes-error">
          {error}
        </p>
      )}
      {busy === 'from' || (from && busy === 'load') ? (
        <p role="status" className={`flex items-center gap-2 ${note}`}>
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />{' '}
          {tx('Les données de l’étude sont retirées…', 'The data of the study is being taken out…')}
        </p>
      ) : null}
      {editing ? (
        <Editor
          key={editing.id || 'new'}
          start={editing}
          catalog={catalog}
          sources={sources}
          onCancel={() => setEditing(null)}
          onSaved={() => void act('load', async () => (await load(), setEditing(null), setWish('')))}
        />
      ) : (
        <>
          <section className={`${panel} p-4 space-y-3`} aria-label={tx('En créer une', 'Create one')}>
            <label htmlFor="my-recipe-wish" className={label}>
              {tx('Quelle étude voulez-vous pouvoir refaire ?', 'Which study do you want to be able to make again?')}
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="my-recipe-wish"
                value={wish}
                maxLength={600}
                onChange={(e) => setWish(e.target.value)}
                placeholder={tx('Étudier l’ouverture d’un commerce dans une ville', 'Study the opening of a shop in a town')}
                className={`${field} flex-1 basis-64 !w-auto`}
              />
              <button
                type="button"
                disabled={Boolean(busy) || wish.trim().length < 5}
                onClick={() => void act('wish', async () => setEditing(await api.describeRecipe(wish.trim(), model)))}
                className={btn.primary}
                data-testid="my-recipe-create"
              >
                {busy === 'wish' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}{' '}
                {tx('Créer la recette', 'Create the recipe')}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={note}>{tx('Ou partir :', 'Or start from:')}</span>
              <label className={`${btn.secondary} cursor-pointer w-fit focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent)]`}>
                <FileUp className="w-4 h-4" aria-hidden="true" /> {tx('d’un fichier reçu', 'a file you were given')}
                <input
                  type="file"
                  accept=".md,.markdown,.yaml,.yml"
                  className="sr-only"
                  data-testid="my-recipe-import"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void act('import', async () => setEditing(await api.importRecipe(await f.text())));
                  }}
                />
              </label>
              <button type="button" onClick={() => setEditing({ recipe: EMPTY, missing: [], left: [] })} className={btn.ghost} data-testid="my-recipe-blank">
                {tx('d’une recette vide', 'an empty recipe')}
              </button>
              <span className={note}>{tx('Ou d’une étude terminée : ouvrez-la.', 'Or from a finished study: open it.')}</span>
            </div>
          </section>
          {mine?.length ? (
            <ul className="grid gap-3 md:grid-cols-2" data-testid="my-recipe-list">
              {mine.map((x) => (
                <li key={x.id} className={`${panel} bg-[var(--bg-main)] p-3 space-y-2`}>
                  <p className="text-[13px] font-medium text-[var(--text-primary)]">{x.name}</p>
                  {x.description && <p className={note}>{x.description}</p>}
                  <p className={note}>
                    {[tx(`${x.parts.length} partie(s)`, `${x.parts.length} part(s)`), tx(`version ${x.version}`, `version ${x.version}`), x.author]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => onTry(`shared:${x.id}`)}
                      aria-label={tx(`Essayer ${x.name}`, `Try ${x.name}`)}
                      className={btn.ghost}
                      data-testid="my-recipe-try"
                    >
                      <Play className="w-4 h-4" aria-hidden="true" /> {tx('Essayer', 'Try')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing({ id: x.id, recipe: x, missing: [], left: [] })}
                      aria-label={tx(`Modifier ${x.name}`, `Change ${x.name}`)}
                      className={btn.ghost}
                      data-testid="my-recipe-edit"
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" /> {tx('Modifier', 'Change')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void act('copy', async () => (await api.duplicateRecipe(x.id), await load()))}
                      aria-label={tx(`Dupliquer ${x.name}`, `Duplicate ${x.name}`)}
                      title={tx('Dupliquer', 'Duplicate')}
                      className={btn.icon}
                      data-testid="my-recipe-copy"
                    >
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void act('export', async () => {
                          const { file: f } = await api.exportRecipe(x.id);
                          saveText(f.name, f.content);
                        })
                      }
                      aria-label={tx(`Exporter ${x.name}`, `Export ${x.name}`)}
                      title={tx('Exporter', 'Export')}
                      className={btn.icon}
                      data-testid="my-recipe-export"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <Sure
                      label={tx('Supprimer', 'Delete')}
                      ariaLabel={tx(`Supprimer ${x.name}`, `Delete ${x.name}`)}
                      icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                      iconOnly
                      consequence={tx(
                        `${x.name} disparaît. Les études déjà faites ne changent pas.`,
                        `${x.name} goes away. The studies already made do not change.`
                      )}
                      onConfirm={() => act('delete', async () => (await api.deleteRecipe(x.id), await load()))}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            mine && <EmptyState title={tx('Aucune recette gardée pour le moment', 'No recipe kept yet')} />
          )}
        </>
      )}
    </Screen>
  );
};
