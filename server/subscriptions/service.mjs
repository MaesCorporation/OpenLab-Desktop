// The subscriptions of the user: found, installed in one click, signed in by their own program, then used in a conversation
// that a person drives. Never by an agent, a task or another device, never replaced by a paid key.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanEnv } from '../harness/shell.mjs';
import { withAttachments } from '../ai/attachments.mjs';
import { withTurn } from '../harness/prefix.mjs';
import { downloadFile } from '../engine/download.mjs';
import { Trace } from '../ai/trace.mjs';
import { shortDiff } from '../code/diff.mjs';
import { testsIn } from '../code/testresult.mjs';
import { tr } from '../i18n.mjs';
import { carriesSecret, isSecretFile } from '../security/auto.mjs';
import { isPathInside } from '../security/paths.mjs';
import { Acp, AUTH_REQUIRED, ownPlaces } from './acp.mjs';
import { SUBSCRIPTIONS } from './catalog.mjs';
import { given, ours, OwnTools } from './tools.mjs';

const FRESH = 5 * 60_000;
const IDLE = 15 * 60_000;
const SIGN_IN = 10 * 60_000;
/** A program of 300 MB, read for the first time by an antivirus. */
const FIRST_START = 60_000;
const told = ({ why, command = '' }) => Object.assign(new Error(why), { command }); // for the user to do, before anything is installed
const KEY = () => tr('Ce programme est connecté avec une clé API, qui est facturée. Connectez-le avec votre abonnement.', 'This program is signed in with an API key, which is billed. Sign it in with your subscription.');
const fail = (status, message, code = '') => Object.assign(new Error(message), { status, code });
const text = (v, max) => String(v ?? '').slice(0, max);

export const isSubscription = (modelId) => String(modelId || '').startsWith('sub-');

/** Options can come in groups. */
const choices = (o) => (o?.options || []).flatMap((x) => (Array.isArray(x.options) ? x.options : [x])).filter((x) => typeof x?.value === 'string');
const optionOf = (list, category) => (list || []).find((o) => o.category === category && o.type === 'select');
const LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
/** « gemini-3.5-pro-high » and its brothers are one model with a level. */
const SUFFIX = /[-_ ](minimal|low|medium|high|xhigh|max)$/i;
export function modelsOf(options) {
  const model = optionOf(options, 'model');
  const own = choices(optionOf(options, 'thought_level')).map((x) => x.value).filter((v) => LEVELS.includes(v));
  const by = new Map();
  // A model that asks for credits on top of the subscription would be a bill nobody expects.
  for (const c of choices(model).filter((x) => !/requires? (?:usage credits|extra usage)/i.test(x.description || ''))) {
    const suffix = own.length ? null : SUFFIX.exec(c.value);
    const id = suffix ? c.value.slice(0, suffix.index) : c.value;
    const named = text(c.name || c.value, 80);
    const m = by.get(id) || { id, name: suffix ? named.replace(SUFFIX, '').replace(/\s*\((?:minimal|low|medium|high|xhigh|max)\)$/i, '') : named, levels: own, values: {} };
    if (suffix) {
      m.levels = [...m.levels, suffix[1].toLowerCase()];
      m.values[suffix[1].toLowerCase()] = c.value;
    } else m.values[''] = c.value;
    by.set(id, m);
  }
  return [...by.values()];
}

/** What the program says of what is left. Nothing said, nothing shown. */
export function quotaOf(status) {
  const pool = (status?.pools || []).find((p) => (p.meters || []).some((m) => typeof m.usedPercent === 'number'));
  if (!pool) return null;
  return { state: text(pool.state, 20), meters: pool.meters.filter((m) => typeof m.usedPercent === 'number').slice(0, 3).map((m) => ({ label: text(m.label || m.window || '', 40), used: Math.round(m.usedPercent), resetsAt: text(m.resetsAt, 40) })) };
}
const OVER = /usage.?limit|quota|rate.?limit|too many requests|credits/i;

export class Subscriptions {
  /**
   * @param {{db:object, dataDir:string, node:string, authorize:(p:object)=>Promise<{allowed:boolean, reason?:string}>, localOnly?:()=>boolean, secrets?:()=>string[],
   *   onChange?:()=>void, fetchImpl?:typeof fetch, list?:object[], download?:object, temp?:()=>string[], fileOf?:(id:string)=>string}} p `temp`: where the system keeps its temporary files; `fileOf`: a joined file as it was given, '' when it was not kept
   */
  constructor({ db, dataDir, node, authorize, localOnly = () => false, secrets = () => [], onChange = () => {}, fetchImpl = (...a) => fetch(...a), list = SUBSCRIPTIONS, download = {}, temp = tempFolders, fileOf = () => '' }) {
    Object.assign(this, { db, node, authorize, localOnly, secrets, onChange, fetchImpl, list, download, temp, fileOf, dataDir });
    this.dir = path.join(dataDir, 'subscriptions');
    this.states = new Map(); // id -> { state, why, at }
    this.jobs = new Map(); // id -> { abort, received, total, step }
    this.own = new OwnTools();
    this.open = new Map(); // `${id} ${conversation}` -> { acp, session, … }
  }

