// The sessions of the Code mode, put in order, and what a test command says of itself.
import type { CodeChange, CodeRun, CodeSession, Conversation, Message } from '../types';

export const baseName = (p: string) =>
  p
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() || p;
const same = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();
export const sameFolder = same;

export interface FolderGroup {
  folder: string;
  name: string;
  sessions: Conversation[];
}
/** By folder, the open one first, then the latest used. Pinned ones on top. `found`: sessions whose messages match. */
export function groupSessions(conversations: Conversation[], { query = '', found = new Set<string>(), archived = false, open = '' } = {}): FolderGroup[] {
  const words = query.trim().toLowerCase();
  const groups = new Map<string, FolderGroup>();
  if (open && !archived && !words) groups.set(open.toLowerCase(), { folder: open, name: baseName(open), sessions: [] });
  for (const c of conversations) {
    if (c.mode !== 'code' || c.agent_id || Boolean(c.archived) !== archived) continue;
    if (words && !`${c.title} ${c.folder || ''}`.toLowerCase().includes(words) && !found.has(c.id)) continue;
    const folder = c.folder || '';
    const key = folder.replace(/[\\/]+$/, '').toLowerCase();
    if (!groups.has(key)) groups.set(key, { folder, name: folder ? baseName(folder) : '', sessions: [] });
    groups.get(key)!.sessions.push(c);
  }
  const last = (g: FolderGroup) => g.sessions.reduce((m, c) => (c.updated_at > m ? c.updated_at : m), '');
  const list = [...groups.values()].sort(
    (a, b) => Number(!a.folder) - Number(!b.folder) || Number(same(b.folder, open)) - Number(same(a.folder, open)) || last(b).localeCompare(last(a))
  );
  for (const g of list) g.sessions.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at));
  // Two folders of the same name are told apart by the one they are in.
  const twice = list.filter((g) => g.folder && list.some((o) => o !== g && o.name === g.name));
  for (const g of twice) g.name = g.folder.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
  return list;
}

/** How many tests passed and failed, when the output says it in a known way. Never guessed. */
export function testCounts(output: string): { passed: number; failed: number } | null {
  const n = (re: RegExp, text = output) => {
    const all = [...text.matchAll(re)];
    return all.length ? all.reduce((sum, m) => sum + Number(m[1]), 0) : null;
  };
  // Vitest and Jest: « Tests  1 failed | 12 passed (13) », « Tests: 1 failed, 12 passed, 13 total ».
  const line = [...output.matchAll(/^\s*Tests:?\s+(.*(?:passed|failed).*)$/gm)].at(-1)?.[1];
  if (line) return { passed: n(/(\d+) passed/g, line) || 0, failed: n(/(\d+) failed/g, line) || 0 };
  // Node: « # pass 12 » or « ℹ pass 12 ».
  const pass = n(/^[#ℹ] pass (\d+)$/gm);
  if (pass !== null) return { passed: pass, failed: n(/^[#ℹ] fail (\d+)$/gm) || 0 };
  // Cargo: one line per group.
  const cargo = n(/^test result: \w+\. (\d+) passed/gm);
  if (cargo !== null) return { passed: cargo, failed: n(/^test result: .*?(\d+) failed/gm) || 0 };
  // Pytest: « ==== 1 failed, 12 passed in 0.5s ==== ».
  const py = [...output.matchAll(/^=+ (.*(?:passed|failed).*) in [\d.]+s.*=+$/gm)].at(-1)?.[1];
  if (py) return { passed: n(/(\d+) passed/g, py) || 0, failed: n(/(\d+) failed/g, py) || 0 };
  return null;
}

export interface Placed {
  changes: CodeChange[];
  runs: CodeRun[];
}
/** Under which message each card goes. `end`: made by the answer that is being written. */
export function placeCards(messages: Message[], session: CodeSession | null, streaming: boolean): Map<string, Placed> {
  const out = new Map<string, Placed>();
  if (!session || !messages.length) return out;
  const at = (key: string) => {
    if (!out.has(key)) out.set(key, { changes: [], runs: [] });
    return out.get(key)!;
  };
  const by = new Map<string, string>();
  for (const m of messages) for (const t of m.tool_calls || []) for (const id of String(t.output || '').match(/change_[0-9a-f-]{36}/g) || []) by.set(id, m.id);
  const lastUser = messages.filter((m) => m.role === 'user').at(-1);
  const place = (when: string, agent: boolean) => {
    // What the agent does comes before its answer is written down; what the user does, after the last message they saw.
    if (agent) {
      const answer = messages.find((m) => m.role === 'assistant' && m.created_at >= when);
      if (answer) return answer.id;
      if (streaming && lastUser && when >= lastUser.created_at) return 'end';
    }
    return (messages.filter((m) => m.created_at <= when).at(-1) || messages[0]).id;
  };
  for (const c of session.changes) if (c.status !== 'replaced') at(by.get(c.id) || place(c.at, c.author === 'agent')).changes.push(c);
  for (const r of session.runs) at(place(r.at, r.author === 'agent')).runs.push(r);
  return out;
}
