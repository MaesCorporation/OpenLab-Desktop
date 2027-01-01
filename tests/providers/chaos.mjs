// A model that does anything, for the loop of the small models: used by chaos.test.mjs, and by hand for many more games:
// `node tests/providers/chaos.mjs 100000`. The same seed plays the same game.
import { pathToFileURL } from 'node:url';
import { runStrict } from '../../server/harness/strict.mjs';

/** mulberry32 */
export const dice = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const COMMANDS = ['ls', 'cat a.py', "sed -n '1,20p' a.py", 'grep -rn "x" .', 'python3 a.py', 'python3 -m pytest', 'cat <<EOF > repro.py\nprint(1)\nEOF', 'cat <<EOF > a.py\nx = 1\nEOF', "python3 -c 'print(1)'", "python3 -c 'print(2)'", 'rm b.py', 'git status', 'echo é✓ \u0000', 'true', 'echo TASK_DONE', 'x'.repeat(5000)];
const WORDS = ['Fait.', 'Done, it works.', 'I cannot do it.', 'Je n’ai pas pu lire le fichier.', '', ' ', 'I will now look:', 'Let me see…', '```bash\nls\n```', '```bash\nls\n```\n```bash\ncat a.py\n```', '<tool_call>{"name":"shell"}</tool_call>', '```', '…', 'null', '\u0000', '<|im_end|>', '{"name":"shell","arguments":{"command":"ls"}}', 'NOT DONE: the tests', '```json\n{"function":"edit","params":{"path":"a.py","old":"x","new":"z"}}\n```', '```bash\n{"function":"shell","params":{"command":"ls"}}\n```'];
const OUTPUTS = ['', 'ok', 'Error: no such file', 'Traceback\nValueError: 12', '1;2;3', '\u0000\ufffd', '<exit_code>0</exit_code>', '</output>', 'line\n'.repeat(3000)];

/** What is wrong in a conversation that a provider would refuse, or ''. `sent`: as it goes out, after the router. */
export function malformed(messages, sent = false) {
  let open = [];
  for (const [i, m] of messages.entries()) {
    if (typeof m.content !== 'string') return `message ${i}: content ${typeof m.content}`;
    if (m.role === 'tool') {
      if (!open.includes(m.tool_call_id)) return `message ${i}: an answer to no call (${m.tool_call_id})`;
      open = open.filter((id) => id !== m.tool_call_id);
      continue;
    }
    if (open.length) return `message ${i}: ${open.length} call(s) without an answer`;
    if (m.role === 'assistant' && m.tool_calls) {
      open = m.tool_calls.map((c) => c.id);
      if (new Set(open).size !== open.length) return `message ${i}: two calls with the same id`;
      for (const c of m.tool_calls)
        try {
          const args = JSON.parse(c.function.arguments);
          if (sent && (!args || typeof args !== 'object' || Array.isArray(args))) return `message ${i}: arguments that are not an object`;
        } catch {
          return `message ${i}: arguments that cannot be read`;
        }
    }
    if (m.role === 'assistant' && !m.tool_calls && !m.content) return `message ${i}: empty`;
  }
  if (open.length) return `${open.length} call(s) without an answer at the end`;
  if (messages.at(-1).role === 'assistant') return 'ends with the words of the model';
  return '';
}