  _spec(id) {
    const s = this.list.find((x) => x.id === id);
    if (!s) throw fail(404, tr('Abonnement inconnu.', 'Unknown subscription.'));
    if (s.blocked) throw fail(403, s.blocked());
    return s;
  }
  _dir(s) {
    return path.join(this.dir, s.id);
  }
  _runOf(s) {
    return s.run(this._dir(s), this.node);
  }
  _models(id) {
    return this.db.getSetting('subscriptionModels', {})?.[id] || [];
  }
  _state(id, state, why = '', more = {}) {
    this.states.set(id, { state, why, ...more, at: Date.now() });
    this.onChange();
  }

  /** Looked at quietly: is it there, is it signed in. Nothing is downloaded, and no question is asked to a model. */
  async _look(s) {
    const run = this._runOf(s);
    const theirs = s.theirs?.();
    if (!run) return s.theirs && !theirs ? { state: 'connect', ...s.missing() } : { state: 'install', why: '' };
    const signed = await this._signed(s, run.status);
    if (signed === 'yes') return { state: this._models(s.id).length ? 'ready' : 'connect', why: '' };
    if (signed === 'key') return { state: 'connect', why: KEY() };
    // Too slow to answer this time: what was known stays true.
    if (signed === 'mute') return { state: this._models(s.id).length ? 'ready' : 'connect', why: '' };
    return { state: this._models(s.id).length ? 'expired' : 'connect', why: '', ...s.signIn?.(theirs) };
  }

  /** For the catalogue. @returns {Promise<object[]>} */
  async all({ fresh = false } = {}) {
    return Promise.all(
      this.list.map(async (s) => {
        const base = { id: s.id, name: s.name, by: s.by, source: s.source || '', more: s.more || '', version: s.version || '', theirs: Boolean(s.theirs) };
        if (s.blocked) return { ...base, state: 'unavailable', why: s.blocked(), models: [] };
        if (this.localOnly()) return { ...base, state: 'unavailable', why: tr('Mode local uniquement.', 'Local-only mode.'), models: [] };
        const job = this.jobs.get(s.id);
        if (job) return { ...base, state: job.step, why: '', received: job.received, total: job.total, models: [] };
        let now = this.states.get(s.id);
        if (!now || (Date.now() - now.at > FRESH) || (fresh && now.state !== 'quota')) this.states.set(s.id, (now = { ...(await this._look(s)), at: Date.now() }));
        const models = now.state === 'ready' || now.state === 'quota' ? this._models(s.id) : [];
        return { ...base, state: now.state, why: now.why, command: now.command || '', checkedAt: now.checkedAt || 0, quota: now.quota || null, models: models.map(({ id, name, levels }) => ({ id: `${s.id}:${id}`, name, levels })) };
      })
    );
  }

  /** What one click would download: said before. */
  async plan(id) {
    const s = this._spec(id);
    if (this._runOf(s)) return { files: [], total: 0 };
    const files = await s.files({ platform: process.platform, arch: process.arch, fetchImpl: this.fetchImpl });
    if (!files) throw fail(409, tr('Pas de version pour cet ordinateur.', 'No version for this computer.'));
    return { files: files.map((f) => ({ name: f.name, url: f.url, size: f.size, sha512: f.sha512 })), total: files.reduce((n, f) => n + f.size, 0) };
  }

  /** Downloads, checks, then signs in. Cut or cancelled, what came is kept to go on from there. */
  start(id) {
    const s = this._spec(id);
    if (this.localOnly()) throw fail(403, tr('Mode local uniquement.', 'Local-only mode.'));
    if (this.jobs.has(id)) return;
    const job = { abort: new AbortController(), received: 0, total: 0, step: this._runOf(s) ? 'connecting' : 'installing' };
    this.jobs.set(id, job);
    this.onChange();
    job.done = this._go(s, job)
      .then(
        () => ({ state: 'ready', why: '' }),
        async (e) => {
          const { state } = await this._look(s).catch(() => ({ state: 'install' }));
          // Said with its hour: the same words twice would look like a button that does nothing.
          return job.abort.signal.aborted ? { state, why: '' } : { state: state === 'install' && 'command' in e ? 'connect' : state, why: text(e.message, 600), command: e.command || '', checkedAt: Date.now() };
        }
      )
      .then(({ state, why, ...more }) => {
        this.jobs.delete(id);
        this._state(id, state, why, more);
      });
  }
  cancel(id) {
    this.jobs.get(id)?.abort.abort();
  }

