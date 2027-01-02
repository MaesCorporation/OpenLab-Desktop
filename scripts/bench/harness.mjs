// Which way of working suits a model: `node scripts/bench/harness.mjs --model venice:<id> --arms texte,natif,libre --tasks 20 --passes 1`
// Runs the real router, on real folders, with a cap in dollars that no call may cross. Results: one JSON line per run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reasoningLookup } from '../../server/ai/catalog.mjs';
import { PricingService } from '../../server/ai/pricing.mjs';
import { AIRouter } from '../../server/ai/router.mjs';
import { briefOf, mapOf } from '../../server/code/brief.mjs';
import { CodeTools, codeTools } from '../../server/code/tools.mjs';
import { LocalDB } from '../../server/db.mjs';
import { Outputs } from '../../server/harness/output.mjs';
import { TASKS } from './tasks.mjs';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : process.argv[i + 1];
};
const model = arg('model');
const arms = arg('arms', 'texte,natif,libre').split(',');
const tasks = TASKS.slice(Number(arg('from', 0)), Number(arg('from', 0)) + Number(arg('tasks', 20)));
const passes = Number(arg('passes', 1));
const cap = Number(arg('cap', 0.5));
const perRun = Number(arg('run', 0.02));
const level = arg('level', 'low');
const outFile = arg('out');
const width = Number(arg('width', 8));

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-bench-'));
const db = new LocalDB(home);
const base = arg('url', '');
if (base) db.upsertProvider({ id: 'local', name: 'local', type: 'openai-compat', base_url: base, api_key: '', enabled: true });
else db.upsertProvider({ id: 'venice', name: 'Venice AI', type: 'venice', base_url: 'https://api.venice.ai/api/v1', api_key: process.env.VENICE_API_KEY || 'proxy-injected', enabled: true });
const pricing = new PricingService(db);
const code = new CodeTools({ outputs: new Outputs(home) });
const roots = new Map();
const router = new AIRouter(db, (name, args, o) => code.execute(name, args, { root: roots.get(o.conversationId), access: 'write', owner: o.conversationId, signal: o.signal }), null, {
  resolvePrice: (p, m) => pricing.resolve(p, m),
  resolveMaxOutput: (p, m) => pricing.maxOutput(p, m),
  reasoningOf: reasoningLookup(pricing),
  // A provider that is busy says nothing of a model: waited for, much longer than a user would.
  waits: [3000, 10_000, 20_000, 40_000, 60_000],
});
router.auto = () => ({ decision: 'allow', reason: 'banc' });

let spent = 0;
async function one(task, arm, pass) {
  const id = `${arm}-${task.id}-${pass}`;
  const root = fs.mkdtempSync(path.join(home, 't-'));
  roots.set(id, root);
  for (const [f, t] of Object.entries(task.files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), t);
  }
  const free = arm === 'libre';
  const line = { model, arm, task: task.id, pass };
  const started = Date.now();
  try {
    const r = await router.streamChat({
      conversationId: id,
      messages: [{ role: 'user', content: task.prompt }],
      systemPrompt: free ? briefOf({ root, access: 'write' }) : '',
      tools: free ? codeTools() : [],
      strict: free ? null : { folder: root, map: mapOf(root), native: arm === 'natif' },
      fullModelId: model,
      temperature: 0.2,
      reasoningEffort: level,
      maxTurns: 25,
      maxTokens: 4000,
      maxCostUsd: Math.min(perRun, Math.max(1e-6, cap - spent)),
      toolLimits: free ? { together: true } : null,
      abortSignal: AbortSignal.timeout(600_000),
    });
    spent += r.cost.costUsd || 0;
    Object.assign(line, { end: r.ending || 'libre', trouble: r.trouble, rounds: r.rounds, calls: r.toolCalls.length, errors: r.toolCalls.filter((t) => t.isError).length, tokIn: r.usage.input, cache: r.usage.cacheRead, tokOut: r.usage.output, cost: r.cost.costUsd, format: r.exchanged.filter((m) => /^Your reply was not usable|^Your reply was cut/.test(m.content || '')).length });
  } catch (err) {
    spent += err.partial?.costUsd || 0;
    Object.assign(line, { end: 'erreur', error: String(err.message).slice(0, 200), cost: err.partial?.costUsd || 0 });
  }
  code.stop(id);
  line.ok = task.check(root);
  line.ms = Date.now() - started;
  fs.rmSync(root, { recursive: true, force: true });
  if (outFile) fs.appendFileSync(outFile, `${JSON.stringify(line)}\n`);
  return line;
}

// A run cut by the network or by a limit of the provider is not a failure of the model: it is left out, and run again.
const before = outFile && fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf-8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.model === model && x.end !== 'erreur') : [];
const queue = [];
const done = [];
for (let p = 1; p <= passes; p++)
  for (const t of tasks)
    for (const a of arms) {
      const old = before.find((x) => x.task === t.id && x.arm === a && x.pass === p);
      if (old) done.push(old);
      else queue.push([t, a, p]);
    }
await Promise.all(Array.from({ length: width }, async () => {
  while (queue.length && spent < cap) done.push(await one(...queue.shift()));
}));
const pct = (n, d) => (d ? Math.round((100 * n) / d) : 0);
for (const a of arms) {
  const l = done.filter((x) => x.arm === a && x.end !== 'erreur');
  const ok = l.filter((x) => x.ok).length;
  const p = ok / (l.length || 1);
  const sum = (k) => l.reduce((s, x) => s + (x[k] || 0), 0);
  const replies = sum('rounds');
  console.log(`${model} | ${a} | ${ok}/${l.length} = ${pct(ok, l.length)} % ± ${Math.round(196 * Math.sqrt((p * (1 - p)) / (l.length || 1)))} | format raté ${pct(sum('format'), replies)} % des réponses | ${done.filter((x) => x.arm === a && x.end === 'erreur').length} à refaire | ${(replies / (l.length || 1)).toFixed(1)} tours | cache ${pct(sum('cache'), sum('cache') + sum('tokIn'))} % | ${(sum('cost') / (ok || 1)).toFixed(5)} $ par réussite`);
}
console.log(`dépensé ${spent.toFixed(4)} $ sur ${cap} $`);
db.close();
fs.rmSync(home, { recursive: true, force: true });
process.exit(0);
