// The words for how much a model thinks. The levels themselves come from the model (server/ai/reasoning.mjs).
import type { AIModel } from '../types';
import { tx } from '../i18n';

/** Older conversations kept three French words. The middle one was the default nobody chose. */
export const levelOf = (v?: string | null) => ({ Faible: 'low', Moyen: '', Élevé: 'high' })[v || ''] ?? (v || '');

const isBudget = (l: string) => /^\d+$/.test(l);

export function levelLabel(level: string): string {
  if (isBudget(level)) return tx(`${Number(level).toLocaleString('fr-FR')} tokens`, `${Number(level).toLocaleString('en-US')} tokens`);
  const names: Record<string, string> = {
    '': tx('Automatique', 'Automatic'),
    none: tx('Aucun', 'None'),
    minimal: tx('Minimal', 'Minimal'),
    low: tx('Faible', 'Low'),
    medium: tx('Moyen', 'Medium'),
    high: tx('Élevé', 'High'),
    xhigh: tx('Très élevé', 'Very high'),
    max: tx('Maximum', 'Maximum'),
    on: tx('Activé', 'On'),
  };
  return names[level] ?? level;
}

/** The same in three words, for the menu of the composer. */
export function levelHint(level: string, model: AIModel): string {
  if (!level) {
    const def = model.reasoning?.default;
    return def ? tx(`le modèle décide (${levelLabel(def).toLowerCase()})`, `the model decides (${levelLabel(def).toLowerCase()})`) : tx('le modèle décide', 'the model decides');
  }
  if (isBudget(level)) return tx('réflexion limitée', 'limited thinking');
  if (level === model.reasoning!.levels.at(-1) && !['on', 'low'].includes(level)) return tx('le plus lent, le plus fort', 'the slowest, the strongest');
  const hints: Record<string, string> = {
    none: tx('répond sans réfléchir', 'answers without thinking'),
    minimal: tx('le plus rapide', 'the fastest'),
    low: tx('plus rapide', 'faster'),
    medium: tx('équilibré', 'balanced'),
    high: tx('plus approfondi', 'deeper'),
    xhigh: tx('très approfondi', 'much deeper'),
    on: tx('réfléchit avant de répondre', 'thinks before it answers'),
  };
  return hints[level] || '';
}

/** What the level really changes, said without promise. A local model costs nothing more. */
export function levelEffect(level: string, model?: AIModel): string {
  const local = model?.isLocal;
  if (!level) {
    const def = model?.reasoning?.default;
    return def
      ? tx(`Réglage d’origine du modèle : ${levelLabel(def).toLowerCase()}.`, `The model’s own setting: ${levelLabel(def).toLowerCase()}.`)
      : tx('Le modèle décide lui-même.', 'The model decides by itself.');
  }
  if (level === 'none') return tx('Répond directement, sans réfléchir d’abord : le plus rapide.', 'Answers directly, without thinking first: the fastest.');
  if (level === 'minimal' || level === 'low') return local ? tx('Plus rapide.', 'Faster.') : tx('Plus rapide et moins cher.', 'Faster and cheaper.');
  if (level === 'medium') return tx('Équilibre entre vitesse et réflexion.', 'A balance between speed and thinking.');
  if (isBudget(level))
    return tx(`Réfléchit au plus ${levelLabel(level)}, comptés dans le prix.`, `Thinks for ${levelLabel(level)} at most, counted in the price.`);
  return local
    ? tx('Plus lent, souvent meilleur sur les tâches difficiles.', 'Slower, often better on hard tasks.')
    : tx('Plus lent, plus coûteux, souvent meilleur sur les tâches difficiles.', 'Slower, costlier, often better on hard tasks.');
}

/** Can the user set it for this model? */
export const adjustable = (m?: AIModel) => Boolean(m?.reasoning?.levels.length);

/** Why there is nothing to set. */
export function whyNot(m?: AIModel): string {
  if (!m) return '';
  if (m.supportsReasoning === false)
    return tx('Ce modèle répond directement, sans étape de réflexion.', 'This model answers directly, without a thinking step.');
  if (m.supportsReasoning) return tx('Ce modèle réfléchit, mais son niveau de réflexion ne se règle pas.', 'This model thinks, but how much cannot be set.');
  return tx(
    'Ce modèle ne dit pas s’il a un niveau de réflexion : OpenLab n’envoie rien.',
    'This model does not say whether it has thinking levels: OpenLab sends nothing.'
  );
}
