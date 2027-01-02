import { describe, expect, it } from 'vitest';
import { chooseRegime } from '../../server/models/regime.mjs';

const of = (id, more = {}) => chooseRegime({ id, ...more }).regime;

describe('strict or free, by what the model is', () => {
  it.each(['qwen3:8b', 'qwen3.5:4b', 'qwen2.5-coder:1.5b', 'llama3.2:3b', 'lfm2.5-thinking:1.2b', 'gemma4-26b-a4b-ultra-heretic:latest', 'google-gemma-4-26b-a4b-it', 'qwen3-30b-a3b', 'mistral-nemo:12b', 'nvidia-nemotron-3-5-super-vl-120b-a12b', 'e2ee-qwen-2-5-7b-p', 'llama3.2', 'mon-modele-maison', 'claude', 'deepseek', 'claude:latest', 'maison-latest', 'recursive/flint-latest:free'])(
    'strict: %s',
    (id) => expect(of(id)).toBe('strict')
  );
  it.each(['gpt-oss:20b', 'gpt-oss-20b-abliterated:latest', 'qwen3-coder:30b', 'claude-opus-5-6', 'claude-haiku-5-5', 'anthropic/claude-opus-5.6', 'claude-opus-4-5-20251101', 'deepseek-v4-1-flash-1214', 'deepseek/deepseek-v4.1-flash', 'moonshotai/kimi-k3.2-flash', 'obliteratus-kimi-k3-1-pro', 'openai-gpt-62-sol', 'gpt-6.2-sol', 'qwen3-235b-a22b-instruct-2507', 'gemini-3-8-flash', 'e2ee-glm-5-3-p', '~moonshotai/kimi-latest', '~moonshotai/kimi-pro-latest:tee', '~deepseek/deepseek-flash-latest', '~anthropic/claude-opus-latest', 'deepseek-chat', 'deepseek/deepseek-chat'])(
    'free: %s',
    (id) => expect(of(id)).toBe('libre')
  );
  it('asks once about what nobody knows, and stays strict without an answer', () => {
    expect(chooseRegime({ id: 'mon-modele-maison' })).toMatchObject({ regime: 'strict', askUser: true });
    expect(chooseRegime({ id: 'mixtral-8x7b' })).toMatchObject({ regime: 'strict', askUser: true });
    expect(chooseRegime({ id: 'mystere-70b' })).toMatchObject({ regime: 'strict', askUser: true });
    expect(chooseRegime({ id: 'llama-70b', isMoE: false })).toMatchObject({ regime: 'libre' });
    expect(chooseRegime({ id: 'qwen3:8b' }).askUser).toBeUndefined();
  });
  it('the choice of the user wins, then a small context, then the name', () => {
    expect(chooseRegime({ id: 'qwen3:8b' }, 'libre').regime).toBe('libre');
    expect(chooseRegime({ id: 'claude-opus-5-6' }, 'strict').regime).toBe('strict');
    expect(of('claude-opus-5-6', { effectiveContext: 8192 })).toBe('strict');
    expect(of('claude-opus-5-6', { smallFlag: true })).toBe('strict');
    expect(of('inconnu', { totalParamsB: 9 })).toBe('strict');
    expect(of('inconnu', { activeParamsB: 32 })).toBe('libre');
  });
});
