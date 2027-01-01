// Runs one command on this computer: in a clean environment, without the keys of OpenLab, and stopped whole, with all
// the programs it started. Used by the terminal of the user and by the tools of the model.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { consoleText } from './console.mjs';

const WIN = process.platform === 'win32';
/** What a build or a test needs. Anything else, a key first of all, stays here. */
const KEEP =
  /^(PATH|PATHEXT|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_\w+|TERM|COLORTERM|TMPDIR|TMP|TEMP|TZ|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_\w+|DBUS_SESSION_BUS_ADDRESS|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|PROGRAMW6432|COMMONPROGRAMFILES(\(X86\))?|USERPROFILE|USERNAME|HOMEDRIVE|HOMEPATH|PUBLIC|OS|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|JAVA_HOME|GOPATH|GOROOT|CARGO_HOME|RUSTUP_HOME|NVM_DIR|NVM_HOME|NVM_SYMLINK|FNM_DIR|VOLTA_HOME|PNPM_HOME|BUN_INSTALL|DENO_DIR|PYENV_ROOT|VIRTUAL_ENV|CONDA_PREFIX|ANDROID_HOME|ANDROID_SDK_ROOT|DOTNET_ROOT|HOMEBREW_PREFIX|SSH_AUTH_SOCK|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|PSMODULEANALYSISCACHEPATH|(HTTPS?|NO|ALL)_PROXY)$/i;

/** Nothing that opens a pager, a question or a moving bar: a model would wait for ever, or read noise. */
// Names with accents as they are, not as `\303\251`; Python writes what it prints in UTF-8, on Windows too.
const QUIET = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.quotepath', GIT_CONFIG_VALUE_0: 'false', PYTHONIOENCODING: 'utf-8', PAGER: 'cat', MANPAGER: 'cat', GIT_PAGER: 'cat', LESS: '-R', PIP_PROGRESS_BAR: 'off', TQDM_DISABLE: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1', FORCE_COLOR: '0', npm_config_fund: 'false', npm_config_audit: 'false' };

export function cleanEnv(from = process.env, extra = {}) {
  const env = {};
  // A proxy with a password in its address is a secret too.
  for (const [k, v] of Object.entries(from)) if (KEEP.test(k) && !(/PROXY$/i.test(k) && /\/\/[^/]*@/.test(v || ''))) env[k] = v;
  return { ...env, ...QUIET, ...extra };
}

let found = null;
const first = (list) => list.find((p) => p && fs.existsSync(p));
const onPath = (name) => {
  const out = spawnSync(WIN ? 'where' : 'which', [name], { encoding: 'utf-8', windowsHide: true });
  return out.status === 0 ? out.stdout.split(/\r?\n/)[0].trim() : '';
};

/**
 * The shell the model is told about, the same for the whole session. Windows: Git Bash, then PowerShell 7, then 5.1.
 * @returns {{kind:'bash'|'powershell', name:string, file:string}}
 */
