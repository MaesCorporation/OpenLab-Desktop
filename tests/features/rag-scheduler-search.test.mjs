import { describe, it, expect } from 'vitest';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { extractDocumentText, detectKind } from '../../server/rag/extract.mjs';
import { LocalRAGStore } from '../../server/rag/vectorStore.mjs';
import { CronScheduler, parseNaturalSchedule, previewSchedule } from '../../server/scheduler/cron.mjs';
import { webSearch } from '../../server/connectors/websearch.mjs';
import { ConnectorRegistry } from '../../server/connectors/registry.mjs';
import { LocalDB } from '../../server/db.mjs';
import { startTestServer, rawRequest, appHeaders, tempDir } from '../security/helpers.mjs';

const require = createRequire(import.meta.url);

/** Minimal valid one-page PDF with a text line (xref offsets computed). */
function makePdf(text) {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Minimal DOCX built with JSZip (mammoth's own dependency). */
async function makeDocx(paragraphs) {
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('document extraction', () => {
  it('detects kinds', () => {
    expect(detectKind('a.PDF')).toBe('pdf');
    expect(detectKind('a.docx')).toBe('docx');
    expect(detectKind('notes.md')).toBe('text');
    expect(detectKind('image.png', 'image/png')).toBe('unknown');
  });
  it('extracts text from a PDF', async () => {
    const out = await extractDocumentText({ filename: 'r.pdf', dataBase64: makePdf('Rapport annuel OpenLab 2026').toString('base64') });
    expect(out.kind).toBe('pdf');
    expect(out.pages).toBe(1);
    expect(out.text).toContain('Rapport annuel OpenLab 2026');
  });
  it('extracts text from a DOCX', async () => {
    const buf = await makeDocx(['Premier paragraphe', 'Clause de confidentialité']);
    const out = await extractDocumentText({ filename: 'c.docx', dataBase64: buf.toString('base64') });
    expect(out.text).toContain('Premier paragraphe');
    expect(out.text).toContain('Clause de confidentialité');
  });
  it('rejects unsupported and corrupt files with clear errors', async () => {
    await expect(extractDocumentText({ filename: 'x.png', dataBase64: Buffer.from('x').toString('base64') })).rejects.toThrow(/Format non pris en charge/);
    await expect(extractDocumentText({ filename: 'x.pdf', dataBase64: Buffer.from('pas un pdf').toString('base64') })).rejects.toThrow(/PDF illisible/);
  });
  it('API: a PDF upload is indexed and searchable in the project knowledge base', async () => {
    const srv = await startTestServer();
    const proj = (await rawRequest(srv.base, { method: 'POST', path: '/api/projects', headers: appHeaders, body: { name: 'Docs' } })).json.project;
    const up = await rawRequest(srv.base, {
      method: 'POST',
      path: `/api/projects/${proj.id}/documents`,
      headers: appHeaders,
      body: { filename: 'budget.pdf', mimeType: 'application/pdf', dataBase64: makePdf('Le budget marketing est de 42000 euros').toString('base64') },
    });
    expect(up.status).toBe(200);
    expect(up.json.document).toMatchObject({ kind: 'pdf', pages: 1, embeddings: 'hash' });
    const hits = (await rawRequest(srv.base, { path: `/api/projects/${proj.id}/search?q=budget%20marketing`, headers: appHeaders })).json.results;
    expect(hits[0].filename).toBe('budget.pdf');
    expect(hits[0].content).toContain('42000');
    await srv.stop();
  });
});

describe('Ollama embeddings (optional) with automatic fallback', () => {
  it('uses Ollama /api/embed when configured, falls back to hash when offline', async () => {
    const calls = [];
    const ollama = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        const body = JSON.parse(b);
        calls.push(body);
        const vec = (t) => [t.includes('chat') ? 1 : 0, t.includes('chien') ? 1 : 0, 0.1];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ embeddings: body.input.map(vec) }));
      });
    });
    await new Promise((r) => ollama.listen(0, '127.0.0.1', r));
    const db = new LocalDB(tempDir());
    db.upsertProvider({ id: 'ollama', name: 'Ollama', type: 'ollama', base_url: `http://127.0.0.1:${ollama.address().port}`, enabled: true, config: { kind: 'local' } });
    db.setSetting('rag', { embeddings: 'ollama', ollamaModel: 'nomic-embed-text' });
    const proj = db.saveProject({ name: 'P' });
    const rag = new LocalRAGStore(db);
    const doc = await rag.ingestDocument({ projectId: proj.id, filename: 'a.txt', content: 'Le chat dort sur le canapé.' });
    expect(doc).toMatchObject({ embeddings: 'ollama', fallback: false });
    expect(calls[0]).toMatchObject({ model: 'nomic-embed-text' });
    expect(db.db.prepare('SELECT embed_kind FROM project_chunks').get().embed_kind).toBe('ollama:nomic-embed-text');
    const hits = await rag.queryProject(proj.id, 'mon chat', 2);
    expect(hits[0].filename).toBe('a.txt');

    await new Promise((r) => ollama.close(r));
    const doc2 = await rag.ingestDocument({ projectId: proj.id, filename: 'b.txt', content: 'Texte quand Ollama est arrêté.' });
    expect(doc2).toMatchObject({ embeddings: 'hash', fallback: true });
    expect((await rag.queryProject(proj.id, 'Ollama arrêté', 2))[0].filename).toBe('b.txt');
    db.close();
  });
});

