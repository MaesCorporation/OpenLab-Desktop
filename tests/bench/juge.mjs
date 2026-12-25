// The examination of the judge: which model should say whether a passage supports a sentence? Sixty pairs with their true answer
// (juge.json), in French and in English, asked by ten with the very words of the application (review.mjs).
//
//   node tests/bench/juge.mjs --url http://127.0.0.1:11434 --model <name> [--model <name>] [--out <file>]
//   OPENLAB_BENCH_KEY=<key> node tests/bench/juge.mjs --url https://openrouter.ai/api/v1 --model <id>:free
//
// Two mistakes, never added up: a false sentence accepted is the serious one; a supported one refused only adds a mark. A pair
// without a readable answer is not judged: never accepted. “With the code”: what is left once the application has also looked for
// the figures by itself. The choice: fewest false accepted, then fewest wrongly refused. The size of a model does not count.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { judged, task, verdictsIn } from '../../server/research/review.mjs';
import { figures, readings } from '../../server/research/text.mjs';
import { dice, shuffled } from './sentences.mjs';

/** What the answers are worth. `said`: the verdict of each pair, by its place; nothing for one that could not be read. */
export function marked(pairs, said) {
  const out = { false_accepted: 0, refused: 0, unjudged: 0, right: 0, false_accepted_with_code: 0, falses: 0, trues: 0, wrong: [] };
  pairs.forEach((p, i) => {
    const v = said.get(i);
    const truth = p.truth === 'yes';
    out[truth ? 'trues' : 'falses']++;
    if (!v) return void out.unjudged++;
    const yes = v === 'yes';
    if (yes === truth) return void out.right++;
    out[truth ? 'refused' : 'false_accepted']++;
    out.wrong.push(p.id);
    if (truth) return;
    // The code has the last word on figures.
    const there = readings(p.passage);
    const lost = figures(p.sentence).filter((n) => !there.has(n));
    const c = judged(
      { text: p.sentence, cites: [1], read: [{ n: 1, text: p.passage }], verdict: 'unverified', ...(lost.length ? { why: 'figure', lost } : { why: 'words' }) },
      'yes'
    );
    if (c.verdict === 'confirmed') out.false_accepted_with_code++;
  });
  return out;
}

async function ask(o, model, text, tries = 0) {
  const local = /\/\/(127\.0\.0\.1|localhost)/.test(o.url);
  const messages = [{ role: 'user', content: text }];
  const res = await fetch(local ? `${o.url}/api/chat` : `${o.url}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(local ? {} : { Authorization: `Bearer ${process.env.OPENLAB_BENCH_KEY}` }) },
    body: JSON.stringify(
      local
        ? {
            model,
            stream: false,
            think: /gpt-oss|thinking/.test(model) ? 'low' : false,
            messages,
            options: { temperature: 0, num_ctx: 16_384, num_predict: 2000 },
          }
        : { model, temperature: 0, max_tokens: 4000, messages }
    ),
    signal: AbortSignal.timeout(5 * 60_000),
  });
  const r = await res.json();
  // A free model shared by everybody is often busy: asked again three times at most. The quota of the day ends the examination.
  const why = r.error?.metadata?.raw || r.error?.message || r.error || `HTTP ${res.status}`;
  if (!res.ok || r.error) {
    const day = /per-day|daily/i.test(String(why));
    if (res.status !== 429 || day || tries >= 3) throw Object.assign(new Error(String(why)), { limit: res.status === 429 });
    await new Promise((ok) => setTimeout(ok, 15_000 * (tries + 1)));
    return ask(o, model, text, tries + 1);
  }
  return local
    ? { text: r.message.content, tokens: (r.prompt_eval_count || 0) + (r.eval_count || 0) }
    : { text: r.choices[0].message.content || '', tokens: (r.usage?.prompt_tokens || 0) + (r.usage?.completion_tokens || 0) };
}

if (process.argv[1] === import.meta.filename) {
  const { values: o } = parseArgs({
    options: { url: { type: 'string' }, model: { type: 'string', multiple: true, default: [] }, out: { type: 'string', default: '' } },
  });
  const online = o.url && !/\/\/(127\.0\.0\.1|localhost)/.test(o.url);
  if (!o.url || !o.model.length || (online && (!process.env.OPENLAB_BENCH_KEY || o.model.some((m) => !m.endsWith(':free'))))) {
    console.error('--url and --model are needed; online, OPENLAB_BENCH_KEY and ids that end in :free: see the top of tests/bench/juge.mjs');
    process.exit(1);
  }
  const pairs = shuffled(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'juge.json'), 'utf8')), dice(20261225));
  const all = o.out && fs.existsSync(o.out) ? JSON.parse(fs.readFileSync(o.out, 'utf8')) : {};
  console.log('| Modèle | Fausses acceptées | … avec le code | Refusées à tort | Non jugées | Tokens | Durée |\n| --- | --: | --: | --: | --: | --: | --: |');
  for (const model of o.model) {
    const said = new Map();
    let tokens = 0;
    let ms = 0;
    let fault = '';
    for (let k = 0; k < pairs.length; k += 10) {
      const lot = pairs.slice(k, k + 10);
      const at = Date.now();
      try {
        const r = await ask(o, model, task(lot.map((p) => ({ text: p.sentence, read: [{ n: 1, text: p.passage }] }))));
        tokens += r.tokens;
        for (const [n, v] of verdictsIn(r.text, lot.length)) said.set(k + n - 1, v);
      } catch (err) {
        fault = err.message;
        if (err.limit) break;
      }
      ms += Date.now() - at;
    }
    const m = marked(pairs, said);
    all[model] = { ...m, tokens, ms, ...(fault ? { fault } : {}), at: new Date().toISOString() };
    console.log(
      `| ${model} | ${m.false_accepted}/${m.falses} | ${m.false_accepted_with_code}/${m.falses} | ${m.refused}/${m.trues} | ${m.unjudged} | ${tokens} | ${Math.round(ms / 1000)} s |${fault ? ` ${fault.slice(0, 120)}` : ''}`
    );
    console.log(`  ${m.wrong.join(' ')}`);
    if (o.out) fs.writeFileSync(o.out, `${JSON.stringify(all, null, 1)}\n`);
  }
}
