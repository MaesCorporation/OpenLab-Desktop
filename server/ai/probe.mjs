// What a model really does, seen in four short trials and kept with their date: a strict shape, a tool, an instruction, a sum.
// What a server announces is only a promise. Kept for this very model, on this server, and for these trials (PROBES): when one of
// them changes, it is tried again. Never a rule on a name. Nothing of the user is sent: the four texts are below, whole.
import { spoken } from '../research/text.mjs';

export const PROBES = 1;
const KEY = 'modelProbes';
/** After this, a model may have changed behind its name. */
const OLD = 90 * 86_400_000;
const TOOL = { name: 'probe_weather', description: 'Gives the weather of a city.', inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } };

const objectIn = (t) => {
  try {
    return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
};
/** @type {{id:string, ask:string, tools?:object[], right:(text:string, calls:object[]) => boolean}[]} */
export const TRIALS = [
  { id: 'json', ask: 'Answer with one JSON object and nothing else, with exactly these keys: "city" (text) and "count" (number). City: Lyon. Count: 7.', right: (t) => ((o) => o?.city === 'Lyon' && o.count === 7 && Object.keys(o).length === 2)(objectIn(t)) },
  { id: 'tools', ask: 'What is the weather in Lyon? Use your tool.', tools: [TOOL], right: (_t, calls) => calls.some((c) => c.name === TOOL.name && /lyon/i.test(JSON.stringify(c.args || c.input || {}))) },
  { id: 'follows', ask: 'Write exactly three lines. Each line is one colour, in capital letters, with nothing else.', right: (t) => ((l) => l.length === 3 && l.every((x) => /^[A-Z]{3,}$/.test(x)))(t.trim().split(/\n+/).map((x) => x.trim())) },
  { id: 'sums', ask: 'A room costs 480 euros. It goes up by 15 %, then 52 euros are added. What is the price? Answer with the number only.', right: (t) => /(?<!\d)604(?:[.,]0+)?(?!\d)/.test(t) },
];

/**
 * @param {object} deps
 * @param {{getSetting:Function, setSetting:Function}} deps.db
 * @param {{streamChat:Function}} deps.router
 * @param {(fullId:string) => boolean} deps.free  a model that costs nothing: only those are tried without a click
 */
export function createProbe({ db, router, free }) {
  const all = () => db.getSetting(KEY, {}) || {};
  const running = new Map();
  const known = (id) => {
    const p = all()[id];
    return p && p.v === PROBES && Date.now() - Date.parse(p.at) < OLD ? p : null;
  };
  const run = async (id, signal) => {
    const out = { v: PROBES, at: new Date().toISOString(), ms: 0 };
    const started = Date.now();
    for (const t of TRIALS) {
      const calls = [];
      try {
        const r = await router.streamChat({
          conversationId: null,
          messages: [{ role: 'user', content: t.ask }],
          systemPrompt: '',
          fullModelId: id,
          temperature: 0,
          maxTokens: 600,
          reasoningEffort: 'least',
          tools: t.tools || [],
          interactive: false,
          source: 'study',
          abortSignal: AbortSignal.any([AbortSignal.timeout(120_000), ...(signal ? [signal] : [])]),
          // The tool goes nowhere: being called is all that is looked at.
          run: { ask: () => ({ allowed: false, reason: 'trial' }), own: {} },
          onEvent: (e) => e.type === 'tool_run' && calls.push(e),
        });
        out[t.id] = Boolean(t.right(spoken(r.text || ''), [...(r.toolCalls || []), ...calls]));
      } catch (err) {
        if (signal?.aborted) return null;
        // Its server refuses tools: an answer too. Anything else says nothing of the model.
        if (t.id !== 'tools' || !/tool/i.test(String(err?.message))) return null;
        out.tools = false;
      }
    }
    out.ms = Date.now() - started;
    out.state = TRIALS.every((t) => out[t.id]) ? 'tested' : 'degraded';
    db.setSetting(KEY, { ...all(), [id]: out });
    return out;
  };
  return {
    known,
    /** Every model that was tried, with its date. The others are not tested, and nothing is said of them. */
    list: () => Object.fromEntries(Object.entries(all()).filter(([id]) => known(id))),
    /** Tried once, one at a time for the same model. `asked`: the user clicked, a paid one is then tried too. */
    async of(id, { asked = false, signal } = {}) {
      if (!id) return null;
      const had = known(id);
      if (had || (!asked && !free(id))) return had;
      if (!running.has(id)) running.set(id, run(id, signal).finally(() => running.delete(id)));
      return running.get(id);
    },
  };
}
