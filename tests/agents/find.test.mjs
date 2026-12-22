// The search of the Advanced page: a word leads to its setting, even in a closed section.
import { describe, expect, it } from 'vitest';
import { entries, find, sections } from '../../src/components/agents/builder/advanced/find.ts';

const first = (q) => find(q)[0];

describe('find a setting', () => {
  it('the words of the request lead to the right section', () => {
    const wanted = {
      plafond: 'freedom',
      température: 'model',
      MCP: 'skills',
      'sous-agents': 'helpers',
      export: 'versions',
      mémoire: 'memory',
      fuseau: 'when',
      graine: 'model',
      silence: 'when',
      urgence: 'tracking',
      navigateur: 'tools',
      scénarios: 'quality',
      personnalité: 'mission',
    };
    for (const [word, section] of Object.entries(wanted)) expect([word, first(word)?.section]).toEqual([word, section]);
  });

  it('accents, capitals and half words do not matter', () => {
    expect(first('temperature')?.id).toBe('temperature');
    expect(first('TEMPÉ')?.id).toBe('temperature');
    expect(first('le budget par mois')?.id).toBe('month_cap');
    expect(find('   ')).toEqual([]);
    expect(find('zzzz')).toEqual([]);
  });

  it('every Markdown file is found, in the section it belongs to', () => {
    const at = Object.fromEntries(['AGENT.md', 'SOUL.md', 'TOOLS.md', 'SKILL.md', 'MEMORY.md', 'TESTS.md'].map((f) => [f, first(f)?.section]));
    expect(at).toEqual({
      'AGENT.md': 'mission',
      'SOUL.md': 'mission',
      'TOOLS.md': 'tools',
      'SKILL.md': 'skills',
      'MEMORY.md': 'memory',
      'TESTS.md': 'quality',
    });
  });

  it('no entry is written twice, and each one has a section', () => {
    const all = entries();
    const ids = all.map((e) => `${e.section}/${e.id}`);
    expect(new Set(ids).size).toBe(ids.length);
    const known = sections().map((s) => s.id);
    expect(known).toHaveLength(11);
    for (const s of known) expect(all.some((e) => e.section === s)).toBe(true);
    for (const e of all) expect(known).toContain(e.section);
  });
});
