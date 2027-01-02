import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { delocalizeSkill, localizeSkill } from '../builtin-labels.mjs';
import { tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';
import { SkillPackages } from './packages.mjs';

const words = (t) =>
  new Set(
    String(t || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3)
  );
/** Is this request about that skill? Its name, or two words of its description. */
function speaksOf(prompt, s) {
  const said = words(prompt);
  if ([...words(s.name)].some((w) => said.has(w))) return true;
  return [...words(s.description)].filter((w) => said.has(w)).length >= 2;
}

export class SkillsManager {
  /**
   * @param {object} db
   * @param {{fetchImpl?:typeof fetch, secrets?:() => string[], revoke?:(tool:string) => void, onChange?:() => void}} [deps]
   */
  constructor(db, { fetchImpl = fetch, secrets = () => [], revoke = () => {}, onChange = () => {} } = {}) {
    this.db = db;
    this.secrets = secrets;
    this.onChange = onChange;
    /** Those that come from elsewhere (packages.mjs). The others are written by the user, or come with OpenLab. */
    this.packages = new SkillPackages({ db, fetchImpl, revoke, log: (e) => this.log(e) });
    this.skillsDir = path.join(this.db.dataDir, 'skills');
    if (!fs.existsSync(this.skillsDir)) fs.mkdirSync(this.skillsDir, { recursive: true });
  }

  listSkills() {
    return this.db.db
      .prepare('SELECT * FROM skills ORDER BY is_builtin DESC, name ASC')
      .all()
      .map(({ package_json, everywhere, ...s }) => ({
        ...s,
        ...(package_json ? { external: this.packages.view(s.id) } : {}),
        triggers: JSON.parse(s.triggers_json || '[]'),
        scripts: JSON.parse(s.scripts_json || '[]'),
        connectors: JSON.parse(s.connectors_json || '[]'),
        enabled: Boolean(s.enabled),
        is_builtin: Boolean(s.is_builtin),
      }))
      .map((s) => localizeSkill(s.external ? { ...s, tools: s.external.tools, missing: s.external.missing } : s));
  }

  // --- Journal: what was installed, given to a model, or run. Never what was said. ---

  log({ skillId, name = '', event, agentId = '', conversationId = '', runId = '', detail = '' }) {
    const kept = conversationId.startsWith('temporary-') ? '' : conversationId;
    this.db.db
      .prepare('INSERT INTO skill_log (at, skill_id, name, event, agent_id, conversation_id, run_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(new Date().toISOString(), skillId, name, event, agentId, kept, runId, redactText(detail, this.secrets()).slice(0, 400));
    this.onChange();
  }

  journal(limit = 200) {
    return this.db.db.prepare('SELECT * FROM skill_log ORDER BY id DESC LIMIT ?').all(limit);
  }

  /**
   * A skill the user writes: a name and a text. Nothing that runs, and nothing that comes from elsewhere,
   * gets in this way: that is for packages.mjs, after a preview. Commands saved by an older version stay
   * as they were, and cannot be changed from here.
   */
  saveSkill(skill) {
    if (skill.id && this.packages.get(skill.id)) {
      // Its files are those the user accepted: only the switch changes here.
      this.packages.update(skill.id, { enabled: skill.enabled !== false });
      return this.listSkills().find((s) => s.id === skill.id);
    }
    if (String(skill.id || '').startsWith('ext-')) throw Object.assign(new Error(tr('Un skill venu d’ailleurs s’installe après son aperçu.', 'A skill from elsewhere is installed after its preview.')), { status: 400 });
    skill = delocalizeSkill(skill);
    const now = new Date().toISOString();
    const id = skill.id || `skill-${crypto.randomUUID().slice(0, 8)}`;
    const existing = this.db.db.prepare('SELECT created_at, scripts_json, folder_path, is_builtin FROM skills WHERE id = ?').get(id);
    this.db.db
      .prepare(
        `INSERT OR REPLACE INTO skills (id, name, description, instructions, triggers_json, scripts_json, connectors_json, enabled, is_builtin, folder_path, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        skill.name,
        skill.description || '',
        skill.instructions || '',
        JSON.stringify(skill.triggers || []),
        existing?.scripts_json || '[]',
        JSON.stringify(skill.connectors || []),
        skill.enabled !== false ? 1 : 0,
        existing?.is_builtin ? 1 : 0,
        existing?.folder_path || '',
        existing?.created_at || now,
        now
      );
    return this.listSkills().find((s) => s.id === id);
  }

  deleteSkill(id) {
    if (this.packages.get(id)) return this.packages.uninstall(id);
    this.db.db.prepare('DELETE FROM skills WHERE id = ?').run(id);
  }

  /**
   * Installed skills for this request: those of the agent, those the user picked, and those turned on
   * everywhere when the request is about them. `waiting`: wanted, but something is missing.
   */
  installedFor(prompt, ids = []) {
    const list = this.packages.list().filter((s) => s.enabled && (ids.includes(s.id) || (s.everywhere && speaksOf(prompt, s))));
    const ready = list.filter((s) => this.packages.usable(s));
    return { ready, waiting: list.filter((s) => !ready.includes(s)) };
  }

  matchSkillsForPrompt(prompt, explicitSkillIds = []) {
    const active = this.listSkills().filter((s) => s.enabled && !s.external);
    const matched = new Map();

    for (const s of active) {
      if (explicitSkillIds.includes(s.id)) {
        matched.set(s.id, s);
        continue;
      }
      const lower = (prompt || '').toLowerCase();
      for (const trig of s.triggers) {
        if (trig && lower.includes(trig.toLowerCase())) {
          matched.set(s.id, s);
          break;
        }
      }
    }
    return Array.from(matched.values());
  }

  /** @param {object[]|null} [installed] installed skills of this request; null: all of them, for the screens */
  getActiveTools(installed = null) {
    const skills = this.listSkills().filter((s) => s.enabled && !s.external && s.scripts?.length > 0);
    const list = installed || this.packages.list().filter((s) => this.packages.usable(s));
    return [...this.packages.tools(list), ...(installed ? this.packages.readTool(list) : []), ...skills.map((s) => ({
      name: `skill_exec_${s.id.replace(/[^a-zA-Z0-9_]/g, '_')}`,
      source: `skill:${s.name}`,
      description: tr(`Exécuter le script du Skill "${s.name}": ${s.description}`, `Run the script of the skill "${s.name}": ${s.description}`),
      inputSchema: {
        type: 'object',
        properties: {
          scriptIndex: { type: 'number', description: tr('Index du script (0 par défaut)', 'Script index (0 by default)') },
          args: { type: 'string', description: tr('Arguments CLI à passer au script', 'CLI arguments to pass to the script') },
        },
      },
    }))];
  }

  async executeSkillTool(toolName, args = {}, opts = {}) {
    if (this.packages.ofTool(toolName)) return this.packages.run(toolName, args, opts);
    const { signal } = opts;
    const skills = this.listSkills();
    const skill = skills.find((s) => `skill_exec_${s.id.replace(/[^a-zA-Z0-9_]/g, '_')}` === toolName);
    if (!skill) throw new Error(`Skill introuvable pour ${toolName}`);
    const script = skill.scripts?.[args.scriptIndex || 0];
    if (!script) throw new Error(tr('Aucun script configuré dans ce Skill', 'No script configured in this skill'));

    return new Promise((resolve) => {
      const cmd = `${script.command} ${args.args || ''}`.trim();
      exec(cmd, { cwd: skill.folder_path || process.cwd(), maxBuffer: 20_000_000, signal }, (err, stdout, stderr) => {
        resolve({ exitCode: err ? err.code || 1 : 0, stdout, stderr });
      });
    });
  }
}
