// How much a model may think before it answers. The levels come from the model itself or its provider, never from
// a list written here: a level the model does not know is not offered, and is not sent.
//
//   levels   'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'on' | a number of tokens ('4096')
//   default  what happens when nothing is chosen, null when the provider does not say
//
// Checked in December 2026: OpenRouter GET /models (`reasoning.supported_efforts`), Anthropic GET /v1/models
// (`capabilities.effort`, `capabilities.thinking.types`), Ollama POST /api/show (`thinking.values`), Gemini
// `thinkingConfig`, OpenAI Chat Completions `reasoning_effort` (which refuses `max`), llama.cpp `chat_template_kwargs`.

const ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'on'];
const isBudget = (l) => /^\d+$/.test(l);
const sorted = (levels) =>
  [...new Set(levels)].sort((a, b) => (isBudget(a) && isBudget(b) ? a - b : ORDER.indexOf(isBudget(a) ? 'low' : a) - ORDER.indexOf(isBudget(b) ? 'low' : b)));
const info = (levels, def = null, extra = {}) => ({ levels: sorted(levels), default: def, ...extra });

/** Values of OpenLab before the real levels, still in older conversations. 'Moyen' was the one nobody chose. */
const LEGACY = { Faible: 'low', Moyen: '', Élevé: 'high' };
/** A level as it is stored: '' is the model's own default. */
export const levelOf = (v) => {
  const l = LEGACY[v] ?? String(v ?? '');
  return ORDER.includes(l) || isBudget(l) ? l : '';
};

/** The same, for one conversation: 'auto' was chosen there, '' says that nothing was. */
export const chosenLevel = (v) => levelOf(v) || 'auto';

export function fromOpenRouter(r) {
  if (!r || typeof r !== 'object') return null;
  const efforts = (r.supported_efforts || []).filter((e) => ORDER.includes(e));
  if (efforts.length) return info(efforts, r.default_effort || null);
  return r.mandatory === false ? info(['none', 'on'], r.default_enabled ? 'on' : null) : info([]);
}

export function fromOllama(show) {
  const values = show?.thinking?.values;
  const name = (v) => (v === true ? 'on' : v === false ? 'none' : String(v));
  if (Array.isArray(values)) {
    const levels = values.map(name).filter((l) => ORDER.includes(l));
    return levels.length === 1 && levels[0] === 'none' ? null : info(levels, show.thinking.default === undefined ? null : name(show.thinking.default));
  }
  if (!(show?.capabilities || []).includes('thinking')) return null;
  // Older Ollama: gpt-oss takes three words, every other model that thinks takes yes or no.
  return /gpt-?oss/i.test(show?.details?.family || '') ? info(['low', 'medium', 'high'], 'medium') : info(['none', 'on'], 'on');
}

export function fromAnthropic(m) {
  const c = m?.capabilities;
  if (!c?.thinking?.supported && !c?.effort?.supported) return null;
  const types = c.thinking?.types || {};
  const levels = ['low', 'medium', 'high', 'xhigh', 'max'].filter((l) => c.effort?.[l]?.supported);
  if (types.disabled?.supported) levels.push('none');
  if (!levels.some((l) => l !== 'none') && types.enabled?.supported) levels.push('2048', '8192', '24000');
  return info(levels, null, { adaptive: Boolean(types.adaptive?.supported), always: types.disabled ? !types.disabled.supported : false });
}

/** Gemini tells whether a model thinks, not how: its levels are those of the same model at OpenRouter. */
export function fromGemini(id, thinks, reference) {
  if (/gemini-2\.5/.test(id) && thinks) return info([...(/pro/.test(id) ? [] : ['none']), '1024', '8192', '24576'], null, { budget: true });
  if (thinks === false) return null;
  const levels = (reference?.levels || []).filter((l) => ['minimal', 'low', 'medium', 'high', 'xhigh'].includes(l));
  return levels.length || thinks ? info(levels, reference?.default || null) : null;
}

/** Venice names its levels in its catalogue; a model that thinks without naming any cannot be set. */
export function fromVenice(can) {
  const levels = (can?.reasoningEffortOptions || []).filter((l) => ORDER.includes(l));
  if (levels.length) return info(levels, can.defaultReasoningEffort || null);
  return can?.supportsReasoning ? info([]) : null;
}

