import { describe, expect, it } from 'vitest';
import { giving, scriptsBy } from '../../src/components/agents/builder/shared.tsx';

const skill = { id: 'ext-total', external: { scripts: ['scripts/total.mjs'] } };
const spec = (level, perms = {}) => ({ freedom: { level }, perms });

describe('A skill given to an agent', () => {
  it('brings the tool that runs its scripts, when the agent has a short list of tools', () => {
    expect(giving({ skill_ids: [], tools: ['sandbox_'] }, skill)).toEqual({ skill_ids: ['ext-total'], tools: ['sandbox_', 'skill_exec_'] });
    // Already there, or every tool: nothing to add.
    expect(giving({ skill_ids: ['ext-total'], tools: ['skill_exec_'] }, skill)).toEqual({ skill_ids: ['ext-total'] });
    expect(giving({ skill_ids: [], tools: null }, skill)).toEqual({ skill_ids: ['ext-total'] });
  });

  it('adds no tool for a skill without a script', () => {
    expect(giving({ skill_ids: [], tools: [] }, { id: 'a', external: { scripts: [] } })).toEqual({ skill_ids: ['a'] });
    expect(giving({ skill_ids: [], tools: [] }, { id: 'b', scripts: [] })).toEqual({ skill_ids: ['b'] });
  });

  it('says how the scripts will really run', () => {
    expect(scriptsBy(spec('free'))).toBe('alone');
    expect(scriptsBy(spec('ask'))).toBe('ask');
    expect(scriptsBy(spec('ask', { skill_exec_: { rule: 'always' } }))).toBe('alone');
    expect(scriptsBy(spec('free', { skill_exec_: 'ask' }))).toBe('ask');
    expect(scriptsBy(spec('free', { skill_exec_: 'deny' }))).toBe('never');
    expect(scriptsBy(spec('read', { skill_exec_: { rule: 'always' } }))).toBe('never');
  });
});