export function detectShell() {
  if (found) return found;
  if (!WIN) {
    const bash = first(['/bin/bash', '/usr/bin/bash', '/usr/local/bin/bash', '/opt/homebrew/bin/bash']);
    return (found = { kind: 'bash', name: bash ? 'bash' : 'sh', file: bash || '/bin/sh' });
  }
  const { ProgramFiles, LOCALAPPDATA } = process.env;
  const git = onPath('git');
  const bash = first([git && path.resolve(git, '..', '..', 'bin', 'bash.exe'), ProgramFiles && path.join(ProgramFiles, 'Git', 'bin', 'bash.exe'), LOCALAPPDATA && path.join(LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')]);
  if (bash) return (found = { kind: 'bash', name: 'Git Bash', file: bash });
  const seven = onPath('pwsh');
  if (seven) return (found = { kind: 'powershell', name: 'PowerShell 7', file: seven });
  return (found = { kind: 'powershell', name: 'Windows PowerShell 5.1', file: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') });
}

/** The shell of the user's own terminal: on Windows, the one where `dir` and `copy` work, as before. */
export const userShell = () => (WIN ? { kind: 'cmd', name: 'cmd', file: process.env.ComSpec || 'cmd.exe' } : detectShell());

export function shellArgs(shell, command) {
  if (shell.kind === 'cmd') return ['/d', '/s', '/c', `"${command}"`];
  if (shell.kind === 'bash') return ['-c', command];
  // Windows PowerShell 5.1 reads and writes files in the old letters of the system: a file with accents came out damaged, and
  // was written back so (Codex, issue 23044; OpenCode, issue 53038).
  // Its two usual modules are named at once: looking for a command, it reads all those of the computer, 10 to 16 seconds each
  // time, and a short command ends before it can keep what it found (PowerShell, issue 28375).
  const files = shell.name.endsWith('5.1')
    ? `Import-Module Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility; ${['Get-Content', 'Set-Content', 'Add-Content', 'Out-File', 'Select-String'].map((c) => `$PSDefaultParameterValues['${c}:Encoding']='utf8'; `).join('')}`
    : '';
  // Encoded: no quote is lost on the way. The exit code of the last program is given back as it is.
  const script = `$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8; ${files}\n${command}\nif ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }`;
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

/** The program and all those it started. */
export function killTree(proc) {
  if (!proc?.pid || proc.killedTree) return;
  proc.killedTree = true;
  if (WIN) return void spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
  const kill = (signal) => {
    try {
      process.kill(-proc.pid, signal);
    } catch {
      // gone, or not the head of a group
      if (proc.exitCode === null) proc.kill(signal);
    }
  };
  kill('SIGTERM');
  setTimeout(() => kill('SIGKILL'), 1500).unref();
}

/** `detached`: the head of its own group, so that the whole group can be stopped. */
export const spawnShell = (command, { cwd, env, shell = detectShell() }) => spawn(shell.file, shellArgs(shell, command), { cwd, env: env || cleanEnv(), windowsHide: true, windowsVerbatimArguments: shell.kind === 'cmd', detached: !WIN, stdio: ['ignore', 'pipe', 'pipe'] });

const KEPT = 4_000_000;

/**
 * @param {{command:string, cwd:string, timeoutMs?:number, signal?:AbortSignal, onData?:(text:string)=>void}} p
 * @returns {Promise<{code:number|null, output:string, timedOut:boolean, aborted:boolean, ms:number}>} stdout and stderr, as they came
 */
export function runCommand({ command, cwd, timeoutMs = 120_000, signal, onData = () => {}, shell, env }) {
  return new Promise((resolve) => {
    const from = Date.now();
    let output = '';
    let state = { timedOut: false, aborted: false };
    if (signal?.aborted) return resolve({ code: null, output, timedOut: false, aborted: true, ms: 0 });
    const proc = spawnShell(command, { cwd, env, shell });
    const read = { out: consoleText(), err: consoleText() };
    const take = (from) => (chunk) => {
      const text = read[from].write(chunk);
      if (output.length < KEPT) output += text;
      onData(text);
    };
    proc.stdout.on('data', take('out'));
    proc.stderr.on('data', take('err'));
    const stop = (why) => {
      state = { ...state, ...why };
      killTree(proc);
    };
    const timer = setTimeout(() => stop({ timedOut: true }), timeoutMs);
    const onAbort = () => stop({ aborted: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    let over = false;
    const end = (code) => {
      if (over) return;
      over = true;
      output += read.out.end() + read.err.end();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ code, output, ...state, ms: Date.now() - from });
    };
    proc.on('error', (err) => {
      output += err.message;
      end(127);
    });
    proc.on('close', end);
    // A server left running in the background holds the pipes: the command itself is over.
    proc.on('exit', (code) => setTimeout(() => end(code), 400));
  });
}
