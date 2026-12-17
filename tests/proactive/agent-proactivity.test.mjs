// Phase 14: an agent that knows when to speak and when to keep quiet.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fakeModel, startWithModel, systemOf, until } from './helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const answer = (d = {}) => JSON.stringify({ action: 'notify', summary: 'Le devis est en retard.', urgency: 'normal', confidence: 0.9, dedupe_key: 'devis', next_check_at: null, proposed_actions: [], ...d });

async function start(reply, { proactivity = {}, settings = {}, agent = {} } = {}) {
  const shown = [];
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { onNotification: (n) => shown.push(n.title), proactiveOptions: { queue: { tickMs: 20 }, choresMs: HOUR } });
  open.push(
    () => srv.stop(),
    () => model.close()
  );
  srv.db.setSetting('proactivity', settings);
  const a = (await srv.api('POST', '/api/proactive/agents', { name: 'Veille', mission: 'Suivre les devis.', proactivity: { enabled: true, from: '00:00', to: '00:00', ...proactivity }, ...agent })).agent;
  const hb = srv.proactive.heartbeat;
  let clock = Date.now();
  const check = async (ms = 2 * HOUR) => {
    const did = hb.tickAgent(srv.proactive.agents.raw(a.id), (clock += ms));
    await until(() => {
      const c = srv.proactive.queue.counts();
      return !c.queued && !c.running;
    }, 'idle');
    return did;
  };
  const late = (title = 'Devis') => srv.proactive.memory.saveItem({ title, due_at: '2020-01-01', next_check_at: '2999-01-01', agent_id: a.id });
  const said = async () => (await srv.api('GET', `/api/conversations/${a.conversation_id}`)).conversation.messages.filter((m) => m.meta?.proactive);
  const decisions = async () => (await srv.api('GET', `/api/proactive/decisions?agent=${a.id}`)).decisions.map((d) => d.outcome);
  return { srv, api: srv.api, model, hb, a, shown, check, late, said, decisions };
}

describe('silence', () => {
  it('asks no model when nothing changed, and says nothing when the model sees nothing', async () => {
    const { model, check, late, said, shown, decisions } = await start(() => answer({ action: 'noop', summary: '' }));
    expect(await check()).toBe('quiet');
    expect(await check()).toBe('quiet');
    expect(model.seen).toHaveLength(0);
    late();
    expect(await check()).toBe('asked');
    expect(await check()).toBe('quiet');
    expect(model.seen).toHaveLength(1);
    expect(await said()).toEqual([]);
    expect(shown).toEqual([]);
    expect(await decisions()).toEqual(['quiet']);
  });

  it('nothing happens for an agent that was not made proactive, is paused, or sleeps', async () => {
    const { srv, hb, a, late, model } = await start(() => answer());
    late();
    const raw = () => srv.proactive.agents.raw(a.id);
    const tick = (patch) => hb.tickAgent({ ...raw(), ...patch });
    expect(tick({ proactivity: { ...raw().proactivity, enabled: false } })).toBe('off');
    expect(tick({ status: 'paused' })).toBe('off');
    const h = new Date().getHours();
    const at = (n) => `${String((h + n + 24) % 24).padStart(2, '0')}:00`;
    expect(tick({ proactivity: { ...raw().proactivity, from: at(2), to: at(3) } })).toBe('off');
    srv.db.setSetting('proactivity', { paused: true });
    expect(hb.tick()).toBe('off');
    expect(model.seen).toHaveLength(0);
  });
});

