// The know-how it is given, one skill at a time and never without its security panel, and the MCP servers it can use.
import React, { useEffect, useState } from 'react';
import type { Skill, SkillChoice, SkillPreviewData, SkillSource, SkillText } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { SkillCatalog } from '../../../CatalogList';
import { HuggingFaceCard } from '../../../HuggingFaceCard';
import { ServerBox } from '../../../ServerBox';
import { AddSkillForm } from '../../../skills/AddSkillForm';
import { SkillFacts } from '../../../skills/SkillFacts';
import { SkillPreview } from '../../../skills/SkillPreview';
import { btn, field, panel } from '../../../ui';
import { SkillGate, SkillTrial, useSkillGate } from '../SkillGate';
import { giving, scriptsBy, Switch } from '../shared';
import { chip } from './Brain';
import { Earlier, editor, FileFold, Seen, type View } from './files';
import { ToolRow, useTools } from './Tools';
import type { SectionProps } from './types';
import { Fold, Group, note } from './ui';

/** The SKILL.md of the skill chosen. One from elsewhere is never changed where it is: a change makes a copy. */
const SkillFile: React.FC<{
  skill: Skill;
  stamp: number;
  onTry: SectionProps['onTrySkill'];
  /** Another skill takes its place for this agent. */
  onCopied: (from: string, to: string, skills: Skill[]) => void;
}> = ({ skill, stamp, onTry, onCopied }) => {
  const [file, setFile] = useState<SkillText | null>(null);
  const [view, setView] = useState<View>('see');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<SkillPreviewData | null>(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const load = () =>
    api
      .skillText(skill.id)
      .then((r) => (setFile(r), setText(r.text)))
      .catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, [skill.id, stamp]);
  const save = async (words = text) => {
    setError('');
    setSaid('');
    try {
      const r = await api.saveSkillText(skill.id, words);
      if (r.preview) return setPreview(r.preview);
      setSaid(
        r.id === skill.id ? tx('Enregistré.', 'Saved.') : tx('Votre copie est prête, et cet agent s’en sert.', 'Your copy is ready, and this agent uses it.')
      );
      onCopied(skill.id, r.id!, r.skills || []);
      if (r.id === skill.id) await load();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  return (
    <>
      <FileFold
        id="SKILL"
        name={`${skill.name} · SKILL.md`}
        state={
          file &&
          (file.own
            ? tx('à vous', 'yours')
            : file.copy
              ? tx('votre copie', 'your copy')
              : tx('d’origine, jamais modifié sur place', 'original, never changed in place'))
        }
        view={view}
        onView={setView}
        folder={file && skill.external ? () => void api.openSkillFolder(skill.id).catch((e) => setError(e.message)) : undefined}
      >
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
        {said && (
          <p role="status" className={note}>
            {said}
          </p>
        )}
        {!file ? null : view === 'see' ? (
          <div className="space-y-4">
            <Seen text={file.text} />
            <section className="pt-3 border-t border-[var(--border-subtle)]">
              <h4 className="mb-2 text-[13px] font-medium text-[var(--text-primary)]">{tx('Aperçu de sécurité', 'Security preview')}</h4>
              <SkillFacts about={file.about} />
            </section>
            <SkillTrial onTry={(prompt) => onTry(skill.id, prompt)} />
          </div>
        ) : view === 'edit' ? (
          <div className="space-y-2">
            {file.why && <p className={note}>{file.why}</p>}
            <textarea
              rows={14}
              spellCheck
              value={text}
              aria-label="SKILL.md"
              data-testid="skill-text"
              onChange={(e) => setText(e.target.value)}
              className={editor}
            />
            <button type="button" onClick={() => void save()} disabled={text === file.text} className={btn.secondary} data-testid="skill-save">
              {file.own
                ? tx('Enregistrer le skill', 'Save the skill')
                : file.copy
                  ? tx('Relire et enregistrer', 'Read again and save')
                  : tx('Créer ma copie', 'Make my copy')}
            </button>
          </div>
        ) : (
          <Earlier
            stamp={file.text}
            load={async () => file.versions}
            open={(n) => api.skillTextVersion(skill.id, n)}
            onBack={(content) => (setText(content), setView('edit'))}
            empty={tx('Une seule version pour l’instant.', 'Only one version so far.')}
          />
        )}
      </FileFold>
      {preview && (
        <SkillPreview
          preview={preview}
          onClose={() => setPreview(null)}
          onInstall={async () => {
            const r = await api.installSkill(preview.token);
            setPreview(null);
            setSaid(tx('Votre copie est prête, et cet agent s’en sert.', 'Your copy is ready, and this agent uses it.'));
            onCopied(skill.id, r.id, r.skills);
            await load();
          }}
        />
      )}
    </>
  );
};

/** From the catalogue, GitHub, an address, a folder or an archive: read first, installed next, given last. */
const AddSkill: React.FC<{ onAdded: (id: string, skills: Skill[]) => void }> = ({ onAdded }) => {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<{ list: SkillChoice[]; from: SkillSource } | null>(null);
  const [preview, setPreview] = useState<SkillPreviewData | null>(null);
  const read = async (source: SkillSource) => {
    setBusy('read');
    setError('');
    setChoices(null);
    try {
      const p = await api.previewSkill(source);
      if ('choices' in p) setChoices({ list: p.choices, from: source });
      else setPreview(p);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="space-y-4">
      <AddSkillForm busy={busy} onRead={read} />
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      {choices && (
        <div className={`${panel} p-3 flex flex-wrap gap-1.5`} role="group" aria-label={tx('Lequel ?', 'Which one?')}>
          {choices.list.map((c) => (
            <button
              key={c.label}
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void read(choices.from.type === 'zip' ? { ...choices.from, dir: c.dir } : { input: c.source! })}
              className={btn.secondary}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
      <SkillCatalog onPick={(ref) => void read({ input: ref })} busy={Boolean(busy)} />
      {preview && (
        <SkillPreview
          preview={preview}
          onClose={() => setPreview(null)}
          onInstall={async () => {
            const r = await api.installSkill(preview.token);
            setPreview(null);
            onAdded(r.id, r.skills);
          }}
        />
      )}
    </div>
  );
};

export const Skills: React.FC<SectionProps> = (p) => {
  const { spec, set, skills, servers, stamp, onTrySkill, onUpdateSkills, onUpdateServers, onOpenSkills } = p;
  const { change, gate } = useSkillGate(skills, spec, set, onTrySkill);
  const tools = useTools(p);
  const [chosen, setChosen] = useState('');
  const [fresh, setFresh] = useState<Skill | null>(null);
  const [adding, setAdding] = useState(false);
  const usable = skills.filter((s) => s.enabled);
  const near = usable.filter((s) => !s.is_builtin || spec.skill_ids.includes(s.id));
  const far = usable.filter((s) => !near.includes(s));
  const given = usable.filter((s) => spec.skill_ids.includes(s.id));
  const shown = usable.find((s) => s.id === chosen) || given[0] || near[0];
  const row = (s: Skill) => (
    <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5" data-skill={s.id}>
      <button type="button" onClick={() => setChosen(s.id)} aria-pressed={shown?.id === s.id} className="flex-1 min-w-40 text-left">
        <span className="block text-[13px] text-[var(--text-primary)]">{s.name}</span>
        <span className={`block truncate ${note}`}>{s.description}</span>
      </button>
      {s.external && <span className={chip}>{s.external.scripts.length ? tx('avec scripts', 'with scripts') : tx('instructions', 'instructions')}</span>}
      <Switch
        on={spec.skill_ids.includes(s.id)}
        onChange={(on) => (setChosen(s.id), change({ skill_ids: on ? [...spec.skill_ids, s.id] : spec.skill_ids.filter((x) => x !== s.id) }))}
        label={s.name}
      />
    </li>
  );
  return (
    <div>
      <Group
        id="skills"
        title={tx('Skills de cet agent', 'Skills of this agent')}
        help={tx(
          'Donnés un par un, à cet agent seulement. Un skill qui vient d’ailleurs montre d’abord ce qu’il contient.',
          'Given one by one, to this agent only. A skill from elsewhere first shows what it holds.'
        )}
      >
        {near.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]" aria-label="Skills">
            {near.map(row)}
          </ul>
        ) : (
          <p className={note}>{tx('Aucun skill à vous pour l’instant.', 'No skill of yours so far.')}</p>
        )}
        {far.length > 0 && (
          <details>
            <summary className={`py-1 cursor-pointer ${note}`}>
              {tx(`${far.length} skill(s) d’OpenLab, pour le travail logiciel`, `${far.length} skill(s) of OpenLab, for software work`)}
            </summary>
            <ul className="divide-y divide-[var(--border-subtle)]">{far.map(row)}</ul>
          </details>
        )}
      </Group>
      <Fold
        id="add-skill"
        title={tx('Ajouter un skill', 'Add a skill')}
        value={tx('catalogue, GitHub ou fichier', 'catalogue, GitHub or file')}
        open={adding}
        onOpen={setAdding}
      >
        {adding && (
          <AddSkill
            onAdded={(id, all) => {
              onUpdateSkills(all);
              setAdding(false);
              setChosen(id);
              setFresh(all.find((s) => s.id === id) || null);
            }}
          />
        )}
      </Fold>
      <Group
        id="mcp"
        title={tx('Serveurs MCP', 'MCP servers')}
        help={tx(
          'Un serveur local tourne dans une boîte fermée. Vous lui ouvrez les dossiers et les sites un par un, pour tous les agents.',
          'A local server runs in a closed box. You open folders and sites to it one by one, for all agents.'
        )}
        action={
          <button type="button" onClick={onOpenSkills} className={btn.ghost}>
            {tx('Gérer', 'Manage')}
          </button>
        }
      >
        <HuggingFaceCard onAdded={onUpdateServers} running={tools.groups.map((g) => g.id)} agent={{ tools: spec.tools, give: (ids) => spec.tools && set({ tools: [...new Set([...spec.tools, ...ids])] }) }} />
        {servers.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {servers.map((s) => {
              const group = tools.groups.find((g) => g.id === `mcp__${s.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`);
              return (
                <li key={s.id} className="py-1" data-testid="agent-server">
                  <ul>
                    {group ? (
                      <ToolRow
                        {...group}
                        label={s.name}
                        help={tx(`${s.tools.length} outil(s) · en marche`, `${s.tools.length} tool(s) · running`)}
                        tools={tools}
                        spec={spec}
                      />
                    ) : (
                      <li className="flex items-center gap-3 py-2.5">
                        <span className="flex-1 min-w-40">
                          <span className="block text-[13px] text-[var(--text-primary)]">{s.name}</span>
                          <span className={`block ${note}`}>
                            {tx('Arrêté : ses outils apparaissent quand il tourne.', 'Stopped: its tools appear when it runs.')}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void api
                              .startMCP(s.id)
                              .then((r) => onUpdateServers(r.servers))
                              .catch(() => {})
                          }
                          className={btn.ghost}
                        >
                          {tx('Démarrer', 'Start')}
                        </button>
                      </li>
                    )}
                  </ul>
                  <ServerBox server={s} onChange={onUpdateServers} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={note}>{tx('Aucun serveur. Vous pouvez en ajouter dans Plug-ins.', 'No server. You can add one in Plug-ins.')}</p>
        )}
      </Group>
      <div className="pt-5 space-y-3">
        {shown ? (
          <>
            {usable.length > 1 && (
              <label className={`flex flex-wrap items-center gap-2 ${note}`}>
                {tx('Fichier affiché', 'File shown')}
                <select value={shown.id} onChange={(e) => setChosen(e.target.value)} data-testid="skill-shown" className={`${field} !w-auto max-w-full`}>
                  {[...near, ...far].map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <SkillFile
              key={shown.id}
              skill={shown}
              stamp={stamp}
              onTry={onTrySkill}
              onCopied={(from, to, all) => {
                if (all.length) onUpdateSkills(all);
                setChosen(to);
                if (from !== to && spec.skill_ids.includes(from)) set({ skill_ids: spec.skill_ids.map((x) => (x === from ? to : x)) });
              }}
            />
          </>
        ) : (
          <p className={note} data-setting="file:SKILL">
            {tx('Le fichier SKILL.md s’affiche ici dès qu’il y a un skill.', 'The SKILL.md file is shown here as soon as there is a skill.')}
          </p>
        )}
      </div>
      {gate}
      {fresh && (
        <SkillGate
          skill={fresh}
          runs={scriptsBy(spec)}
          onTry={onTrySkill}
          onClose={() => setFresh(null)}
          onGive={() => (set(giving(spec, fresh)), setFresh(null))}
        />
      )}
    </div>
  );
};
