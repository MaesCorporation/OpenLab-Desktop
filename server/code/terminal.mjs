// Code mode terminal: the USER types a command, it runs in the workspace folder and
// its output streams back. The model never reaches this (it is not a tool), and
// paired devices are refused (see APP_ONLY_ROUTES in server/index.mjs).
// Each command is a new process; `cd` is handled here so the folder persists.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';
import { killTree, spawnShell, userShell } from '../harness/shell.mjs';

const MAX_OUTPUT = 2_000_000; // bytes streamed per command, then truncated
const MAX_RUNNING = 4;

export class TerminalSessions {
  constructor() {
    this.cwd = '';
    this.running = new Map(); // id -> ChildProcess
  }

  /** Current folder, reset to the workspace when the workspace changes. */
  folder(workspace) {
    if (!this.cwd || !this.base || this.base !== workspace || !fs.existsSync(this.cwd)) {
      this.base = workspace;
      this.cwd = workspace;
    }
    return this.cwd;
  }

  /**
   * Runs `command`. `emit` receives { type: 'start'|'out'|'err'|'exit'|'cwd', … }.
   * Resolves when the process ends.
   */
  run(workspace, command, emit) {
    const cmd = String(command || '').trim();
    if (!workspace) throw Object.assign(new Error(tr('Choisissez d’abord un dossier de travail.', 'Choose a working folder first.')), { status: 400 });
    if (!cmd) throw Object.assign(new Error('Commande vide.'), { status: 400 });
    if (cmd.length > 4000) throw Object.assign(new Error('Commande trop longue.'), { status: 400 });
    // A new project has no folder until its first file: the first command of the user makes it.
    fs.mkdirSync(workspace, { recursive: true });
    const cwd = this.folder(workspace);

    const cd = cmd.match(/^cd(?:\s+(.*))?$/i);
    if (cd) {
      const target = (cd[1] || '').trim().replace(/^["']|["']$/g, '');
      const next = !target ? this.base : path.resolve(cwd, target);
      if (!fs.existsSync(next) || !fs.statSync(next).isDirectory()) {
        emit({ type: 'err', data: `Dossier introuvable : ${target}\n` });
        emit({ type: 'exit', code: 1 });
      } else {
        this.cwd = next;
        emit({ type: 'cwd', cwd: next });
        emit({ type: 'exit', code: 0 });
      }
      return { id: null, done: Promise.resolve() };
    }

    if (this.running.size >= MAX_RUNNING)
      throw Object.assign(new Error(tr('Trop de commandes en cours : arrêtez-en une.', 'Too many commands running: stop one.')), { status: 429 });
    const id = crypto.randomUUID();
    const proc = spawnShell(cmd, { cwd, shell: userShell() });
    this.running.set(id, proc);
    emit({ type: 'start', id, cwd });
    let sent = 0;
    const forward = (type) => (chunk) => {
      if (sent >= MAX_OUTPUT) return;
      const text = chunk;
      sent += chunk.length;
      emit({ type, data: sent > MAX_OUTPUT ? text.slice(0, Math.max(0, text.length - (sent - MAX_OUTPUT))) + '\n[sortie tronquée]\n' : text });
    };
    // A letter with an accent is two bytes, that can come apart: read as text by Node, which waits for the second one.
    proc.stdout?.setEncoding('utf-8');
    proc.stderr?.setEncoding('utf-8');
    proc.stdout.on('data', forward('out'));
    proc.stderr.on('data', forward('err'));
    const done = new Promise((resolve) => {
      proc.on('error', (err) => {
        emit({ type: 'err', data: `${err.message}\n` });
      });
      proc.on('close', (code, signal) => {
        this.running.delete(id);
        emit({ type: 'exit', code: code ?? (signal ? 130 : 1) });
        resolve();
      });
    });
    return { id, done };
  }

  kill(id) {
    const proc = this.running.get(id);
    if (!proc) return false;
    killTree(proc);
    return true;
  }

  killAll() {
    for (const id of this.running.keys()) this.kill(id);
  }
}
