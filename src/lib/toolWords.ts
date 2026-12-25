// What an agent may do with a tool, in one of three words: forbidden, ask me, always. Its level of freedom gives the usual
// answer; what is written here is only what differs from it.
import type { Agent, FreedomLevel, ToolRule } from '../types';

export type Holder = Pick<Agent, 'tools' | 'perms' | 'freedom' | 'execution_mode'>;
export type ToolWord = 'no' | 'ask' | 'always';

/** They only read: the level "ask before acting" leaves them free. */
export const READERS = ['connector_web_search', 'connector_sqlite_query'];

const has = (d: Holder, id: string) => d.tools === null || d.tools.includes(id);
const ruleWord = (r: ToolRule | undefined) => (typeof r === 'object' ? r.rule : r || '');

/** What happens for real, whatever gave it: the tool taken away, its own rule, or the level of freedom. */
export function toolWord(d: Holder, id: string): ToolWord {
  const word = ruleWord(d.perms[id]);
  if (!has(d, id) || word === 'deny') return 'no';
  if (word === 'ask' || word === 'read') return 'ask';
  if (READERS.includes(id)) return word === 'always' || d.execution_mode !== 'Demander' ? 'always' : 'ask';
  if (d.freedom.level === 'read') return 'ask';
  return word === 'always' || d.freedom.level === 'free' ? 'always' : 'ask';
}
/** It reads and nothing else: its level says so, or its rule. */
export const readsOnly = (d: Holder, id: string) => !READERS.includes(id) && (d.freedom.level === 'read' || ruleWord(d.perms[id]) === 'read');

/** The least that says it: nothing is written when the level of freedom already gives this answer. */
export function withTool(d: Holder, id: string, word: ToolWord, known: string[]): Partial<Holder> {
  const { [id]: _, ...rest } = d.perms;
  if (word === 'no') return d.tools === null ? { perms: { ...rest, [id]: 'deny' } } : { tools: d.tools.filter((t) => t !== id), perms: rest };
  const tools = d.tools === null || d.tools.includes(id) ? d.tools : [...d.tools.filter((t) => known.includes(t) || !t.startsWith('mcp__')), id];
  const plain = { ...d, tools, perms: rest };
  if (toolWord(plain, id) === word) return { tools, perms: rest };
  return { tools, perms: { ...rest, [id]: word === 'ask' ? 'ask' : { rule: 'always', hosts: [], folders: [], until: '' } } };
}

/** The preset in use, or 'custom' as soon as one tool has a rule of its own. */
export const presetOf = (d: Holder): FreedomLevel | 'custom' => (Object.keys(d.perms).length || d.execution_mode === 'Demander' ? 'custom' : d.freedom.level);

