// Every Markdown file of the agent in one page: what each one is for, its state, its text, its versions. Files and folders
// come in directly, and what they would change is always shown first. A Markdown file never gives a permission.
import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, FolderInput, PackageOpen, ShieldCheck, Upload } from 'lucide-react';
import type { DiffLine, Skill, WorkspaceFile } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { sizeText } from '../../../../lib/hardware';
import { dropped, readable, targetOf, type Brought, type Target } from '../../../../lib/mdFiles';
import { DiffLines } from '../../../DiffLines';
import { FileEditor } from '../../../memory/FileEditor';
import { btn, field, panel } from '../../../ui';
import { ago } from '../../shared';
import { asked, draftState, Earlier, editor, FilePanel, fileName, MarkdownFile, Seen, useFileSet, type View } from './files';
import { SkillFile } from './SkillFile';
import type { SectionProps } from './types';
import { Group, note, saveText } from './ui';

const roleOf = (key: string) =>
  ({
    AGENT: tx('Qui il est, sa mission, ses règles.', 'Who it is, its mission, its rules.'),
    SOUL: tx('Son caractère, son ton, sa langue.', 'Its character, its tone, its language.'),
    TOOLS: tx('Vos notes sur ses outils. Aucune permission ici.', 'Your notes on its tools. No permission here.'),
    TESTS: tx('Ses scénarios de test.', 'Its test scenarios.'),
    MEMORY: tx('Ce qu’il a retenu. Il y écrit aussi.', 'What it remembers. It writes there too.'),
    USER: tx('Votre profil, partagé par tous vos agents.', 'Your profile, shared by all your agents.'),
    GOALS: tx('Vos objectifs, partagés par tous vos agents.', 'Your goals, shared by all your agents.'),
  })[key] || tx('Le savoir-faire d’un skill.', 'The know-how of a skill.');

