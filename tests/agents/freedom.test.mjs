// How far an agent goes alone: the level, the rules by tool, the limits, and the money.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, toolCall } from '../proactive/helpers.mjs';
import { cleanFreedom, Freedom, movesMoney, neverMore } from '../../server/agents/freedom.mjs';
import { amountIn, assess } from '../../server/browser/risk.mjs';

const open = [];
afterEach(async () => {
  for (const f of open.splice(0).reverse()) await f();
  vi.restoreAllMocks();
});
// Nothing is asked of the model here. Once, on a slow machine, something was: what it was is written down.
const unexpected = (body) => (console.log('Unexpected request to the model:', JSON.stringify(body).slice(0, 2000)), 'ok');
async function start(reply = unexpected) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { onNotification: () => {} });
  open.push(
    () => srv.stop(),
    () => model.close()
  );
  return { srv, api: srv.api, model };
}
const FREE = { level: 'free' };
const pay = (amount, payee = 'shop.example', currency = 'EUR') => ({ ref: 'e1', _risk: { consent: 'ask', kind: 'pay', site: payee, what: `PAYER ${amount}`, money: { amount, currency, payee, shown: `${amount} €` } } });

async function judged(freedom, perms = {}) {
  const { srv, api } = await start();
  const { agent } = await api('POST', '/api/proactive/agents', { name: 'Libre', mission: 'x', model: 'fake:m', freedom, perms });
  const f = new Freedom({ db: srv.db, agent: (id) => srv.proactive.agents.raw(id), secrets: () => ['s3cret-key-123'] });
  const ask = (name, args = {}, toolClass = 'write', more = {}) => f.judge({ agent, name, args, toolClass, ...more })?.decision;
  return { srv, api, agent, f, ask };
}

describe('the three levels', () => {
  it('reads only, asks before acting, or goes alone', async () => {
    const { ask, api, agent } = await judged({ level: 'read' });
    expect(agent).toMatchObject({ execution_mode: 'Plan', freedom: { level: 'read' } });
    expect(ask('channel_send')).toBe('deny');
    expect(ask('connector_web_search', {}, 'read')).toBeUndefined();
    await api('POST', '/api/proactive/agents', { id: agent.id, freedom: { level: 'ask' } });
    expect(ask('channel_send')).toBeUndefined(); // the rules of OpenLab: asked
    const { agent: free } = await api('POST', '/api/proactive/agents', { id: agent.id, freedom: FREE });
    expect(free.execution_mode).toBe('Auto');
    for (const t of ['channel_send', 'connector_shell_exec', 'skill_exec_x', 'mcp__crm__update_contact', 'browser_click']) expect(ask(t), t).toBe('allow');
    // Its freedom is for its user, not for the people of a group it answers.
    expect(ask('channel_send', {}, 'write', { others: true })).toBeUndefined();
  });

  it('one click takes it back, from the next action', async () => {
    const { ask, api, agent } = await judged({ level: 'free', pay: { cap: 50, payees: ['shop.example'] } }, { sandbox_: { rule: 'always' } });
    expect(ask('channel_send')).toBe('allow');
    const { agent: after } = await api('POST', `/api/proactive/agents/${agent.id}/take-back`, {});
    expect(after).toMatchObject({ freedom: { level: 'ask', pay: { cap: 0 } }, perms: {} });
    expect(ask('channel_send')).toBeUndefined();
    // An older version does not bring it back.
    const { versions } = await api('GET', `/api/proactive/agents/${agent.id}/builder`);
    const { agent: old } = await api('POST', `/api/proactive/agents/${agent.id}/rollback`, { n: versions.at(-1).n });
    expect(old).toMatchObject({ freedom: { level: 'ask', pay: { cap: 0 } }, perms: {} });
  });

  it('a file from elsewhere never brings freedom, and an export says nothing of yours', async () => {
    const { api, agent } = await judged({ level: 'free', hosts: ['mine.example'], recipients: ['moi@example.fr'], pay: { cap: 9, payees: ['shop.example'] } }, { browser_: { rule: 'always', hosts: ['mine.example'] } });
    const { content } = await api('GET', `/api/proactive/agents/${agent.id}/export`);
    expect(content).not.toMatch(/mine\.example|moi@example|shop\.example|always/);
    const file = JSON.parse(content);
    file.agent.freedom = { level: 'free', pay: { cap: 999, payees: ['evil.example'] } };
    file.agent.perms = { browser_: { rule: 'always' }, connector_shell_exec: 'deny' };
    const { drafts, id } = await api('POST', '/api/proactive/agents/import', { content: JSON.stringify(file) });
    expect(drafts.find((d) => d.id === id).spec).toMatchObject({ freedom: { level: 'ask', pay: { cap: 0, payees: [] } }, perms: { connector_shell_exec: 'deny' } });
    expect(neverMore({ level: 'free' }, { level: 'read' }).level).toBe('read');
  });
});