describe('scheduler', () => {
  it.each([
    ['tous les jours à 9h', '0 9 * * *'],
    ['chaque lundi à 8h30', '30 8 * * 1'],
    ['du lundi au vendredi à 18h', '0 18 * * 1-5'],
    ['toutes les 15 minutes', '*/15 * * * *'],
    ['toutes les heures', '0 * * * *'],
    ['le 1er de chaque mois à 10h', '0 10 1 * *'],
    ['chaque mardi et jeudi à 7h', '0 7 * * 2,4'],
    ['chaque soir', '0 19 * * *'],
  ])('« %s » → %s', (fr, cron) => {
    expect(parseNaturalSchedule(fr).cron).toBe(cron);
  });

  it.each([
    ['every day at 9am', '0 9 * * *'],
    ['every monday at 8:30', '30 8 * * 1'],
    ['weekdays at 6 pm', '0 18 * * 1-5'],
    ['every 15 minutes', '*/15 * * * *'],
    ['hourly', '0 * * * *'],
    ['the 1st of every month at 10am', '0 10 1 * *'],
    ['every tuesday and thursday at 7am', '0 7 * * 2,4'],
    ['every evening', '0 19 * * *'],
  ])('English « %s » → %s', (en, cron) => {
    expect(parseNaturalSchedule(en).cron).toBe(cron);
  });

  it('does not guess what it does not understand', () => {
    expect(parseNaturalSchedule('quand il pleut')).toBeNull();
  });

  it('previews next runs in the task time zone, rejects invalid cron', () => {
    const p = previewSchedule('0 9 * * MON', 'Asia/Tokyo', 3);
    expect(p.ok).toBe(true);
    expect(p.nextRuns).toHaveLength(3);
    for (const iso of p.nextRuns) expect(new Date(iso).getUTCHours()).toBe(0); // 9h Tokyo = 0h UTC
    expect(previewSchedule('pas du cron').ok).toBe(false);
  });

  it('records run history, catches up a missed run once, and refuses invalid cron', async () => {
    const db = new LocalDB(tempDir());
    const runs = [];
    const sched = new CronScheduler(db, async (task) => {
      runs.push(task.id);
      return { text: 'rapport prêt', conversationId: 'c1', costUsd: 0.01 };
    });
    expect(() => sched.saveTask({ name: 'x', prompt: 'y', cron_expr: 'n importe quoi' })).toThrow(/invalide/);
    const t = sched.saveTask({ name: 'Veille', prompt: 'fais la veille', cron_expr: '0 * * * *', timezone: 'Europe/Paris', catch_up: true });
    expect(t).toMatchObject({ timezone: 'Europe/Paris', catch_up: true });
    expect(t.next_run_at).toBeTruthy();

    // Pretend OpenLab was closed for 3 hours: exactly one catch-up run.
    db.db.prepare('UPDATE scheduled_tasks SET last_run_at = ? WHERE id = ?').run(new Date(Date.now() - 3 * 3600_000).toISOString(), t.id);
    await sched.catchUp();
    expect(runs).toEqual([t.id]);
    await sched.catchUp();
    expect(runs).toEqual([t.id]);

    const history = sched.listRuns(t.id);
    expect(history[0]).toMatchObject({ status: 'success', trigger: 'catch-up', output: 'rapport prêt', conversation_id: 'c1', cost_usd: 0.01 });
    sched.stop();
    db.close();
  });
});

