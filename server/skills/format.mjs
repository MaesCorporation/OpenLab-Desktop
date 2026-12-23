// Reads a skill in the open AgentSkills format (agentskills.io/specification): a folder with a SKILL.md.
// Skills written for other applications are taken as they are: what they ask for in the words of
// another one (`metadata.openclaw`, `allowed-tools: Bash Read`) is translated, never granted.
import yaml from 'js-yaml';
import { tr } from '../i18n.mjs';

const fail = (message) => Object.assign(new Error(message), { status: 400 });
const MAX_FRONT = 64 * 1024;
const text = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');
const object = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v, ok) => [...new Set((Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\s,]+/) : []).slice(0, 50).map((x) => String(x).trim()).filter((x) => ok.test(x)))];

const BIN = /^[\w.+-]{1,64}$/;
const ENV = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const CONFIG = /^[\w.-]{1,100}$/;
const OS = { darwin: 'darwin', macos: 'darwin', mac: 'darwin', linux: 'linux', win32: 'win32', windows: 'win32' };
export const OS_NAMES = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' };

/** Tools of other applications, and the ones of OpenLab that do the same. '' when there is none. */
const TOOLS = {
  bash: 'connector_shell_exec',
  shell: 'connector_shell_exec',
  exec: 'connector_shell_exec',
  powershell: 'connector_shell_exec',
  read: 'connector_fs_',
  glob: 'connector_fs_',
  grep: 'connector_fs_',
  ls: 'connector_fs_',
  websearch: 'connector_web_search',
  web_search: 'connector_web_search',
  webfetch: 'connector_http_fetch',
  web_fetch: 'connector_http_fetch',
};

/** Frontmatter in YAML; when it is not valid, one `key: value` for each line, as other applications do. */
function readFront(raw) {
  if (raw.length > MAX_FRONT) throw fail(tr('En-tête de SKILL.md trop long.', 'The header of SKILL.md is too long.'));
  try {
    const out = yaml.load(raw, { schema: yaml.JSON_SCHEMA });
    if (out && typeof out === 'object' && !Array.isArray(out)) return out;
  } catch {
    // read line by line below
  }
  const out = {};
  for (const line of raw.split('\n')) {
    const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  }
  return out;
}

function nested(v) {
  if (typeof v !== 'string') return object(v);
  try {
    return object(yaml.load(v.slice(0, MAX_FRONT), { schema: yaml.JSON_SCHEMA }));
  } catch {
    return {};
  }
}

/** How the author says a missing program is installed. Shown, never run. */
function hints(install) {
  return (Array.isArray(install) ? install : [])
    .slice(0, 10)
    .map((i) => {
      const what = text(i?.formula || i?.cask || i?.package || i?.module || i?.url, 200);
      if (!what) return null;
      const how = { brew: `brew install ${what}`, node: `npm install -g ${what}`, go: `go install ${what}`, uv: `uv tool install ${what}`, download: what }[i.kind] || what;
      return { bins: list(i.bins, BIN), how };
    })
    .filter(Boolean);
}

/**
 * @param {string} source  content of SKILL.md
 * @returns {{name:string, description:string, body:string, version:string, license:string, compatibility:string, homepage:string,
 *   requires:{bins:string[], anyBins:string[], env:string[], config:string[], os:string[]}, optionalEnv:string[], always:boolean,
 *   install:object[], tools:string[], otherTools:string[]}}
 * @throws when there is no name or no description
 */
export function parseSkill(source) {
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(String(source).replace(/^﻿/, '').replace(/\r\n?/g, '\n'));
  if (!m) throw fail(tr('SKILL.md n’a pas d’en-tête (--- name, description ---).', 'SKILL.md has no header (--- name, description ---).'));
  const front = readFront(m[1]);
  const name = text(front.name, 64);
  const description = text(front.description, 1024);
  if (!name) throw fail(tr('SKILL.md n’indique pas de nom (name).', 'SKILL.md gives no name.'));
  if (!description) throw fail(tr('SKILL.md n’indique pas de description : impossible de savoir quand l’utiliser.', 'SKILL.md gives no description: there is no way to know when to use it.'));
  const meta = nested(front.metadata);
  // `clawdbot`: older name of the same block, still found in many published skills.
  const extra = nested(meta.openclaw || meta.clawdbot || meta.clawdis);
  const requires = object(extra.requires);
  const env = list(requires.env, ENV);
  const asked = (Array.isArray(front['allowed-tools']) ? front['allowed-tools'].map(String) : text(front['allowed-tools'], 2000).match(/[\w.:-]+(?:\([^)]*\))?/g) || []).slice(0, 60).map((t) => t.replace(/\(.*$/, '').trim()).filter(Boolean);
  const tools = new Set();
  const otherTools = new Set();
  for (const t of asked) {
    const known = TOOLS[t.toLowerCase()];
    if (known) tools.add(known);
    else if (/^mcp__[\w-]+/.test(t)) tools.add(`mcp__${t.split('__')[1]}__`);
    else otherTools.add(t.slice(0, 60));
  }
  const homepage = text(front.homepage || extra.homepage || meta.homepage, 300);
  return {
    name,
    description,
    body: (m[2] || '').trim(),
    version: text(front.version ?? meta.version ?? extra.version, 40),
    license: text(front.license, 200),
    author: text(typeof front.author === 'string' ? front.author : (meta.author ?? extra.author), 80),
    compatibility: text(front.compatibility, 500),
    homepage: /^https:\/\/[^\s"'<>]+$/.test(homepage) ? homepage : '',
    requires: { bins: list(requires.bins, BIN), anyBins: list(requires.anyBins, BIN), env, config: list(requires.config, CONFIG), os: [...new Set(list(extra.os, /^\w+$/).map((o) => OS[o.toLowerCase()]).filter(Boolean))] },
    optionalEnv: list([extra.primaryEnv].filter(Boolean), ENV).filter((e) => !env.includes(e)),
    always: extra.always === true,
    install: hints(extra.install),
    tools: [...tools],
    otherTools: [...otherTools],
  };
}
