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
 * @param {{name:string, args:object, output:string, isError:boolean, guard?:string, free?:boolean, ruled?:boolean}[]} toolCalls
 * @returns {{pages:number, agreed:string[], alone:string[], refused:string[], ruled:string[], never:string[], blocked:string[]}|null}
 *   `alone`, `ruled`: done, or refused, by the freedom the user set for this agent, without a question
 */
export function browserReport(toolCalls = []) {
  const calls = (toolCalls || []).filter((t) => String(t.name).startsWith('browser_') && !t.guard);
  if (!calls.length) return null;
  // The last sentence is about the question, not about what was done.
  const what = (t) =>
    String(t.args?._risk?.what || '')
      .replace(/ (?:Votre accord vaut|Your consent is) [^.]*\.$/, '')
      .slice(0, 200);
  const out = { pages: 0, agreed: [], alone: [], refused: [], ruled: [], never: [], blocked: [] };
  for (const t of calls) {
    const o = parse(t.output) || {};
    if (t.name === 'browser_open' && !t.isError) out.pages++;
    if (!t.isError && t.args?._risk?.consent === 'ask') (t.free ? out.alone : out.agreed).push(what(t));
    else if (t.isError && o.denied) (t.ruled ? out.ruled : out.refused).push(what(t) || t.name);
    else if (t.isError && ['never', 'password'].includes(o.code)) out.never.push(String(o.message || '').slice(0, 200));
    else if (t.isError && o.code === 'site_blocked') out.blocked.push(String(o.message || '').slice(0, 200));
  }
  for (const k of ['agreed', 'alone', 'refused', 'ruled', 'never', 'blocked']) out[k] = [...new Set(out[k].filter(Boolean))];
  return out;
}
