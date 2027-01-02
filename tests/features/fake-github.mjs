// A GitHub for the tests: the part of its API that OpenLab uses, and a real Git server that asks for the key.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tempDir } from '../security/helpers.mjs';

export const KEY = `github_pat_${'a1B2'.repeat(20)}`;
export const sh = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.t', ...args], { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The part of GitHub that is used here. */
export async function fakeGitHub() {
  const root = tempDir();
  const bare = path.join(root, 'moi', 'site.git');
  fs.mkdirSync(bare, { recursive: true });
  sh(bare, 'init', '-q', '--bare', '-b', 'main');
  sh(bare, 'config', 'http.receivepack', 'true');
  const seen = { api: [], git: [], prs: [], merged: null, checks: [{ id: 7, name: 'tests', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/x', app: { slug: 'github-actions' } }] };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const auth = req.headers.authorization || '';
    const json = (code, o) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(o)));
    if (url.pathname.startsWith('/github.com/')) {
      seen.git.push(auth);
      if (auth !== `basic ${Buffer.from(`x-access-token:${KEY}`).toString('base64')}` && auth !== `Basic ${Buffer.from(`x-access-token:${KEY}`).toString('base64')}`) return (res.writeHead(401), res.end());
      const cgi = spawn('git', ['http-backend'], { env: { PATH: process.env.PATH, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'moi', PATH_INFO: url.pathname.slice('/github.com'.length), QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] || '', CONTENT_LENGTH: String(body.length), ...(req.headers['content-encoding'] ? { HTTP_CONTENT_ENCODING: req.headers['content-encoding'] } : {}) } });
      const out = [];
      cgi.stdout.on('data', (c) => out.push(c));
      cgi.on('close', () => {
        const all = Buffer.concat(out);
        const end = all.indexOf('\r\n\r\n');
        const head = Object.fromEntries(all.subarray(0, end).toString().split('\r\n').map((l) => l.split(/: (.*)/)));
        res.writeHead(parseInt(head.Status || '200', 10), { 'Content-Type': head['Content-Type'] || '' });
        res.end(all.subarray(end + 4));
      });
      // A repository that is not there: Git stops before it has read what was asked.
      cgi.stdin.on('error', () => {});
      return cgi.stdin.end(body);
    }
    if (url.pathname === '/log') return (seen.api.push(['log', auth]), res.end('2026-12-30T10:00:00.0000000Z expected 2, got 3\n2026-12-30T10:00:01.0000000Z ##[error]Process completed with exit code 1.\n'));
    if (auth !== `Bearer ${KEY}`) return json(401, { message: 'Bad credentials' });
    seen.api.push([`${req.method} ${url.pathname}`, body.length ? JSON.parse(body) : null]);
    if (url.pathname === '/user') return json(200, { login: 'moi', email: 'secret@exemple.fr' });
    if (url.pathname === '/repos/moi/site') return json(200, { default_branch: 'main' });
    const branch = /^\/repos\/moi\/site\/branches\/(.+)$/.exec(url.pathname)?.[1];
    if (branch) {
      try {
        return json(200, { commit: { sha: sh(bare, 'rev-parse', '--verify', `refs/heads/${decodeURIComponent(branch)}`) } });
      } catch {
        return json(404, { message: 'Branch not found' });
      }
    }
    if (url.pathname.endsWith('/check-runs')) return json(200, { check_runs: seen.checks });
    if (url.pathname.endsWith('/actions/jobs/7/logs')) return (res.writeHead(302, { location: `${base}/log` }), res.end());
    if (url.pathname.endsWith('/reviews')) return json(200, [{ user: { login: 'alex' }, state: 'CHANGES_REQUESTED', body: 'Le titre manque.' }]);
    if (url.pathname.endsWith('/comments')) return json(200, [{ user: { login: 'alex' }, path: 'index.html', line: 3, body: 'Ici.' }]);
    if (url.pathname.endsWith('/merge')) return ((seen.merged = JSON.parse(body)), json(200, { merged: true }));
    if (url.pathname === '/repos/moi/site/pulls') {
      if (req.method === 'POST') {
        const p = JSON.parse(body);
        seen.prs.push({ number: 12, title: p.title, body: p.body, draft: p.draft, html_url: 'https://github.com/moi/site/pull/12', ref: p.head, head: {} });
        return json(201, seen.prs[0]);
      }
      return json(200, seen.prs.filter((p) => url.searchParams.get('head') === `moi:${p.ref}`).map((p) => ({ ...p, head: { sha: sh(bare, 'rev-parse', `refs/heads/${p.ref}`) } })));
    }
    if (req.method === 'PATCH') return (Object.assign(seen.prs[0], JSON.parse(body)), json(200, seen.prs[0]));
    return json(404, { message: 'Not Found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, bare, seen, close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}
