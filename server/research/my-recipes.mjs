// "My recipes": kept, changed, shared as files, and made from a sentence or from a finished study.
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';
import { sameAs } from './card.mjs';
import { fail, iso, short, text } from './common.mjs';
import { jsonIn } from './build/json.mjs';
import { builderFor, checkRecipe, cleanRecipe, fromFile, namesIn, partsFor, refused, scrubbed, toFile, CHECK_IDS, MOST_PARTS } from './recipe-file.mjs';
import { experts } from './roles.mjs';

export const SHARED = 'shared:';

/** Methods of Research (research.mjs). */
export const myRecipes = {
  _sharedRow(id) {
    const r = this.sql.prepare('SELECT * FROM research_recipes WHERE id = ?').get(String(id || '').replace(SHARED, ''));
    if (!r) throw fail(tr('Recette introuvable.', 'Recipe not found.'), 404);
    return { ...r, recipe: cleanRecipe(JSON.parse(r.recipe_json)) };
  },
  myRecipes() {
    return this.sql
      .prepare('SELECT id FROM research_recipes ORDER BY name COLLATE NOCASE, created_at')
      .all()
      .map(({ id }) => {
        const r = this._sharedRow(id);
        return { ...r.recipe, id, updated_at: r.updated_at };
      });
  },

  /** The specialists a name may stand for here: those of the catalogue, then the user's own. */
  _specialistChoices() {
    return [
      ...Object.entries(experts()).map(([id, x]) => ({ id, name: x.name, role: id })),
      ...this.specialists().map((x) => ({ id: x.name, name: x.name, spec: x.id })),
    ];
  },
  async _sourceChoices() {
    return (await this.bases.list()).bases.map((b) => ({ id: b.id, name: b.name, own: b.own }));
  },
  /** What a recipe names that is not here, each with a proposal. Nothing is chosen for the user. */
  async _missingOf(recipe) {
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const people = this._specialistChoices();
    const places = await this._sourceChoices();
    const lack = (kind, list, choices) =>
      list
        .filter((n) => !choices.some((c) => same(c.id, n) || same(c.name, n)))
        .map((name) => ({ kind, name, suggestion: sameAs(name.replace(/[-_]/g, ' '), choices)?.id || '' }));
    return [...lack('specialist', recipe.specialists, people), ...lack('source', recipe.sources, places)];
  },

  async saveRecipe({ id, ...raw }) {
    const old = id ? this._sharedRow(id) : null;
    const recipe = checkRecipe(cleanRecipe(raw), this.secrets());
    const missing = await this._missingOf(recipe);
    if (missing.length)
      throw fail(
        tr(
          `Pas sur cet ordinateur : ${missing.map((m) => m.name).join(', ')}. Choisissez un remplacement, ou retirez-le.`,
          `Not on this computer: ${missing.map((m) => m.name).join(', ')}. Choose a replacement, or take it out.`
        )
      );
    // Kept under the identifier of this computer; its name in a file.
    const places = await this._sourceChoices();
    const people = this._specialistChoices();
    const idOf = (list, n) => (list.find((c) => c.id.toLowerCase() === n.toLowerCase()) || list.find((c) => c.name.toLowerCase() === n.toLowerCase())).id;
    recipe.sources = recipe.sources.map((n) => idOf(places, n));
    recipe.specialists = recipe.specialists.map((n) => idOf(people, n));
    const made = old?.id || crypto.randomUUID();
    const now = iso();
    this.sql
      .prepare(
        `INSERT INTO research_recipes (id, name, recipe_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, recipe_json = excluded.recipe_json, updated_at = excluded.updated_at`
      )
      .run(made, recipe.name, JSON.stringify(recipe), old?.created_at || now, now);
    return made;
  },
  async duplicateRecipe(id) {
    const { recipe } = this._sharedRow(id);
    return this.saveRecipe({ ...recipe, name: `${recipe.name.slice(0, 70)} ${tr('(copie)', '(copy)')}` });
  },
  removeRecipe(id) {
    this.sql.prepare('DELETE FROM research_recipes WHERE id = ?').run(this._sharedRow(id).id);
  },
  async exportRecipe(id) {
    const { recipe } = this._sharedRow(id);
    const places = await this._sourceChoices();
    // A base the user added has a number that says nothing elsewhere: its name travels.
    const sources = recipe.sources.map((n) => places.find((p) => p.id === n && p.own)?.name ?? n);
    const content = toFile(checkRecipe({ ...recipe, sources }, this.secrets()));
    const name = recipe.name
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    return { name: `${name || 'recette'}.md`, content };
  },
  /** Read and shown, not kept. */
  async importRecipe({ content }) {
    const recipe = fromFile(content, this.secrets());
    return { recipe, missing: await this._missingOf(recipe), left: [] };
  },

  /** One call to a model: a draft, cleaned by the code, shown before it is kept. */
  async describeRecipe({ text: wish, model }) {
    const said = text(wish, 600);
    if (said.length < 5) throw fail(tr('Décrivez la recette en une phrase.', 'Describe the recipe in one sentence.'));
    const used = text(model, 300) || this.defaultModel();
    if (!used) throw fail(tr('Aucun modèle disponible.', 'No model available.'), 409);
    const people = Object.entries(experts())
      .map(([id, x]) => `- ${id} : ${x.name}`)
      .join('\n');
    const shape =
      '{"name":"…","description":"…","questions":[{"question":"…"}],"parts":[{"title":"…","asks":["…"]}],"facts":["…"],"specialists":["id"],"checks":["sourced","facts"]}';
    let out;
    try {
      out = await this._once({
        model: used,
        maxTokens: 2000,
        system: tr('Tu prépares des modèles d’étude réutilisables. Réponds seulement en JSON.', 'You prepare reusable study templates. Answer only in JSON.'),
        content: tr(
          `Prépare une recette d’étude pour : ${said}\n\n3 à 6 parties, 1 à 3 questions chacune, 2 questions au plus à poser à l’utilisateur, sans nom ni chiffre d’un cas particulier. « specialists » : 0 à 3 parmi :\n${people}\n\nForme : ${shape}`,
          `Prepare a study recipe for: ${said}\n\n3 to 6 parts, 1 to 3 questions each, 2 questions at most to ask the user, without the names or figures of one case. “specialists”: 0 to 3 among:\n${people}\n\nShape: ${shape}`
        ),
        signal: AbortSignal.timeout(300_000),
      });
    } finally {
      this.afterUsage();
    }
    const given = jsonIn(out.text);
    const recipe = cleanRecipe({ ...given, author: '', version: '1', sources: [] });
    recipe.specialists = recipe.specialists.filter((n) => Object.hasOwn(experts(), n));
    if (!recipe.name || !recipe.parts.length || refused(JSON.stringify(recipe), this.secrets()))
      throw fail(
        tr(
          'La réponse du modèle n’était pas utilisable. Reformulez, ou partez d’une recette vide.',
          'The answer of the model could not be used. Say it another way, or start from an empty recipe.'
        ),
        502
      );
    return { recipe, missing: [], left: [] };
  },

  /** The plan of a finished study, without its data: figures, names, sources, documents and answers. Shown before it is kept. */
  async recipeFromStudy({ study }) {
    const s = this._row(study);
    if (s.status !== 'done') throw fail(tr('L’étude doit être terminée.', 'The study must be finished.'), 409);
    const documents = this.sources(s.id, { withText: true }).filter((x) => x.kind === 'document');
    const answers = Object.values(s.use.recipe?.answers || {});
    const names = namesIn([s.question, s.title, ...answers, ...documents.flatMap((d) => [d.title, (d.content || '').slice(0, 100_000)])]);
    // Made by a recipe of the user: its own parts and facts, not the part OpenLab added for them.
    const own = s.use.recipe?.shared;
    const asked = own?.parts || s.use.recipe?.outline || (s.report.coverage?.asks || []).map((a) => ({ title: a.q, asks: [a.q] }));
    let left = 0;
    const clean = (q) => {
      const out = scrubbed(q, names);
      if (out !== q.trim()) left++;
      return out;
    };
    const parts = asked
      .map((p) => {
        const asks = (p.asks || []).map(clean).filter(Boolean);
        return { title: (clean(p.title) || asks[0] || '').replace(/\s*\?$/, ''), asks };
      })
      .filter((p) => p.title)
      .slice(0, MOST_PARTS);
    const places = await this._sourceChoices();
    const known = experts();
    const recipe = cleanRecipe({
      parts: parts.length ? parts : [{ title: tr('La réponse à la question', 'The answer to the question'), asks: [] }],
      specialists: s.team.map((m) => m.role).filter((r) => Object.hasOwn(known, r)),
      // Bases of OpenLab only: one the user added names their own site or folder.
      sources: (s.use.bases || []).filter((b) => places.some((p) => p.id === b && !p.own)),
      facts: (own?.facts || []).map(clean).filter(Boolean),
      checks: ['sourced'],
      language: tr('fr', 'en'),
    });
    return {
      recipe,
      missing: [],
      left: [
        tr('Le sujet, le titre et le rapport de l’étude', 'The subject, the title and the report of the study'),
        tr('Ses chiffres, ses faits et ses sources trouvées', 'Its figures, facts and the sources found'),
        documents.length > 0 && tr(`Ses ${documents.length} document(s)`, `Its ${documents.length} document(s)`),
        answers.length > 0 && tr('Vos réponses aux questions', 'Your answers to the questions'),
        s.team.some((m) => m.role === 'custom') && tr('Les spécialistes créés pour elle', 'The specialists created for it'),
        left > 0 &&
          tr(
            `Noms et chiffres retirés de ${left} titre(s) ou question(s) : relisez-les`,
            `Names and figures taken out of ${left} title(s) or question(s): read them again`
          ),
      ].filter(Boolean),
    };
  },

  // --- In a study ---------------------------------------------------------------------------------------------

  /** What a study keeps of the recipe it follows: a copy, so that changing or deleting the recipe changes no study. */
  _sharedChoice(p) {
    let recipe;
    try {
      recipe = this._sharedRow(p.id).recipe;
    } catch (err) {
      // Run again after the recipe was deleted: the copy of the study, cleaned once more.
      if (!p.shared) throw err;
      recipe = checkRecipe(cleanRecipe(p.shared), this.secrets());
    }
    const answers = Object.fromEntries(recipe.questions.map((_q, i) => [`q${i + 1}`, text(p.answers?.[`q${i + 1}`], 300)]).filter(([, v]) => v));
    // What the user answered (the town, the budget…) goes with each question: the searches are made from them.
    const said = short(Object.values(answers).join(', '), 80);
    return {
      id: p.id,
      answers,
      outline: partsFor(recipe).map((x) => (said ? { title: x.title, asks: (x.asks.length ? x.asks : [x.title]).map((a) => `${a} (${said})`) } : x)),
      shared: recipe,
    };
  },
  /** For the launch screen, beside the recipes of OpenLab. */
  sharedShown() {
    const people = this._specialistChoices();
    return this.myRecipes().map((r) => {
      const who = r.specialists.map((n) => people.find((c) => c.id.toLowerCase() === n.toLowerCase())).filter(Boolean);
      return {
        id: `${SHARED}${r.id}`,
        name: r.name,
        help: r.description,
        gives: r.format === 'slides' ? tr('Word, PDF, présentation', 'Word, PDF, slides') : 'Word, PDF',
        ask: r.questions.map((q, i) => ({ id: `q${i + 1}`, text: q.text, hint: q.hint || '' })),
        specialists: who.flatMap((c) => c.role || []),
        mine: who.flatMap((c) => c.spec || []),
        sources: r.sources,
        level: '',
        outline: false,
        validate: false,
        later: false,
        shared: true,
        limits: tr('Recette à vous ou reçue : aucun outil n’est donné à l’équipe.', 'Your own recipe or one you were given: the team is given no tool.'),
      };
    });
  },
  _builder(s) {
    return builderFor(s.use.recipe.shared, s.use.recipe.id);
  },
};

/** Routes under /api/research/recipes. */
export async function recipeRoutes(research, { method, id, action, body }) {
  const all = () => ({ recipes: research.myRecipes(), shown: research.sharedShown(), checks: CHECK_IDS });
  const kept = (made) => ({ ...all(), id: made });
  if (method === 'GET') {
    if (!id) return { ...all(), sources: await research._sourceChoices() };
    return action === 'export' ? { file: await research.exportRecipe(id) } : null;
  }
  if (method === 'DELETE' && id && !action) return (research.removeRecipe(id), all());
  if (method !== 'POST') return null;
  if (id && action === 'duplicate') return kept(await research.duplicateRecipe(id));
  if (action) return null;
  const p = (await body(1024 * 1024)) || {};
  if (id === 'import') return research.importRecipe(p);
  if (id === 'describe') return research.describeRecipe(p);
  if (id === 'from-study') return research.recipeFromStudy(p);
  return kept(await research.saveRecipe({ ...p, id: id || '' }));
}
