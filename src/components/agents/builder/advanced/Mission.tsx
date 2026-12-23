// What it does and how it speaks. AGENT.md and SOUL.md say the same thing, at the bottom.
import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { AgentOptions } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { btn, field } from '../../../ui';
import { Label, MissionFields, PersonalityField } from '../../AgentFields';
import type { TabProps } from '../shared';
import { MarkdownFile } from './files';
import type { SectionProps } from './types';
import { Fold, Group, Lines, note, Setting } from './ui';

const MAX_SYSTEM = 8000;
const LANGUAGES = [
  ['fr', 'français'],
  ['en', 'English'],
  ['es', 'español'],
  ['de', 'Deutsch'],
  ['it', 'italiano'],
  ['pt', 'português'],
  ['nl', 'Nederlands'],
  ['pl', 'polski'],
  ['ar', 'العربية'],
  ['zh', '中文'],
  ['ja', '日本語'],
];

/** A change of the finer settings. */
export const useOptions = ({ spec, set }: TabProps) => {
  const o = spec.options;
  return { o, change: (patch: Partial<AgentOptions>) => set({ options: { ...o, ...patch } }) };
};
export const count = (n: number, one: string, many: string) => (n ? `${n} ${n > 1 ? many : one}` : tx('aucun', 'none'));

const System: React.FC<SectionProps> = ({ spec, set, agentId }) => {
  const [shown, setShown] = useState('');
  const look = async () => setShown(shown ? '' : (await api.previewAgent({ ...spec, id: agentId || undefined })).text);
  return (
    <Group
      id="system"
      testId="adv-system"
      title={tx('Consigne système', 'System instructions')}
      help={tx('Son rôle, sa conduite. S’ajoute à sa mission.', 'Its role, its conduct. Added to its mission.')}
    >
      {shown ? (
        <pre
          className="h-64 overflow-auto p-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-xs whitespace-pre-wrap break-words text-[var(--text-primary)]"
          data-testid="system-preview"
          tabIndex={0}
        >
          {shown}
        </pre>
      ) : (
        <textarea
          aria-label={tx('Consigne système', 'System instructions')}
          data-testid="agent-system"
          rows={6}
          value={spec.system}
          maxLength={MAX_SYSTEM}
          onChange={(e) => set({ system: e.target.value })}
          placeholder={tx(
            'Règles :\n- Cite toujours tes sources.\n- Dis quand tu n’es pas sûr.\n- N’invente aucune donnée.',
            'Rules:\n- Always cite your sources.\n- Say when you are not sure.\n- Invent no data.'
          )}
          className={field}
        />
      )}
      <footer className={`!mt-2 flex flex-wrap items-center gap-2 ${note}`}>
        <span className="mr-auto">
          {spec.system.length} / {MAX_SYSTEM}
        </span>
        {spec.system && (
          <button type="button" onClick={() => set({ system: '' })} className={btn.ghost}>
            {tx('Réinitialiser', 'Reset')}
          </button>
        )}
        <button type="button" onClick={look} aria-expanded={Boolean(shown)} className={btn.ghost}>
          {shown ? tx('Revenir au texte', 'Back to the text') : tx('Voir tout ce qu’il reçoit', 'See all it receives')}
        </button>
      </footer>
    </Group>
  );
};

