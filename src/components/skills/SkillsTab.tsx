// The skills: those that come from elsewhere, those of OpenLab, and those the user writes.
import React, { useRef, useState } from 'react';
import { Download, FileArchive, FolderOpen, Loader2, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type { Agent, Skill, SkillChoice, SkillFile, SkillPreviewData, SkillSource } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { SkillCatalog } from '../CatalogList';
import { Check } from '../agents/AgentFields';
import { Sure } from '../dialog';
import { btn, EmptyState, field, panel } from '../ui';
import { FileList, originText, SkillPreview } from './SkillPreview';

interface Props {
  skills: Skill[];
  agents: Agent[];
  onUpdate: (s: Skill[]) => void;
}

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export const SkillsTab: React.FC<Props> = ({ skills, agents, onUpdate }) => {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<(Partial<Skill> & { triggersText?: string }) | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [choices, setChoices] = useState<{ list: SkillChoice[]; from: SkillSource } | null>(null);
  const [preview, setPreview] = useState<SkillPreviewData | null>(null);
  const [fresh, setFresh] = useState('');
  const zip = useRef<HTMLInputElement>(null);
  const bridge = (window as any).electronAPI;

  const look = async (what: string, ask: () => Promise<SkillPreviewData | { choices: SkillChoice[] }>, from?: SkillSource) => {
    setBusy(what);
    setError('');
    setNote('');
    setChoices(null);
    try {
      const p = await ask();
      if ('choices' in p) setChoices({ list: p.choices, from: from! });
      else setPreview(p);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy('');
    }
  };
  const read = (source: SkillSource) => look('read', () => api.previewSkill(source), source);
  /** One of the skills of a source that holds several. */
  const pick = (c: SkillChoice) => read(choices!.from.type === 'zip' ? { ...choices!.from, dir: c.dir } : { input: c.source! });

  const installed = skills.filter((s) => s.external);
  const others = skills.filter((s) => !s.external);

  const saveDraft = async () => {
    if (!draft?.name || !draft.instructions) return;
    const { triggersText, ...rest } = draft;
    const triggers = triggersText === undefined ? draft.triggers || [] : triggersText.split(',').map((t) => t.trim()).filter(Boolean);
    onUpdate((await api.saveSkill({ ...rest, triggers })).skills);
    setDraft(null);
  };

  return (
    <div className="space-y-5" data-testid="skills">
      <SkillCatalog onPick={(ref) => read({ input: ref })} busy={Boolean(busy)} />
      <div className="flex flex-wrap gap-2">
        <button onClick={() => (setAdding(!adding), setDraft(null))} aria-expanded={adding} data-testid="skill-add" className={btn.primary}>
          <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Installer un skill', 'Install a skill')}
        </button>
        <button onClick={() => (setDraft({ name: '', description: '', instructions: '', triggers: [], enabled: true }), setAdding(false))} className={btn.secondary}>
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Écrire un skill', 'Write a skill')}
        </button>
      </div>

      {adding && (
        <form
          className={`${panel} p-4 space-y-3`}
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) read({ input: input.trim() });
          }}
        >
          <label htmlFor="skill-source" className="block text-[13px] font-medium text-[var(--text-primary)]">
            {tx('Nom sur ClawHub, dépôt GitHub, ou adresse', 'Name on ClawHub, GitHub repository, or address')}
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="skill-source" value={input} onChange={(e) => setInput(e.target.value)} placeholder="@auteur/nom" autoComplete="off" spellCheck={false} className={`${field} flex-1 !w-auto min-w-60`} />
            <button type="submit" disabled={!input.trim() || Boolean(busy)} data-testid="skill-read" className={btn.primary}>
              {busy === 'read' && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {busy === 'read' ? tx('Lecture…', 'Reading…') : tx('Lire avant d’installer', 'Read before installing')}
            </button>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {tx('Par exemple :', 'For example:')} <code>@auteur/nom</code>, <code>nom@1.2.0</code>, <code>propriétaire/dépôt/dossier@version</code>, {tx('ou une adresse clawhub.ai ou github.com.', 'or a clawhub.ai or github.com address.')}
          </p>
          <div className="flex flex-wrap gap-2">
            {bridge?.selectFolder && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={async () => {
                  const path = await bridge.selectFolder();
                  if (path) read({ type: 'folder', path });
                }}
                className={btn.secondary}
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Depuis un dossier', 'From a folder')}
              </button>
            )}
            <button type="button" disabled={Boolean(busy)} onClick={() => zip.current?.click()} className={btn.secondary}>
              <FileArchive className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Depuis une archive .zip', 'From a .zip archive')}
            </button>
            <input
              ref={zip}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              data-testid="skill-zip"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) read({ type: 'zip', name: file.name, dataBase64: await base64(file) });
              }}
            />
          </div>
        </form>
      )}
      {error && (
        <p role="alert" data-testid="skill-error" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-[13px] text-[var(--text-secondary)] break-words">
          {note}
        </p>
      )}
      {choices && (
        <section className={`${panel} p-4 space-y-2`} data-testid="skill-choices">
          <h2 className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Lequel ?', 'Which one?')}</h2>
          <div className="flex flex-wrap gap-1.5">
            {choices.list.map((c) => (
              <button key={c.label} type="button" disabled={Boolean(busy)} onClick={() => pick(c)} className={btn.secondary}>
                {c.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {draft && (
        <div className={`${panel} p-4 space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input value={draft.name || ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={tx('Nom du Skill', 'Skill name')} aria-label={tx('Nom du Skill', 'Skill name')} className={field} />
            <input
              value={draft.triggersText ?? (draft.triggers || []).join(', ')}
              onChange={(e) => setDraft({ ...draft, triggersText: e.target.value })}
              placeholder={tx('Déclencheurs (ex. : /audit, sécurité)', 'Triggers (e.g. /audit, security)')}
              aria-label={tx('Déclencheurs (ex. : /audit, sécurité)', 'Triggers (e.g. /audit, security)')}
              className={field}
            />
          </div>
          <input value={draft.description || ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder={tx('Description courte', 'Short description')} aria-label={tx('Description courte', 'Short description')} className={field} />
          <textarea
            rows={4}
            value={draft.instructions || ''}
            onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
            placeholder={tx('Instructions spécialisées (SKILL.md)…', 'Specialized instructions (SKILL.md)…')}
            aria-label={tx('Instructions spécialisées (SKILL.md)…', 'Specialized instructions (SKILL.md)…')}
            className={field}
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setDraft(null)} className={btn.secondary}>
              {tx('Annuler', 'Cancel')}
            </button>
            <button onClick={saveDraft} className={btn.primary}>
              {tx('Enregistrer', 'Save')}
            </button>
          </div>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Installés', 'Installed')}</h2>
        {installed.length === 0 ? (
          <EmptyState icon={<Sparkles className="w-7 h-7" />} title={tx('Aucun skill installé', 'No skill installed')}>
            {tx('Un skill apprend un savoir-faire à un agent. Ceux de ClawHub et de GitHub s’installent ici, après que vous les avez lus.', 'A skill teaches an agent how to do something. Those of ClawHub and GitHub are installed here, after you have read them.')}
          </EmptyState>
        ) : (
          installed.map((s) => (
            <InstalledSkill
              key={s.id}
              skill={s}
              agents={agents}
              open={fresh === s.id}
              checking={busy === s.id}
              onCheck={() => look(s.id, () => api.checkSkill(s.id))}
              onUpdate={onUpdate}
              onRemoved={(kept) => setNote(kept ? tx(`Désinstallé. Les fichiers écrits par ses scripts restent dans ${kept}`, `Removed. The files written by its scripts stay in ${kept}`) : tx('Désinstallé.', 'Removed.'))}
              onError={setError}
            />
          ))
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('D’OpenLab et les vôtres', 'From OpenLab, and yours')}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {others.map((s) => (
            <div key={s.id} className={`${panel} min-w-0 p-4 flex flex-col justify-between gap-3`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[var(--text-primary)]">{s.name}</span>
                  <Switch skill={s} onUpdate={onUpdate} />
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1.5">{s.description}</p>
                <div className="flex flex-wrap gap-1 mt-2">
                  {s.triggers.map((t) => (
                    <span key={t} className="text-[11px] font-mono-code px-1.5 py-0.5 rounded bg-[var(--bg-main)] text-[var(--accent)]">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              {!s.is_builtin && (
                <div className="flex justify-end">
                  <Sure
                    label={tx('Supprimer', 'Delete')}
                    ariaLabel={`${tx('Supprimer', 'Delete')} ${s.name}`}
                    icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    confirm={tx('Supprimer le skill', 'Delete the skill')}
                    consequence={tx('Ses instructions sont effacées, sans retour possible. Pour l’arrêter un moment, désactivez-le.', 'Its instructions are erased, for good. To stop it for a while, turn it off.')}
                    onConfirm={async () => onUpdate((await api.deleteSkill(s.id)).skills)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {preview && (
        <SkillPreview
          preview={preview}
          onClose={() => setPreview(null)}
          onInstall={async () => {
            const r = await api.installSkill(preview.token);
            onUpdate(r.skills);
            setPreview(null);
            setAdding(false);
            setInput('');
            setFresh(preview.update ? '' : r.id);
            setNote(preview.update ? tx(`${preview.name} est à jour.`, `${preview.name} is up to date.`) : tx(`${preview.name} est installé. Choisissez à qui le donner.`, `${preview.name} is installed. Choose who gets it.`));
          }}
        />
      )}
    </div>
  );
};

const Switch: React.FC<{ skill: Skill; onUpdate: (s: Skill[]) => void }> = ({ skill: s, onUpdate }) => (
  <button
    role="switch"
    aria-checked={s.enabled}
    aria-label={s.name}
    onClick={async () => onUpdate((await api.saveSkill({ ...s, enabled: !s.enabled })).skills)}
    className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] ${s.enabled ? 'bg-emerald-500/15 text-[var(--success)]' : 'bg-[var(--bg-main)] text-[var(--text-secondary)]'}`}
  >
    {s.enabled ? tx('Activé', 'On') : tx('Désactivé', 'Off')}
  </button>
);

interface CardProps {
  skill: Skill;
  agents: Agent[];
  open: boolean;
  checking: boolean;
  onCheck: () => void;
  onUpdate: (s: Skill[]) => void;
  onRemoved: (kept: string) => void;
  onError: (text: string) => void;
}

/** One installed skill: whether it is ready, who has it, and how to leave it. */
const InstalledSkill: React.FC<CardProps> = ({ skill: s, agents, open, checking, onCheck, onUpdate, onRemoved, onError }) => {
  const e = s.external!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<SkillFile[] | null>(null);
  const alive = agents.filter((a) => a.status !== 'archived');
  const has = alive.filter((a) => a.skill_ids.includes(s.id));
  const act = async (p: Promise<{ skills: Skill[] }>) => {
    try {
      onUpdate((await p).skills);
      return true;
    } catch (err: any) {
      onError(err.message || String(err));
      return false;
    }
  };
  const missing = s.missing || [];
  const state = !s.enabled ? tx('Désactivé', 'Off') : missing.length ? tx('À configurer', 'To be set up') : tx('Prêt', 'Ready');
  return (
    <article className={`${panel} p-4 space-y-3`} data-testid="installed-skill" data-skill={s.name} data-state={!s.enabled ? 'off' : missing.length ? 'missing' : 'ready'}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">
            {s.name} <span className={`ml-1 text-xs font-normal ${s.enabled && missing.length ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}>{state}</span>
          </h3>
          <p className="text-[13px] text-[var(--text-secondary)]">{s.description}</p>
          <p className="text-xs text-[var(--text-secondary)] break-words mt-1">
            {originText(e.origin)}
            {e.version && ` · ${e.version}`}
          </p>
        </div>
        <Switch skill={s} onUpdate={onUpdate} />
      </div>

      {s.enabled && missing.length > 0 && (
        <p className="text-[13px] text-[var(--text-primary)]" data-testid="skill-missing">
          {tx('Il lui manque :', 'It lacks:')} {missing.join(', ')}. {tx('En attendant, aucun modèle ne le reçoit.', 'Until then, no model gets it.')}
          {e.install.length > 0 && <span className="block text-xs text-[var(--text-secondary)]">{tx('Selon son auteur :', 'According to its author:')} {e.install.map((i) => i.how).join(' ; ')}</span>}
        </p>
      )}

      {e.env.length > 0 && (
        <form
          className="space-y-2"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (await act(api.setSkill(s.id, { env: values }))) setValues({});
          }}
        >
          {e.env.map((v) => (
            <label key={v.name} className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <code className="w-48 truncate text-[var(--text-primary)]" title={v.name}>
                {v.name}
              </code>
              <input
                type="password"
                autoComplete="off"
                value={values[v.name] || ''}
                onChange={(ev) => setValues({ ...values, [v.name]: ev.target.value })}
                placeholder={v.set ? tx('Enregistrée. Saisissez-en une autre pour la remplacer.', 'Saved. Type another one to replace it.') : v.required ? tx('Requise', 'Required') : tx('Facultative', 'Optional')}
                className={`${field} flex-1 !w-auto min-w-48 font-mono-code !py-1.5`}
              />
            </label>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={!Object.values(values).some((v) => v.trim())} className={btn.secondary}>
              {tx('Enregistrer', 'Save')}
            </button>
            <span className="text-xs text-[var(--text-secondary)]">{tx('Chiffrées sur cet ordinateur. Seuls les scripts de ce skill les reçoivent.', 'Encrypted on this computer. Only the scripts of this skill get them.')}</span>
          </div>
        </form>
      )}

      <details open={open} data-testid="skill-agents">
        <summary className="py-1 text-[13px] text-[var(--text-primary)] cursor-pointer">
          {tx('Donné à :', 'Given to:')} <span className="text-[var(--text-secondary)]">{[...has.map((a) => a.name), ...(e.everywhere ? [tx('discussions ordinaires', 'ordinary chats')] : [])].join(', ') || tx('personne pour l’instant', 'nobody yet')}</span>
        </summary>
        <div className="pt-2 pl-1 space-y-2">
          {alive.map((a) => (
            <Check
              key={a.id}
              checked={a.skill_ids.includes(s.id)}
              onChange={(on) => act(api.giveSkill(s.id, on ? [...has.map((x) => x.id), a.id] : has.filter((x) => x.id !== a.id).map((x) => x.id)))}
              label={a.name}
              help={e.scripts.length && a.tools && !a.tools.includes('skill_exec_') ? tx('N’a pas l’outil « Scripts des skills » : il lira le skill sans pouvoir lancer ses scripts.', 'Does not have the tool “Skill scripts”: it will read the skill without running its scripts.') : undefined}
            />
          ))}
          {alive.length === 0 && <p className="text-xs text-[var(--text-secondary)]">{tx('Vous n’avez pas encore d’agent.', 'You have no agent yet.')}</p>}
          <Check checked={e.everywhere} onChange={(on) => act(api.setSkill(s.id, { everywhere: on }))} label={tx('Aussi dans les discussions ordinaires', 'Also in ordinary chats')} help={tx('Quand votre demande parle de ce skill. Vous pouvez aussi le choisir pour un seul message, dans la zone de saisie.', 'When your request is about this skill. You can also pick it for a single message, in the message box.')} />
        </div>
      </details>

      {files && <FileList files={files} />}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={async () => (files ? setFiles(null) : setFiles((await api.skillContent(s.id)).files))} aria-expanded={Boolean(files)} className={btn.ghost}>
          {files ? tx('Masquer ses fichiers', 'Hide its files') : tx(`Voir ses fichiers (${e.files})`, `See its files (${e.files})`)}
        </button>
        {e.origin.type !== 'zip' && (
          <button type="button" disabled={checking} onClick={onCheck} data-testid="skill-check" className={btn.ghost}>
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" /> {tx('Chercher une mise à jour', 'Look for an update')}
          </button>
        )}
        <span className="ml-auto">
          <Sure
            label={tx('Désinstaller', 'Uninstall')}
            ariaLabel={`${tx('Désinstaller', 'Uninstall')} ${s.name}`}
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            confirm={tx('Désinstaller le skill', 'Uninstall the skill')}
            consequence={tx('Ses fichiers, ses clés et ses accords sont effacés, et vos agents ne l’ont plus. Ce que ses scripts ont écrit est gardé.', 'Its files, keys and consents are erased, and your agents no longer have it. What its scripts wrote is kept.')}
            onConfirm={async () => {
              const r = await api.deleteSkill(s.id);
              onUpdate(r.skills);
              onRemoved(r.kept || '');
            }}
          />
        </span>
      </div>
    </article>
  );
};
