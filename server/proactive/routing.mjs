// Which model does a run use, is it there, and is there money for it?
// The choice follows the user's rule and is written down with its reason.
import { LocalDB } from '../db.mjs';
import { ENGINE_PROVIDER_ID } from '../engine/engine.mjs';
import { parseModelId } from '../ai/router.mjs';
import { tr } from '../i18n.mjs';
import { money } from '../ai/money.mjs';
import { spentInStudies } from '../agents/tracking.mjs';
import { isLocalModel } from './agent.mjs';
import { assertModelAllowed, isLocalOnly, proactivity } from './policy.mjs';

const CHECK_TTL_MS = 30_000;
const DOWN_MS = 2 * 60_000;
/** Cost assumed for a first online run, when nothing is known about it. */
const DEFAULT_ESTIMATE_USD = 0.02;

export class ModelRouter {
  /** @param {{db:object, context:import('./context.mjs').ContextBuilder, fetchImpl?:typeof fetch}} deps */
  constructor({ db, context, fetchImpl = fetch, agentOf = () => null }) {
    Object.assign(this, { store: db, sql: db.db, context, fetch: fetchImpl, agentOf });
    this.checks = new Map(); // provider id -> { at, ok, why }
    this.reserved = new Map(); // run id -> USD
  }

  config() {
    return proactivity(this.store).routing;
  }

  // --- Is it there? ---

  /**
   * @returns {Promise<{why:string, recent?:boolean}|null>} why the model cannot be used now.
   *   `recent`: it failed a moment ago and may work again. Reason enough to prefer another model,
   *   not to give up when there is none.
   */
  async problem(fullId) {
    const no = (why) => ({ why });
    if (!fullId) return no(tr('aucun modèle choisi', 'no model chosen'));
    const { providerId, modelId } = parseModelId(fullId);
    if (providerId === ENGINE_PROVIDER_ID) return null;
    const provider = this.store.listProviders().find((x) => x.id === providerId);
    if (!provider) return no(tr(`fournisseur inconnu : ${providerId}`, `unknown provider: ${providerId}`));
    if (!provider.enabled) return no(tr(`${provider.name} est désactivé`, `${provider.name} is turned off`));
    const local = isLocalModel(this.store, fullId);
    try {
      assertModelAllowed(this.store, provider, modelId, local);
    } catch (err) {
      return no(err.message);
    }
    // A locked key is not a failure: the run itself waits for the user to unlock OpenLab.
    if (!local && !provider.key_locked && !provider.api_key) return no(tr(`clé manquante pour ${provider.name}`, `key missing for ${provider.name}`));
    const known = this.checks.get(providerId);
    const age = known ? Date.now() - known.at : Infinity;
    if (known && !known.ok && age < DOWN_MS) return { why: known.why, recent: true };
    if (!local || (known?.ok && age < CHECK_TTL_MS)) return null;
    const base = provider.base_url.replace(/\/$/, '');
    const ok = await this.fetch(provider.type === 'ollama' ? `${base}/api/version` : `${base}/models`, {
      headers: provider.api_key ? { Authorization: `Bearer ${provider.api_key}` } : {},
      signal: AbortSignal.timeout(2500),
    }).then(
      (r) => r.status < 500,
      () => false
    );
    const why = ok ? '' : tr(`${provider.name} ne répond pas`, `${provider.name} does not answer`);
    this.checks.set(providerId, { at: Date.now(), ok, why });
    return ok ? null : { why, recent: true };
  }

  /** A run failed because of its provider: the next ones know it for a while. */
  markDown(fullId, why) {
    this.checks.set(parseModelId(fullId).providerId, { at: Date.now(), ok: false, why });
  }

  /** Providers known to be failing, for the health view. */
  down() {
    return [...this.checks].filter(([, c]) => !c.ok && Date.now() - c.at < DOWN_MS).map(([provider, c]) => ({ provider, why: c.why }));
  }

  // --- Which one? ---

