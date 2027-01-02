// GitHub from a session of code: the key of the user stays in the vault, goes to github.com only, and is never written in
// the folder, in an address nor in a command. A branch is pushed, a pull request opened, its checks and its reviews are
// read; it is merged only by a click of the user, who sees its number, and never by a model.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { cleanEnv } from '../harness/shell.mjs';
import { tr } from '../i18n.mjs';
import { isSecretFile } from '../security/auto.mjs';
import { freshFolder } from './folders.mjs';
import { secretsIn } from './secrets.mjs';

const run = promisify(execFile);
const SECRET = 'code:github';
const fail = (status, message) => Object.assign(new Error(message), { status });
const NAME = /^[A-Za-z0-9](?:[\w.-]{0,98}\w)?$/;
/** Written by GitHub itself, by AWS, by a tool of cryptography…: never in a repository. */
const KEYS = /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{40,}|sk-(?:ant-|proj-|or-)?[\w-]{32,}|AKIA[0-9A-Z]{16}|xox[baprs]-[\w-]{20,})\b|-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/;

const ON_GITHUB = /^(?:https?:\/\/(?:[^@/]*@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/i;

/** `owner/name` of an address of GitHub, or ''. */
export function repoOf(address) {
  const m = /^(?:https?:\/\/(?:[^@/]*@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(String(address || '').trim());
  return m && NAME.test(m[1]) && NAME.test(m[2]) ? `${m[1]}/${m[2]}` : '';
}

/** Offered to a model when the folder has a Git and GitHub is connected. No tool merges. */
export function githubTools({ access = 'write' } = {}) {
  const none = { type: 'object', properties: {} };
  const tools = [
    {
      name: 'code_github_state',
      description: tr('GitHub, pour la branche en cours : pull request, vérifications (avec la fin du journal de celles qui échouent), relectures et commentaires.', 'GitHub, for the current branch: pull request, checks (with the end of the log of those that fail), reviews and comments.'),
      inputSchema: none,
    },
  ];
  if (access !== 'write') return tools;
  return [
    ...tools,
    {
      name: 'code_github_push',
      description: tr('Envoyer sur GitHub les commits de la branche en cours. Refusé sur la branche principale : fais une branche avec git.', 'Send the commits of the current branch to GitHub. Refused on the main branch: make a branch with git.'),
      inputSchema: none,
    },
    {
      name: 'code_github_pr',
      description: tr('Ouvrir la pull request de la branche en cours, en brouillon, ou changer son titre et son texte. La fusion est faite par l’utilisateur.', 'Open the pull request of the current branch, as a draft, or change its title and text. The user is the one who merges.'),
      inputSchema: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string', description: tr('Ce qui change et pourquoi, en Markdown', 'What changes and why, in Markdown') } }, required: ['title', 'body'] },
    },
  ];
}

export class GitHub {
  /**
   * @param {{db:object, fetchImpl?:typeof fetch, api?:string, web?:string, localOnly?:()=>boolean, base?:string}} p
   *   `base`: where what is cloned goes, ~/OpenLab by default. `api` and `web`: replaced by the tests, which have a GitHub of their own
   */
  constructor({ db, fetchImpl = (...a) => fetch(...a), api = 'https://api.github.com', web = 'https://github.com', localOnly = () => false, base }) {
    Object.assign(this, { db, fetchImpl, api, web, localOnly, base });
  }

  account() {
    const connected = Boolean(this.db.getSecret(SECRET));
    return { connected, login: connected ? this.db.getSetting('codeGithub', {})?.login || '' : '' };
  }

  async connect(token) {
    const t = String(token || '').trim();
    if (!/^[\w-]{20,300}$/.test(t)) throw fail(400, tr('Ce n’est pas une clé GitHub.', 'This is not a GitHub key.'));
    const { login } = await this._ask('/user', { token: t });
    this.db.setSecret(SECRET, t);
    this.db.setSetting('codeGithub', { login: String(login || '').slice(0, 60) });
    return this.account();
  }

  disconnect() {
    this.db.setSecret(SECRET, '');
    this.db.setSetting('codeGithub', {});
    return this.account();
  }

  _token() {
    const t = this.db.getSecret(SECRET);
    if (!t) throw fail(409, tr('GitHub n’est pas connecté : l’utilisateur le connecte dans le panneau de la session, onglet « Changements ».', 'GitHub is not connected: the user connects it in the panel of the session, “Changes” tab.'));
    return t;
  }

  async _ask(at, { method = 'GET', body, token = this._token(), text = false } = {}) {
    if (this.localOnly()) throw fail(403, tr('Mode local uniquement : GitHub est coupé.', 'Local-only mode: GitHub is off.'));
    let res = await this.fetchImpl(`${this.api}${at}`, {
      method,
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'OpenLab', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    }).catch((e) => {
      throw fail(502, tr(`GitHub ne répond pas (${e.message}).`, `GitHub does not answer (${e.message}).`));
    });
    // A log is kept elsewhere: asked there without the key.
    if (text && res.status >= 300 && res.status < 400) {
      const to = res.headers.get('location') || '';
      if (!to.startsWith('https://') && !to.startsWith(this.api)) return '';
      res = await this.fetchImpl(to, { signal: AbortSignal.timeout(30_000) });
    }
    if (text) return res.ok ? res.text() : '';
    const out = await res.json().catch(() => ({}));
    if (res.ok) return out;
    const said = [out.message, ...(out.errors || []).map((e) => e.message)].filter(Boolean).join(' · ').slice(0, 300);
    if (res.status === 401) throw fail(409, tr('GitHub refuse cette clé : elle est fausse, ou elle a expiré.', 'GitHub refuses this key: it is wrong, or it has expired.'));
    if (res.status === 403) throw fail(403, tr(`GitHub refuse : ${said}. La clé n’a peut-être pas ce droit.`, `GitHub refuses: ${said}. The key may not have this right.`));
    if (res.status === 404) throw fail(404, tr('Introuvable sur GitHub, ou la clé n’y a pas accès.', 'Not found on GitHub, or the key has no access to it.'));
    throw fail(res.status === 409 || res.status === 405 ? 409 : 422, `GitHub : ${said || res.status}`);
  }

  /** Git with the key, for the address of GitHub alone. No program of the repository runs meanwhile: it would see the key. */
  async _git(cwd, args, { token = '', timeout = 300_000 } = {}) {
    if (this.localOnly()) throw fail(403, tr('Mode local uniquement : GitHub est coupé.', 'Local-only mode: GitHub is off.'));
    const set = [
      ['core.hooksPath', '/dev/null'],
      ['core.fsmonitor', 'false'],
      ['credential.helper', ''],
      ['protocol.ext.allow', 'never'],
      ['http.sslVerify', 'true'],
      [`http.${this.web}/.sslVerify`, 'true'],
      ...(token ? [[`http.${this.web}/.extraheader`, ''], [`http.${this.web}/.extraheader`, `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`]] : []),
    ];
    const env = cleanEnv(process.env, { GIT_CONFIG_COUNT: String(set.length), ...Object.fromEntries(set.flatMap(([k, v], i) => [[`GIT_CONFIG_KEY_${i}`, k], [`GIT_CONFIG_VALUE_${i}`, v]])) });
    try {
      return (await run('git', args, { cwd, env, timeout, maxBuffer: 100_000_000, windowsHide: true })).stdout;
    } catch (err) {
      const said = String(err.stderr || err.message).trim();
      if (err.code === 'ENOENT') throw fail(400, tr('Git n’est pas installé sur cet ordinateur.', 'Git is not installed on this computer.'));
      if (/non-fast-forward|fetch first|\[rejected\]/.test(said)) throw fail(409, tr('La branche a avancé sur GitHub : mettez-la d’abord à jour ici.', 'The branch moved on GitHub: update it here first.'));
      if (/Authentication failed|could not read Username|403|not found/i.test(said)) throw fail(403, tr('GitHub refuse : ce dépôt n’existe pas, ou la clé n’y a pas accès.', 'GitHub refuses: this repository does not exist, or the key has no access to it.'));
      throw fail(400, said.slice(0, 600));
    }
  }

  async repos() {
    const list = await this._ask('/user/repos?sort=pushed&per_page=50');
    return { repos: list.map((r) => ({ name: r.full_name, private: r.private === true })) };
  }

  /** Into ~/OpenLab, under its own name. A public repository needs no key. */
  async clone(address) {
    const repo = repoOf(address);
    if (!repo) throw fail(400, tr('Écrivez propriétaire/dépôt, ou son adresse sur github.com.', 'Write owner/repository, or its address on github.com.'));
    const to = freshFolder(repo.split('/')[1], this.base ? { base: this.base } : {}).path;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const there = fs.existsSync(to);
    try {
      await this._git(path.dirname(to), ['clone', '--quiet', '--', `${this.web}/${repo}.git`, to], { token: this.db.getSecret(SECRET) });
    } catch (err) {
      if (!there) fs.rmSync(to, { recursive: true, force: true });
      throw err;
    }
    return { path: to, repo };
  }

  /** The repository of this folder, its branch, and where it goes. */
  async _where(root) {
    const git = (args) => this._git(root, args, { timeout: 30_000 }).then((s) => s.trim(), () => '');
    const [remote, branch, head] = await Promise.all([git(['remote', 'get-url', 'origin']), git(['branch', '--show-current']), git(['rev-parse', 'HEAD'])]);
    const repo = ON_GITHUB.test(remote) || remote.startsWith(`${this.web}/`) ? repoOf(remote.startsWith(`${this.web}/`) ? remote.slice(this.web.length + 1) : remote) : '';
    return { repo, branch, head };
  }

  async _need(root) {
    const at = await this._where(root);
    if (!at.repo) throw fail(409, tr('Ce dossier ne vient pas de GitHub.', 'This folder does not come from GitHub.'));
    if (!at.branch) throw fail(409, tr('Aucune branche n’est ouverte ici.', 'No branch is open here.'));
    const info = await this._ask(`/repos/${at.repo}`);
    return { ...at, base: info.default_branch, how: info.allow_merge_commit !== false ? 'merge' : info.allow_squash_merge !== false ? 'squash' : 'rebase' };
  }

  async _pr({ repo, branch }) {
    const [pr] = await this._ask(`/repos/${repo}/pulls?state=open&per_page=1&head=${encodeURIComponent(`${repo.split('/')[0]}:${branch}`)}`);
    return pr || null;
  }

  /**
   * @param {{logs?:boolean}} [o] with the end of the log of what failed: for the model
   * @returns {Promise<{repo:string, branch:string, base:string, sent:boolean, pr:object|null, checks:object[], reviews:object[]}>}
   */
  async state(root, { logs = false } = {}) {
    const at = await this._where(root);
    if (!at.repo || !at.branch) return { ...at, base: '', sent: false, pr: null, checks: [], reviews: [] };
    const { base } = await this._need(root);
    const ref = await this._ask(`/repos/${at.repo}/branches/${encodeURIComponent(at.branch)}`).catch((e) => {
      if (e.status === 404) return null;
      throw e;
    });
    const sha = ref?.commit?.sha || '';
    const [pr, runs] = await Promise.all([this._pr(at), sha ? this._ask(`/repos/${at.repo}/commits/${sha}/check-runs?per_page=100`) : { check_runs: [] }]);
    const checks = (runs.check_runs || []).map((c) => ({ id: c.id, name: c.name, state: c.status !== 'completed' ? 'running' : ['success', 'neutral', 'skipped'].includes(c.conclusion) ? 'ok' : 'failed', url: c.html_url || '', ours: c.app?.slug === 'github-actions' }));
    let reviews = [];
    if (pr) {
      const [whole, lines] = await Promise.all([this._ask(`/repos/${at.repo}/pulls/${pr.number}/reviews?per_page=50`), this._ask(`/repos/${at.repo}/pulls/${pr.number}/comments?per_page=50`)]);
      reviews = [
        ...whole.filter((r) => r.body || r.state !== 'COMMENTED').map((r) => ({ who: r.user?.login || '', state: String(r.state || '').toLowerCase(), body: String(r.body || '').slice(0, 3000) })),
        ...lines.map((c) => ({ who: c.user?.login || '', state: 'comment', file: c.path, line: c.line || c.original_line || 0, body: String(c.body || '').slice(0, 3000) })),
      ];
    }
    if (logs)
      for (const c of checks.filter((x) => x.state === 'failed' && x.ours).slice(0, 3)) {
        const all = await this._ask(`/repos/${at.repo}/actions/jobs/${c.id}/logs`, { text: true }).catch(() => '');
        c.log = all.replace(/^\S+Z /gm, '').split(/\n(?=##\[error\]Process completed)/)[0].slice(-6000);
      }
    return {
      repo: at.repo,
      branch: at.branch,
      base,
      sent: Boolean(sha) && sha === at.head,
      pr: pr && { number: pr.number, title: pr.title, url: pr.html_url, draft: pr.draft === true, head: pr.head?.sha || '' },
      checks: checks.map(({ id: _id, ours: _ours, ...c }) => c),
      reviews,
    };
  }

  /** What would leave with this branch and must not: a file of keys, a key of the folder, a key anyone recognises. */
  async _look(root, { repo, base }, token) {
    let from = '';
    try {
      await this._git(root, ['fetch', '--quiet', '--no-tags', `${this.web}/${repo}.git`, base], { token });
      from = 'FETCH_HEAD..';
    } catch (err) {
      if (err.status !== 400) throw err; // an empty repository has no such branch
    }
    const files = (await this._git(root, ['log', '--name-only', '--format=', `${from}HEAD`])).split('\n').filter(Boolean);
    const secret = files.find(isSecretFile);
    if (secret) throw fail(422, tr(`Rien n’est parti : ${secret} contient des clés, et il est dans les commits. Retirez-le des commits, et mettez-le dans .gitignore.`, `Nothing was sent: ${secret} holds keys, and it is in the commits. Take it out of the commits, and put it in .gitignore.`));
    const text = await this._git(root, ['log', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--format=', `${from}HEAD`]);
    const known = secretsIn(root).filter((s) => s.length >= 8);
    let file = '';
    for (const line of text.split('\n')) {
      if (line.startsWith('+++ ')) file = line.slice(6);
      else if (line.startsWith('+') && (KEYS.test(line) || known.some((s) => line.includes(s))))
        throw fail(422, tr(`Rien n’est parti : une clé est écrite dans ${file}. Retirez-la aussi des commits d’avant.`, `Nothing was sent: a key is written in ${file}. Take it out of the earlier commits too.`));
    }
    if (/^\S.*filter=lfs/m.test(fs.existsSync(path.join(root, '.gitattributes')) ? fs.readFileSync(path.join(root, '.gitattributes'), 'utf-8') : ''))
      throw fail(422, tr('Ce dépôt a de gros fichiers (Git LFS) : poussez-le depuis le terminal.', 'This repository has big files (Git LFS): push it from the terminal.'));
  }

  /** Never by force. `sure`: the user agreed to send to the main branch itself. */
  async push(root, { sure = false } = {}) {
    const token = this._token();
    const at = await this._need(root);
    if (at.branch === at.base && !sure) throw fail(409, tr(`« ${at.base} » est la branche principale : faites d’abord une branche.`, `“${at.base}” is the main branch: make a branch first.`));
    if (!at.head) throw fail(409, tr('Aucun commit à envoyer.', 'No commit to send.'));
    await this._look(root, at, token);
    await this._git(root, ['push', '--quiet', '--no-verify', `${this.web}/${at.repo}.git`, `HEAD:refs/heads/${at.branch}`], { token });
    // Followed from now on, so that Git counts what is left to send.
    await this._git(root, ['update-ref', `refs/remotes/origin/${at.branch}`, at.head]);
    await this._git(root, ['branch', '--quiet', `--set-upstream-to=origin/${at.branch}`]).catch(() => {});
    return this.state(root);
  }

  /** What others sent on the same branch: only when nothing has to be merged by hand. */
  async update(root) {
    const token = this._token();
    const at = await this._need(root);
    await this._git(root, ['fetch', '--quiet', '--no-tags', `${this.web}/${at.repo}.git`, `refs/heads/${at.branch}`], { token });
    await this._git(root, ['merge', '--ff-only', '--quiet', 'FETCH_HEAD']).catch(() => {
      throw fail(409, tr('Vos commits et ceux de GitHub se croisent : fusionnez-les dans le terminal, ou demandez-le dans la discussion.', 'Your commits and those of GitHub cross: merge them in the terminal, or ask for it in the conversation.'));
    });
    return this.state(root);
  }

  async openPr(root, { title, body = '', draft = true }) {
    const t = String(title || '').trim().slice(0, 250);
    if (!t) throw fail(400, tr('Donnez un titre.', 'Give a title.'));
    const at = await this._need(root);
    if (at.branch === at.base) throw fail(409, tr(`« ${at.base} » est la branche principale : faites d’abord une branche.`, `“${at.base}” is the main branch: make a branch first.`));
    const text = String(body || '').slice(0, 60_000);
    if (KEYS.test(`${t}\n${text}`) || secretsIn(root).some((s) => s.length >= 8 && `${t}\n${text}`.includes(s))) throw fail(422, tr('Une clé est écrite dans ce texte : rien n’est parti.', 'A key is written in this text: nothing was sent.'));
    const pr = await this._pr(at);
    if (pr) await this._ask(`/repos/${at.repo}/pulls/${pr.number}`, { method: 'PATCH', body: { title: t, body: text } });
    else await this._ask(`/repos/${at.repo}/pulls`, { method: 'POST', body: { title: t, body: text, head: at.branch, base: at.base, draft: draft !== false } });
    return this.state(root);
  }

  /** A click of the user, on a pull request they were shown: its number and its last commit must still be the same. */
  async merge(root, { number, head }) {
    const at = await this._need(root);
    const pr = await this._pr(at);
    if (!pr || pr.number !== Number(number) || !head || pr.head?.sha !== head) throw fail(409, tr('Cette pull request a changé depuis : relisez-la avant de la fusionner.', 'This pull request has changed since: read it again before merging it.'));
    if (pr.draft) throw fail(409, tr('C’est encore un brouillon : marquez-la prête sur GitHub avant.', 'It is still a draft: mark it ready on GitHub first.'));
    await this._ask(`/repos/${at.repo}/pulls/${pr.number}/merge`, { method: 'PUT', body: { sha: head, merge_method: at.how } });
    return { merged: pr.number, ...(await this.state(root)) };
  }

  /** The tools of the model. */
  async execute(name, args, { root, access }) {
    if (!root) throw new Error(tr('Aucun dossier n’est ouvert pour cette discussion.', 'No folder is open for this conversation.'));
    if (name === 'code_github_state') return this.state(root, { logs: true });
    if (access !== 'write') throw new Error(tr('Ce dossier est ouvert en lecture seule.', 'This folder is open for reading only.'));
    if (name === 'code_github_push') return this.push(root);
    if (name === 'code_github_pr') return this.openPr(root, { title: args.title, body: args.body });
    throw new Error(`Outil inconnu: ${name}`);
  }
}
