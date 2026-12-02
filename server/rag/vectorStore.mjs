import crypto from 'node:crypto';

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

export class LocalRAGStore {
  constructor(db) {
    this.db = db;
  }

  ingestDocument({ projectId, filename, filePath = '', mimeType = 'text/plain', content }) {
    const now = new Date().toISOString();
    const docId = crypto.randomUUID();
    const chunks = chunkText(content);
    return this.db.tx(() => this._ingest({ docId, projectId, filename, filePath, mimeType, content, chunks, now }));
  }

  _ingest({ docId, projectId, filename, filePath, mimeType, content, chunks, now }) {

    this.db.db
      .prepare(
        'INSERT INTO project_documents (id, project_id, filename, file_path, mime_type, content, chunks_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(docId, projectId, filename, filePath, mimeType, content, chunks.length, now);

    const insertChunk = this.db.db.prepare(
      'INSERT INTO project_chunks (id, document_id, project_id, chunk_index, content, vector_json) VALUES (?, ?, ?, ?, ?, ?)'
    );

    chunks.forEach((chunk, idx) => {
      const vec = embedText(chunk);
      insertChunk.run(crypto.randomUUID(), docId, projectId, idx, chunk, JSON.stringify(vec));
    });

    return { id: docId, filename, chunksCount: chunks.length };
  }

  deleteDocument(docId) {
    this.db.db.prepare('DELETE FROM project_documents WHERE id = ?').run(docId);
  }

  queryProject(projectId, query, topK = 4) {
    if (!projectId || !query) return [];
    const qVec = embedText(query);
    const rows = this.db.db
      .prepare(
        `SELECT c.id, c.content, c.vector_json, d.filename
         FROM project_chunks c
         JOIN project_documents d ON d.id = c.document_id
         WHERE c.project_id = ?`
      )
      .all(projectId);

    const scored = rows.map((r) => {
      const vec = JSON.parse(r.vector_json);
      return {
        id: r.id,
        filename: r.filename,
        content: r.content,
        score: cosineSimilarity(qVec, vec),
      };
    });

    return scored
      .filter((s) => s.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}
