// Built-in engine: downloads models from Hugging Face and runs them with the official
// llama.cpp server, as a child process reachable only from this computer with a random
// key. Nothing else to install (no Ollama, no LM Studio).
//
//   <data folder>/models/<id>.gguf        the model
//   <data folder>/models/<id>.json        where it comes from
//   <data folder>/models/<id>.gguf.part   unfinished download (kept to resume)
//   <data folder>/engine/<tag>/           llama.cpp binaries
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { downloadFile } from './download.mjs';
import { ENGINE_BUILDS, ENGINE_TAG, MODEL_CATALOG, VOICE_MODEL } from './manifest.mjs';
import { ModelRunner } from './runner.mjs';
import { detectHardware } from './hardware.mjs';
import { fitOf, pickModels, sightOf, weightOf as totalSize } from './fit.mjs';
import { readGguf } from './gguf.mjs';
import { NO_HURRY } from '../ai/patience.mjs';
import { fromTemplate } from '../ai/reasoning.mjs';
import { tr } from '../i18n.mjs';

export const ENGINE_PROVIDER_ID = 'openlab';
const HF = 'https://huggingface.co';
const GB = 1024 ** 3;
const ID_RE = /^[A-Za-z0-9][\w.-]{0,150}$/;
const REPO_RE = /^[\w.-]{1,96}\/[\w.-]{1,96}$/;
/** Files that are not a chat model on their own: split models, image projectors, draft models. */
const NOT_A_MODEL = /(^|\/)(mmproj|mtp|dflash|dspark|eagle3|imatrix)|-\d{5}-of-\d{5}/i;

const bad = (status, message) => Object.assign(new Error(message), { status });
const idOf = (file) => path.posix.basename(file).replace(/\.gguf$/i, '');

/** Conversation length the engine reserves memory for, by installed RAM. */
export function contextFor(totalRam) {
  return totalRam >= 23 * GB ? 32768 : totalRam >= 11 * GB ? 16384 : 8192;
}

function extract(archive, dir) {
  // bsdtar (Windows 10+) and macOS/Linux tar all detect the format themselves.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  return new Promise((resolve, reject) => execFile(tar, ['-xf', archive, '-C', dir], { windowsHide: true }, (err) => (err ? reject(err) : resolve())));
}

