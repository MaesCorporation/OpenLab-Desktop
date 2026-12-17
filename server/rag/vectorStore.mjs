import crypto from 'node:crypto';
import { isLocalOnly } from '../proactive/policy.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';

// Lightweight Embedded Local Vector RAG (Zero external server / zero Docker)
// Uses normalized TF-IDF + n-gram hashing embeddings (256-dim dense vector) + cosine similarity

const DIM = 256;

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

function hashToken(token) {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % DIM;
}

export function embedText(text) {
  const vec = new Float64Array(DIM);
  const tokens = tokenize(text);
  for (let i = 0; i < tokens.length; i++) {
    const idx = hashToken(tokens[i]);
    vec[idx] += 1;
    if (i + 1 < tokens.length) {
      const bigramIdx = hashToken(`${tokens[i]}_${tokens[i + 1]}`);
      vec[bigramIdx] += 0.7;
    }
  }
  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  const arr = [];
  for (let i = 0; i < DIM; i++) arr.push(Number((vec[i] / norm).toFixed(5)));
  return arr;
}

export function cosineSimilarity(a, b) {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export function chunkText(text, chunkSize = 900, overlap = 150) {
  const clean = (text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    const end = Math.min(clean.length, start + chunkSize);
    chunks.push(clean.slice(start, end));
    if (end === clean.length) break;
    start = end - overlap;
  }
  return chunks;
}

/** Normalize a dense vector (Ollama embeddings) for cosine similarity by dot product. */
function normalize(vec) {
  let n = 0;
  for (const v of vec) n += v * v;
  n = Math.sqrt(n) || 1;
  return vec.map((v) => v / n);
}

/**
 * Local RAG store. Embeddings:
 *  - 'hash'   : built-in, offline, deterministic (default, always available)
 *  - 'ollama' : semantic embeddings from a local Ollama model (setting `rag.embeddings`),
 *               with automatic fallback to 'hash' when Ollama is unavailable.
 * Each chunk records the kind of vector it holds; queries use the same kind.
 */
export class LocalRAGStore {
  constructor(db, { fetchImpl = fetch } = {}) {
    this.db = db;
    this.fetch = fetchImpl;
  }

  settings() {
    return { embeddings: 'hash', ollamaModel: 'nomic-embed-text', ...(this.db.getSetting('rag', {}) || {}) };
  }

  _ollamaUrl() {
    const p = this.db.listProviders().find((x) => x.type === 'ollama' && x.enabled);
    if (!p || (isLocalOnly(this.db) && !isPrivateHostUrl(p.base_url))) return null;
    return p.base_url.replace(/\/$/, '');
  }

  /** @returns {Promise<number[][]|null>} null when Ollama embeddings are unavailable */
  async _ollamaEmbed(texts) {
    const cfg = this.settings();
    const url = this._ollamaUrl();
    if (cfg.embeddings !== 'ollama' || !url) return null;
    try {
      const out = [];
      for (let i = 0; i < texts.length; i += 32) {
        const res = await this.fetch(`${url}/api/embed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: cfg.ollamaModel, input: texts.slice(i, i + 32) }),
          signal: AbortSignal.timeout(60_000),
        });
        if (!res.ok) return null;
        const json = await res.json();
        if (!Array.isArray(json.embeddings) || json.embeddings.length !== Math.min(32, texts.length - i)) return null;
        out.push(...json.embeddings.map(normalize));
      }
      return out;
    } catch {
      return null;
    }
  }

  /**
   * @param {object} p `replace`: id of the document whose text changes
   * @returns {Promise<{id:string, filename:string, chunksCount:number, embeddings:'hash'|'ollama', fallback:boolean}>}
   */
  async ingestDocument({ projectId, filename, filePath = '', mimeType = 'text/plain', content, replace = '', inContext = true }) {
    const now = new Date().toISOString();
    const docId = replace || crypto.randomUUID();
    const chunks = chunkText(content);
    const wanted = this.settings().embeddings;
    const dense = chunks.length ? await this._ollamaEmbed(chunks) : null;
    const kind = dense ? `ollama:${this.settings().ollamaModel}` : 'hash';
    const vectors = dense || chunks.map(embedText);

    this.db.tx(() => {
      if (replace) {
        this.db.db.prepare('UPDATE project_documents SET filename = ?, content = ?, chunks_count = ?, updated_at = ? WHERE id = ?').run(filename, content, chunks.length, now, docId);
        this.db.db.prepare('DELETE FROM project_chunks WHERE document_id = ?').run(docId);
      } else {
        this.db.db
          .prepare(
            'INSERT INTO project_documents (id, project_id, filename, file_path, mime_type, content, chunks_count, in_context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .run(docId, projectId, filename, filePath, mimeType, content, chunks.length, inContext ? 1 : 0, now, now);
      }
      this.db.logProject(projectId, replace ? 'document_changed' : 'document_added', filename, docId);
      const insertChunk = this.db.db.prepare(
        'INSERT INTO project_chunks (id, document_id, project_id, chunk_index, content, vector_json, embed_kind) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      chunks.forEach((chunk, idx) => insertChunk.run(crypto.randomUUID(), docId, projectId, idx, chunk, JSON.stringify(vectors[idx]), kind));
    });
    return { id: docId, filename, chunksCount: chunks.length, embeddings: dense ? 'ollama' : 'hash', fallback: wanted === 'ollama' && !dense };
  }

  deleteDocument(docId) {
    const d = this.db.db.prepare('SELECT project_id, filename FROM project_documents WHERE id = ?').get(docId);
    if (d) this.db.logProject(d.project_id, 'document_removed', d.filename, docId);
    this.db.db.prepare('DELETE FROM project_documents WHERE id = ?').run(docId);
  }

  /**
   * Top-k chunks of a project for `query`, scored with the vector kind each chunk was stored with.
   * @param {{all?:boolean}} [o] `all`: also the documents the user keeps away from the models
   */
  async queryProject(projectId, query, topK = 4, { all = false } = {}) {
    if (!projectId || !query) return [];
    const rows = this.db.db
      .prepare(
        `SELECT c.id, c.content, c.vector_json, c.embed_kind, c.document_id, d.filename
         FROM project_chunks c
         JOIN project_documents d ON d.id = c.document_id
         WHERE c.project_id = ? ${all ? '' : 'AND d.in_context != 0'}`
      )
      .all(projectId);
    if (!rows.length) return [];

    const kinds = new Set(rows.map((r) => r.embed_kind || 'hash'));
    const qVecs = { hash: embedText(query) };
    for (const k of kinds) {
      if (!k.startsWith('ollama:')) continue;
      const model = k.slice('ollama:'.length);
      const saved = this.settings();
      const prev = saved.ollamaModel;
      saved.ollamaModel = model;
      const url = this._ollamaUrl();
      try {
        const res = url
          ? await this.fetch(`${url}/api/embed`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ model, input: [query] }),
              signal: AbortSignal.timeout(15_000),
            })
          : null;
        if (res?.ok) {
          const json = await res.json();
          if (json.embeddings?.[0]) qVecs[k] = normalize(json.embeddings[0]);
        }
      } catch {
        // Ollama offline: chunks of that kind are skipped for this query
      }
      saved.ollamaModel = prev;
    }

    return rows
      .map((r) => {
        const kind = r.embed_kind || 'hash';
        const q = qVecs[kind];
        return q ? { id: r.id, document_id: r.document_id, filename: r.filename, content: r.content, score: cosineSimilarity(q, JSON.parse(r.vector_json)) } : null;
      })
      .filter((s) => s && s.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}