  async _go(s, job) {
    const { signal } = job.abort;
    const theirs = s.theirs?.();
    if (s.theirs) {
      if (!theirs) throw told(s.missing());
      const version = await versionOf(theirs);
      if (!version) throw told({ why: tr(`Un programme a été trouvé, mais il ne démarre pas : ${theirs}. Réinstallez-le avec cette commande.`, `A program was found, but it does not start: ${theirs}. Install it again with this command.`), command: s.missing().command });
      if (!recent(version, s.least)) throw told({ why: tr(`Votre version ${version.join('.')} est trop ancienne : il faut ${s.least.join('.')} ou plus. Mettez-la à jour avec cette commande.`, `Your version ${version.join('.')} is too old: ${s.least.join('.')} or later is needed. Update it with this command.`), command: s.missing().command });
      // Asked before anything is downloaded.
      await this._must(s, theirs);
    }
    if (!this._runOf(s)) {
      const files = await s.files({ platform: process.platform, arch: process.arch, fetchImpl: this.fetchImpl });
      if (!files) throw new Error(tr('Pas de version pour cet ordinateur.', 'No version for this computer.'));
      job.total = files.reduce((n, f) => n + f.size, 0);
      const dir = this._dir(s);
      fs.mkdirSync(dir, { recursive: true });
      let before = 0;
      for (const f of files) {
        const archive = path.join(dir, `${f.to.replaceAll('/', '_')}.download`);
        let last = 0;
        await downloadFile({ ...this.download, url: f.url, dest: archive, size: f.size, sha512: Buffer.from(f.sha512, 'base64').toString('hex'), signal, fetchImpl: this.fetchImpl, onProgress: (n) => ((job.received = before + n), Date.now() - last > 500 && ((last = Date.now()), this.onChange())) });
        before += f.size;
        // Made aside, then put in place at once: a cut never leaves half a program.
        const fresh = path.join(dir, `${f.to.replaceAll('/', '_')}.new`);
        fs.rmSync(fresh, { recursive: true, force: true });
        fs.mkdirSync(fresh, { recursive: true });
        if (f.as) fs.renameSync(archive, path.join(fresh, f.as));
        else await unpack(archive, fresh, f.strip);
        if (process.platform !== 'win32') for (const n of fs.readdirSync(fresh)) if (fs.statSync(path.join(fresh, n)).isFile()) fs.chmodSync(path.join(fresh, n), 0o755);
        fs.rmSync(path.join(dir, f.to), { recursive: true, force: true });
        fs.mkdirSync(path.dirname(path.join(dir, f.to)), { recursive: true });
        fs.renameSync(fresh, path.join(dir, f.to));
        fs.rmSync(archive, { force: true });
      }
      if (!this._runOf(s)) throw new Error(tr('Le programme reçu est incomplet.', 'The program received is incomplete.'));
    }
    signal.throwIfAborted();
    job.step = 'connecting';
    this.onChange();
    const { acp } = this._spawn(s, this._empty('catalogue'));
    const stop = () => acp.close();
    signal.addEventListener('abort', stop, { once: true });
    try {
      await acp.start();
      if ((await this._signed(s)) !== 'yes') {
        if (s.theirs) await this._must(s, theirs);
        if (!acp.auth.includes(s.auth)) throw new Error(tr('Ce programme ne propose pas la connexion de l’abonnement.', 'This program does not offer the sign-in of the subscription.'));
        // Its own page opens in the browser, and it keeps what it receives: nothing comes here.
        await acp.request('authenticate', { methodId: s.auth }, { timeout: SIGN_IN }).catch(() => {
          throw new Error(tr('La connexion n’a pas abouti. Réessayez : la page de connexion s’ouvre dans votre navigateur.', 'The sign-in did not go through. Try again: the sign-in page opens in your browser.'));
        });
        if ((await this._signed(s)) !== 'yes') throw new Error(tr('La connexion n’a pas abouti.', 'The sign-in did not go through.'));
      }
      const { sessionId, configOptions } = await acp.request('session/new', { cwd: this._empty('catalogue'), mcpServers: [] });
      const models = modelsOf(configOptions);
      if (!models.length) throw new Error(tr('Aucun modèle proposé par cet abonnement.', 'No model offered by this subscription.'));
      this.db.setSetting('subscriptionModels', { ...this.db.getSetting('subscriptionModels', {}), [s.id]: models });
      if (acp.can.sessionCapabilities?.close) await acp.request('session/close', { sessionId }, { timeout: 5000 }).catch(() => {});
    } finally {
      signal.removeEventListener('abort', stop);
      acp.close();
    }
  }
  /** Asked to the program itself, by its own command. What it prints can hold an address: read here, never kept. */
  _signed(s, status = this._runOf(s).status, timeout = 15_000) {
    const env = cleanEnv(process.env, ownPlaces());
    return new Promise((resolve) => execFile(status[0], status.slice(1), { env, timeout, windowsHide: true }, (err, out, e) => resolve(s.signed({ code: err ? 1 : 0, output: `${out}${e}` }))));
  }

  /** The program of the user, signed in by them: or what to do is said. */
  async _must(s, theirs) {
    const signed = await this._signed(s, s.status(theirs), FIRST_START);
    if (signed === 'no') throw told(s.signIn(theirs));
    if (signed === 'key') throw told({ why: KEY() });
    if (signed === 'mute') throw told({ why: tr(`${s.by} est trouvé, mais n’a pas dit s’il est connecté. Réessayez dans une minute.`, `${s.by} was found, but did not say whether it is signed in. Try again in a minute.`) });
  }