  /**
   * @returns {Promise<{model:string, reason:string}>}
   * @throws when no model can be used: wrong settings, not a passing failure
   */
  async choose(run) {
    // Half of an answer is already there: the same model finishes it.
    if (run.resumable && run.model && !(await this.problem(run.model))) return { model: run.model, reason: run.route_reason };
    const cfg = this.config();
    const byDefault = this.context.modelFor({ projectId: run.project_id });
    const local = cfg.localModel || (isLocalModel(this.store, byDefault) ? byDefault : '');
    const cloud = cfg.cloudModel || (isLocalModel(this.store, byDefault) ? '' : byDefault);
    const agent = this.agentOf(run.agent_id);
    // An agent that stays on the computer never uses an online model, whoever asks.
    const fits = (m) => !agent || agent.locality === 'any' || isLocalModel(this.store, m) === (agent.locality === 'local');
    let list = [];
    const add = (model, reason) => model && !list.some((x) => x.model === model) && list.push({ model, reason });

    if (run.input.model) add(run.input.model, tr('choisi pour cette tâche', 'chosen for this task'));
    else if (!agent?.model && agent?.options?.auto && this.auto) {
      await this.auto.refresh();
      const { model, reason } = this.auto.pick(agent);
      add(model, reason);
    } else if (agent?.model) add(agent.model, tr(`choisi pour « ${agent.name} »`, `chosen for “${agent.name}”`));
    else if (cfg.mode === 'local') add(local, tr('toujours local', 'always local'));
    else if (cfg.mode === 'cloud') add(cloud, tr('toujours en ligne', 'always online'));
    else if (cfg.mode === 'hybrid') {
      if (run.kind === 'heartbeat') add(local, tr('tri : modèle local', 'sorting: local model'));
      else if (run.project_id || agent?.project_ids.length) add(local, tr('données d’un projet : modèle local', 'project data: local model'));
      else if (cloud && this.overBudget(this.estimate(run, cloud))) add(local, tr('budget atteint : modèle local', 'budget reached: local model'));
      add(cloud, tr('travail complet : modèle en ligne', 'full work: online model'));
    }
    if (!list.length) add(byDefault, tr('modèle par défaut', 'default model'));
    if (agent && agent.locality !== 'any') {
      list = list.filter((x) => fits(x.model));
      const why = agent.locality === 'local' ? tr('cet agent reste sur l’ordinateur', 'this agent stays on the computer') : tr('cet agent travaille en ligne', 'this agent works online');
      for (const m of [agent.fallback_model, byDefault, local, cloud]) if (!list.length && m && fits(m)) add(m, why);
      if (!list.length)
        throw Object.assign(new Error(agent.locality === 'local' ? tr(`Aucun modèle local pour « ${agent.name} ». Choisissez-en un dans sa fiche.`, `No local model for “${agent.name}”. Choose one in its page.`) : tr(`Aucun modèle en ligne pour « ${agent.name} ». Choisissez-en un dans sa fiche.`, `No online model for “${agent.name}”. Choose one in its page.`)), { status: 400 });
    }

    const first = list[0];
    const problem = await this.problem(first?.model);
    if (!problem) return first;
    const { why, recent } = problem;
    // The second choice of this agent, set by the user.
    if (agent?.fallback_model && agent.fallback_model !== first.model && fits(agent.fallback_model) && !(await this.problem(agent.fallback_model))) return { model: agent.fallback_model, reason: tr(`secours : ${why}`, `fallback: ${why}`) };
    if (cfg.fallback) {
      // What was meant to stay on the computer never moves online by itself.
      const keepLocal = isLocalOnly(this.store) || (isLocalModel(this.store, first.model) && (cfg.mode === 'local' || agent?.model === first.model || Boolean(run.project_id || agent?.project_ids.length)));
      for (const model of [local, cloud, byDefault]) {
        if (!model || model === first.model || !fits(model) || (keepLocal && !isLocalModel(this.store, model))) continue;
        if (!(await this.problem(model))) return { model, reason: tr(`secours : ${why}`, `fallback: ${why}`) };
      }
    }
    if (recent) return first; // nothing better: the run tries, and comes back later if it fails
    throw Object.assign(new Error(tr(`Modèle indisponible : ${why}.`, `Model unavailable: ${why}.`)), { status: 400 });
  }

  // --- Is there money? ---

