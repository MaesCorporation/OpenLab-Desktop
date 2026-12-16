import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { delocalizeSkill, localizeSkill } from '../builtin-labels.mjs';
import { tr } from '../i18n.mjs';

export class SkillsManager {
  constructor(db) {
    this.db = db;
    this.skillsDir = path.join(this.db.dataDir, 'skills');
    if (!fs.existsSync(this.skillsDir)) fs.mkdirSync(this.skillsDir, { recursive: true });
  }

  listSkills() {
    return this.db.db
      .prepare('SELECT * FROM skills ORDER BY is_builtin DESC, name ASC')
      .all()
      .map((s) => ({
        ...s,
        triggers: JSON.parse(s.triggers_json || '[]'),
        scripts: JSON.parse(s.scripts_json || '[]'),
        connectors: JSON.parse(s.connectors_json || '[]'),
        enabled: Boolean(s.enabled),
        is_builtin: Boolean(s.is_builtin),
      }))
      .map(localizeSkill);
  }

  saveSkill(skill) {
    skill = delocalizeSkill(skill);
    const now = new Date().toISOString();
    const id = skill.id || `skill-${crypto.randomUUID().slice(0, 8)}`;
    const existing = this.db.db.prepare('SELECT created_at FROM skills WHERE id = ?').get(id);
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
        JSON.stringify(skill.scripts || []),
        JSON.stringify(skill.connectors || []),
        skill.enabled !== false ? 1 : 0,
        skill.is_builtin ? 1 : 0,
        skill.folder_path || '',
        existing?.created_at || now,
        now
      );
    return this.listSkills().find((s) => s.id === id);
  }

  deleteSkill(id) {
    this.db.db.prepare('DELETE FROM skills WHERE id = ?').run(id);
  }

  importSkillMd(markdownContent, folderPath = '') {
    let name = 'Skill Importé';
    let description = '';
    let instructions = markdownContent;
    let triggers = [];

    const fmMatch = markdownContent.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
    if (fmMatch) {
      const fm = fmMatch[1];
      instructions = fmMatch[2].trim();
      const nameMatch = fm.match(/^name:\s*(.+)$/m);
      const descMatch = fm.match(/^description:\s*(.+)$/m);
      const trigMatch = fm.match(/^triggers:\s*\[(.+)\]$/m);
      if (nameMatch) name = nameMatch[1].trim().replace(/^["']|["']$/g, '');
      if (descMatch) description = descMatch[1].trim().replace(/^["']|["']$/g, '');
      if (trigMatch) triggers = trigMatch[1].split(',').map((t) => t.trim().replace(/^["']|["']$/g, ''));
    }

    return this.saveSkill({
      name,
      description,
      instructions,
      triggers,
      folder_path: folderPath,
      enabled: true,
      is_builtin: false,
    });
  }

  matchSkillsForPrompt(prompt, explicitSkillIds = []) {
    const active = this.listSkills().filter((s) => s.enabled);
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

  getActiveTools() {
    const skills = this.listSkills().filter((s) => s.enabled && s.scripts?.length > 0);
    return skills.map((s) => ({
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
    }));
  }

  async executeSkillTool(toolName, args = {}, { signal } = {}) {
    const skills = this.listSkills();
    const skill = skills.find((s) => `skill_exec_${s.id.replace(/[^a-zA-Z0-9_]/g, '_')}` === toolName);
    if (!skill) throw new Error(`Skill introuvable pour ${toolName}`);
    const script = skill.scripts?.[args.scriptIndex || 0];
    if (!script) throw new Error(tr('Aucun script configuré dans ce Skill', 'No script configured in this skill'));

    return new Promise((resolve) => {
      const cmd = `${script.command} ${args.args || ''}`.trim();
      exec(cmd, { cwd: skill.folder_path || process.cwd(), timeout: 20000, signal }, (err, stdout, stderr) => {
        resolve({ exitCode: err ? err.code || 1 : 0, stdout, stderr });
      });
    });
  }
}
