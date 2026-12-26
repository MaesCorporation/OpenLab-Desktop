// How much a member is given: from what is known of its model, then from what was seen of it during the study. Never from
// where the model runs, nor from its name. What does not change with it: the sources, the checks, the rights, the budget.
import { tr } from '../i18n.mjs';
import { LEVELS } from './common.mjs';

/** A model nobody can describe: little to read, and few tries with a tool. */
const CAREFUL = { context: 8192, tries: 2 };
/** Tokens to keep for each search it makes: what it finds, what it reads of it, and the file it already has. */
const FOR_ONE = 5000;
const MOST = 10;

/**
 * @param {{context:number|null, supportsTools:boolean|null} | null} info
 * @param {{level?:string, strain?:number}} [o]  strain: how many times it failed during this study
 * @returns {{searches:number, size:number, tools:boolean|null}} size: characters of one extract given to it
 */
export function measureOf(info, { level = 'balanced', strain = 0 } = {}) {
  const context = info?.context > 0 ? info.context : CAREFUL.context;
  const tools = info?.supportsTools ?? null;
  const most = Math.min(MOST, LEVELS[level].seeks, Math.floor(context / FOR_ONE), tools === null ? CAREFUL.tries : MOST);
  const less = 2 ** Math.min(strain, 4);
  return {
    searches: tools === false ? 0 : Math.max(0, Math.floor(most / less)),
    size: Math.max(600, Math.round(Math.min(6000, context / 4) / less)),
    tools,
  };
}

/** Methods of Research (research.mjs). */
export const able = {
  async _able(id, member) {
    const s = this._row(id);
    const model = this._model(s, member);
    // What was seen in its trials counts more than what its server announces.
    const probe = await Promise.resolve(this.probe?.of(model)).catch(() => null);
    const said = await Promise.resolve(this.modelInfo?.(model)).catch(() => null);
    const info = probe ? { ...said, supportsTools: probe.tools } : said;
    const seen = (s.report.strained || []).filter((x) => x.model === model).length;
    // Stuck or cut off before, or on a computer it fills: see _do and tightOf.
    const tight = Math.max(member.step?.tight || 0, s.report.tight || 0, this.isLocal(model) ? this.tightOf(model) : 0);
    return measureOf(info, { level: s.level, strain: seen + tight });
  },

  /** Seen during the study: `cut`, `empty`, `call` (a tool badly called) or `repeat`. It has less from then on. */
  _strained(id, member, why) {
    const s = this._row(id);
    const list = s.report.strained || [];
    if (list.length < 20)
      this._set(id, { report_json: JSON.stringify({ ...s.report, strained: [...list, { model: this._model(s, member), by: member.name, why }] }) });
  },

  /** For the limits of the report. '' when nothing was seen. */
  _strainText(s) {
    const list = s.report.strained || [];
    if (!list.length) return '';
    const what = {
      cut: tr('réponse coupée', 'answer cut'),
      empty: tr('réponse vide', 'empty answer'),
      call: tr('recherche mal demandée', 'search badly asked'),
      repeat: tr('recherche répétée', 'repeated search'),
    };
    const by = [...new Set(list.map((x) => x.by))].map((n) => `${n} (${[...new Set(list.filter((x) => x.by === n).map((x) => what[x.why]))].join(', ')})`);
    return tr(
      `Difficultés du modèle pendant l’étude : ${by.join(' ; ')}. Il a eu ensuite moins de recherches et des extraits plus courts.`,
      `Difficulties of the model during the study: ${by.join('; ')}. It then had fewer searches and shorter extracts.`
    );
  },
};