/** Chat Completions refuses `max`. */
export const fromOpenAI = (reference) =>
  reference
    ? info(
        reference.levels.filter((l) => l !== 'max' && l !== 'on'),
        reference.default
      )
    : null;

/** A model file run by OpenLab: its conversation template says what it understands. */
export function fromTemplate(template) {
  if (!template) return null;
  if (/reasoning_effort/.test(template)) return info(['low', 'medium', 'high'], 'medium', { template: 'effort' });
  // Small local models can think until they run out of room: off until it is asked.
  if (/enable_thinking/.test(template)) return info(['none', 'on'], 'none', { template: 'switch' });
  return null;
}

/** The level that will be sent: the one asked when the model knows it, else '' (nothing is sent). */
export function fitLevel(asked, r) {
  // What OpenLab asks for itself, for a few lines to fill in: the smallest one this model has.
  if (asked === 'least') return ['none', 'minimal', 'low'].find((l) => r?.levels.includes(l)) || '';
  const level = levelOf(asked);
  if (!level || !r) return '';
  if (r.levels.includes(level)) return level;
  // A model with an on/off switch only: "high" means on, "low" means off.
  if (r.levels.includes('on'))
    return level === 'high' || level === 'xhigh' || level === 'max' ? 'on' : level === 'low' && r.levels.includes('none') ? 'none' : '';
  return '';
}

/**
 * Writes the level in the request, in the words of its provider.
 * @returns {object|null} exactly what was added, for the journal; null when nothing was
 */
export function applyReasoning(body, { type, engine = false }, level, r) {
  const add = (patch) => {
    Object.assign(body, patch);
    return patch;
  };
  if (engine) {
    if (r?.template === 'effort') return level ? add({ chat_template_kwargs: { reasoning_effort: level } }) : null;
    if (r?.template === 'switch') return add({ chat_template_kwargs: { enable_thinking: level === 'on' } });
    return null;
  }
  if (type === 'anthropic') {
    if (!r) return null;
    const show = { type: 'adaptive', display: 'summarized' };
    let sent = null;
    if (level === 'none') sent = add({ thinking: { type: 'disabled' } });
    else if (isBudget(level)) sent = add({ thinking: { type: 'enabled', budget_tokens: Math.min(Number(level), Math.max(1024, body.max_tokens - 1024)) } });
    else if (level) sent = add({ output_config: { effort: level }, ...(r.adaptive ? { thinking: show } : {}) });
    // A model that always thinks: asked to show it, nothing else changes.
    else if (r.always && r.adaptive) add({ thinking: show });
    // These models only accept the default temperature; older ones too, while they think.
    if (r.adaptive || body.thinking?.type === 'enabled') delete body.temperature;
    return sent;
  }
  if (type === 'gemini') {
    const cfg = { includeThoughts: true };
    if (level === 'none') cfg.thinkingBudget = 0;
    else if (isBudget(level)) cfg.thinkingBudget = Number(level);
    else if (level) cfg.thinkingLevel = level.toUpperCase();
    if (!r) return null;
    body.generationConfig = { ...body.generationConfig, thinkingConfig: cfg };
    return level ? { thinkingConfig: cfg } : null;
  }
  if (type === 'openai' && r) {
    // Reasoning models of OpenAI refuse another temperature, and count their thinking in the answer's limit.
    delete body.temperature;
    if (body.max_tokens) {
      body.max_completion_tokens = body.max_tokens;
      delete body.max_tokens;
    }
  }
  if (!level) return null;
  if (type === 'ollama') return add({ think: level === 'on' ? true : level === 'none' ? false : level });
  if (type === 'openai' || type === 'venice') return add({ reasoning_effort: level });
  if (type === 'openrouter')
    return add({
      reasoning: isBudget(level)
        ? { max_tokens: Number(level) }
        : level === 'on'
          ? { enabled: true }
          : level === 'none' && !r.levels.includes('low')
            ? { enabled: false }
            : { effort: level },
    });
  return null;
}