  estimate(run, model) {
    if (isLocalModel(this.store, model)) return 0;
    if (run.input.maxCostUsd > 0) return run.input.maxCostUsd;
    const avg = (where, ...args) => this.sql.prepare(`SELECT AVG(cost_usd) AS c FROM (SELECT cost_usd FROM agent_runs WHERE cost_usd > 0 AND ${where} ORDER BY created_at DESC LIMIT 10)`).get(...args).c;
    return (run.source_id && avg('source_id = ? AND model = ?', run.source_id, model)) || avg('model = ?', model) || DEFAULT_ESTIMATE_USD;
  }

  spentToday(agentId = '') {
    // What an agent spent in the studies counts for it too.
    const studies = agentId ? spentInStudies(this.sql, agentId, LocalDB.periodStart('day')) : 0;
    return studies + this.sql.prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS c FROM agent_runs WHERE started_at >= ?${agentId ? ' AND agent_id = ?' : ''}`).get(LocalDB.periodStart('day'), ...(agentId ? [agentId] : [])).c;
  }

  reservedUsd() {
    return [...this.reserved.values()].reduce((a, b) => a + b, 0);
  }

  /**
   * What an agent without a model of its own answers with: the default model, or the one that fits where
   * it works. '' when there is none: it has to be chosen, never replaced in silence.
   */
  defaultFor({ locality = 'any', project_ids = [], ...more } = {}) {
    const cfg = this.config();
    const byDefault = this.context.modelFor({ projectId: project_ids.length === 1 ? project_ids[0] : null });
    const auto = this.auto?.pick({ locality, project_ids, ...more, options: more.options || {} }).model;
    if (auto) return auto;
    if (locality === 'any') return byDefault;
    const own = locality === 'local' ? cfg.localModel : cfg.cloudModel;
    return [byDefault, own].find((m) => m && isLocalModel(this.store, m) === (locality === 'local')) || '';
  }

  /** Why this much more would be over the limit of the month, or ''. */
  overMonth(amount) {
    const b = this.store.getSetting('budget', {}) || {};
    const month = Number(b.monthlyCapUsd);
    if (b.blockPaidOverCap && month > 0 && this.store.getMonthCostUsd() + amount > month) return tr(`budget mensuel atteint (${money(this.store, month)})`, `monthly budget reached (${money(this.store, month)})`);
    return '';
  }

  /** Why this much more would be too much, or ''. Counts what the other runs have put aside. */
  overBudget(amount, agent = null) {
    if (!(amount > 0)) return '';
    const aside = this.reservedUsd();
    const usd = (n) => money(this.store, n);
    if (agent?.daily_cap_usd > 0 && this.spentToday(agent.id) + aside + amount > agent.daily_cap_usd) return tr(`budget du jour de « ${agent.name} » atteint (${usd(agent.daily_cap_usd)})`, `daily budget of “${agent.name}” reached (${usd(agent.daily_cap_usd)})`);
    const month = agent && this.tracking?.overMonth(agent, aside + amount);
    if (month) return month;
    const day = Number(proactivity(this.store).dailyCapUsd);
    if (day > 0 && this.spentToday() + aside + amount > day) return tr(`budget du jour de l’agent atteint (${usd(day)})`, `daily budget of the agent reached (${usd(day)})`);
    return this.overMonth(aside + amount);
  }

  /**
   * Puts the cost of a run aside before it starts, so that several runs cannot spend the same money.
   * @returns {{estimate:number, maxCostUsd:number, release:() => void}}
   */
  reserve(run, model) {
    const estimate = this.estimate(run, model);
    const agent = this.agentOf(run.agent_id);
    const why = this.overBudget(estimate, agent);
    if (why) throw Object.assign(new Error(tr(`Exécution non lancée : ${why}.`, `Run not started: ${why}.`)), { code: 'budget', status: 402 });
    this.reserved.set(run.id, estimate);
    // Without a limit of its own, a run may cost a few times what it usually does, not everything.
    const capped = estimate > 0 && (Number(proactivity(this.store).dailyCapUsd) > 0 || agent?.daily_cap_usd > 0 || agent?.options.month_cap_usd > 0);
    return { estimate, maxCostUsd: run.input.maxCostUsd || (capped ? Math.max(estimate * 5, DEFAULT_ESTIMATE_USD) : 0), release: () => this.reserved.delete(run.id) };
  }
}