describe('web search', () => {
  const fakeFetch = (handler) => async (url, opts = {}) => {
    const { status = 200, json } = handler(String(url), opts);
    return { ok: status < 400, status, json: async () => json };
  };

  it('SearXNG: /search?format=json and a clear message when JSON is disabled', async () => {
    let seen;
    const out = await webSearch('openlab', { engine: 'searxng', searxngUrl: 'http://127.0.0.1:8888' }, {
      fetchImpl: fakeFetch((u) => ((seen = u), { json: { results: [{ title: 'T', url: 'https://x', content: 'C' }] } })),
    });
    expect(seen).toBe('http://127.0.0.1:8888/search?q=openlab&format=json');
    expect(out.results).toEqual([{ title: 'T', url: 'https://x', snippet: 'C' }]);
    await expect(webSearch('x', { engine: 'searxng', searxngUrl: 'http://h' }, { fetchImpl: fakeFetch(() => ({ status: 403 })) })).rejects.toThrow(/json/);
  });

  it('Brave: X-Subscription-Token header, web.results mapping', async () => {
    let headers;
    const out = await webSearch('q', { engine: 'brave', apiKey: 'BSA-key' }, {
      fetchImpl: fakeFetch((u, o) => ((headers = o.headers), { json: { web: { results: [{ title: 'B', url: 'https://b', description: 'D' }] } } })),
    });
    expect(headers['X-Subscription-Token']).toBe('BSA-key');
    expect(out.results[0]).toEqual({ title: 'B', url: 'https://b', snippet: 'D' });
  });

  it('Tavily: POST with Bearer, results[].content mapping', async () => {
    let req;
    const out = await webSearch('q', { engine: 'tavily', apiKey: 'tvly-key' }, {
      fetchImpl: fakeFetch((u, o) => ((req = { u, o }), { json: { results: [{ title: 'V', url: 'https://v', content: 'X' }] } })),
    });
    expect(req.u).toBe('https://api.tavily.com/search');
    expect(req.o.method).toBe('POST');
    expect(req.o.headers.Authorization).toBe('Bearer tvly-key');
    expect(JSON.parse(req.o.body)).toMatchObject({ query: 'q', search_depth: 'basic' });
    expect(out.results[0].snippet).toBe('X');
  });

  it('DuckDuckGo instant answers are labelled as limited', async () => {
    const out = await webSearch('q', { engine: 'duckduckgo' }, { fetchImpl: fakeFetch(() => ({ json: { Heading: 'H', AbstractText: 'A', AbstractURL: 'https://w' } })) });
    expect(out.note).toMatch(/pas un index du web/);
  });

  it('the search API key is encrypted at rest and never returned', () => {
    const dir = tempDir();
    const db = new LocalDB(dir);
    const reg = new ConnectorRegistry(db);
    reg.updateConnector('web_search', { config: { engine: 'brave', apiKey: 'BSA-SECRET-123' } });
    const pub = reg.listConnectors().find((c) => c.id === 'web_search');
    expect(pub.config).toMatchObject({ engine: 'brave', hasApiKey: true });
    expect(JSON.stringify(pub)).not.toContain('BSA-SECRET');
    expect(JSON.stringify(reg.listConnectors())).not.toContain('apiKeyEnc');
    const raw = new DatabaseSync(path.join(dir, 'openlab.sqlite'), { readOnly: true });
    const stored = raw.prepare("SELECT config_json FROM connectors WHERE id = 'web_search'").get().config_json;
    raw.close();
    expect(stored).not.toContain('BSA-SECRET');
    expect(reg._webSearchConfig().apiKey).toBe('BSA-SECRET-123');
    // Saving other fields keeps the key; an empty string removes it.
    reg.updateConnector('web_search', { config: { engine: 'tavily' } });
    expect(reg._webSearchConfig()).toMatchObject({ engine: 'tavily', apiKey: 'BSA-SECRET-123' });
    reg.updateConnector('web_search', { config: { engine: 'tavily', apiKey: '' } });
    expect(reg._webSearchConfig().apiKey).toBe('');
    expect(() => reg.updateConnector('web_search', { config: { engine: 'google' } })).toThrow(/inconnu/);
    db.close();
  });
});