  /** The programs OpenLab installed go away. The account stays signed in for the user's own program. */
  remove(id) {
    const s = this._spec(id);
    this.cancel(id);
    for (const [k, o] of this.open) if (k.startsWith(`${id} `)) o.acp.close();
    fs.rmSync(this._dir(s), { recursive: true, force: true });
    const { [id]: _gone, ...rest } = this.db.getSetting('subscriptionModels', {}) || {};
    this.db.setSetting('subscriptionModels', rest);
    this.states.delete(id);
    this.onChange();
  }

  /** A folder with nothing in it: a conversation that has none is not given one of the user. */
  _empty(name) {
    const dir = path.join(this.dir, 'empty', String(name).replace(/[^\w-]/g, '_').slice(0, 80));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** Joined files, copied where its tools can read them: the data of OpenLab stay closed to it. */
  _joined(conversationId) {
    return path.join(this.temp()[0], `openlab-${String(conversationId).replace(/[^\w-]/g, '_').slice(0, 80)}`);
  }
  async _places(conversationId, messages) {
    const places = new Map();
    for (const a of messages.flatMap((m) => m.attachments || [])) {
      const from = this.fileOf(a.id);
      if (!from) continue;
      const dir = path.join(this._joined(conversationId), String(a.id).slice(0, 8));
      const to = path.join(dir, path.basename(a.name).replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').slice(-120) || 'fichier');
      if (!fs.existsSync(to)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        await fs.promises.copyFile(from, to);
      }
      places.set(a.id, to);
    }
    return places;
  }

  _spawn(s, cwd) {
    const run = this._runOf(s);
    if (!run) throw fail(409, tr(`${s.name} n’est pas installé : ouvrez le choix du modèle.`, `${s.name} is not installed: open the choice of the model.`));
    const o = { live: null };
    o.acp = new Acp({
      command: run.command,
      cwd,
      env: run.env,
      onUpdate: (session, u) => session === o.session && o.live?.(u),
      onAsk: (method, params) => (method === 'session/request_permission' ? this._permission(o, params) : null),
      onNote: (method, params) => {
        if (method === 'quota/status_update') this._quota(s, params);
      },
    });
    return o;
  }

  _quota(s, status) {
    const quota = quotaOf(status);
    const now = this.states.get(s.id);
    if (!quota || !now) return;
    this.states.set(s.id, { ...now, quota, ...(quota.state === 'exhausted' ? { state: 'quota', at: Date.now() } : {}) });
    this.onChange();
  }

  /** Its questions go through the rules of the conversation, as if one of the tools of OpenLab had been called. */
  async _permission(o, { toolCall = {}, options = [] }) {
    const pick = (kind) => options.find((x) => x.kind === kind)?.optionId;
    const no = () => (pick('reject_once') || pick('reject_always') ? { outcome: { outcome: 'selected', optionId: pick('reject_once') || pick('reject_always') } } : { outcome: { outcome: 'cancelled' } });
    if (!o.rules) return no();
    // Refused by a rule: said in the trace, and to the program, which would otherwise believe that its user said no.
    const because = (why) => {
      o.why.set(toolCall.toolCallId, why);
      if (o.acp.steers) this._tell(o, `[${tr('OpenLab, règle automatique, pas l’utilisateur', 'OpenLab, an automatic rule, not the user')}] ${why}`).catch(() => {});
      return no();
    };
    const known = { ...o.calls?.get(toolCall.toolCallId), ...Object.fromEntries(Object.entries(toolCall).filter(([, v]) => v !== undefined && v !== null)) };
    // One of ours: its own rules are applied when it is called, with what it really does.
    if (ours(known) && pick('allow_once')) return { outcome: { outcome: 'selected', optionId: pick('allow_once') } };
    const { name, args } = asTool(known);
    const { folder, mode, conversationId, signal } = o.rules;
    const reads = READS.has(name);
    if (mode === 'Plan' && !reads) return because(tr('Mode Plan : rien n’est changé ni lancé. Décris l’action dans le plan.', 'Plan mode: nothing is changed nor run. Describe the action in the plan.'));
    const files = (known.locations || []).map((l) => l.path).concat(known.kind === 'search' ? known.rawInput?.path : []).filter((p) => typeof p === 'string').map((p) => path.resolve(o.cwd, p));
    if (WRITES.has(name) || name === 'code_shell') {
      if (!folder) return because(tr('Aucun dossier n’est ouvert ici. Donne ce que tu crées en entier dans ta réponse (une page complète en HTML s’affiche à côté), ou propose à l’utilisateur de choisir un dossier.', 'No folder is open here. Give what you make whole in your answer (a complete HTML page is shown beside it), or offer the user to choose a folder.'));
      if (folder.access !== 'write') return because(tr('Ce dossier est ouvert en lecture seule.', 'This folder is open for reading only.'));
    }
    // Everything can be read without a question, except the secrets and the data of OpenLab. In Auto nothing else is asked
    // either: what is written stays in the folder, or with the temporary files.
    if (mode === 'Auto' || reads) {
      const own = (p) => isPathInside(this.dataDir, p) && !isPathInside(o.cwd, p);
      if (files.some((p) => own(p) || (isSecretFile(p) && !(WRITES.has(name) && isPathInside(o.cwd, p))))) return because(tr('Ce fichier contient des mots de passe, des clés ou les données d’OpenLab.', 'This file holds passwords, keys or the data of OpenLab.'));
      const far = WRITES.has(name) && files.find((p) => ![folder.path, ...this.temp()].some((d) => isPathInside(d, p)));
      if (far) return because(tr(`${far} est hors du dossier de cette discussion : rien n’y est écrit.`, `${far} is outside the folder of this conversation: nothing is written there.`));
    }
    if (carriesSecret(known.rawInput, this.secrets())) return because(tr('Cet appel contient une clé ou un mot de passe de l’utilisateur.', 'This call holds a key or a password of the user.'));
    const auth = await this.authorize({ callId: `acp:${toolCall.toolCallId}`, name, args, toolDef: null, executionMode: mode, interactive: true, conversationId, abortSignal: signal });
    const yes = pick('allow_once');
    if (!auth.allowed && auth.ruled) return because(auth.reason);
    if (!auth.allowed) o.why.set(toolCall.toolCallId, auth.reason || '');
    return auth.allowed && yes ? { outcome: { outcome: 'selected', optionId: yes } } : no();
  }

  async _session(s, { conversationId, cwd, tools, call }) {
    const key = `${s.id} ${conversationId}`;
    const kept = this.db.getConversation(conversationId)?.settings?.acp?.[s.id] || null;
    let o = this.open.get(key);
    const offered = tools.map((t) => t.name).sort().join();
    // It reads the list of the tools once: with others, it starts again, in the same session.
    if (o && (o.acp.closed || o.cwd !== cwd || o.offered !== offered)) {
      clearTimeout(o.idle);
      o.acp.close();
      o.shut?.();
      this.open.delete(key);
      o = null;
    }
    if (o) return Object.assign(o.offer, { tools, call }), o;
    o = this._spawn(s, cwd);
    Object.assign(o, { cwd, key, offered, offer: { tools, call }, last: '', texts: [], why: new Map() });
    try {
      await o.acp.start();
      const mcpServers = [];
      if (tools.length && o.acp.can.mcpCapabilities?.http) {
        const { server, close } = await this.own.open(o.offer);
        mcpServers.push(server);
        o.shut = close;
      }
      const again = kept?.cwd === cwd && (o.acp.can.sessionCapabilities?.resume ? 'session/resume' : o.acp.can.loadSession ? 'session/load' : '');
      o.servers = mcpServers;
      const old = again && (await o.acp.request(again, { sessionId: kept.session, cwd, mcpServers }, { timeout: 60_000 }).catch((e) => (e.code === AUTH_REQUIRED ? Promise.reject(e) : null)));
      if (old) Object.assign(o, { session: kept.session, last: kept.last, options: old.configOptions || [] });
      else {
        const made = await o.acp.request('session/new', { cwd, mcpServers });
        Object.assign(o, { session: made.sessionId, options: made.configOptions || [] });
      }
    } catch (e) {
      o.acp.close();
      o.shut?.();
      throw e;
    }
    this.open.set(key, o);
    return o;
  }

  async _set(o, option, value) {
    if (!option || option.currentValue === value || !choices(option).some((c) => c.value === value)) return;
    const r = await o.acp.request('session/set_config_option', { sessionId: o.session, configId: option.id, value });
    o.options = r.configOptions || o.options.map((x) => (x.id === option.id ? { ...x, currentValue: value } : x));
  }

  /** Words for the program while it works: read between two of its actions. @returns {Promise<boolean>} false: it had just ended */
  async _tell(o, words) {
    const r = await o.acp.request('_session/steering', { sessionId: o.session, prompt: [{ type: 'text', text: words }], _meta: { steering: { idleBehavior: 'promptRequired' } } }, { timeout: 15_000 });
    return r.outcome === 'injected';
  }

  /** What the user adds to the question being answered. false: this program takes nothing now, it is asked afterwards. */
  async add(conversationId, { id, content }) {
    const o = [...this.open.values()].find((x) => x.rules?.conversationId === conversationId);
    if (!o?.acp.steers || !(await this._tell(o, content).catch(() => false))) return false;
    o.added = id;
    return true;
  }

  /**
   * One question. Same answer as a model of the router (ai/router.mjs), so that everything after it is the same.
   * @param {{model:string, level?:string, mode:string, folder?:object|null, conversationId:string, messages:{id:string, role:string, content:string}[],
   *   stable?:string, turn?:string, onEvent?:(ev:object)=>void, signal:AbortSignal, keep?:boolean,
   *   tools?:object[], call?:(name:string, args:object, signal:AbortSignal)=>Promise<object>}} p `messages`: the last one is the question;
   *   `tools`, `call`: those of OpenLab, which checks and does what is asked
   */
  async ask({ model, level = '', mode, folder = null, conversationId, messages, stable = '', turn = '', onEvent = () => {}, signal, keep = true, tools = [], call = null }) {
    const [id, ...rest] = model.split(':');
    const s = this._spec(id);
    if (this.localOnly()) throw fail(403, tr('Mode local uniquement.', 'Local-only mode.'));
    const wanted = this._models(id).find((m) => m.id === rest.join(':'));
    if (!wanted) throw fail(409, tr(`${s.name} n’est pas connecté : ouvrez le choix du modèle.`, `${s.name} is not connected: open the choice of the model.`));
    const question = messages.at(-1);
    // A joined file reaches it whole; its pictures and its text are in the question too.
    const ready = withAttachments(messages, { places: await this._places(conversationId, messages) });
    const from = Date.now();
    const trace = new Trace({ secrets: this.secrets(), onEvent });
    const cwd = folder ? folder.path : this._empty(conversationId);
    if (folder) fs.mkdirSync(cwd, { recursive: true });
    let o;
    let stopping = null;
    const executed = [];
    const seen = new Map();
    let said = '';
    let first = null;
    let context = null;
    try {
      o = await this._session(s, { conversationId, cwd, tools: given(tools), call: call && ((name, args, gone) => call(name, args, AbortSignal.any([signal, gone]))) });
      clearTimeout(o.idle);
      // Another model answered in between, or a message was written again: told, or started over.
      let at = messages.findIndex((m) => m.id === o.last);
      if (o.last && at < 0) {
        const made = await o.acp.request('session/new', { cwd, mcpServers: o.servers });
        Object.assign(o, { session: made.sessionId, options: made.configOptions || [], last: '', texts: [] });
      }
      const missed = ready.slice(at < 0 ? 0 : at + 2, -1).filter((m) => m.content);
      await this._set(o, optionOf(o.options, 'model'), wanted.values[level] || wanted.values[''] || Object.values(wanted.values).at(-1));
      await this._set(o, optionOf(o.options, 'thought_level'), level);
      const writes = mode !== 'Plan' && folder?.access === 'write';
      if (s.modes) {
        await this._set(o, optionOf(o.options, 'mode'), s.modes[writes ? 'write' : 'read']);
        const now = optionOf(o.options, 'mode')?.currentValue;
        if (!writes && now && now !== s.modes.read) throw new Error(tr('Ce programme n’a pas accepté la lecture seule : rien n’a été envoyé.', 'This program did not accept reading only: nothing was sent.'));
      }
      const past = missed.length ? `${tr('[Discussion jusqu’ici]', '[Conversation so far]')}\n${missed.map((m) => `${m.role === 'user' ? tr('Utilisateur', 'User') : 'Assistant'} : ${m.content}`).join('\n\n').slice(-60_000)}` : '';
      const asked = { role: 'user', content: ready.at(-1).content };
      const pictures = o.acp.can.promptCapabilities?.image ? [...missed, ready.at(-1)].flatMap((m) => m.images || []) : [];
      const sent = withTurn([...o.texts, asked], [!o.last && stable && `[${tr('Consignes', 'Instructions')}]\n${text(stable, 60_000)}`, past, turn].filter(Boolean).join('\n\n')).at(-1);
      o.calls = seen;
      o.why.clear();
      o.added = '';
      o.rules = { folder, mode, conversationId, signal };
      const finish = (call, call_) => {
        call.output = redactable(call_.output);
        Object.assign(call, { isError: call_.isError, ms: Date.now() - call.at, ...(call_.view ? { view: call_.view } : {}) });
        trace.event({ type: 'tool_result', id: call.id, name: call.name, output: call.output, isError: call.isError, ms: call.ms, ...(call.view ? { view: call.view } : {}) });
      };
      // Something happened since its last words: the next ones are another paragraph, on the screen as in what is kept.
      let apart = false;
      o.live = (u) => {
        const kind = u.sessionUpdate;
        if (['agent_thought_chunk', 'tool_call', 'user_message_chunk'].includes(kind)) apart = true;
        if (kind === 'agent_message_chunk' && typeof u.content?.text === 'string') {
          first ??= Date.now();
          if (apart && /\S/.test(said) && !said.endsWith('\n\n')) {
            said += '\n\n';
            trace.event({ type: 'delta', content: '\n\n' });
          }
          apart = false;
          said += u.content.text;
          trace.event({ type: 'delta', content: u.content.text });
        } else if (kind === 'agent_thought_chunk' && typeof u.content?.text === 'string') trace.event({ type: 'thinking', content: u.content.text });
        else if (kind === 'tool_call' || kind === 'tool_call_update') {
          const whole = { ...seen.get(u.toolCallId), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined && v !== null)) };
          seen.set(u.toolCallId, whole);
          if (whole.rawInput?.run_in_background) o.background = true;
          let call = executed.find((c) => c.id === u.toolCallId);
          if (!call) {
            call = { id: u.toolCallId, ...asTool(whole, folder), output: '', isError: false, ms: 0, at: Date.now() };
            executed.push(call);
            trace.event({ type: 'tool_start', id: call.id, name: call.name, args: call.args });
          }
          if (['completed', 'failed'].includes(whole.status) && !call.over) {
            call.over = true;
            Object.assign(call, asTool(whole, folder));
            finish(call, resultOf(whole, folder, o.why.get(call.id)));
          }
        } else if (kind === 'usage_update' && u.size > 0) context = { used: u.used, size: u.size };
        else if (kind === 'config_option_update' && Array.isArray(u.configOptions)) o.options = u.configOptions;
      };
      const stop = () => {
        o.acp.notify('session/cancel', { sessionId: o.session });
        // Told to stop: given a moment, then stopped with all it started.
        stopping = setTimeout(() => o.acp.close(), 4000);
      };
      if (signal.aborted) throw signal.reason;
      signal.addEventListener('abort', stop, { once: true });
      let r;
      try {
        r = await o.acp.request('session/prompt', { sessionId: o.session, prompt: [{ type: 'text', text: sent.content }, ...pictures.map(({ mimeType, data }) => ({ type: 'image', mimeType, data }))] }, { timeout: 0 });
      } finally {
        signal.removeEventListener('abort', stop);
        clearTimeout(stopping);
        o.live = null;
        o.rules = null;
        o.offer.call = null;
      }
      for (const call of executed) if (!call.over) finish(call, { output: tr('Interrompu.', 'Interrupted.'), isError: true });
      if (signal.aborted) throw Object.assign(new Error('AbortError'), { name: 'AbortError' });
      o.texts.push(sent);
      // What was added on the way is part of what it knows.
      o.last = o.added || question.id;
      if (keep) this.db.updateConversation(conversationId, { settings: { acp: { ...this.db.getConversation(conversationId)?.settings?.acp, [s.id]: { session: o.session, cwd, last: o.last } } } });
      const u = r.usage || {};
      const n = (x) => (Number(x) > 0 ? Math.round(Number(x)) : 0);
      const usage = { input: n(u.inputTokens), output: n(u.outputTokens), cacheRead: n(u.cachedReadTokens), cacheWrite: n(u.cachedWriteTokens), reasoning: n(u.thoughtTokens), estimated: false };
      const latencyMs = Date.now() - from;
      const cost = { costUsd: 0, known: true, source: 'subscription' };
      const usageLogId = this.db.logUsage({ conversation_id: conversationId, model: wanted.name, provider: id, is_local: false, usage, price: null, price_source: 'subscription', cost, latency_ms: latencyMs, source: 'chat', route: 'subscription', rounds: 1 });
      const refused = r.stopReason === 'refusal';
      return {
        text: said.trim() || (refused ? tr('Le modèle a refusé de répondre.', 'The model refused to answer.') : ''),
        toolCalls: trace.calls(executed.map(({ at: _at, over: _over, ...c }) => c)),
        trace: trace.done(),
        usage,
        cost,
        priceSource: 'subscription',
        latencyMs,
        firstTokenMs: first ? first - from : null,
        tokensPerSec: null,
        rounds: 1,
        provider: id,
        model: wanted.name,
        isLocal: false,
        truncated: r.stopReason === 'max_tokens',
        maxTokens: 0,
        reasoning: { level, sent: level || null },
        usageLogId,
        context,
        exchanged: [],
        sent: '',
      };
    } catch (e) {
      trace.done();
      if (signal.aborted) throw e;
      if (e.code === AUTH_REQUIRED) {
        this._state(id, 'expired');
        throw fail(401, tr(`La connexion à ${s.name} a expiré : reconnectez-la dans le choix du modèle. Rien n’a été envoyé à une API payante.`, `The sign-in to ${s.name} has expired: sign in again in the choice of the model. Nothing was sent to a paid API.`), 'auth');
      }
      if (OVER.test(`${e.message} ${JSON.stringify(e.data || '')}`)) {
        this._state(id, 'quota', '');
        throw fail(429, tr(`Le quota de ${s.name} est épuisé pour l’instant. OpenLab ne passe pas à une API payante à sa place : choisissez un autre modèle, ou réessayez plus tard.`, `The quota of ${s.name} is used up for now. OpenLab does not switch to a paid API in its place: choose another model, or try again later.`), 'quota');
      }
      throw e;
    } finally {
      // What it left running (a server, a long build) lives as long as the conversation.
      if (o && !o.acp.closed && !o.background) o.idle = setTimeout(() => (o.acp.close(), o.shut?.(), this.open.delete(o.key)), IDLE).unref();
      if (!keep && o) {
        o.acp.close();
        o.shut?.();
      }
      if (!keep) fs.rmSync(this._joined(conversationId), { recursive: true, force: true });
    }
  }

