// From anywhere to installed: read first, chosen when a source holds several, shown with what it asks for, then installed.
import React, { useState } from 'react';
import type { Skill, SkillChoice, SkillPreviewData, SkillSource } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, panel } from '../ui';
import { SkillPreview } from './SkillPreview';

export function useSkillAdd(onAdded: (id: string, skills: Skill[]) => void) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<{ list: SkillChoice[]; from: SkillSource } | null>(null);
  const [preview, setPreview] = useState<SkillPreviewData | null>(null);
  const read = async (source: SkillSource) => {
    setBusy(source.input || 'read');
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
  const said = (
    <>
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      {choices && (
        <div className={`${panel} p-3 space-y-2`} role="group" aria-label={tx('Lequel ?', 'Which one?')}>
          <p className="text-[13px] text-[var(--text-primary)]">{tx('Cette source contient plusieurs skills. Lequel ?', 'This source holds several skills. Which one?')}</p>
          <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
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
        </div>
      )}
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
    </>
  );
  return { read, busy, said };
}
