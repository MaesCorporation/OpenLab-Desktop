// The catalogue offered to people: one agent per domain of life, the personal assistant first.
import { beforeAll, describe, expect, it } from 'vitest';

let catalog, asTemplate, GUARDS;
beforeAll(async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  ({ catalog, asTemplate, GUARDS } = await import('../../src/components/agents/catalog.ts'));
});

const covers = (tools, name) => tools.some((t) => t === name || (t.endsWith('_') && name.startsWith(t)));

describe('catalogue', () => {
  it('six agents, one per domain, the personal assistant first', () => {
    expect(catalog().map((e) => e.id)).toEqual(['assistant', 'family', 'work', 'money', 'learn', 'business']);
    expect(asTemplate(catalog()[0]).id).toBe('main');
    // Each former agent is a capability of its domain, with its own instructions and a first message to try.
    const can = Object.fromEntries(catalog().map((e) => [e.id, e.capabilities.map((c) => c.id)]));
    expect(can.family).toEqual(['morning', 'family', 'meals', 'travel', 'watcher']);
    expect(can.work).toEqual(['mail', 'meetings', 'research', 'writing', 'sheets']);
    expect(can.money).toEqual(['budget', 'paperwork', 'scams', 'contracts']);
    expect(can.learn).toEqual(['tutor', 'languages', 'projects', 'stories']);
    expect(can.business).toEqual(['support', 'invoices', 'market', 'hiring']);
    for (const e of catalog()) for (const c of e.capabilities) expect(asTemplate(e).mission).toContain(c.does);
  });

  it('tools stop at the domain: only the assistant has them all, and nobody runs a program', () => {
    const [assistant, ...domains] = catalog();
    for (const e of domains) for (const t of e.tools) expect(covers(assistant.tools, t)).toBe(true);
    for (const e of catalog()) {
      expect(covers(e.tools, 'connector_shell_exec')).toBe(false);
      expect(covers(e.tools, 'skill_exec_x')).toBe(false);
    }
    const by = Object.fromEntries(catalog().map((e) => [e.id, e.tools]));
    // Family and home reads no files, no database: the papers of work are not its business.
    expect(by.family.some((t) => /connector_(fs|sqlite)/.test(t))).toBe(false);
    // Money opens no page: the link of a doubtful message stays closed. It cannot move money: no tool does.
    expect(by.money).toEqual(['connector_web_search']);
    expect(by.learn).toEqual([]);
    // The browser: for the domains that read the web for you, never for money (a doubtful link stays closed).
    expect(Object.entries(by).filter(([, t]) => t.includes('browser_')).map(([id]) => id)).toEqual(['assistant', 'family', 'work', 'business']);
  });

  it('the guards of a domain are in its instructions, and every agent asks before it acts', () => {
    const rules = GUARDS();
    const mission = (id) => asTemplate(catalog().find((e) => e.id === id)).mission;
    for (const g of ['money', 'forms', 'law']) expect(mission('money')).toContain(rules[g].rule);
    for (const g of ['money', 'people']) expect(mission('business')).toContain(rules[g].rule);
    expect(mission('family')).toContain(rules.health.rule);
    for (const g of Object.keys(rules)) expect(mission('assistant')).toContain(rules[g].rule);
    for (const e of catalog()) {
      expect(asTemplate(e).mission).toContain('tu prépares, je décide');
      expect(asTemplate(e).mission.includes('Ton domaine')).toBe(e.id !== 'assistant');
    }
    expect(mission('work')).toContain('Tu n’envoies jamais');
  });

  it('initiative is careful by default, and quiet at night', () => {
    for (const e of catalog()) {
      const p = asTemplate(e).proactivity;
      if (!p.enabled) continue;
      expect(['discreet', 'balanced']).toContain(p.level);
      expect(p.quiet).toMatchObject({ enabled: true, from: '21:30', to: '08:00' });
    }
    expect(asTemplate(catalog().find((e) => e.id === 'money')).proactivity.enabled).toBe(false);
  });
});
