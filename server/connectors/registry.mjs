import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

export class ConnectorRegistry {
  constructor(db) {
    this.db = db;
  }

  listConnectors() {
    return this.db.db
      .prepare('SELECT * FROM connectors ORDER BY category ASC, name ASC')
      .all()
      .map((c) => ({
        ...c,
        enabled: Boolean(c.enabled),
        config: JSON.parse(c.config_json || '{}'),
        permissions: JSON.parse(c.permissions_json || '{}'),
      }));
  }

  updateConnector(id, patch) {
    const existing = this.db.db.prepare('SELECT * FROM connectors WHERE id = ?').get(id);
    if (!existing) throw new Error('Connecteur introuvable');
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        'UPDATE connectors SET enabled = ?, status = ?, config_json = ?, permissions_json = ?, updated_at = ? WHERE id = ?'
      )
      .run(
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled,
        patch.status ?? (patch.enabled ? 'connected' : existing.status),
        patch.config ? JSON.stringify(patch.config) : existing.config_json,
        patch.permissions ? JSON.stringify(patch.permissions) : existing.permissions_json,
        now,
        id
      );
    return this.listConnectors().find((c) => c.id === id);
  }

  async testConnector(id) {
    const conn = this.listConnectors().find((c) => c.id === id);
    if (!conn) throw new Error('Connecteur introuvable');
    try {
      if (id === 'web_search') {
        const res = await fetch('https://api.duckduckgo.com/?q=test&format=json', { signal: AbortSignal.timeout(3000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } else if (id === 'sqlite_inspector' && conn.config?.dbPath) {
        if (!fs.existsSync(conn.config.dbPath)) throw new Error('Fichier SQLite introuvable');
      }
      this.updateConnector(id, { status: 'connected', enabled: true });
      return { ok: true, message: `${conn.name} opérationnel.` };
    } catch (err) {
      this.updateConnector(id, { status: 'error' });
      return { ok: false, message: err.message };
    }
  }

  getActiveTools() {
    const active = this.listConnectors().filter((c) => c.enabled);
    const tools = [];

    for (const c of active) {
      if (c.id === 'filesystem') {
        tools.push(
          {
            name: 'connector_fs_read',
            source: 'connector:filesystem',
            description: 'Lire le contenu texte d’un fichier local.',
            inputSchema: {
              type: 'object',
              properties: { filePath: { type: 'string', description: 'Chemin absolu du fichier' } },
              required: ['filePath'],
            },
          },
          {
            name: 'connector_fs_list',
            source: 'connector:filesystem',
            description: 'Lister les fichiers et sous-dossiers d’un répertoire local.',
            inputSchema: {
              type: 'object',
              properties: { dirPath: { type: 'string', description: 'Chemin du dossier' } },
              required: ['dirPath'],
            },
          }
        );
      }
      if (c.id === 'shell') {
        tools.push({
          name: 'connector_shell_exec',
          source: 'connector:shell',
          description: 'Exécuter une commande terminal locale (PowerShell/Bash) et retourner stdout/stderr.',
          inputSchema: {
            type: 'object',
            properties: {
              command: { type: 'string', description: 'Commande à exécuter' },
              cwd: { type: 'string', description: 'Répertoire de travail optionnel' },
            },
            required: ['command'],
          },
        });
      }
      if (c.id === 'web_search') {
        tools.push({
          name: 'connector_web_search',
          source: 'connector:web_search',
          description: 'Effectuer une recherche web instantanée via DuckDuckGo.',
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string', description: 'Requête de recherche' } },
            required: ['query'],
          },
        });
      }
      if (c.id === 'http_rest') {
        tools.push({
          name: 'connector_http_fetch',
          source: 'connector:http_rest',
          description: 'Effectuer une requête HTTP/REST (GET/POST) vers une API ou un webhook.',
          inputSchema: {
            type: 'object',
            properties: {
              url: { type: 'string' },
              method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
              body: { type: 'string' },
            },
            required: ['url'],
          },
        });
      }
      if (c.id === 'sqlite_inspector') {
        tools.push({
          name: 'connector_sqlite_query',
          source: 'connector:sqlite_inspector',
          description: 'Exécuter une requête SQL SELECT sur la base SQLite configurée.',
          inputSchema: {
            type: 'object',
            properties: { sql: { type: 'string' } },
            required: ['sql'],
          },
        });
      }
    }
    return tools;
  }

  async executeTool(name, args) {
    if (name === 'connector_fs_read') {
      const content = fs.readFileSync(args.filePath, 'utf-8');
      return content.slice(0, 30000);
    }
    if (name === 'connector_fs_list') {
      const entries = fs.readdirSync(args.dirPath, { withFileTypes: true });
      return entries.slice(0, 100).map((e) => ({ name: e.name, isDir: e.isDirectory() }));
    }
    if (name === 'connector_shell_exec') {
      return new Promise((resolve) => {
        exec(args.command, { cwd: args.cwd || process.cwd(), timeout: 15000 }, (err, stdout, stderr) => {
          resolve({ exitCode: err ? err.code || 1 : 0, stdout: stdout.slice(0, 15000), stderr: stderr.slice(0, 5000) });
        });
      });
    }
    if (name === 'connector_web_search') {
      const res = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(args.query)}&format=json&no_html=1`);
      const data = await res.json();
      return {
        abstract: data.AbstractText,
        heading: data.Heading,
        url: data.AbstractURL,
        related: (data.RelatedTopics || []).slice(0, 6).map((t) => ({ text: t.Text, url: t.FirstURL })),
      };
    }
    if (name === 'connector_http_fetch') {
      const res = await fetch(args.url, {
        method: args.method || 'GET',
        headers: args.body ? { 'Content-Type': 'application/json' } : {},
        body: args.body || undefined,
      });
      const text = await res.text();
      return { status: res.status, body: text.slice(0, 15000) };
    }
    if (name === 'connector_sqlite_query') {
      const conn = this.listConnectors().find((c) => c.id === 'sqlite_inspector');
      if (!conn?.config?.dbPath) throw new Error('Chemin SQLite non configuré');
      const sdb = new DatabaseSync(conn.config.dbPath, { readOnly: true });
      const rows = sdb.prepare(args.sql).all();
      sdb.close();
      return rows.slice(0, 100);
    }
    throw new Error(`Outil connecteur inconnu: ${name}`);
  }
}
