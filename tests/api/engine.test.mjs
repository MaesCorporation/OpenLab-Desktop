// What the icon next to the clock is told, and what the engine takes from the computer.
import { afterEach, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel, toolCall, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

it('the tray knows what runs, what waits for the user, and which agents take the initiative', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const states = [];
  const model = await fakeModel((b) => (b.messages.some((m) => m.role === 'tool') ? 'Fait.' : toolCall('note_add', { text: 'À retenir.' })));
  const srv = await startWithModel(model, { onNotification: () => {}, onProactiveState: (s) => states.push(s), proactiveOptions: { queue: { tickMs: 20 }, choresMs: 30 } });
  open.push(() => srv.stop(), () => model.close());
  const { agent } = await srv.api('POST', '/api/proactive/agents', { name: 'Veilleur', model: 'fake:m', proactivity: { enabled: true } });
  await srv.api('POST', '/api/tasks', { name: 'Note', prompt: 'Note quelque chose.', cron_expr: '0 9 * * *', agent_id: agent.id });
  const [task] = (await srv.api('GET', '/api/bootstrap')).tasks;
  await srv.api('POST', `/api/tasks/${task.id}/run`);
  await until(() => states.some((s) => s.waiting === 1), 'waiting for consent');
  expect(states.at(-1)).toMatchObject({ paused: false, waiting: 1, agents: 1 });
  await srv.api('POST', '/api/proactive/pause', { paused: true });
  await until(() => states.at(-1).paused, 'paused');

  const { resources } = await srv.api('GET', '/api/proactive/health');
  expect(resources).toMatchObject({ modelCallsToday: 1, onlineCallsToday: 0 });
  expect(resources.memoryMb).toBeGreaterThan(10);
  expect(resources.cpuPercent).toBeGreaterThanOrEqual(0);
});