  /** The conversation is gone, or its folder closed. */
  forget(conversationId) {
    for (const [k, o] of this.open) {
      if (!k.endsWith(` ${conversationId}`)) continue;
      o.acp.close();
      o.shut?.();
      this.open.delete(k);
    }
    fs.rmSync(this._joined(conversationId), { recursive: true, force: true });
    fs.rmSync(path.join(this.dir, 'empty', String(conversationId).replace(/[^\w-]/g, '_').slice(0, 80)), { recursive: true, force: true });
  }
  close() {
    for (const j of this.jobs.values()) j.abort.abort();
    for (const o of this.open.values()) o.acp.close();
    this.open.clear();
    this.own.close();
  }
}

const tempFolders = () => [...new Set([os.tmpdir(), ...(process.platform === 'win32' ? [] : ['/tmp'])].flatMap((d) => (fs.existsSync(d) ? [d, fs.realpathSync(d)] : [])))];
const READS = new Set(['code_read_file', 'code_search', 'connector_web_search', 'connector_http_fetch']);
const WRITES = new Set(['code_edit_file', 'code_delete_file']);
const redactable = (v) => text(typeof v === 'string' ? v : JSON.stringify(v ?? ''), 20_000);
const inFolder = (p, folder) => (folder && path.isAbsolute(p) && isPathInside(folder.path, p) ? path.relative(folder.path, p).split(path.sep).join('/') : p);

