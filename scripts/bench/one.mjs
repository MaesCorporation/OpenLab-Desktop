// One task of the duel, done by OpenLab as it is in the application: `node one.mjs <url> <folder> <task> [strict|libre]`
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIRouter } from '../../server/ai/router.mjs';
import { briefOf, mapOf, namedFiles } from '../../server/code/brief.mjs';
import { CodeTools, codeTools } from '../../server/code/tools.mjs';
import { LocalDB } from '../../server/db.mjs';
import { Outputs } from '../../server/harness/output.mjs';
import { howToWork } from '../../server/models/facts.mjs';
import { TASKS } from './tasks.mjs';

const [, , url, root, id, asked = ''] = process.argv;
/** Or any other request, for a public benchmark (scripts/bench/neutral). */
const prompt = process.env.DUEL_PROMPT || TASKS.find((t) => t.id === id).prompt;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-one-'));
const db = new LocalDB(home);
db.upsertProvider({ id: 'local', name: 'local', type: 'openai-compat', base_url: url, api_key: 'x', enabled: true });
const code = new CodeTools({ outputs: new Outputs(home) });
const router = new AIRouter(db, (name, args, o) => code.execute(name, args, { root, access: 'write', owner: 'duel', signal: o.signal }), null, {});
router.auto = () => ({ decision: 'allow', reason: 'banc' });
// The name decides the way of working, as in the application. By default Gemma 4 26B-A4B: 26 billions, 4 active.
const way = howToWork({ id: process.env.DUEL_MODEL || 'google/gemma-4-26b-a4b-it', native: true }, asked);
const free = way.regime === 'libre';
const r = await router.streamChat({
  conversationId: 'duel',
  messages: [{ role: 'user', content: prompt }],
  systemPrompt: free ? briefOf({ root, access: 'write' }) : '',
  tools: free ? codeTools() : [],
  turnContext: free ? '' : await namedFiles({ root, text: prompt, read: (f) => code.execute('code_read_file', { path: f }, { root, access: 'read', owner: 'duel' }) }),
  strict: free ? null : { folder: root, map: mapOf(root), native: way.native },
  fullModelId: 'local:gemma',
  temperature: 0.2,
  maxTurns: Number(process.env.DUEL_TURNS) || 25,
  maxTokens: 4000,
  toolLimits: free ? { together: true } : null,
  abortSignal: AbortSignal.timeout((Number(process.env.DUEL_MINUTES) || 20) * 60_000),
});
console.log(way.regime, r.ending || '', r.text.slice(-300));
code.stop('duel');
db.close();
fs.rmSync(home, { recursive: true, force: true });
process.exit(0);
