// The SKILL.md of a skill: how it reads, what it could do, its text and its versions.
import React, { useEffect, useState } from 'react';
import type { Skill, SkillPreviewData, SkillText } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { SkillFacts } from '../../../skills/SkillFacts';
import { SkillPreview } from '../../../skills/SkillPreview';
import { btn } from '../../../ui';
import { SkillTrial } from '../SkillGate';
import { Earlier, editor, FilePanel, Seen, type View } from './files';
import type { SectionProps } from './types';
import { note } from './ui';

/** The SKILL.md of the skill chosen. One from elsewhere is never changed where it is: a change makes a copy. */
export const SkillFile: React.FC<{
  skill: Skill;
  stamp: number;
  /** A text brought from elsewhere: read again here before it is kept. */
  brought?: string;
  onTry: SectionProps['onTrySkill'];
  /** Another skill takes its place for this agent. */
  onCopied: (from: string, to: string, skills: Skill[]) => void;
}> = ({ skill, stamp, brought, onTry, onCopied }) => {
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
  const ready = Boolean(file);
  useEffect(() => {
    if (brought === undefined || !ready) return;
    setText(brought);
    setView('edit');
  }, [brought, ready]);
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
      <FilePanel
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
              rows={18}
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
      </FilePanel>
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

