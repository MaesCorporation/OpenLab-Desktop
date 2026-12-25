// One agent alone, that searches by itself and then answers: the chat of the application, with its real tools and its real cost.
// What a team has to beat, when nobody finds the pages for the model.
//
//   OPENLAB_E2E_BINARY=<application> node tests/bench/own.mjs --url http://127.0.0.1:11434 --model <name> --out <folder>
//
//   --case, --file, --timeout  as in run.mjs.
//   --again    reads the answers of --out again, without any model: after a correction of this file.
//
// The documents of a question are given in the message. The addresses it cites become numbers, and the text its tools gave back
// is kept beside the answer (<case>.pages.json), so that judge.mjs reads it like the others.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { factsFound } from './sentences.mjs';

const here = import.meta.dirname;
const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    out: { type: 'string' },
    case: { type: 'string', default: '' },
    file: { type: 'string', default: '' },
    timeout: { type: 'string', default: '15' },
    again: { type: 'boolean', default: false },
  },
});
if (!o.model || !o.out || (!o.again && (!o.url || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')))) {
  console.error('OPENLAB_E2E_BINARY, --url, --model and --out are needed: see the top of tests/bench/own.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY || '.');
const { Driver, sleep } = await import('../e2e/driver.mjs');
const { databaseFile } = JSON.parse(fs.readFileSync(path.join(here, '../../openlab.config.json'), 'utf8'));
const from = path.resolve(o.file || path.join(here, 'cases.json'));
const wanted = o.case.split(',').filter(Boolean);
const cases = JSON.parse(fs.readFileSync(from, 'utf8')).filter((c) => !wanted.length || wanted.includes(c.id));

const TASK = `Cherche toi-même sur le web ce qu’il faut pour répondre (sauf si la réponse est dans les documents donnés), ouvre les pages utiles, puis écris un rapport court.
- Cite chaque fait important avec l’adresse exacte de sa source entre crochets, ainsi : [https://…]. Pour un document donné : [Document 1]. N’invente ni source, ni chiffre, ni lien.
- Écris le rapport en quatre parties, avec ces titres : « ## En bref » (la réponse, en trois phrases au plus), « ## Ce qui est établi », « ## Estimations et avis », « ## Ce qu’on ne sait pas ».
- Écris le rapport dans ta réponse, pas dans un fichier. Ne pose pas de question : personne ne répondra.`;

/** Every address in what the tools gave back, with the text that came with it. */
function pagesIn(calls, pages) {
  const add = (url, title, body) => {
    const key = String(url)
      .replace(/[#].*$/, '')
      .replace(/\/$/, '');
    const old = pages.find((x) => x.url === key);
    if (!old) pages.push({ n: pages.length + 1, kind: 'web', title: title || key, url: key, snippet: '', content: body || '' });
    else if (body && !old.content.includes(body)) old.content += `\n${body}`;
  };
  const walk = (x) => {
    if (typeof x === 'string' && /^\s*[{[]/.test(x))
      try {
        return walk(JSON.parse(x));
      } catch {
        return;
      }
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    if (/^https?:/.test(x.url || ''))
      add(
        x.url,
        x.title,
        Object.entries(x)
          .filter(([k, v]) => typeof v === 'string' && !['url', 'title'].includes(k))
          .map(([, v]) => v)
          .join('\n')
      );
    Object.values(x).forEach((v) => typeof v === 'object' && walk(v));
  };
  for (const c of calls) {
    const said = c.result ?? c.output ?? '';
    // The browser gives a page as text: “Onglet 2 — title — address”, then what is on it.
    const seen = typeof said === 'string' && /^Onglet \d+ — (.*) — (https?:\S+)$/m.exec(said);
    if (seen) add(seen[2], seen[1], said.slice(seen.index + seen[0].length).replace(/\[e\d+\]\s*/g, ''));
    else walk(said);
  }
}

/** The report as the others are: numbers for its addresses, the same titles. What came before the first title is its thinking aloud. */
function readable(raw, pages) {
  const numberOf = (url) => pages.find((x) => x.url === url.replace(/[#].*$/, '').replace(/[/.,;]+$/, ''))?.n;
  // An address that no tool gave back keeps its place, with a number that leads nowhere: it was invented.
  let made = 900;
  const report = raw
    .replace(/^#{1,4}\s*(?:#+\s*)?\**\s*(En bref|Ce qui est établi|Estimations et avis|Ce qu[’']on ne sait pas)\**.*$/gim, '## $1')
    .replace(/^[^]*?(?=^## )/m, '')
    .replace(/\[Documents? ?(\d+)[^\]]*\]/gi, '[$1]')
    .replace(/\[[^\]\n]*\]\((https?:[^)\s]+)\)|\[(https?:[^\]\s]+)\]|(https?:[^\s\])]+)/g, (_m, a, b, d) => `[${numberOf(a || b || d) ?? made++}]`);
  return { report, invented: made - 900 };
}

async function run(c) {
  const app = new Driver();
  const out = { case: c.id, question: c.question, model: o.model, at: new Date().toISOString(), ended: 'error', status: 'failed' };
  const started = Date.now();
  const pages = [];
  try {
    await app.start();
    await app.welcome();
    const saved = await app.api('/api/providers', { id: 'bench', name: 'Bench', type: 'ollama', base_url: o.url, enabled: true, config: { kind: 'local' } });
    if (saved.error) throw new Error(saved.error);
    const docs = (c.documents || []).map((name) => ({ name, content: fs.readFileSync(path.join(path.dirname(from), 'documents', name), 'utf8') }));
    docs.forEach((d) => pages.push({ n: pages.length + 1, kind: 'document', title: d.name, url: '', snippet: '', content: d.content }));
    const content = `${c.question}\n\n${docs.map((d, i) => `# Document ${i + 1} : ${d.name}\n${d.content}\n\n`).join('')}# Ce qu’on te demande\n${TASK}`;
    const body = JSON.stringify({ content, model: `bench:${o.model}`, reasoningEffort: 'none', executionMode: 'Auto', mode: 'chat' });
    const asked = Date.now();
    // The answer is a stream: kept in the page, and looked at from time to time.
    await app.ev(
      `window.__said = ''; fetch('/api/chat/send', { method: 'POST', headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret(), 'Content-Type': 'application/json' }, body: ${JSON.stringify(body)} }).then((r) => r.text()).then((t) => (window.__said = t), (e) => (window.__said = 'data: ' + JSON.stringify({ type: 'error', error: String(e) }))); true`
    );
    let said = '';
    while (!said && Date.now() - asked < Number(o.timeout) * 60_000) {
      await sleep(2000);
      said = await app.ev('window.__said');
    }
    const events = said
      .split('\n')
      .filter((l) => l.startsWith('data: '))
      .map((l) => JSON.parse(l.slice(6)));
    const done = events.find((e) => e.type === 'done')?.message;
    if (!done) throw new Error(events.find((e) => e.type === 'error')?.error || 'timeout');
    const file = fs.readdirSync(app.profile, { recursive: true }).find((f) => path.basename(f) === databaseFile);
    const db = new DatabaseSync(path.join(app.profile, file), { readOnly: true });
    const calls = JSON.parse(
      db.prepare("SELECT tool_calls_json AS t FROM messages WHERE role = 'assistant' ORDER BY created_at DESC LIMIT 1").get()?.t || '[]'
    );
    const used = db
      .prepare('SELECT COUNT(*) AS calls, SUM(tokens_in + tokens_cache_read + tokens_cache_write) AS tokens_in, SUM(tokens_out) AS tokens_out FROM usage_logs')
      .get();
    db.close();
    pagesIn(calls, pages);
    Object.assign(out, {
      ended: 'finished',
      status: 'done',
      tools: calls.map((x) => x.name || x.function?.name),
      measure: { ...used, ms: Date.now() - asked },
      raw: done.content,
      calls,
      ...readable(done.content, pages),
    });
  } catch (err) {
    out.error = String(err.message || err);
  } finally {
    await app.dispose().catch((err) => console.error(`  profile left behind: ${err.message}`));
  }
  return { out: { ...out, wall_ms: Date.now() - started }, pages };
}

function again(c) {
  const file = path.join(o.out, `${c.id}.json`);
  const out = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const pages = (c.documents || []).map((name, i) => ({
    n: i + 1,
    kind: 'document',
    title: name,
    url: '',
    snippet: '',
    content: fs.readFileSync(path.join(path.dirname(from), 'documents', name), 'utf8'),
  }));
  if (out?.raw) {
    pagesIn(out.calls, pages);
    Object.assign(out, readable(out.raw, pages));
  }
  return { out, pages };
}

fs.mkdirSync(o.out, { recursive: true });
const kept = fs.existsSync(path.join(o.out, 'summary.json')) ? JSON.parse(fs.readFileSync(path.join(o.out, 'summary.json'), 'utf8')) : {};
const summary = kept.model === o.model ? kept.cases : {};
for (const c of cases) {
  const { out, pages } = await (o.again ? again(c) : run(c));
  if (!out) continue;
  fs.writeFileSync(path.join(o.out, `${c.id}.json`), `${JSON.stringify(out, null, 2)}\n`);
  fs.writeFileSync(path.join(o.out, `${c.id}.pages.json`), `${JSON.stringify(pages, null, 2)}\n`);
  summary[c.id] = {
    ended: out.ended,
    status: out.status,
    ...out.measure,
    read: pages.length,
    invented: out.invented,
    ...(c.must ? { found: factsFound(out.report || '', c.must), musts: c.must.length } : {}),
    report_chars: out.report?.length ?? 0,
    ...(out.error ? { error: out.error } : {}),
  };
  console.log(`${c.id} ${JSON.stringify(summary[c.id])}`);
  fs.writeFileSync(path.join(o.out, 'summary.json'), `${JSON.stringify({ model: o.model, team: 'own', at: out.at, cases: summary }, null, 2)}\n`);
}
