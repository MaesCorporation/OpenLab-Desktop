// The loop of the small models against one that does anything: it always ends, within its limits, with a conversation that a
// provider accepts, and after a stop of the computer nothing is done twice.
import { describe, expect, it } from 'vitest';
import { arena } from './chaos-server.mjs';
import { malformed, play } from './chaos.mjs';

describe('a model that does anything', () => {
  it('800 games: nothing breaks', async () => {
    const wrong = [];
    for (let seed = 0; seed < 800; seed++) {
      const what = await play(seed);
      if (what) wrong.push([seed, what]);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
  it.each([false, true])('through a server that breaks down, one action at a time: %s', async (strict) => {
    const { play: round, close } = await arena();
    const wrong = [];
    for (let seed = 0; seed < 150; seed++) {
      const what = await round(seed, strict);
      if (what) wrong.push([seed, what]);
    }
    close();
    expect(wrong).toEqual([]);
  }, 60_000);
  it('the check itself sees a conversation that is refused', () => {
    const call = { role: 'assistant', content: '', tool_calls: [{ id: 'a', function: { name: 'shell', arguments: '{}' } }] };
    expect(malformed([{ role: 'user', content: 'x' }, call])).toMatch(/without an answer/);
    expect(malformed([{ role: 'user', content: 'x' }, { role: 'tool', tool_call_id: 'a', content: '' }])).toMatch(/no call/);
  });
});
