// Two ways to work, chosen by what the model is, never by a test it would have to pass:
//   strict  a small model (12B active parameters or fewer), or one nobody knows: one command at a time
//   libre   a large model: several tools, in the order it wants
// The user can choose the other one for a conversation. In doubt, strict: a large model does well there too.
import fs from 'node:fs';
import { tr } from '../i18n.mjs';

const LARGE = JSON.parse(fs.readFileSync(new URL('./known-large.json', import.meta.url), 'utf-8'));
/** Measured to behave unlike their size (What Compact MoE Models Reveal About Coding Harnesses, arXiv 2611.38385). */
const PROFILES = [
  { name: 'gpt-oss-20b', regime: 'libre', reason: 'mesuré à l’aise avec plusieurs outils' },
  { name: 'gemma-4-26b', regime: 'strict', reason: 'mesuré plus fiable avec une seule action' },
  { name: 'gemma4-26b', regime: 'strict', reason: 'mesuré plus fiable avec une seule action' },
  { name: 'qwen3-coder-30b', regime: 'libre', reason: 'mesuré à l’aise avec plusieurs outils' },
];
export const REGIME_CONFIG = { regimeProfiles: PROFILES, knownLargeModels: LARGE.models };

/** The reasons are shown to the user. */
const EN = {
  'mesuré à l’aise avec plusieurs outils': 'measured at ease with several tools',
  'mesuré plus fiable avec une seule action': 'measured more reliable with one action at a time',
  'choisi par vous': 'chosen by you',
  'marqué petit modèle': 'marked as a small model',
  'contexte trop petit': 'context too small',
  '12B actifs ou moins': '12B active or fewer',
  'plus de 12B actifs': 'more than 12B active',
  '12B ou moins': '12B or fewer',
  'plus de 12B': 'more than 12B',
  'grand modèle connu': 'known large model',
  'paramètres actifs inconnus': 'active parameters unknown',
  'taille inconnue': 'size unknown',
};

const normalizeId = (id) =>
  String(id || '')
    .toLowerCase()
    .split('/')
    .pop()
    .replace(/[:_.\s]+/g, '-');

/** The size written in the name: "qwen3:8b", "qwen3-30b-a3b", "qwen2.5-coder:1.5b", "mixtral-8x7b". */
function sizesFromName(rawId) {
  const s = String(rawId || '').toLowerCase().split('/').pop();
  const [sep, end] = ['(?:^|[-_:.])', '(?=$|[-_:.])'];
  const moeX = s.match(new RegExp(`${sep}(\\d+)x(\\d+(?:\\.\\d+)?)b${end}`));
  if (moeX) return { totalB: Number(moeX[1]) * Number(moeX[2]), activeB: undefined, isMoE: true };
  const active = s.match(new RegExp(`${sep}a(\\d+(?:\\.\\d+)?)b${end}`));
  const total = s.match(new RegExp(`${sep}(\\d+(?:\\.\\d+)?)b${end}`));
  return { totalB: total ? Number(total[1]) : undefined, activeB: active ? Number(active[1]) : undefined, isMoE: active ? true : undefined };
}

/** A date or a way of serving it: still the same model. */
const SUFFIX_OK = /^(?:(?:latest|\d{8}|\d{4}-\d{2}-\d{2}|\d{4}|preview|beta|free|fast|ultrafast|highspeed|batch|tee|thinking|uncensored|unrestricted|abliterated|p)(?:-|$))+$/;
const matchesLarge = (id, n) => id === n || (id.startsWith(`${n}-`) && SUFFIX_OK.test(id.slice(n.length + 1)));

/**
 * "kimi-pro-latest", "claude-opus-latest": a provider's name for the newest of a family, large if it knows a large one.
 * Not ":latest", which on a local server is only a tag, often of a small one.
 */
function newestOfLarge(rawId, known) {
  const name = /([^/:]+)-latest(?::[a-z]+)?$/i.exec(String(rawId || ''))?.[1];
  if (!name) return false;
  const words = normalizeId(name).split('-');
  return known.some((n) => n.split('-')[0] === words[0] && words.every((w) => n.split('-').includes(w)));
}

/**
 * @param {{id:string, activeParamsB?:number, totalParamsB?:number, isMoE?:boolean, effectiveContext?:number, smallFlag?:boolean}} model
 * @param {'strict'|'libre'|''} [userChoice] for this conversation
 * @returns {{regime:'strict'|'libre', reason:string, askUser?:boolean}} `askUser`: nobody knows it, worth one question
 */
export function chooseRegime(model, userChoice = '', config = REGIME_CONFIG) {
  const r = (regime, reason, extra = {}) => ({ regime, reason: tr(reason, EN[reason] || reason), ...extra });
  if (userChoice === 'strict' || userChoice === 'libre') return r(userChoice, 'choisi par vous');
  if (model.smallFlag) return r('strict', 'marqué petit modèle');
  if (model.effectiveContext > 0 && model.effectiveContext < 16000) return r('strict', 'contexte trop petit');
  const id = normalizeId(model.id).replace(/^e2ee-/, '');
  const prof = (config.regimeProfiles || []).filter((p) => id === p.name || id.startsWith(`${p.name}-`)).sort((a, b) => b.name.length - a.name.length)[0];
  if (prof) return r(prof.regime, prof.reason);
  const fromName = sizesFromName(model.id);
  const active = model.activeParamsB ?? fromName.activeB;
  const total = model.totalParamsB ?? fromName.totalB;
  const isMoE = model.isMoE ?? fromName.isMoE;
  if (active > 0) return active <= 12 ? r('strict', '12B actifs ou moins') : r('libre', 'plus de 12B actifs');
  if (total > 0 && total <= 12) return r('strict', '12B ou moins');
  if (total > 12 && isMoE === false) return r('libre', 'plus de 12B');
  const known = config.knownLargeModels || [];
  if (known.some((n) => matchesLarge(id, n)) || newestOfLarge(model.id, known)) return r('libre', 'grand modèle connu');
  if (total > 12) return r('strict', 'paramètres actifs inconnus', { askUser: true });
  return r('strict', 'taille inconnue', { askUser: true });
}
