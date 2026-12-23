// What this computer has, in plain words. Nothing here is guessed: what could not be read is said.
import type { Hardware, ModelFit } from '../types';
import { tx } from '../i18n';

const gib = (bytes: number) => Math.round(bytes / 1024 ** 3);
export const sizeText = (bytes: number) => {
  const gb = bytes >= 1e9;
  return `${(bytes / (gb ? 1e9 : 1e6)).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: gb ? 1 : 0 })} ${gb ? tx('Go', 'GB') : tx('Mo', 'MB')}`;
};

export function hardwareText(hw: Hardware, freeBytes: number): string {
  const ram = gib(hw.ramTotal);
  const parts = [
    hw.gpu.kind === 'dedicated' && tx(`${gib(hw.gpu.vram)} Go de mémoire graphique`, `${gib(hw.gpu.vram)} GB of graphics memory`),
    hw.gpu.kind === 'unified' ? tx(`${ram} Go de mémoire partagée`, `${ram} GB of shared memory`) : tx(`${ram} Go de RAM`, `${ram} GB of RAM`),
    tx(`${Math.round(freeBytes / 1e9)} Go libres`, `${Math.round(freeBytes / 1e9)} GB free`),
  ].filter(Boolean);
  return tx(`Votre ordinateur : ${parts.join(', ')}.`, `Your computer: ${parts.join(', ')}.`);
}

/** What limits the proposals, when something does. */
export function hardwareNote(hw: Hardware): string {
  if (hw.gpu.kind === 'unknown')
    return tx(
      'La mémoire de la carte graphique n’a pas pu être lue de façon fiable : les propositions sont prudentes, comme sans carte.',
      'The memory of the graphics card could not be read reliably: the suggestions are careful, as without a card.'
    );
  if (hw.gpu.kind === 'none')
    return tx(
      'Pas de carte graphique dédiée : les modèles tournent sur le processeur, plus lentement.',
      'No dedicated graphics card: models run on the processor, more slowly.'
    );
  if (hw.gpu.kind === 'unified')
    return tx(
      'La mémoire est partagée entre le système et le modèle : une marge est gardée.',
      'Memory is shared between the system and the model: a margin is kept.'
    );
  return '';
}

export function speedText(fit?: ModelFit | null): string {
  if (!fit?.speed) return '';
  const word = { fast: tx('rapide', 'fast'), ok: tx('correcte', 'fair'), slow: tx('lente', 'slow') }[fit.speed];
  return tx(`vitesse estimée : ${word}`, `estimated speed: ${word}`);
}

export const TOO_BIG = () =>
  tx(
    'Ce modèle dépasse la mémoire de votre ordinateur, il sera très lent ou ne démarrera pas.',
    'This model is larger than the memory of your computer: it will be very slow or will not start.'
  );
export const PARTIAL = () =>
  tx(
    'Une partie tournera dans la mémoire ordinaire, hors de la carte graphique : réponses plus lentes.',
    'Part of it will run in the ordinary memory, outside the graphics card: slower answers.'
  );
