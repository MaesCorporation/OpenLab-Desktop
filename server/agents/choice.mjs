// An agent whose user said "the cheapest", "the fastest" or "the best" instead of naming a model. The choice is worked
// out from what is known for sure: prices, speeds measured on this computer, marks of its own frozen questions.
// Its reason is always given, and an online model is never chosen unless the user set a budget or asked for online only.
import { tr } from '../i18n.mjs';

const TTL_MS = 5 * 60_000;
const NOT_FOR_TALK = /embed|rerank|whisper|tts|dall-?e|moderation|image|transcri/i;

export class AutoChoice {
  /**
   * @param {{db:object, listModels:() => Promise<object[]>, byDefault:() => string}} deps
   */
  constructor({ db, listModels, byDefault = () => '' }) {
    Object.assign(this, { sql: db.db, listModels, byDefault });
    this.models = [];
    this.at = 0;
    this.loading = null;
  }

  /** The list of the models, read again when it is old. A server that does not answer keeps the last one. */
  async refresh({ force = false } = {}) {
    if (!force && this.models.length && Date.now() - this.at < TTL_MS) return this.models;
    this.loading ??= Promise.resolve(this.listModels())
      .then((list) => {
        if (list?.length) this.models = list;
        this.at = Date.now();
      })
      .catch(() => {})
      .finally(() => (this.loading = null));
    await this.loading;
    return this.models;
  }

  /** Words a second, measured on the answers of the last month. Three at least: one alone says little. */
  speeds() {
    return new Map(
      this.sql
        .prepare(
          `SELECT provider || ':' || model AS id, SUM(tokens_out) * 1000.0 / SUM(latency_ms) AS speed, COUNT(*) AS n FROM usage_logs
           WHERE tokens_out >= 20 AND latency_ms > 0 AND created_at >= ? GROUP BY provider, model HAVING n >= 3`
        )
        .all(new Date(Date.now() - 30 * 86_400_000).toISOString())
        .map((r) => [r.id, r.speed])
    );
  }

  /** The best mark each model had on the frozen questions of this agent. */
  marks(agentId) {
    const row = agentId && this.sql.prepare('SELECT results_json FROM agent_evals WHERE agent_id = ?').get(agentId);
    const out = new Map();
    for (const r of row ? JSON.parse(row.results_json) : []) if (r.model && r.total) out.set(r.model, Math.max(out.get(r.model) ?? 0, r.ok / r.total));
    return out;
  }

  /** @returns {{model:string, reason:string}} model '' when nothing fits */
  pick(agent) {
    const { auto } = agent.options || {};
    if (!auto || !this.models.length) return { model: '', reason: '' };
    const paid = agent.locality === 'cloud' || agent.daily_cap_usd > 0 || agent.options.month_cap_usd > 0;
    const fits = (m) =>
      !NOT_FOR_TALK.test(m.id || m.fullId) &&
      (agent.locality === 'local' ? m.isLocal : agent.locality === 'cloud' ? !m.isLocal : m.isLocal || paid) &&
      (m.isLocal ? m.fit?.verdict !== 'too-big' : m.hasKey !== false);
    // One that takes tools when there is one: without them an agent can only talk.
    const all = this.models.filter(fits);
    const list = all.some((m) => m.supportsTools) ? all.filter((m) => m.supportsTools) : all;
    if (!list.length) return { model: '', reason: tr('aucun modèle ne convient', 'no model fits') };
    const usual = this.byDefault();
    const size = (m) => m.sizeBytes || 0;
    const biggest = (l) => l.toSorted((a, b) => size(b) - size(a) || a.fullId.localeCompare(b.fullId))[0];
    const local = list.filter((m) => m.isLocal);
    const price = (m) => (m.isLocal ? 0 : m.priceIn === null || m.priceIn === undefined ? Infinity : m.priceIn * 3 + (m.priceOut || 0));

    if (auto === 'cost') {
      if (local.length) {
        const own = local.find((m) => m.fullId === usual) || biggest(local);
        return { model: own.fullId, reason: tr('le moins cher : il tourne sur cet ordinateur, gratuitement', 'the cheapest: it runs on this computer, free') };
      }
      const known = list.filter((m) => Number.isFinite(price(m))).toSorted((a, b) => price(a) - price(b))[0];
      return known
        ? { model: known.fullId, reason: tr('le moins cher des modèles en ligne au prix connu', 'the cheapest online model with a known price') }
        : { model: '', reason: tr('aucun prix connu', 'no known price') };
    }
    if (auto === 'speed') {
      const speeds = this.speeds();
      const measured = list.filter((m) => speeds.has(m.fullId)).toSorted((a, b) => speeds.get(b.fullId) - speeds.get(a.fullId))[0];
      if (measured) {
        const s = Math.round(speeds.get(measured.fullId));
        return { model: measured.fullId, reason: tr(`le plus rapide mesuré ici : ${s} tokens par seconde`, `the fastest measured here: ${s} tokens a second`) };
      }
      const small = local.filter((m) => size(m)).toSorted((a, b) => size(a) - size(b))[0] || list[0];
      return { model: small.fullId, reason: tr('aucune vitesse mesurée ici : le plus petit modèle', 'no speed measured here: the smallest model') };
    }
    const marks = this.marks(agent.id);
    const best = list.filter((m) => marks.has(m.fullId)).toSorted((a, b) => marks.get(b.fullId) - marks.get(a.fullId) || size(b) - size(a))[0];
    if (best)
      return {
        model: best.fullId,
        reason: tr(
          `la meilleure note à son étude gelée : ${Math.round(marks.get(best.fullId) * 100)} %`,
          `the best mark on its frozen set: ${Math.round(marks.get(best.fullId) * 100)}%`
        ),
      };
    const own = local.length
      ? biggest(local)
      : list.find((m) => m.fullId === usual) ||
        list.toSorted((a, b) => (Number.isFinite(price(b)) ? price(b) : 0) - (Number.isFinite(price(a)) ? price(a) : 0))[0];
    return {
      model: own.fullId,
      reason: local.length
        ? tr('pas encore de note : le plus grand modèle qui tient sur cet ordinateur', 'no mark yet: the largest model that fits this computer')
        : tr('pas encore de note : votre modèle en ligne', 'no mark yet: your online model'),
    };
  }
}