export const Mission: React.FC<SectionProps> = (p) => {
  const { spec, set } = p;
  const { o, change } = useOptions(p);
  const known = LANGUAGES.some(([code]) => code === o.language);
  const [other, setOther] = useState(Boolean(o.language) && !known);
  const variable = (i: number, patch: object) => change({ variables: o.variables.map((v, k) => (k === i ? { ...v, ...patch } : v)) });
  const example = (i: number, patch: object) => change({ examples: o.examples.map((v, k) => (k === i ? { ...v, ...patch } : v)) });
  return (
    <>
      <Group title={tx('Qui il est', 'Who it is')}>
        <MissionFields draft={spec} set={set} />
      </Group>
      <System {...p} />
      <Group title={tx('Façon de parler', 'Way of speaking')}>
        <PersonalityField draft={spec} set={set} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Label setting="tone" label={tx('Ton', 'Tone')}>
            <input
              value={o.tone}
              maxLength={200}
              data-testid="opt-tone"
              onChange={(e) => change({ tone: e.target.value })}
              placeholder={tx('Direct, chaleureux', 'Direct, warm')}
              className={field}
            />
          </Label>
          <Setting id="language">
            <Label label={tx('Langue de ses réponses', 'Language of its answers')}>
              <select
                value={other ? 'other' : o.language}
                data-testid="opt-language"
                onChange={(e) => (setOther(e.target.value === 'other'), change({ language: e.target.value === 'other' ? '' : e.target.value }))}
                className={field}
              >
                <option value="">{tx('Celle de votre message', 'The one of your message')}</option>
                {LANGUAGES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
                <option value="other">{tx('Une autre…', 'Another one…')}</option>
              </select>
            </Label>
            {other && (
              <input
                value={o.language}
                maxLength={40}
                onChange={(e) => change({ language: e.target.value })}
                aria-label={tx('Nom de la langue', 'Name of the language')}
                placeholder={tx('Nom de la langue', 'Name of the language')}
                className={`${field} mt-2`}
              />
            )}
          </Setting>
        </div>
      </Group>
      <div className="pt-1">
        <Fold
          id="never"
          title={tx('Règles à ne jamais enfreindre', 'Rules never to break')}
          value={count(o.never.length, tx('règle', 'rule'), tx('règles', 'rules'))}
        >
          <Lines
            value={o.never}
            onChange={(never) => change({ never })}
            label={tx('Règles à ne jamais enfreindre', 'Rules never to break')}
            testId="opt-never"
            placeholder={tx('N’invente jamais un prix', 'Never invent a price')}
          />
          <p className={note}>{tx('Une par ligne. Elles passent avant tout le reste.', 'One for each line. They come before everything else.')}</p>
        </Fold>
        <Fold
          id="limits"
          title={tx('Limites de comportement', 'Limits of behaviour')}
          value={count(o.limits.length, tx('limite', 'limit'), tx('limites', 'limits'))}
        >
          <Lines
            value={o.limits}
            onChange={(limits) => change({ limits })}
            label={tx('Limites de comportement', 'Limits of behaviour')}
            testId="opt-limits"
            placeholder={tx('Pas de familiarités\nPas plus de trois phrases', 'No small talk\nNo more than three sentences')}
          />
          <p className={note}>
            {tx('Une par ligne : ce qu’il ne fait pas dans sa façon d’être.', 'One for each line: what it does not do in the way it behaves.')}
          </p>
        </Fold>
        <Fold id="format" title={tx('Format de réponse', 'Answer format')} value={o.format ? o.format.split('\n')[0] : tx('libre', 'free')}>
          <textarea
            rows={3}
            maxLength={600}
            value={o.format}
            data-testid="opt-format"
            aria-label={tx('Format de réponse', 'Answer format')}
            onChange={(e) => change({ format: e.target.value })}
            placeholder={tx('Un tableau, puis une phrase de conclusion', 'A table, then one sentence to conclude')}
            className={field}
          />
        </Fold>
        <Fold
          id="variables"
          title={tx('Variables réutilisables', 'Reusable variables')}
          value={count(o.variables.length, tx('variable', 'variable'), tx('variables', 'variables'))}
        >
          {o.variables.map((v, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2" data-testid="variable">
              <input
                value={v.name}
                maxLength={40}
                onChange={(e) => variable(i, { name: e.target.value.replace(/\s+/g, '_') })}
                aria-label={tx('Nom de la variable', 'Name of the variable')}
                placeholder={tx('ville', 'city')}
                className={`${field} !w-40`}
              />
              <input
                value={v.value}
                maxLength={1000}
                onChange={(e) => variable(i, { value: e.target.value })}
                aria-label={tx('Valeur', 'Value')}
                placeholder={tx('Nantes', 'Nantes')}
                className={`${field} flex-1 !w-auto min-w-40`}
              />
              <button
                type="button"
                onClick={() => change({ variables: o.variables.filter((_, k) => k !== i) })}
                aria-label={`${tx('Retirer', 'Remove')} ${v.name}`}
                className={btn.icon}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={o.variables.length >= 30}
            onClick={() => change({ variables: [...o.variables, { name: '', value: '' }] })}
            className={btn.ghost}
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une variable', 'Add a variable')}
          </button>
          <p className={note}>
            {tx(
              'Écrivez {{ville}} dans une consigne ou une tâche : la valeur la remplace. Aussi : {{date}}.',
              'Write {{city}} in an instruction or a task: its value takes its place. Also: {{date}}.'
            )}{' '}
            {tx('Jamais de mot de passe ici : ils restent dans le coffre.', 'Never a password here: they stay in the vault.')}
          </p>
        </Fold>
        <Fold
          id="examples"
          title={tx('Exemples de bonnes réponses', 'Examples of good answers')}
          value={count(o.examples.length, tx('exemple', 'example'), tx('exemples', 'examples'))}
        >
          {o.examples.map((v, i) => (
            <div key={i} className="space-y-2" data-testid="example">
              <div className="flex items-start gap-2">
                <textarea
                  rows={2}
                  value={v.ask}
                  maxLength={1000}
                  onChange={(e) => example(i, { ask: e.target.value })}
                  aria-label={tx(`Demande de l’exemple ${i + 1}`, `Request of example ${i + 1}`)}
                  placeholder={tx('Ce qu’on lui demande', 'What it is asked')}
                  className={field}
                />
                <button
                  type="button"
                  onClick={() => change({ examples: o.examples.filter((_, k) => k !== i) })}
                  aria-label={tx(`Retirer l’exemple ${i + 1}`, `Remove example ${i + 1}`)}
                  className={btn.icon}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <textarea
                rows={3}
                value={v.answer}
                maxLength={2000}
                onChange={(e) => example(i, { answer: e.target.value })}
                aria-label={tx(`Réponse de l’exemple ${i + 1}`, `Answer of example ${i + 1}`)}
                placeholder={tx('La réponse que vous attendez', 'The answer you expect')}
                className={field}
              />
              {Boolean(v.ask.trim()) !== Boolean(v.answer.trim()) && (
                <p className="text-xs text-[var(--warning)]">
                  {tx(
                    'Il manque la demande ou la réponse : cet exemple ne sera pas gardé.',
                    'The request or the answer is missing: this example will not be kept.'
                  )}
                </p>
              )}
            </div>
          ))}
          <button
            type="button"
            disabled={o.examples.length >= 5}
            onClick={() => change({ examples: [...o.examples, { ask: '', answer: '' }] })}
            className={btn.ghost}
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un exemple', 'Add an example')}
          </button>
        </Fold>
      </div>
      <div className="pt-5 space-y-3">
        <MarkdownFile
          file="AGENT"
          help={tx(
            'Son nom, sa mission, ses règles, ses variables et ses exemples. Ce texte ne donne aucune permission.',
            'Its name, its mission, its rules, its variables and its examples. This text gives no permission.'
          )}
        />
        <MarkdownFile
          file="SOUL"
          help={tx(
            'Sa personnalité, son ton, sa langue et ses limites de comportement. Ce texte ne donne aucune permission.',
            'Its personality, its tone, its language and its limits of behaviour. This text gives no permission.'
          )}
        />
      </div>
    </>
  );
};
