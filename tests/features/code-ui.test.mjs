// How the sessions of the Code mode are put in order, where the cards go, and what a test command says.
import { describe, expect, it } from 'vitest';
import { groupSessions, placeCards, testCounts } from '../../src/lib/code.ts';

const s = (id, folder, day, more = {}) => ({
  id,
  title: `Session ${id}`,
  mode: 'code',
  folder,
  updated_at: `2026-01-${day}T10:00:00.000Z`,
  pinned: false,
  ...more,
});

describe('sessions by folder', () => {
  const list = [
    s('a', 'C:\\dev\\site', '03'),
    s('b', 'C:\\dev\\api', '05'),
    s('c', 'C:\\dev\\site\\', '04', { pinned: true }),
    s('d', '', '09'),
    s('e', 'C:\\dev\\api', '08', { archived: true }),
    { ...s('f', '', '09'), mode: 'chat' },
  ];
  it('groups them, the open folder first, the pinned ones on top, those without a folder last', () => {
    expect(groupSessions(list, { open: 'C:\\dev\\site' }).map((g) => [g.name, g.sessions.map((x) => x.id)])).toEqual([
      ['site', ['c', 'a']],
      ['api', ['b']],
      ['', ['d']],
    ]);
    expect(groupSessions(list, { archived: true }).flatMap((g) => g.sessions.map((x) => x.id))).toEqual(['e']);
  });
  it('finds a session by its title, its folder or its messages', () => {
    const ids = (o) =>
      groupSessions(list, o)
        .flatMap((g) => g.sessions.map((x) => x.id))
        .sort();
    expect(ids({ query: 'session b' })).toEqual(['b']);
    expect(ids({ query: 'site' })).toEqual(['a', 'c']);
    expect(ids({ query: 'words', found: new Set(['d']) })).toEqual(['d']);
  });
  it('tells apart two folders of the same name, and shows an open folder without a session', () => {
    expect(groupSessions([s('a', '/x/one/app', '01'), s('b', '/x/two/app', '02')]).map((g) => g.name)).toEqual(['two/app', 'one/app']);
    expect(groupSessions([], { open: '/x/new' })).toMatchObject([{ name: 'new', sessions: [] }]);
  });
});

it('reads the result of the usual test programs, and guesses nothing', () => {
  expect(testCounts(' Test Files  1 failed | 4 passed (5)\n      Tests  2 failed | 31 passed (33)\n')).toEqual({ passed: 31, failed: 2 });
  expect(testCounts('Tests:       1 failed, 12 passed, 13 total')).toEqual({ passed: 12, failed: 1 });
  expect(testCounts('# tests 3\n# pass 3\n# fail 0')).toEqual({ passed: 3, failed: 0 });
  expect(testCounts('ℹ pass 2\nℹ fail 1')).toEqual({ passed: 2, failed: 1 });
  expect(testCounts('test result: ok. 5 passed; 0 failed; 0 ignored\ntest result: FAILED. 1 passed; 2 failed; 0 ignored')).toEqual({ passed: 6, failed: 2 });
  expect(testCounts('===== 1 failed, 7 passed in 0.31s =====')).toEqual({ passed: 7, failed: 1 });
  expect(testCounts('all good')).toBeNull();
});

it('puts each card under the message it belongs to', () => {
  const id = (n) => `change_00000000-0000-0000-0000-00000000000${n}`;
  const m = (mid, role, t, tools = []) => ({ id: mid, role, created_at: `2026-01-01T10:0${t}:00.000Z`, tool_calls: tools });
  const at = (t) => `2026-01-01T10:0${t}:30.000Z`;
  const messages = [m('u1', 'user', 0), m('a1', 'assistant', 2, [{ output: JSON.stringify({ diffId: id(1) }) }]), m('u2', 'user', 4)];
  const change = (n, t, more = {}) => ({ id: id(n), author: 'agent', at: at(t), status: 'pending', ...more });
  const session = { changes: [change(1, 1), change(2, 1, { status: 'replaced' }), change(3, 5)], runs: [{ id: 'r', author: 'you', at: at(2) }] };
  const placed = placeCards(messages, session, true);
  expect(placed.get('a1').changes.map((c) => c.id)).toEqual([id(1)]);
  expect(placed.get('a1').runs).toHaveLength(1);
  expect(placed.get('end').changes.map((c) => c.id)).toEqual([id(3)]);
  expect(
    placeCards(messages, session, false)
      .get('u2')
      .changes.map((c) => c.id)
  ).toEqual([id(3)]);
});