const saveBytes = (name: string, base64: string) => {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** One of the user's own files, or the memory: saved on its own, at once. */
const LiveFile: React.FC<{ id: string; path: string; name: string; stamp: number; shared: boolean; onSaved: () => void }> = ({
  id,
  path,
  name,
  stamp,
  shared,
  onSaved,
}) => {
  const [view, setView] = useState<View>('see');
  const [text, setText] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .openFile(path)
      .then((f) => (setText(f.content), setError('')))
      .catch((e) => setError(e.message));
  }, [path, stamp]);
  /** An earlier version is put back like any change: the present one stays in the history. */
  const restore = async (content: string) => {
    try {
      const now = await api.openFile(path);
      const r = await api.saveFile(path, content, now.hash);
      if ('conflict' in r) throw new Error(tx('Le fichier vient de changer. Recommencez.', 'The file has just changed. Try again.'));
      setSaid(tx('Version remise en place.', 'Version put back.'));
      setView('see');
      onSaved();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  return (
    <FilePanel
      id={id}
      name={name}
      state={shared ? tx('le vôtre, pour tous les agents', 'yours, for all agents') : tx('écrit aussi par l’agent', 'also written by the agent')}
      view={view}
      onView={setView}
      folder={() => void api.openFileFolder(path).catch((e) => setError(e.message))}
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
      {text === null ? null : view === 'see' ? (
        <Seen text={text} />
      ) : view === 'edit' ? (
        <FileEditor
          path={path}
          rows={18}
          version={stamp}
          help={
            shared
              ? tx('Enregistré tout de suite, pour tous vos agents.', 'Saved at once, for all your agents.')
              : tx(
                  'Enregistré tout de suite, avec son propre bouton : l’agent écrit aussi dans ce fichier.',
                  'Saved at once, with its own button: the agent also writes in this file.'
                )
          }
          onSaved={onSaved}
        />
      ) : (
        <Earlier
          stamp={stamp}
          load={async () => (await api.fileHistory(path)).versions}
          open={(n) => api.fileVersion(path, n)}
          onBack={(content) => void restore(content)}
          empty={tx('Une seule version pour l’instant.', 'Only one version so far.')}
        />
      )}
    </FilePanel>
  );
};

type Choice = 'mine' | 'theirs' | 'both';
interface Item extends Brought {
  key: string;
  choice: Choice;
  merged: string;
  lines: DiffLine[] | null;
  same: boolean;
  empty: boolean;
  secret: boolean;
}

/** What each file brought would change, one by one. Nothing is replaced without having been seen. */
/** The words of a file, without the notes between <!-- and -->. */
const withoutNotes = (md: string) =>
  md
    .split('<!--')
    .map((part, i) => (i ? part.split('-->').slice(1).join('-->') : part))
    .join('');

const Import: React.FC<{
  brought: Brought[];
  left: { path: string; why: 'kind' | 'size' | 'many' }[];
  targets: Target[];
  textOf: (key: string) => string;
  onTake: (items: { key: string; text: string }[]) => Promise<string[]>;
  onClose: () => void;
  onSkills: () => void;
}> = ({ brought, left, targets, textOf, onTake, onClose, onSkills }) => {
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const look = async (list: (Brought & { key: string })[]) => {
    const seen = await api.lookAtFiles(list.map((b) => ({ before: b.key ? textOf(b.key) : '', text: b.text })));
    return list.map((b, i): Item => {
      const before = b.key ? textOf(b.key) : '';
      const same = Boolean(b.key) && before.trim() === b.text.trim();
      const empty = !withoutNotes(before)
        .replace(/^#+ .*$/gm, '')
        .trim();
      // Into an empty file, nothing is lost: it is proposed. Over a text, the user says so.
      return { ...b, lines: seen.items[i].lines, merged: seen.items[i].both, secret: seen.items[i].secret, same, empty, choice: empty ? 'theirs' : 'mine' };
    });
  };
  useEffect(() => {
    title.current?.focus();
    const taken = new Set<string>();
    void look(
      brought.map((b) => {
        const key = targetOf(b.path, targets);
        const free = key && !taken.has(key) ? key : '';
        if (free) taken.add(free);
        return { ...b, key: free };
      })
    )
      .then(setItems)
      .catch((e) => setError(e.message));
  }, []);
  const change = (i: number, patch: Partial<Item>) => setItems((l) => l!.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const aim = async (i: number, key: string) => {
    try {
      const [next] = await look([{ path: items![i].path, text: items![i].text, key }]);
      change(i, next);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const going = (items || []).filter((x) => x.key && !x.same && x.choice !== 'mine');
  const twice = going.find((x, i) => going.findIndex((y) => y.key === x.key) !== i);
  const lost = (items || []).some((x) => !x.key && /skill\.md$/i.test(x.path));
  const take = async () => {
    setBusy(true);
    setError('');
    try {
      const failed = await onTake(going.map((x) => ({ key: x.key, text: x.choice === 'both' ? x.merged : x.text })));
      if (failed.length) setError(failed.join(' '));
      else onClose();
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={`${panel} bg-[var(--bg-elevated)] !border-[var(--accent)]`} data-testid="md-import" aria-label={tx('Import', 'Import')}>
      <header className="px-4 py-3 border-b border-[var(--border-subtle)]">
        <h3 ref={title} tabIndex={-1} className="text-[13px] font-semibold text-[var(--text-primary)]">
          {tx(`${brought.length} fichier(s) à importer`, `${brought.length} file(s) to import`)}
        </h3>
        <p className={note}>
          {tx(
            'Rien n’est encore changé. Vérifiez où va chaque fichier, et ce qu’il change.',
            'Nothing is changed yet. Check where each file goes, and what it changes.'
          )}
        </p>
      </header>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {items?.map((x, i) => (
          <li key={x.path} className="px-4 py-3 space-y-2.5" data-testid="md-item" data-path={x.path}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
              <code className="flex-1 min-w-40 break-all text-xs text-[var(--text-primary)]">{x.path}</code>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                {tx('devient', 'becomes')}
                <select value={x.key} onChange={(e) => void aim(i, e.target.value)} className={`${field} !w-auto !py-1.5 max-w-64`} data-testid="md-target">
                  <option value="">{tx('Ne pas importer', 'Do not import')}</option>
                  {targets.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.of ? `${t.of} · ${t.name}` : t.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {x.key &&
              (x.same ? (
                <p className={note}>{tx('Identique au fichier actuel : rien à changer.', 'The same as the present file: nothing to change.')}</p>
              ) : (
                <>
                  <fieldset className="segments">
                    <legend className="sr-only">{tx(`Que faire de ${x.path} ?`, `What to do with ${x.path}?`)}</legend>
                    {(
                      [
                        ['mine', tx('Garder l’actuel', 'Keep the present one')],
                        ['theirs', x.empty ? tx('Utiliser ce fichier', 'Use this file') : tx('Remplacer', 'Replace')],
                        ['both', tx('Fusionner à la main', 'Merge by hand')],
                      ] as const
                    ).map(([id, label]) => (
                      <label key={id} data-on={x.choice === id} data-choice={id}>
                        <input type="radio" name={`md-${i}`} checked={x.choice === id} onChange={() => change(i, { choice: id })} className="sr-only" />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                  {x.choice === 'both' ? (
                    <div className="space-y-1">
                      <textarea
                        rows={12}
                        value={x.merged}
                        onChange={(e) => change(i, { merged: e.target.value })}
                        aria-label={tx('Texte fusionné', 'Merged text')}
                        className={editor}
                        data-testid="md-merged"
                      />
                      <p className={note}>
                        {tx('Les deux textes sont réunis : retirez ce qui est en trop.', 'Both texts are put together: remove what is too much.')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className={note}>
                        <span className="text-[var(--danger)]">−</span> {tx('le texte actuel', 'the present text')} ·{' '}
                        <span className="text-[var(--success)]">+</span> {tx('le fichier importé', 'the file imported')}
                      </p>
                      <DiffLines lines={x.lines} testId="md-diff" />
                    </div>
                  )}
                  {x.secret && x.choice !== 'mine' && (
                    <p role="alert" className="text-xs text-[var(--danger)]">
                      {tx(
                        'Une ligne ressemble à un mot de passe ou à une clé : retirez-la, ce fichier ne serait pas enregistré.',
                        'A line looks like a password or a key: remove it, this file would not be saved.'
                      )}
                    </p>
                  )}
                </>
              ))}
          </li>
        ))}
      </ul>
      <footer className="px-4 py-3 border-t border-[var(--border-subtle)] space-y-2">
        {left.length > 0 && (
          <p className={note} data-testid="md-left">
            {tx(`${left.length} fichier(s) laissé(s) de côté : `, `${left.length} file(s) left aside: `)}
            {left
              .slice(0, 4)
              .map(
                (l) =>
                  `${l.path} (${{ kind: tx('pas un texte', 'not a text'), size: tx('trop grand', 'too large'), many: tx('trop de fichiers', 'too many files') }[l.why]})`
              )
              .join(', ')}
            {left.length > 4 ? '…' : ''}
          </p>
        )}
        {lost && (
          <p className={note}>
            {tx(
              'Un nouveau skill s’ajoute dans Skills et MCP, après son aperçu de sécurité.',
              'A new skill is added in Skills and MCP, after its security preview.'
            )}{' '}
            <button type="button" onClick={onSkills} className="underline text-[var(--text-primary)]">
              {tx('Y aller', 'Go there')}
            </button>
          </p>
        )}
        {twice && (
          <p role="alert" className="text-xs text-[var(--warning)]">
            {tx('Deux fichiers vont au même endroit : gardez-en un seul.', 'Two files go to the same place: keep only one.')}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.ghost}>
            {tx('Annuler', 'Cancel')}
          </button>
          <button type="button" onClick={() => void take()} disabled={busy || !going.length || Boolean(twice)} className={btn.primary} data-testid="md-take">
            {tx(`Importer ${going.length} fichier(s)`, `Import ${going.length} file(s)`)}
          </button>
        </div>
      </footer>
    </section>
  );
};

export const MdPage: React.FC<SectionProps & { chosen: string; onChoose: (key: string) => void }> = (p) => {
  const { spec, set, agentId, skills, stamp, chosen, onChoose, onUpdateSkills, onTrySkill } = p;
  const { state, write, error, goTo } = useFileSet();
  const [live, setLive] = useState<Record<string, WorkspaceFile | null>>({});
  const [turn, setTurn] = useState(0);
  const [over, setOver] = useState(false);
  const [bringing, setBringing] = useState<Awaited<ReturnType<typeof readable>> | null>(null);
  const [said, setSaid] = useState('');
  const [failed, setFailed] = useState('');
  /** A text brought for a skill waits in its editor: it is read again there before it is kept. */
  const [forSkill, setForSkill] = useState<{ id: string; text: string } | null>(null);
  const one = useRef<HTMLInputElement>(null);
  const many = useRef<HTMLInputElement>(null);
  const opened = useRef<HTMLDivElement>(null);
  const own: [string, string][] = [
    ...(agentId ? [['MEMORY', `agents/${agentId}/MEMORY.md`] as [string, string]] : []),
    ...(spec.shared_memory ? [['USER', 'USER.md'] as [string, string], ['GOALS', 'GOALS.md'] as [string, string]] : []),
  ];
  const pathOf = (key: string) => own.find(([k]) => k === key)?.[1] || '';
  useEffect(() => {
    let on = true;
    void Promise.all(own.map(async ([k, path]) => [k, await api.openFile(path).catch(() => null)] as const)).then(
      (all) => on && setLive(Object.fromEntries(all))
    );
    return () => {
      on = false;
    };
  }, [agentId, spec.shared_memory, stamp, turn]);

  const given = spec.skill_ids.map((id) => skills.find((s) => s.id === id)).filter((s): s is Skill => Boolean(s));
  const drafts = state?.files || [];
  const cards: { key: string; name: string; role: string; text: string | null; at?: string | null; state: [string, string] }[] = [
    ...drafts
      .filter((f) => !f.helper)
      .map((f) => ({
        key: f.key,
        name: `${f.key}.md`,
        role: roleOf(f.key),
        text: f.text,
        at: f.updatedAt,
        state: draftState(state, f.key, agentId) as [string, string],
      })),
    ...(agentId
      ? []
      : [
          {
            key: 'MEMORY',
            name: 'MEMORY.md',
            role: tx('Ses premiers souvenirs, une ligne chacun.', 'Its first memories, one line each.'),
            text: spec.memories,
            state: [tx('écrit à la création de l’agent', 'written when the agent is created'), ''] as [string, string],
          },
        ]),
    ...own.map(([k]) => ({
      key: k,
      name: `${k}.md`,
      role: roleOf(k),
      text: live[k]?.content ?? null,
      at: live[k]?.updatedAt,
      state: (live[k] ? [tx('à jour', 'up to date'), 'ok'] : ['', '']) as [string, string],
    })),
    ...drafts
      .filter((f) => f.helper)
      .map((f) => ({
        key: f.key,
        name: fileName(f.key, spec),
        role: f.key.endsWith('SOUL')
          ? tx('La façon de parler de ce sous-agent.', 'How this sub-agent speaks.')
          : tx('La mission de ce sous-agent.', 'The mission of this sub-agent.'),
        text: f.text,
        at: f.updatedAt,
        state: draftState(state, f.key, agentId) as [string, string],
      })),
    ...given.map((s) => ({
      key: `SKILL:${s.id}`,
      name: `${s.name} · SKILL.md`,
      role: s.description || roleOf('SKILL'),
      text: null,
      state: ['', ''] as [string, string],
    })),
  ];
  const now = cards.find((c) => c.key === chosen) || cards[0];
  const targets: Target[] = cards.map((c) => {
    const [of, name] = c.name.includes(' · ') ? c.name.split(' · ') : ['', c.name];
    return { key: c.key, name, of: of || undefined };
  });

  const bring = async (list: { path: string; file: File }[]) => {
    setSaid('');
    setFailed('');
    const r = await readable(list);
    if (!r.files.length)
      return setFailed(
        r.left.length
          ? tx('Aucun fichier Markdown lisible là-dedans : .md ou .txt, 256 Ko au plus.', 'No readable Markdown file in there: .md or .txt, 256 KB at most.')
          : tx('Ce dossier est vide.', 'This folder is empty.')
      );
    setBringing(r);
  };
  const fromInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = [...(e.target.files || [])].map((file) => ({ path: (file as any).webkitRelativePath || file.name, file }));
    e.target.value = '';
    if (list.length) void bring(list);
  };
  /** Each file goes where it was sent. @returns what was refused, in words */
  const take = async (items: { key: string; text: string }[]) => {
    const refused: string[] = [];
    let waiting = 0;
    for (const { key, text } of items) {
      if (key.startsWith('SKILL:')) setForSkill({ id: key.slice(6), text });
      else if (key === 'MEMORY' && !agentId) set({ memories: text });
      else if (pathOf(key)) {
        try {
          const there = await api.openFile(pathOf(key));
          const r = await api.saveFile(pathOf(key), text, there.hash);
          if ('conflict' in r) refused.push(tx(`${key}.md vient de changer : recommencez.`, `${key}.md has just changed: try again.`));
        } catch (e: any) {
          refused.push(`${key}.md${tx(' :', ':')} ${e.message}`);
        }
      } else {
        await write(key, text);
        waiting++;
      }
    }
    setTurn((n) => n + 1);
    const last = items.at(-1);
    if (last) onChoose(last.key);
    if (!refused.length)
      setSaid(
        waiting
          ? tx('Importé. Les réglages suivent, et tout attend « Enregistrer ».', 'Imported. The settings follow, and everything waits for “Save”.')
          : tx('Importé et enregistré.', 'Imported and saved.')
      );
    return refused;
  };
  const exportOne = async (key: string) => {
    setFailed('');
    try {
      if (key === 'MEMORY' && agentId) {
        const f = await api.agentMemoryFile(agentId);
        return saveText('MEMORY.md', f.content);
      }
      const card = cards.find((c) => c.key === key)!;
      const text = card.text ?? (key.startsWith('SKILL:') ? (await api.skillText(key.slice(6))).text : '');
      const [seen] = (await api.lookAtFiles([{ before: '', text }])).items;
      if (seen.secret)
        throw new Error(
          tx(
            'Ce fichier contient ce qui ressemble à un mot de passe ou à une clé : retirez-le avant de l’exporter.',
            'This file holds what looks like a password or a key: remove it before exporting it.'
          )
        );
      saveText(card.name.split(' · ').at(-1)!, text);
    } catch (e: any) {
      setFailed(e.message || String(e));
    }
  };
  const exportAll = async () => {
    setFailed('');
    try {
      const f = await api.agentArchive(asked(spec, agentId), spec.files, spec.memories);
      saveBytes(f.name, f.dataBase64);
      setSaid(tx(`Exporté : ${f.name}, sans clé, sans mot de passe et sans permission.`, `Exported: ${f.name}, without key, password or permission.`));
    } catch (e: any) {
      setFailed(e.message || String(e));
    }
  };
  const choose = (key: string) => {
    onChoose(key);
    setTimeout(() => opened.current?.scrollIntoView({ block: 'nearest' }), 30);
  };
  const skill = now?.key.startsWith('SKILL:') ? given.find((s) => `SKILL:${s.id}` === now.key) : undefined;

  return (
    <>
      <Group
        id="files"
        fixed
        title={tx('Les fichiers de l’agent', 'The files of the agent')}
        help={tx(
          'Ce sont des textes, reliés aux réglages : changer l’un change l’autre. Aucun ne donne de permission : elles se règlent dans Liberté et Outils.',
          'They are texts, linked to the settings: changing one changes the other. None gives a permission: those are set in Freedom and Tools.'
        )}
        action={
          <button type="button" onClick={() => void exportAll()} className={btn.secondary} data-testid="md-export-all">
            <PackageOpen className="w-4 h-4" aria-hidden="true" /> {tx('Tout exporter (.zip)', 'Export all (.zip)')}
          </button>
        }
      >
        <div
          data-testid="md-drop"
          data-setting="md-import"
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(false);
            void dropped(e.dataTransfer).then(bring);
          }}
          className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 rounded-[var(--radius-panel)] border border-dashed ${over ? 'border-[var(--accent)] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]' : 'border-[var(--border-strong)] bg-[color-mix(in_oklab,var(--accent)_4%,transparent)]'}`}
        >
          <span className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center bg-[color-mix(in_oklab,var(--accent)_12%,transparent)] text-[var(--accent)]">
            <Upload className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="flex-1 min-w-56">
            <span className="block text-[13px] font-medium text-[var(--text-primary)]">
              {tx('Glissez ici des fichiers .md ou un dossier', 'Drop .md files or a folder here')}
            </span>
            <span className={`block ${note}`}>
              {tx(
                'Les noms connus (AGENT.md, SOUL.md…) trouvent leur place. Rien n’est remplacé sans vous.',
                'Known names (AGENT.md, SOUL.md…) find their place. Nothing is replaced without you.'
              )}
            </span>
          </span>
          <input ref={one} type="file" multiple hidden accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={fromInput} data-testid="md-files" />
          <input ref={many} type="file" hidden onChange={fromInput} data-testid="md-folder" {...({ webkitdirectory: '' } as object)} />
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={() => one.current?.click()} className={btn.primary}>
              <FileText className="w-4 h-4" aria-hidden="true" /> {tx('Importer des fichiers', 'Import files')}
            </button>
            <button type="button" onClick={() => many.current?.click()} className={btn.secondary}>
              <FolderInput className="w-4 h-4" aria-hidden="true" /> {tx('Importer un dossier', 'Import a folder')}
            </button>
          </span>
        </div>
        {(failed || error) && (
          <p role="alert" className="text-xs text-[var(--danger)]" data-testid="md-error">
            {failed || error}
          </p>
        )}
        {said && (
          <p role="status" className={note} data-testid="md-said">
            {said}
          </p>
        )}
      </Group>

      {bringing && (
        <Import
          brought={bringing.files}
          left={bringing.left}
          targets={targets}
          textOf={(key) => cards.find((c) => c.key === key)?.text || ''}
          onTake={take}
          onClose={() => setBringing(null)}
          onSkills={() => goTo('skills')}
        />
      )}

      <ul className="grid gap-2.5 sm:grid-cols-2" aria-label={tx('Fichiers', 'Files')} data-testid="md-cards">
        {cards.map((c) => {
          const on = c.key === now?.key;
          const size = c.text === null ? 0 : new Blob([c.text]).size;
          const tone =
            { ok: 'text-[var(--success)]', warn: 'text-[var(--warning)]', wait: 'text-[var(--accent)]' }[c.state[1]] || 'text-[var(--text-secondary)]';
          return (
            <li
              key={c.key}
              data-setting={`file:${c.key.startsWith('SKILL:') ? 'SKILL' : c.key}`}
              data-card={c.key}
              className={`${panel} flex items-stretch bg-[var(--bg-elevated)] ${on ? '!border-[var(--accent)]' : 'hover:border-[var(--border-strong)]'}`}
            >
              <button type="button" onClick={() => choose(c.key)} aria-pressed={on} className="flex-1 min-w-0 flex items-start gap-3 p-3 text-left">
                <span
                  className="w-8 h-8 shrink-0 rounded-[var(--radius-control)] flex items-center justify-center text-[11px] font-semibold bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)]"
                  aria-hidden="true"
                >
                  MD
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-[var(--text-primary)] break-words">{c.name}</span>
                  <span className={`block line-clamp-2 ${note}`}>{c.role}</span>
                  <span className={`mt-1 flex flex-wrap gap-x-1.5 ${note}`}>
                    {c.state[0] && <span className={tone}>{c.state[0]}</span>}
                    {size > 0 && (
                      <span>
                        {size < 1000
                          ? tx(`${size} octets`, `${size} bytes`)
                          : size < 1e6
                            ? `${(size / 1000).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 1 })} ${tx('Ko', 'KB')}`
                            : sizeText(size)}
                      </span>
                    )}
                    {c.at && <span title={new Date(c.at).toLocaleString(tx('fr-FR', 'en-US'))}>{tx(`modifié ${ago(c.at)}`, `changed ${ago(c.at)}`)}</span>}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => void exportOne(c.key)}
                aria-label={tx(`Exporter ${c.name}`, `Export ${c.name}`)}
                title={tx('Exporter ce fichier', 'Export this file')}
                className={`${btn.icon} m-2`}
                data-testid="md-export"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
        {!given.length && (
          <li className={`${panel} p-3 ${note}`} data-setting="file:SKILL">
            <span className="block text-[13px] text-[var(--text-primary)]">SKILL.md</span>
            {tx(
              'Le fichier d’un skill apparaît ici dès que vous en donnez un à cet agent.',
              'The file of a skill appears here as soon as you give one to this agent.'
            )}{' '}
            <button type="button" onClick={() => goTo('skills')} className="underline text-[var(--text-primary)]">
              {tx('Choisir un skill', 'Choose a skill')}
            </button>
          </li>
        )}
      </ul>

      <div ref={opened} data-testid="md-open">
        {!now ? null : skill ? (
          <SkillFile
            key={skill.id}
            skill={skill}
            stamp={stamp}
            brought={forSkill?.id === skill.id ? forSkill.text : undefined}
            onTry={onTrySkill}
            onCopied={(from, to, all) => {
              if (all.length) onUpdateSkills(all);
              setForSkill(null);
              if (from !== to) {
                set({ skill_ids: spec.skill_ids.map((x) => (x === from ? to : x)) });
                onChoose(`SKILL:${to}`);
              }
            }}
          />
        ) : now.key === 'MEMORY' && !agentId ? (
          <FilePanel id="MEMORY" name="MEMORY.md" state={now.state[0]}>
            <p className={note}>
              {tx('Une ligne par souvenir, gardée à la création de l’agent.', 'One line for each memory, kept when the agent is created.')}
            </p>
            <textarea
              rows={8}
              aria-label="MEMORY.md"
              value={spec.memories}
              onChange={(e) => set({ memories: e.target.value })}
              placeholder={tx('- Préfère les réponses courtes\n- Habite à Nantes', '- Prefers short answers\n- Lives in Nantes')}
              className={editor}
            />
          </FilePanel>
        ) : pathOf(now.key) ? (
          <LiveFile
            key={now.key}
            id={now.key}
            path={pathOf(now.key)}
            name={now.name}
            stamp={stamp + turn}
            shared={now.key !== 'MEMORY'}
            onSaved={() => setTurn((n) => n + 1)}
          />
        ) : (
          <MarkdownFile key={now.key} file={now.key} label={now.name} help={now.role} />
        )}
      </div>
      <p className={`flex items-center gap-1.5 px-1 ${note}`}>
        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
        {tx(
          'Ces fichiers ne sont pas chiffrés : jamais de mot de passe ni de clé dedans.',
          'These files are not encrypted: never a password nor a key in them.'
        )}
      </p>
    </>
  );
};