/** Its action, by the name of ours that does the same: the same rules, and the same words in the trace. */
export function asTool({ kind, title = '', rawInput, locations = [], content = [], _meta }, folder = null) {
  const own = ours({ title, rawInput, _meta });
  if (own) return own;
  const file = inFolder(String(content.find((c) => c.type === 'diff')?.path || locations[0]?.path || ''), folder);
  const command = Array.isArray(rawInput?.command) ? rawInput.command.join(' ') : rawInput?.command || rawInput?.cmd || title;
  if (kind === 'execute' || (!['edit', 'move', 'delete', 'read', 'search', 'fetch'].includes(kind) && typeof rawInput?.command === 'string')) return { name: 'code_shell', args: { command: text(command, 4000), ...(typeof rawInput?.cwd === 'string' && rawInput.cwd ? { cwd: rawInput.cwd } : {}) } };
  if (kind === 'edit' || kind === 'move') return { name: 'code_edit_file', args: { path: file || title } };
  if (kind === 'delete') return { name: 'code_delete_file', args: { path: file || title } };
  if (kind === 'read') return { name: 'code_read_file', args: { path: file || title } };
  if (kind === 'search') return { name: 'code_search', args: { pattern: text(title, 200) } };
  // The web, by the same names as ours: the same words in the trace, and its sites are shown.
  if (kind === 'fetch' && /^https?:/i.test(rawInput?.url || '')) return { name: 'connector_http_fetch', args: { url: text(rawInput.url, 2000) } };
  if (kind === 'fetch' && (rawInput?.query || /^(?:web )?search/i.test(title))) return { name: 'connector_web_search', args: { query: text(rawInput?.query || /"(.*)"/.exec(title)?.[1] || title, 400) } };
  return { name: 'acp_tool', args: { title: text(title || kind || '', 200) } };
}