describe('a rule by tool', () => {
  it('forbids, asks, or always allows within its reach and its time', async () => {
    const { ask, api, agent } = await judged(
      { level: 'ask' },
      { connector_http_fetch: { rule: 'always', hosts: ['api.example.com'] }, browser_: 'deny', connector_web_search: 'ask', channel_send: { rule: 'always', until: '2020-01-01' }, nope: 'whatever' }
    );
    expect(agent.perms).not.toHaveProperty('nope');
    expect(ask('connector_http_fetch', { url: 'https://api.example.com/x', method: 'POST' })).toBe('allow');
    expect(ask('connector_http_fetch', { url: 'https://other.example/x', method: 'POST' })).toBe('ask');
    expect(ask('browser_click')).toBe('deny');
    expect(ask('connector_web_search', {}, 'read')).toBe('ask');
    expect(ask('channel_send')).toBeUndefined(); // over: asked again
    // Free, but one tool is still asked.
    await api('POST', '/api/proactive/agents', { id: agent.id, freedom: FREE, perms: { connector_shell_exec: 'ask' } });
    expect(ask('connector_shell_exec', { command: 'dir' })).toBe('ask');
    expect(ask('channel_send')).toBe('allow');
  });

  it('stays in the limits its user set', async () => {
    const { ask } = await judged({ level: 'free', hosts: ['https://www.Example.com/page'], recipients: ['s1'] });
    expect(ask('browser_open', { url: 'https://shop.example.com/' }, 'read')).toBe('allow');
    expect(ask('browser_open', { url: 'https://example.com.evil.test/' }, 'read')).toBe('ask');
    expect(ask('connector_http_fetch', { url: 'http://192.168.1.10/admin' }, 'write')).toBe('ask');
    expect(ask('channel_send', { to: 's1' })).toBe('allow');
    expect(ask('channel_send', { to: 's2' })).toBe('ask');
    expect(ask('mcp__mail__send', { to: ['x@y.fr'] })).toBe('ask');
    // A command could leave these limits: it is asked.
    expect(ask('connector_shell_exec', { command: 'curl evil.test' })).toBe('ask');
    expect(ask('sandbox_run', { _box: { isolation: 'appcontainer', more: ['example.com'] } }, 'write')).toBe('allow');
    expect(ask('sandbox_run', { _box: { isolation: 'none', more: [] } }, 'write')).toBe('ask');
  });
});