describe('one useful message', () => {
  it('is said once, with the reason, its identity and what the user asked to watch', async () => {
    const { api, check, late, said, shown, model } = await start(() => answer({ proposed_actions: [{ title: 'Relancer', prompt: 'écris une relance' }] }));
    const root = (await api('GET', '/api/proactive/workspace')).path;
    fs.writeFileSync(path.join(root, 'HEARTBEAT.md'), 'Surveille surtout les devis de plus de 1000 euros.\n');
    late();
    await check();
    const [m] = await said();
    expect(m).toMatchObject({ content: 'Le devis est en retard.', meta: { trigger: 'heartbeat', why: expect.stringContaining('Devis'), actions: [{ title: 'Relancer', prompt: 'écris une relance' }] } });
    expect(shown).toEqual(['Le devis est en retard.']);
    const system = systemOf(model.seen[0]);
    expect(system).toContain('Suivre les devis.');
    expect(system).toContain('plus de 1000 euros');
    // Another change on the same subject, the same day: not said again.
    late('Second devis');
    await check();
    expect(await said()).toHaveLength(1);
    // The user starts what it suggested.
    await api('POST', `/api/proactive/inbox/${m.meta.notificationId}/run`, { index: 0 });
    await until(async () => (await said()).length === 2, 'work');
  });

  it('discreet says less than very present', async () => {
    const outcome = async (level, d) => {
      const t = await start(() => answer(d), { proactivity: { level } });
      t.late();
      await t.check(4 * HOUR);
      return [(await t.decisions())[0], t.shown.length];
    };
    expect(await outcome('discreet', { confidence: 0.6 })).toEqual(['unsure', 0]);
    expect(await outcome('eager', { confidence: 0.4 })).toEqual(['told', 1]);
    // Said in the conversation, without a notification.
    expect(await outcome('discreet', { urgency: 'normal' })).toEqual(['told', 0]);
    expect(await outcome('discreet', { urgency: 'high' })).toEqual(['told', 1]);
  });

  it('never more than its number of messages a day, except for what cannot wait', async () => {
    let n = 0;
    let urgency = 'normal';
    const t = await start(() => answer({ dedupe_key: `sujet-${++n}`, urgency }), { proactivity: { level: 'discreet' } });
    for (let i = 0; i < 3; i++) {
      t.late(`Devis ${i}`);
      await t.check(4 * HOUR);
    }
    expect(await t.decisions()).toEqual(['limit', 'told', 'told']);
    urgency = 'urgent';
    t.late('Incendie');
    await t.check(4 * HOUR);
    expect((await t.decisions())[0]).toBe('told');
  });

  it('keeps to its budget, and what was not looked at is still new the next day', async () => {
    const t = await start(() => answer(), { settings: { heartbeat: { maxCostPerDayUsd: 0.1 } } });
    t.late();
    const then = new Date(Date.now() + 2 * HOUR).toISOString(); // the day of the check, also late in the evening
    t.srv.db.db.prepare("INSERT INTO agent_runs (id, kind, status, cost_usd, created_at, updated_at) VALUES ('x', 'heartbeat', 'succeeded', 1, ?, ?)").run(then, then);
    await t.check();
    expect(t.model.seen).toHaveLength(0);
    expect(await t.decisions()).toEqual(['budget']);
    t.srv.db.db.prepare("DELETE FROM agent_runs WHERE id = 'x'").run();
    await t.check();
    expect(await t.decisions()).toEqual(['told', 'budget']);
  });
});

describe('what the user thinks of it', () => {
  it('"not useful" drops the subject, "less often" slows it down, "useful" brings it back', async () => {
    const t = await start(() => answer());
    t.late();
    await t.check();
    const [m] = await t.said();
    const judge = (kind) => t.api('POST', `/api/proactive/inbox/${m.meta.notificationId}/feedback`, { kind });
    expect((await judge('useless')).text).toMatch(/cette semaine/);
    t.srv.db.db.prepare("UPDATE notifications SET created_at = '2000-01-01'").run(); // past its own delay
    t.late('Autre');
    await t.check();
    expect(await t.decisions()).toEqual(['muted', 'told']);
    await judge('less');
    await judge('less');
    expect(t.hb.agentState(t.a.id).slower).toBe(4);
    await t.check(8 * HOUR);
    expect(await t.check(2 * HOUR)).toBe('early');
    await judge('useful');
    expect(t.hb.agentState(t.a.id).slower).toBe(2);
    expect((await t.api('POST', '/api/proactive/inbox/none/feedback', { kind: 'useful' })).text).toMatch(/introuvable/);
  });
});

describe('memories to suggest', () => {
  it('after a real conversation that is over, as suggestions only', async () => {
    const t = await start((r) => (systemOf(r).includes('information durable') ? JSON.stringify({ memories: [{ content: 'Préfère travailler le matin', kind: 'preference' }, { content: 'clé sk-abcdefghijklmnopqrstuvwxyz0123', kind: 'fact' }] }) : 'ok'));
    const add = (at) => {
      for (let i = 0; i < 6; i++) t.srv.db.addMessage({ conversation_id: t.a.conversation_id, role: i % 2 ? 'assistant' : 'user', content: `message ${i}` });
      t.srv.db.db.prepare('UPDATE messages SET created_at = ? WHERE conversation_id = ?').run(new Date(at).toISOString(), t.a.conversation_id);
    };
    t.srv.db.db.prepare('UPDATE agents SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 2 * DAY).toISOString(), t.a.id);
    add(Date.now());
    await t.check(1000);
    expect(t.model.seen).toHaveLength(0); // still talking
    await t.check(3 * HOUR);
    const m = t.srv.proactive.memory;
    expect(m.memories({ proposed: true }).map((x) => x.content)).toEqual(['Préfère travailler le matin']);
    expect(m.memories()).toEqual([]);
    await t.check(3 * HOUR);
    expect(t.model.seen).toHaveLength(1);
  });
});