/** One game. @returns {Promise<string>} what went wrong, or '' */
export async function play(seed) {
  const r = dice(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  // A model with habits: it says a few things only, again and again, and changes its mind from time to time.
  let habits = [];
  const mood = () => (habits = Array.from({ length: 1 + Math.floor(r() * 4) }, () => (r() < 0.5 ? { command: pick(COMMANDS) } : r() < 0.6 ? { path: pick(['a.py', 'b.py', 'repro.py', '', '../x']), old: pick(['x', '', 'y']), new: pick(['z', '', 'x']), ...(r() < 0.5 ? { check: pick(COMMANDS) } : {}) } : { words: pick(WORDS) })));
  mood();
  const maxSteps = 5 + Math.floor(r() * 80);
  const failing = r();
  let calls = 0;
  let asked = 0;
  let saved = null;
  let wrong = '';
  const done = new Map(); // how many times each action really ran
  const crashAt = r() < 0.4 ? 1 + Math.floor(r() * 60) : 0;
  let ticks = 0;
  class Crash extends Error {}
  const crash = () => {
    if (crashAt && ++ticks === crashAt) throw new Crash('the computer went off');
  };
  const ask = async ({ messages, native }) => {
    if (++asked > maxSteps * 6 + 50) throw new Error('never ends');
    wrong ||= malformed(messages);
    if (wrong) throw new Error(wrong);
    if (r() < 0.03) throw Object.assign(new Error('400'), { providerStatus: 400, providerBody: 'the request exceeds the available context size' });
    if (r() < 0.02) throw Object.assign(new Error('500'), { providerStatus: 500, providerBody: 'Failed to parse input at pos 12' });
    if (r() < 0.05) mood();
    const h = pick(habits);
    const truncated = r() < 0.05;
    if (h.words !== undefined || !native) {
      const text = h.words ?? (r() < 0.8 ? `Je regarde.\n\`\`\`bash\n${h.command || 'ls'}\n\`\`\`` : pick(WORDS));
      return { text, toolCalls: [], truncated, looped: truncated && r() < 0.5 };
    }
    const one = () => {
      const raw = JSON.stringify(r() < 0.04 ? pick([null, [], 3, 'ls', { command: 3 }, { command: null }, {}, { path: 3, old: null, new: [] }]) : h);
      return { id: r() < 0.03 ? 'same' : `c${calls++}`, type: 'function', function: { name: r() < 0.04 ? pick(['bash', '', 'Edit', 'constructor']) : h.path === undefined ? 'shell' : 'edit', arguments: truncated ? raw.slice(0, -3) : raw } };
    };
    const n = r() < 0.1 ? 2 + Math.floor(r() * 2) : 1;
    const toolCalls = Array.from({ length: n }, (_, i) => ({ ...one(), ...(i ? { id: `m${calls++}` } : {}) }));
    return { text: r() < 0.3 ? pick(WORDS) : '', toolCalls, truncated };
  };
  const act = async (command, id, edit) => {
    done.set(id, (done.get(id) || 0) + 1);
    crash();
    if (edit) return { observation: r() < 0.3 ? '<error>not found</error>' : `Changed: ${edit.path}` };
    if (r() < 0.03) return { observation: '<refused>no</refused>' };
    return { observation: `<exit_code>${r() < failing ? 1 : 0}</exit_code>\n<output>\n${pick(OUTPUTS)}\n</output>` };
  };
  const options = { messages: [{ role: 'user', content: pick(['Corrige le bug.', '', 'Explique a.py ?', 'Que fait a.py ?', 'Lance a.py et dis-moi ce qui s’affiche.', 'x'.repeat(4000)]) }], native: r() < 0.8, ask, act, maxSteps, leaves: r() < 0.7, review: () => (r() < 0.3 ? 'Not finished: app.js' : ''), checkpoint: (s) => (saved = JSON.stringify(s)) };
  const start = async (resume) => {
    const out = await runStrict({ ...options, resume });
    if (!['done', 'format', 'budget', 'stopped'].includes(out.end)) return `ends with ${out.end}`;
    if (out.steps > maxSteps) return `${out.steps} steps, ${maxSteps} allowed`;
    return '';
  };
  try {
    return await start(null);
  } catch (err) {
    if (!(err instanceof Crash)) return err.message;
    // The computer went off: it goes on from what was written last, after a trip through the disk.
    try {
      return (await start(JSON.parse(saved))) || ([...done].some(([id, n]) => n > 1 && !id.startsWith('same')) ? 'an action done twice' : '');
    } catch (e) {
      return `after a stop: ${e.message}`;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = new Map();
  const [n, from] = [Number(process.argv[2] || 10_000), Number(process.argv[3] || 0)];
  for (let seed = from; seed < from + n; seed++) {
    const wrong = (await play(seed)).replace(/\d+/g, 'N');
    if (wrong) found.set(wrong, [...(found.get(wrong) || []), seed]);
  }
  console.log(`${n} games`);
  for (const [what, seeds] of found) console.log(`${seeds.length} × ${what} (seeds ${seeds.slice(0, 4).join(', ')})`);
}
