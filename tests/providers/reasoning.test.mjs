// How much a model thinks: its real levels, and exactly what is sent. A level a model does not know is never sent.
import { describe, expect, it } from 'vitest';
import {
  applyReasoning,
  fitLevel,
  fromAnthropic,
  fromGemini,
  fromOllama,
  fromOpenAI,
  fromOpenRouter,
  fromTemplate,
  levelOf,
} from '../../server/ai/reasoning.mjs';

const yes = { supported: true };
const no = { supported: false };

describe('the levels a model really has', () => {
  it('OpenRouter lists them', () => {
    expect(fromOpenRouter({ mandatory: true, supported_efforts: ['max', 'high', 'low'], default_effort: 'high' })).toEqual({
      levels: ['low', 'high', 'max'],
      default: 'high',
    });
    expect(fromOpenRouter({ mandatory: false, default_enabled: true, supported_efforts: ['high', 'none'] }).levels).toEqual(['none', 'high']);
    expect(fromOpenRouter({ mandatory: true })).toEqual({ levels: [], default: null });
    expect(fromOpenRouter(undefined)).toBeNull();
  });

  it('Ollama tells them for each model, by words or by yes and no', () => {
    expect(fromOllama({ thinking: { values: ['low', 'medium', 'high'], default: 'medium' } })).toEqual({
      levels: ['low', 'medium', 'high'],
      default: 'medium',
    });
    expect(fromOllama({ thinking: { values: [true, false], default: true } })).toEqual({ levels: ['none', 'on'], default: 'on' });
    expect(fromOllama({ thinking: { values: [false] } })).toBeNull();
    expect(fromOllama({ capabilities: ['completion', 'thinking'], details: { family: 'qwen3' } }).levels).toEqual(['none', 'on']);
    expect(fromOllama({ capabilities: ['completion'] })).toBeNull();
  });

  it('Anthropic, Gemini, OpenAI and the files run by OpenLab', () => {
    const claude = {
      capabilities: {
        thinking: { supported: true, types: { adaptive: yes, enabled: no, disabled: no } },
        effort: { supported: true, low: yes, medium: yes, high: yes, xhigh: no, max: yes },
      },
    };
    expect(fromAnthropic(claude)).toMatchObject({ levels: ['low', 'medium', 'high', 'max'], adaptive: true, always: true });
    const older = { capabilities: { thinking: { supported: true, types: { adaptive: no, enabled: yes, disabled: yes } }, effort: { supported: false } } };
    expect(fromAnthropic(older).levels).toEqual(['none', '2048', '8192', '24000']);
    expect(fromAnthropic({ capabilities: { thinking: no, effort: no } })).toBeNull();
    expect(fromGemini('gemini-2.5-flash', true, null).levels).toEqual(['none', '1024', '8192', '24576']);
    expect(fromGemini('gemini-x', true, { levels: ['none', 'low', 'high'], default: 'high' }).levels).toEqual(['low', 'high']);
    expect(fromOpenAI({ levels: ['low', 'high', 'max'], default: 'low' }).levels).toEqual(['low', 'high']);
    expect(fromTemplate('{{ reasoning_effort }}').levels).toEqual(['low', 'medium', 'high']);
    expect(fromTemplate('{% if enable_thinking %}')).toMatchObject({ levels: ['none', 'on'], default: 'none' });
    expect(fromTemplate('plain')).toBeNull();
  });
});

describe('the level that is sent', () => {
  const three = { levels: ['low', 'medium', 'high'], default: null };
  const onOff = { levels: ['none', 'on'], default: null };

  it('is dropped when the model does not know it, and reads the words of older conversations', () => {
    expect(levelOf('Moyen')).toBe('');
    expect(levelOf('Élevé')).toBe('high');
    expect(levelOf('n’importe quoi')).toBe('');
    expect(fitLevel('high', three)).toBe('high');
    expect(fitLevel('max', three)).toBe('');
    expect(fitLevel('high', null)).toBe('');
    expect(fitLevel('high', onOff)).toBe('on');
    expect(fitLevel('low', onOff)).toBe('none');
    // A model that always thinks is asked to think as little as it can, not left to its own default.
    expect(fitLevel('none', three)).toBe('low');
    expect(fitLevel('none', { levels: ['on'], default: null })).toBe('');
    expect(fitLevel('none', null)).toBe('');
  });

  it.each([
    ['ollama', { type: 'ollama' }, 'on', onOff, { think: true }],
    ['ollama, by word', { type: 'ollama' }, 'low', three, { think: 'low' }],
    ['ollama, off', { type: 'ollama' }, 'none', onOff, { think: false }],
    ['openrouter', { type: 'openrouter' }, 'high', three, { reasoning: { effort: 'high' } }],
    ['openrouter, off', { type: 'openrouter' }, 'none', onOff, { reasoning: { enabled: false } }],
    ['openai', { type: 'openai' }, 'low', three, { reasoning_effort: 'low' }],
    ['OpenLab, on', { type: 'openai-compat', engine: true }, 'on', { ...onOff, template: 'switch' }, { chat_template_kwargs: { enable_thinking: true } }],
    [
      'OpenLab, by word',
      { type: 'openai-compat', engine: true },
      'high',
      { ...three, template: 'effort' },
      { chat_template_kwargs: { reasoning_effort: 'high' } },
    ],
    ['another server', { type: 'openai-compat' }, 'high', three, null],
  ])('%s', (_n, provider, level, info, sent) => {
    const body = { model: 'm' };
    expect(applyReasoning(body, provider, level, info)).toEqual(sent);
    expect(body).toEqual({ model: 'm', ...sent });
  });

  it('Claude: the effort, the summary of its thinking, and no temperature', () => {
    const info = { levels: ['low', 'high'], default: null, adaptive: true, always: true };
    const body = { max_tokens: 32000, temperature: 0.7 };
    expect(applyReasoning(body, { type: 'anthropic' }, 'high', info)).toEqual({
      output_config: { effort: 'high' },
      thinking: { type: 'adaptive', display: 'summarized' },
    });
    expect(body.temperature).toBeUndefined();
    // Nothing chosen: nothing is counted as sent, its thinking is only shown.
    const auto = { max_tokens: 32000, temperature: 0.7 };
    expect(applyReasoning(auto, { type: 'anthropic' }, '', info)).toBeNull();
    expect(auto).toEqual({ max_tokens: 32000, thinking: { type: 'adaptive', display: 'summarized' } });
    const budget = { max_tokens: 4000, temperature: 0.7 };
    applyReasoning(budget, { type: 'anthropic' }, '8192', { levels: ['none', '8192'], default: null });
    expect(budget).toEqual({ max_tokens: 4000, thinking: { type: 'enabled', budget_tokens: 2976 } });
  });

  it('Gemini: a level or a number of tokens; OpenAI: the limit under its new name', () => {
    const g = { generationConfig: { temperature: 0.7 } };
    applyReasoning(g, { type: 'gemini' }, 'low', { levels: ['low'], default: null });
    expect(g.generationConfig).toEqual({ temperature: 0.7, thinkingConfig: { includeThoughts: true, thinkingLevel: 'LOW' } });
    const o = { temperature: 0.7, max_tokens: 500 };
    applyReasoning(o, { type: 'openai' }, 'low', { levels: ['low'], default: null });
    expect(o).toEqual({ max_completion_tokens: 500, reasoning_effort: 'low' });
  });
});