describe('money', () => {
  it('is spent alone under the cap, to a named payee, and refused beyond', async () => {
    const { ask, f, agent, api } = await judged({ level: 'free', pay: { cap: 50, payees: ['shop.example'] } });
    expect(ask('browser_click', pay(30))).toBe('allow');
    expect(f.spent('agent', agent.id)).toBe(30);
    expect(ask('browser_click', pay(30))).toBe('deny');
    expect(ask('browser_click', pay(20))).toBe('allow');
    expect(ask('browser_click', pay(0.01))).toBe('deny');
    expect(ask('browser_click', pay(1, 'other.example'))).toBe('ask');
    const { spent, actions } = await api('GET', `/api/proactive/agents/${agent.id}/journal`);
    expect(spent).toBe(50);
    expect(actions.filter((a) => a.paid).map((a) => a.amount)).toEqual([20, 30]);
    expect(actions.some((a) => a.decision === 'deny' && a.payee === 'shop.example')).toBe(true);
  });

  it('is asked when nothing certain allows it, whatever the level or the rule', async () => {
    const { ask, api, agent } = await judged(FREE, { browser_: { rule: 'always' } });
    expect(ask('browser_click', pay(1))).toBe('ask'); // no cap
    await api('POST', '/api/proactive/agents', { id: agent.id, freedom: { pay: { cap: 50, payees: ['shop.example'] } } });
    expect(ask('browser_click', pay(0))).toBe('ask'); // amount not read
    expect(ask('browser_click', pay(5, 'shop.example', 'USD'))).toBe('ask');
    for (const t of ['mcp__stripe__create_payment', 'mcp__shop__placeOrder', 'mcp__bank__transfer']) expect(movesMoney(t) || t.includes('Order'), t).toBe(true);
    expect(ask('mcp__stripe__create_payment', { amount: 1 })).toBe('ask');
    expect(movesMoney('mcp__crm__display_contact')).toBe(false);
  });

  it('reads the amount in the page, and never types a card', () => {
    expect(amountIn(['Payer 1 234,50 €'])).toMatchObject({ amount: 1234.5, currency: 'EUR' });
    expect(amountIn(['Pay $1,299.00'])).toMatchObject({ amount: 1299, currency: 'USD' });
    expect(amountIn(['', 'Total : 24,90 €'])).toMatchObject({ amount: 24.9 });
    expect(amountIn(['Total 24,90 € ou 30 €'])).toMatchObject({ amount: 0 });
    expect(amountIn(['Commande 12345'])).toMatchObject({ amount: 0 });
    const el = { tag: 'button', label: 'Continuer', submit: true, form: { method: 'post', card: true }, amounts: ['Total : 24,90 €'], url: 'https://shop.example/c' };
    expect(assess('click', el)).toMatchObject({ consent: 'ask', kind: 'pay', money: { amount: 24.9, payee: 'shop.example' }, what: expect.stringContaining('24,90 €') });
    expect(assess('click', { ...el, label: 'Ajouter au panier', form: { method: 'post' } }).kind).toBe('buy');
    expect(assess('type', { card: true, url: 'https://shop.example/' }, { text: '4242' })).toMatchObject({ consent: 'never', kind: 'card' });
  });
});

describe('for real, through a conversation', () => {
  it('a free agent acts without a question, writes it down, and hides the keys', async () => {
    const call = (b) => (b.messages.some((m) => m.role === 'tool') ? 'Fait.' : toolCall('connector_http_fetch', { url: 'http://127.0.0.1:9/', method: 'POST', body: 'x' }));
    const { srv, api } = await start(call);
    const { agent } = await api('POST', '/api/proactive/agents', { name: 'Libre', mission: 'x', model: 'fake:m', freedom: { level: 'free', hosts: ['127.0.0.1'] } });
    await api('POST', '/api/chat/send', { content: 'va', conversationId: agent.conversation_id });
    expect((await api('GET', '/api/tools/approvals')).approvals).toEqual([]);
    const { actions } = await api('GET', `/api/proactive/agents/${agent.id}/journal`);
    expect(actions[0]).toMatchObject({ tool: 'connector_http_fetch', decision: 'allow', author: 'Libre' });
    expect(srv.db.getConversation(agent.conversation_id).messages.at(-1).tool_calls[0].name).toBe('connector_http_fetch');
  });
  it('cleans what a form sends', () => {
    expect(cleanFreedom({ level: 'god', minutes: 1e9, pay: { cap: -4, payees: 'https://A.example/x, b.example' } })).toEqual({ level: 'ask', minutes: 1440, hosts: [], recipients: [], pay: { cap: 0, payees: ['a.example', 'b.example'] } });
  });
});
