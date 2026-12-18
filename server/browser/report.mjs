// What the browser really did for an answer, worked out from the tool calls, never from what the model says.
// Shown under the answer: a model can claim it clicked when the user refused, this says what happened.

const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

/**
 * @param {{name:string, args:object, output:string, isError:boolean, guard?:string}[]} toolCalls
 * @returns {{pages:number, agreed:string[], refused:string[], never:string[], blocked:string[]}|null}
 */
export function browserReport(toolCalls = []) {
  const calls = (toolCalls || []).filter((t) => String(t.name).startsWith('browser_') && !t.guard);
  if (!calls.length) return null;
  const what = (t) => String(t.args?._risk?.what || '').slice(0, 200);
  const out = { pages: 0, agreed: [], refused: [], never: [], blocked: [] };
  for (const t of calls) {
    const o = parse(t.output) || {};
    if (t.name === 'browser_open' && !t.isError) out.pages++;
    if (!t.isError && t.args?._risk?.consent === 'ask') out.agreed.push(what(t));
    else if (t.isError && o.denied) out.refused.push(what(t) || t.name);
    else if (t.isError && ['never', 'password'].includes(o.code)) out.never.push(String(o.message || '').slice(0, 200));
    else if (t.isError && o.code === 'site_blocked') out.blocked.push(String(o.message || '').slice(0, 200));
  }
  for (const k of ['agreed', 'refused', 'never', 'blocked']) out[k] = [...new Set(out[k].filter(Boolean))];
  return out;
}