function findFile(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return full;
    if (e.isDirectory()) {
      const found = findFile(full, name);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Cuts a 16 kHz mono 16-bit WAV (44-byte header) into parts of 30 s at most, at the quietest
 * moment of each last 10 s: on longer recordings the model skips sentences or repeats itself.
 */
export function splitWav(wav) {
  const SECOND = 32000;
  const parts = [];
  for (let start = 44; start < wav.length; ) {
    let end = wav.length;
    if (end - start > 30 * SECOND) {
      const step = SECOND / 10;
      let quietest = Infinity;
      for (let at = start + 20 * SECOND; at < start + 30 * SECOND; at += step) {
        let level = 0;
        for (let i = at; i < at + step; i += 2) level += Math.abs(wav.readInt16LE(i));
        if (level < quietest) {
          quietest = level;
          end = at + step / 2;
        }
      }
    }
    const header = Buffer.from(wav.subarray(0, 44));
    header.writeUInt32LE(36 + end - start, 4);
    header.writeUInt32LE(end - start, 40);
    parts.push(Buffer.concat([header, wav.subarray(start, end)]));
    start = end;
  }
  return parts;
}

export class LocalEngine {
  /**
   * @param {string} dataDir
   * @param {{onChange?:(what?:{installed:true})=>void, fetchImpl?:typeof fetch, catalog?:object[], voiceModel?:object, build?:object|null,
   *   command?:(exe:string, args:string[])=>[string, string[]], download?:object}} [opts] all but onChange: tests only
   */
  constructor(dataDir, { onChange = () => {}, fetchImpl = (...a) => fetch(...a), catalog = MODEL_CATALOG, voiceModel = VOICE_MODEL, build = ENGINE_BUILDS[`${process.platform}-${process.arch}`] || null, command = (exe, args) => [exe, args], detect = detectHardware, download = {} } = {}) {
    this.modelsDir = path.join(dataDir, 'models');
    this.engineRoot = path.join(dataDir, 'engine');
    this.engineDir = path.join(this.engineRoot, ENGINE_TAG);
    this.onChange = onChange;
    this.fetch = fetchImpl;
    this.catalog = catalog;
    this.voiceModel = voiceModel;
    this.build = build;
    this.downloadOpts = download;
    this.detect = detect;
    this.jobs = new Map();
    this.queue = Promise.resolve();
    const exe = () => this.engineExe();
    this.chat = new ModelRunner({ exe, command, runFile: path.join(this.engineRoot, 'running.json'), extraArgs: async (id) => ['--ctx-size', String(contextFor(os.totalmem())), ...(await this._sightArgs(id))] });
    // Its own process: dictating does not unload the chat model.
    // On the processor: the speech model is small, and the graphics card is left whole to the chat model.
    // Next to a large local model, a 16 GB card had no room left, and the chat model failed to load.
    this.voice = new ModelRunner({ exe, command, runFile: path.join(this.engineRoot, 'running-voice.json'), extraArgs: (id) => ['--ctx-size', '8192', '--mmproj', this._projector(id), '--device', 'none', '--no-mmproj-offload'] });
    this._loadInterrupted();
  }

  // --- Models on disk ---

  _modelFile(id) {
    if (!ID_RE.test(String(id))) throw bad(400, tr('Modèle invalide.', 'Invalid model.'));
    return path.join(this.modelsDir, `${id}.gguf`);
  }

  /** Second file of models that hear or see: turns sound or pictures into something the model reads. */
  _projector(id) {
    return path.join(this.modelsDir, `mmproj-${id}.gguf`);
  }

  voiceReady() {
    return this._complete(this.voiceModel);
  }
  /** A chat model whose second file is there: it is given the pictures themselves. */
  sees(id) {
    return fs.existsSync(this._projector(id));
  }
  /** The model as it is installed on this computer: without its sight when there is no room for it. */
  async _forHere(spec) {
    const hw = await this.hardware();
    return spec.projector && this.catalog.includes(spec) && sightOf(spec, hw, contextFor(hw?.ramTotal || 0)) === 'none' ? { ...spec, projector: undefined } : spec;
  }
  async _sightArgs(id) {
    if (!this.sees(id)) return [];
    const hw = await this.hardware();
    const known = this.catalog.find((c) => idOf(c.file) === id) || { size: fs.statSync(this._modelFile(id)).size };
    const place = sightOf({ ...known, projector: { size: fs.statSync(this._projector(id)).size } }, hw, contextFor(hw?.ramTotal || os.totalmem()));
    // Some models cut a photo in 4,000 pieces: eight pictures of a video would fill the whole conversation.
    return ['--mmproj', this._projector(id), '--image-max-tokens', '1536', ...(place === 'card' ? [] : ['--no-mmproj-offload'])];
  }
  /** Installed whole: a model that came without its sight can still be given it. */
  _complete(spec) {
    const id = idOf(spec.file);
    return fs.existsSync(this._modelFile(id)) && (!spec.projector || (Boolean(this.engineExe()) && fs.existsSync(this._projector(id))));
  }

  _readMeta(id) {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.modelsDir, `${id}.json`), 'utf-8'));
    } catch {
      return null;
    }
  }

  /** Chat models: every .gguf of the models folder, including files the user dropped there. */
  installed() {
    let names = [];
    try {
      names = fs.readdirSync(this.modelsDir);
    } catch {
      return [];
    }
    return names
      .filter((n) => n.endsWith('.gguf') && !NOT_A_MODEL.test(n) && ID_RE.test(idOf(n)) && n !== this.voiceModel.file)
      .map((n) => {
        const id = idOf(n);
        const meta = this._readMeta(id);
        return { id, name: meta?.name || id, repo: meta?.repo || '', size: fs.statSync(path.join(this.modelsDir, n)).size, vision: this.sees(id) };
      });
  }

  /** Downloads stopped by a crash, a shutdown or a lost connection: shown as "resume". */
  _loadInterrupted() {
    let names = [];
    try {
      names = fs.readdirSync(this.modelsDir);
    } catch {
      return;
    }
    for (const n of names.filter((x) => x.endsWith('.gguf.part'))) {
      const id = idOf(n.slice(0, -5)).replace(/^mmproj-/, '');
      const spec = this._readMeta(id);
      if (spec?.sha256) this.jobs.set(id, { id, name: spec.name, spec, status: 'paused', received: this._received(id), total: totalSize(spec), error: '' });
    }
  }

  /** Bytes already on disk for a model, all files included. */
  _received(id) {
    const files = [this._projector(id), `${this._projector(id)}.part`, this._modelFile(id), `${this._modelFile(id)}.part`];
    return files.reduce((n, f) => n + (fs.existsSync(f) ? fs.statSync(f).size : 0), 0);
  }

  engineExe() {
    if (!fs.existsSync(path.join(this.engineDir, '.ok'))) return null;
    return findFile(this.engineDir, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server');
  }

  /** What this computer has, read once, or again when the user asks. It never leaves the computer. */
  async hardware({ refresh = false } = {}) {
    if (!this._hardware || refresh) this._hardware = this.detect().catch(() => null);
    return this._hardware;
  }

  /** Will this model run well here? null when the computer could not be read or the size is unknown. */
  async fit(size) {
    const hw = await this.hardware();
    return hw && size > 0 ? fitOf({ size }, hw, contextFor(hw.ramTotal)) : null;
  }

  async state({ refresh = false } = {}) {
    fs.mkdirSync(this.modelsDir, { recursive: true });
    const disk = await fs.promises.statfs(this.modelsDir);
    const installed = this.installed();
    const hw = await this.hardware({ refresh });
    const totalRam = hw?.ramTotal || os.totalmem();
    const context = contextFor(totalRam);
    const freeBytes = disk.bavail * disk.bsize;
    const picks = hw ? pickModels(this.catalog, hw, context, freeBytes) : { recommended: null, light: null, powerful: null };
    const idFrom = (m) => (m ? idOf(m.file) : null);
    const catalog = await Promise.all(this.catalog.map((m) => this._forHere(m)));
    return {
      hardware: hw && { ...hw, ramFree: os.freemem() },
      picks: { recommended: idFrom(picks.recommended), light: idFrom(picks.light), powerful: idFrom(picks.powerful) },
      context,
      supported: Boolean(this.build),
      engineInstalled: Boolean(this.engineExe()),
      engineSize: this.build?.size || 0,
      freeBytes,
      totalRam,
      recommended: idFrom(picks.recommended) || '',
      catalog: catalog.map((m) => ({ id: idOf(m.file), name: m.name, repo: m.repo, size: totalSize(m), license: m.license, use: tr(...m.use), tools: true, vision: Boolean(m.projector), fit: hw ? fitOf(m, hw, context) : null, installed: installed.some((i) => i.id === idOf(m.file)) })),
      installed: installed.map((m) => {
        const known = catalog.find((c) => idOf(c.file) === m.id);
        // `sight`: what is left to download for it to see pictures.
        return { ...m, sight: (!m.vision && known?.projector?.size) || 0, fit: hw ? fitOf(known || m, hw, context) : null };
      }),
      voice: { id: idOf(this.voiceModel.file), name: this.voiceModel.name, size: totalSize(this.voiceModel), license: this.voiceModel.license, installed: this.voiceReady() },
      jobs: [...this.jobs.values()].map(({ spec, controller, ...job }) => job),
    };
  }

  // --- Hugging Face ---

  async _hf(pathname) {
    const res = await this.fetch(`${HF}/api/${pathname}`, { signal: AbortSignal.timeout(15_000) }).catch(() => {
      throw bad(502, tr('Hugging Face ne répond pas : vérifiez votre connexion à Internet.', 'Hugging Face does not answer: check your Internet connection.'));
    });
    if (res.status === 401 || res.status === 403 || res.status === 404) throw bad(404, tr('Modèle introuvable ou réservé aux comptes autorisés.', 'Model not found, or restricted to authorised accounts.'));
    if (!res.ok) throw bad(502, tr(`Hugging Face a répondu HTTP ${res.status}.`, `Hugging Face answered HTTP ${res.status}.`));
    return res.json();
  }

  async search(q) {
    const query = String(q || '').trim().slice(0, 100);
    if (!query) return [];
    const list = await this._hf(`models?filter=gguf&pipeline_tag=text-generation&sort=downloads&direction=-1&limit=12&search=${encodeURIComponent(query)}`);
    return list.filter((m) => REPO_RE.test(m.id) && !m.gated).map((m) => ({ repo: m.id, downloads: m.downloads || 0, license: (m.tags || []).find((t) => t.startsWith('license:'))?.slice(8) || '' }));
  }

  async files(repo) {
    if (!REPO_RE.test(String(repo))) throw bad(400, tr('Dépôt invalide.', 'Invalid repository.'));
    const info = await this._hf(`models/${repo}`);
    const tree = await this._hf(`models/${repo}/tree/${info.sha}?recursive=true`);
    return tree
      .filter((f) => f.path.endsWith('.gguf') && !NOT_A_MODEL.test(f.path) && /^[0-9a-f]{64}$/.test(f.lfs?.oid || '') && ID_RE.test(idOf(f.path)))
      .map((f) => ({ name: idOf(f.path), repo, revision: info.sha, file: f.path, size: f.size, sha256: f.lfs.oid }))
      .sort((a, b) => a.size - b.size);
  }

  // --- Downloads (one at a time) ---

  /** `id`: suggested or interrupted model; `repo` + `file`: any GGUF of Hugging Face. */
  async download({ id, repo, file }) {
    if (!this.build) throw bad(409, tr('Le moteur intégré n’existe pas pour ce système.', 'The built-in engine does not exist for this system.'));
    let spec;
    if (repo) spec = (await this.files(repo)).find((f) => f.file === file);
    else spec = [this.voiceModel, ...this.catalog].find((m) => idOf(m.file) === id) || this.jobs.get(id)?.spec;
    if (!spec) throw bad(404, tr('Modèle introuvable.', 'Model not found.'));
    spec = await this._forHere(spec);
    const jobId = idOf(spec.file);
    const dest = this._modelFile(jobId);
    if (this._complete(spec)) throw bad(409, tr('Ce modèle est déjà installé.', 'This model is already installed.'));
    const running = this.jobs.get(jobId);
    if (running?.controller) return;

    fs.mkdirSync(this.modelsDir, { recursive: true });
    // Same file name from another repository: its partial data is not ours.
    if (this._readMeta(jobId)?.sha256 !== spec.sha256) fs.rmSync(`${dest}.part`, { force: true });
    const have = this._received(jobId);
    const disk = await fs.promises.statfs(this.modelsDir);
    const missing = totalSize(spec) - have + GB - disk.bavail * disk.bsize;
    if (missing > 0) throw bad(507, tr(`Espace disque insuffisant : libérez ${(missing / 1e9).toFixed(1)} Go.`, `Not enough disk space: free up ${(missing / 1e9).toFixed(1)} GB.`));
    if (this.jobs.get(jobId)?.controller) return; // started twice while checking

    const { name, revision, size, sha256, projector } = spec;
    fs.writeFileSync(path.join(this.modelsDir, `${jobId}.json`), JSON.stringify({ name, repo: spec.repo, revision, file: spec.file, size, sha256, projector }, null, 2));
    const job = { id: jobId, name, spec, status: 'queued', received: have, total: totalSize(spec), error: '', controller: new AbortController() };
    this.jobs.set(jobId, job);
    this.onChange();
    this.queue = this.queue.then(() => this._run(job, dest));
  }

  async _run(job, dest) {
    const { signal } = job.controller;
    if (signal.aborted && this.jobs.get(job.id) !== job) return; // cancelled while queued
    let last = 0;
    const progress = (received, total) => {
      job.received = received;
      job.total = total;
      if (Date.now() - last < 400) return;
      last = Date.now();
      this.onChange();
    };
    const set = (status) => {
      job.status = status;
      this.onChange();
    };
    try {
      signal.throwIfAborted();
      if (!this.engineExe()) {
        set('engine');
        await this._installEngine(signal, progress);
      }
      set('downloading');
      const { repo, revision, projector } = job.spec;
      // The model itself comes last: once it is there, everything is.
      const files = [...(projector ? [{ ...projector, dest: this._projector(job.id) }] : []), { ...job.spec, dest }];
      let done = 0;
      for (const f of files) {
        const before = done;
        if (!fs.existsSync(f.dest)) {
          set('downloading');
          await downloadFile({
            ...this.downloadOpts,
            url: `${HF}/${repo}/resolve/${revision}/${f.file.split('/').map(encodeURIComponent).join('/')}`,
            dest: f.dest,
            size: f.size,
            sha256: f.sha256,
            signal,
            fetchImpl: this.fetch,
            onProgress: (n) => progress(before + n, totalSize(job.spec)),
            onVerify: () => set('verifying'),
          });
        }
        done += f.size;
      }
      this.jobs.delete(job.id);
      return this.onChange({ installed: true });
    } catch (err) {
      job.controller = null;
      if (signal.aborted && signal.reason === 'cancel') {
        this._forget(job.id);
      } else if (signal.aborted) {
        job.status = 'paused';
      } else {
        job.status = 'error';
        job.error = err.code === 'ENOSPC' ? tr('Disque plein.', 'Disk full.') : err.message || String(err);
      }
    }
    this.onChange();
  }

  _forget(id) {
    this.jobs.delete(id);
    const dest = this._modelFile(id);
    fs.rmSync(`${dest}.part`, { force: true });
    fs.rmSync(`${this._projector(id)}.part`, { force: true });
    if (!fs.existsSync(dest)) fs.rmSync(this._projector(id), { force: true });
    if (!fs.existsSync(dest)) fs.rmSync(path.join(this.modelsDir, `${id}.json`), { force: true });
  }

  /** Stops a download and deletes its partial data. */
  cancel(id) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.controller?.abort('cancel');
    // A running transfer cleans up once its file is closed (see _run).
    if (!job.controller || job.status === 'queued') this._forget(id);
    this.onChange();
  }

  async _installEngine(signal, progress) {
    fs.mkdirSync(this.engineRoot, { recursive: true });
    const { file, url, size, sha256 } = this.build;
    const archive = path.join(this.engineRoot, file);
    await downloadFile({ ...this.downloadOpts, url, dest: archive, size, sha256, signal, fetchImpl: this.fetch, onProgress: (n) => progress(n, size) });
    fs.rmSync(this.engineDir, { recursive: true, force: true });
    fs.mkdirSync(this.engineDir, { recursive: true });
    await extract(archive, this.engineDir);
    fs.writeFileSync(path.join(this.engineDir, '.ok'), ENGINE_TAG);
    fs.rmSync(archive, { force: true });
    if (!this.engineExe()) throw new Error(tr('Le moteur téléchargé est incomplet.', 'The downloaded engine is incomplete.'));
    // Older versions are no longer used.
    for (const e of fs.readdirSync(this.engineRoot, { withFileTypes: true }))
      if (e.isDirectory() && e.name !== ENGINE_TAG) fs.rmSync(path.join(this.engineRoot, e.name), { recursive: true, force: true });
  }

  async remove(id) {
    const dest = this._modelFile(id);
    if (!fs.existsSync(dest)) throw bad(404, tr('Modèle introuvable.', 'Model not found.'));
    for (const runner of [this.chat, this.voice]) {
      if (runner.current?.id !== id) continue;
      if (runner.current.users) throw bad(409, tr('Ce modèle est en train de répondre.', 'This model is answering right now.'));
      await runner.stop();
    }
    fs.rmSync(dest, { force: true });
    fs.rmSync(this._projector(id), { force: true });
    fs.rmSync(path.join(this.modelsDir, `${id}.json`), { force: true });
    this.onChange({ installed: true });
  }

  // --- Running a model ---

  /** What the model understands about thinking, from its own file. Read once. */
  reasoningOf(id) {
    this._thinks ||= new Map();
    if (!this._thinks.has(id)) this._thinks.set(id, fromTemplate(readGguf(this._modelFile(id))?.['tokenizer.chat_template']));
    return this._thinks.get(id);
  }

  /** Entries for the model picker. */
  models() {
    if (!this.engineExe()) return [];
    return this.installed().map((m) => ({
      fullId: `${ENGINE_PROVIDER_ID}:${m.id}`,
      id: m.id,
      name: m.name,
      providerId: ENGINE_PROVIDER_ID,
      providerName: tr('OpenLab (intégré)', 'OpenLab (built-in)'),
      isLocal: true,
      context: contextFor(os.totalmem()),
      priceIn: 0,
      priceOut: 0,
      priceCacheRead: null,
      priceSource: 'local',
      supportsTools: null,
      supportsVision: m.vision,
      supportsReasoning: Boolean(this.reasoningOf(m.id)),
      reasoning: this.reasoningOf(m.id),
      sizeBytes: m.size,
      hasKey: true,
    }));
  }

  /** Provider description for the chat router. Nothing is started here. */
  provider() {
    return { id: ENGINE_PROVIDER_ID, name: tr('OpenLab (intégré)', 'OpenLab (built-in)'), type: 'openai-compat', base_url: 'http://127.0.0.1', api_key: '', enabled: true, config: { kind: 'local' } };
  }

  /** Reserves a chat model, see ModelRunner.acquire. */
  acquire(id, signal) {
    return this.chat.acquire(id, this._modelFile(id), signal);
  }

  /** Speech to text, on this computer. @param {Buffer} wav 16 kHz mono PCM */
  async transcribe(wav, signal) {
    if (!this.voiceReady()) throw bad(409, tr('La dictée n’est pas encore installée.', 'Dictation is not installed yet.'));
    const id = idOf(this.voiceModel.file);
    const s = await this.voice.acquire(id, this._modelFile(id), signal);
    try {
      const texts = [];
      for (const part of splitWav(wav)) {
        const form = new FormData();
        form.append('model', id);
        form.append('file', new Blob([part], { type: 'audio/wav' }), 'audio.wav');
        const res = await fetch(`${s.base_url}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${s.api_key}` }, body: form, signal, ...NO_HURRY });
        if (!res.ok) throw bad(502, tr('La transcription a échoué.', 'Transcription failed.'));
        texts.push(String((await res.json()).text || '').trim());
      }
      return texts.filter(Boolean).join(' ');
    } finally {
      s.release();
    }
  }

  async close() {
    for (const job of this.jobs.values()) job.controller?.abort('close');
    await this.queue;
    await Promise.all([this.chat.close(), this.voice.close()]);
  }
}