function resultOf(call, folder, why) {
  const isError = call.status === 'failed';
  if (isError && why) return { isError, output: JSON.stringify({ error: why, denied: true }) };
  const diff = (call.content || []).find((c) => c.type === 'diff');
  const said = (call.content || []).filter((c) => c.type === 'content' && typeof c.content?.text === 'string').map((c) => c.content.text).join('\n');
  const out = call.rawOutput;
  const output = said || (typeof out === 'string' ? out : out?.formatted_output || out?.aggregated_output || out?.stdout || (out ? JSON.stringify(out) : ''));
  if (!isError && asTool(call).name === 'connector_web_search') {
    const results = [...output.matchAll(/^(.+?) \((https?:\/\/\S+)\)$/gm)].map(([, title, url]) => ({ title: title.replace(/^[-*\s]+/, ''), url }));
    return { isError, output: JSON.stringify(results.length ? { status: 'ok', results } : { status: 'ok', results: [], text: output }) };
  }
  if (diff) {
    const file = inFolder(String(diff.path || ''), folder);
    const d = shortDiff(diff.oldText || '', diff.newText || '');
    return { isError, output: output || JSON.stringify({ file }), view: { kind: 'diff', file, status: diff.oldText ? 'changed' : 'created', ...d } };
  }
  if (call.kind === 'execute') return { isError, output, view: { kind: 'shell', command: asTool(call).args.command, code: Number.isInteger(out?.exit_code) ? out.exit_code : isError ? 1 : 0, ms: 0, output: text(output, 20_000), tests: testsIn(output) } };
  return { isError, output };
}

/** What the program of the user says of its version. @returns {Promise<number[]|null>} */
const versionOf = (file) =>
  new Promise((resolve) =>
    execFile(file, ['--version'], { env: cleanEnv(), timeout: FIRST_START, windowsHide: true }, (err, out) => resolve((!err && /(\d+)\.(\d+)\.(\d+)/.exec(out || '')?.slice(1).map(Number)) || null))
  );
const recent = (v, least) => {
  const at = v.findIndex((n, i) => n !== least[i]);
  return at < 0 || v[at] > least[at];
};

function unpack(archive, dir, strip = false) {
  // bsdtar (Windows 10 and later) and the tar of macOS and Linux tell the format by themselves.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  return new Promise((resolve, reject) => execFile(tar, ['-xf', archive, '-C', dir, ...(strip ? ['--strip-components=1'] : [])], { windowsHide: true }, (err) => (err ? reject(err) : resolve())));
}
