// Moving in from ChatGPT or Claude: how to get the official export, what the file holds, then the choice.
// No password, no connection to the account: only the file the user was given by the service.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileUp, Search, TriangleAlert, X } from 'lucide-react';
import type { ImportPreview, ImportRecord } from '../types';
import { api } from '../services/api';
import { tx, txMap } from '../i18n';
import { Sure, useDialog } from './dialog';
import { fmtDate } from './proactive/RunCard';
import { btn, field, panel } from './ui';

type Source = 'chatgpt' | 'claude';
const NAMES: Record<Source, string> = { chatgpt: 'ChatGPT', claude: 'Claude' };
const STATE = txMap({ new: ['nouvelle', 'new'], updated: ['à compléter', 'to complete'], same: ['déjà là', 'already here'], erased: ['supprimée par vous', 'deleted by you'] });
const PAGE = 100;

const steps = (s: Source) =>
  s === 'chatgpt'
    ? [
        tx('Dans ChatGPT, ouvrez les paramètres, puis la partie sur vos données (« Data controls » en anglais).', 'In ChatGPT, open Settings, then “Data controls”.'),
        tx('Demandez l’export de vos données (« Export data ») et confirmez.', 'Next to “Export data”, choose “Export” and confirm.'),
        tx('Vous recevez un e-mail avec un lien. Téléchargez le fichier .zip : le lien ne reste pas longtemps valable.', 'You get an e-mail with a link. Download the .zip file: the link does not stay valid for long.'),
      ]
    : [
        tx('Dans Claude, sur le web ou l’application d’ordinateur, ouvrez les paramètres, puis la confidentialité (« Privacy » en anglais).', 'In Claude, on the web or in the desktop application, open Settings, then “Privacy”.'),
        tx('Demandez l’export de vos données (« Export data »).', 'Choose “Export data”.'),
        tx('Vous recevez un e-mail avec un lien. Téléchargez le fichier .zip.', 'You get an e-mail with a link. Download the .zip file.'),
      ];

const size = (n: number) => (n > 1e9 ? `${(n / 1e9).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 1 })} ${tx('Go', 'GB')}` : `${Math.max(0.1, n / 1e6).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 1 })} ${tx('Mo', 'MB')}`);
const s = (n: number) => (n > 1 ? 's' : '');

const said = (c: ImportRecord['counts']) =>
  [
    c.conversations && tx(`${c.conversations} discussion${s(c.conversations)}`, `${c.conversations} chat${s(c.conversations)}`),
    c.updated && tx(`${c.updated} complétée${s(c.updated)}`, `${c.updated} completed`),
    c.projects && tx(`${c.projects} projet${s(c.projects)}`, `${c.projects} project${s(c.projects)}`),
    c.documents && `${c.documents} document${s(c.documents)}`,
    c.files && tx(`${c.files} pièce${s(c.files)} jointe${s(c.files)}`, `${c.files} attached file${s(c.files)}`),
    c.memories && tx(`${c.memories} souvenir${s(c.memories)} à valider`, `${c.memories} memor${c.memories > 1 ? 'ies' : 'y'} to accept`),
  ]
    .filter(Boolean)
    .join(', ') || tx('rien de nouveau', 'nothing new');

const Check: React.FC<{ checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; children: React.ReactNode }> = ({ checked, onChange, disabled, children }) => (
  <label className={`flex items-start gap-2 min-h-6 text-[13px] ${disabled ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)] cursor-pointer'}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
    <span className="min-w-0">{children}</span>
  </label>
);

// --- What the file holds ------------------------------------------------------------------------------

const Preview: React.FC<{ p: ImportPreview; onBack: () => void; onDone: (counts: ImportRecord['counts']) => void }> = ({ p, onBack, onDone }) => {
  const [chats, setChats] = useState(() => new Set(p.conversations.filter((c) => c.state === 'new' || c.state === 'updated').map((c) => c.id)));
  const [projects, setProjects] = useState(() => p.projects.map((x) => ({ key: x.key, name: x.name, on: true })));
  const [groups, setGroups] = useState<Record<string, string>>({});
  const [memories, setMemories] = useState<Set<number>>(new Set());
  const [branches, setBranches] = useState(false);
  const [files, setFiles] = useState(true);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(PAGE);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const on = (e: Event) => {
      const { done, total } = (e as CustomEvent).detail;
      setProgress(tx(`${done} sur ${total}`, `${done} of ${total}`));
    };
    window.addEventListener('openlab:import-progress', on);
    return () => window.removeEventListener('openlab:import-progress', on);
  }, []);

  const q = query.trim().toLowerCase();
  const found = useMemo(() => p.conversations.filter((c) => !q || c.title.toLowerCase().includes(q)), [p, q]);
  const usable = found.filter((c) => c.state !== 'same');
  const home = (c: ImportPreview['conversations'][number]) => projects.find((x) => x.on && x.key === (groups[c.id] ?? c.group));
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(chats);
    for (const id of ids) if (on) next.add(id);
      else next.delete(id);
    setChats(next);
  };
  const other = p.conversations.filter((c) => chats.has(c.id)).reduce((n, c) => n + c.branches, 0);
  const wanted = projects.filter((x) => x.on);
  const nothing = !chats.size && !memories.size && !wanted.some((x) => p.projects.find((y) => y.key === x.key)?.documents.length);
  const h3 = 'text-sm font-medium text-[var(--text-primary)]';
  const note = 'text-[13px] text-[var(--text-secondary)]';

  return (
    <div className="space-y-6" data-testid="import-preview">
      <div className="space-y-1">
        <p className={note}>
          {p.filename} · {NAMES[p.source]} · {size(p.size)}
          {p.conversations.length > 0 && ` · ${tx('du', 'from')} ${new Date(p.conversations.reduce((a, c) => (c.created_at < a ? c.created_at : a), p.conversations[0].created_at)).toLocaleDateString(tx('fr-FR', 'en-US'))} ${tx('au', 'to')} ${new Date(p.conversations[0].updated_at).toLocaleDateString(tx('fr-FR', 'en-US'))}`}
        </p>
        <p className={note}>{tx('Rien n’est encore écrit. Le fichier est lu sur cet ordinateur et n’est envoyé nulle part.', 'Nothing is written yet. The file is read on this computer and sent nowhere.')}</p>
      </div>

      {p.projects.length > 0 && (
        <section className="space-y-2">
          <h3 className={h3}>{tx('Projets', 'Projects')}</h3>
          {p.projects.some((x) => !x.named) && <p className={note}>{tx('L’export regroupe ces discussions, mais ne donne pas le nom du projet : écrivez-le.', 'The export groups these chats, but does not give the name of the project: write it.')}</p>}
          <ul className="space-y-2">
            {p.projects.map((x, i) => (
              <li key={x.key} className={`${panel} p-3 space-y-2`} data-testid="import-project">
                <div className="flex items-center gap-2">
                  <label className="shrink-0 w-6 h-6 flex items-center justify-center cursor-pointer">
                    <input type="checkbox" checked={projects[i].on} onChange={(e) => setProjects(projects.map((y, n) => (n === i ? { ...y, on: e.target.checked } : y)))} aria-label={tx(`Créer le projet ${x.name}`, `Create the project ${x.name}`)} className="accent-[var(--accent)]" />
                  </label>
                  {x.here ? (
                    <span className="flex-1 text-sm text-[var(--text-primary)]">
                      {x.name} <span className="text-[var(--text-secondary)]">({tx('déjà dans OpenLab, complété', 'already in OpenLab, completed')})</span>
                    </span>
                  ) : (
                    <input value={projects[i].name} disabled={!projects[i].on} onChange={(e) => setProjects(projects.map((y, n) => (n === i ? { ...y, name: e.target.value } : y)))} aria-label={tx(`Nom du projet ${i + 1}`, `Name of project ${i + 1}`)} className={`${field} !py-1.5`} />
                  )}
                </div>
                <p className={`${note} ml-6`}>
                  {tx(`${x.conversations} discussion${s(x.conversations)}`, `${x.conversations} chat${s(x.conversations)}`)}
                  {x.documents.length > 0 && `, ${x.documents.length} document${s(x.documents.length)} : ${x.documents.map((d) => d.name).join(', ')}`}
                </p>
                {x.instructions && (
                  <details className="ml-6">
                    <summary className="min-h-6 text-[13px] text-[var(--text-primary)] cursor-pointer">{tx('Consignes du projet', 'Instructions of the project')}</summary>
                    <pre tabIndex={0} aria-label={tx('Consignes', 'Instructions')} className={`${panel} max-h-40 overflow-auto p-3 text-xs whitespace-pre-wrap break-words font-mono-code`}>
                      {x.instructions}
                    </pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 className={`${h3} flex-1`}>
            {tx('Discussions', 'Chats')}{' '}
            <span className="font-normal text-[var(--text-secondary)]" data-testid="import-count">
              {tx(`${chats.size} choisie${s(chats.size)} sur ${p.conversations.length}`, `${chats.size} chosen of ${p.conversations.length}`)}
            </span>
          </h3>
          <button type="button" onClick={() => toggle(usable.map((c) => c.id), true)} className={btn.ghost}>
            {q ? tx('Cocher les résultats', 'Tick the results') : tx('Tout cocher', 'Tick all')}
          </button>
          <button type="button" onClick={() => toggle(found.map((c) => c.id), false)} className={btn.ghost}>
            {q ? tx('Décocher les résultats', 'Untick the results') : tx('Tout décocher', 'Untick all')}
          </button>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input value={query} onChange={(e) => (setQuery(e.target.value), setCount(PAGE))} placeholder={tx('Chercher un titre…', 'Search a title…')} aria-label={tx('Chercher une discussion', 'Search a chat')} className={`${field} !pl-8`} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={note}>{q ? tx('Ranger ces résultats dans', 'Put these results in') : tx('Ranger toutes les discussions dans', 'Put all the chats in')}</span>
          <select
            value={target}
            onChange={(e) => {
              const key = e.target.value;
              if (key === '+') {
                const fresh = `own-${projects.length + 1}`;
                setProjects([...projects, { key: fresh, name: query.trim() || tx('Nouveau projet', 'New project'), on: true }]);
                setGroups({ ...groups, ...Object.fromEntries(found.map((c) => [c.id, fresh])) });
              } else setGroups({ ...groups, ...Object.fromEntries(found.map((c) => [c.id, key === '-' ? '' : key])) });
              setTarget('');
            }}
            aria-label={tx('Projet où ranger ces discussions', 'Project where to put these chats')}
            className={`${field} !w-auto !py-1.5 !text-[13px]`}
          >
            <option value="">{tx('Choisir…', 'Choose…')}</option>
            {wanted.map((x) => (
              <option key={x.key} value={x.key}>
                {x.name}
              </option>
            ))}
            <option value="+">{tx('Un nouveau projet', 'A new project')}</option>
            <option value="-">{tx('Aucun projet', 'No project')}</option>
          </select>
        </div>
        {projects.slice(p.projects.length).map((x, k) => (
          <label key={x.key} className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
            {tx('Nouveau projet :', 'New project:')}
            <input value={x.name} onChange={(e) => setProjects(projects.map((y, n) => (n === p.projects.length + k ? { ...y, name: e.target.value } : y)))} className={`${field} !w-auto flex-1 !py-1.5`} />
          </label>
        ))}
        <ul className={`${panel} max-h-72 overflow-y-auto px-3`} tabIndex={0} aria-label={tx('Discussions de l’export', 'Chats of the export')}>
          {found.slice(0, count).map((c) => (
            <li key={c.id} className="py-1 border-b border-[var(--border-subtle)] last:border-0" data-testid="import-chat">
              <label className={`flex items-center gap-2 min-h-6 text-[13px] ${c.state === 'same' ? '' : 'cursor-pointer'}`}>
                <input type="checkbox" disabled={c.state === 'same'} checked={chats.has(c.id)} onChange={(e) => toggle([c.id], e.target.checked)} className="accent-[var(--accent)]" />
                <span className="flex-1 min-w-0 truncate text-[var(--text-primary)]">{c.title}</span>
                <span className="shrink-0 text-xs text-[var(--text-secondary)]">
                  {home(c) && `${home(c)!.name} · `}
                  {c.state === 'updated' ? tx(`+${c.added} message${s(c.added)}`, `+${c.added} message${s(c.added)}`) : c.state === 'new' ? `${c.messages} message${s(c.messages)}` : STATE[c.state]}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {found.length > count && (
          <button type="button" onClick={() => setCount(count + PAGE * 3)} className={btn.secondary}>
            {tx(`Afficher la suite (${found.length - count})`, `Show more (${found.length - count})`)}
          </button>
        )}
        {p.files.present > 0 && (
          <Check checked={files} onChange={setFiles}>
            {p.files.present > 1 ? tx(`Reprendre les ${p.files.present} pièces jointes présentes dans l’export`, `Take the ${p.files.present} attached files that are in the export`) : tx('Reprendre la pièce jointe présente dans l’export', 'Take the attached file that is in the export')}
          </Check>
        )}
        {other > 0 && (
          <Check checked={branches} onChange={setBranches}>
            {other > 1 ? tx(`Garder aussi les ${other} autres versions, en discussions séparées`, `Keep the ${other} other versions too, as separate chats`) : tx('Garder aussi l’autre version, en discussion séparée', 'Keep the other version too, as a separate chat')}
            <span className="block text-[var(--text-secondary)]">{tx('Elles viennent de questions modifiées ou de réponses redemandées.', 'They come from edited questions or second answers.')}</span>
          </Check>
        )}
      </section>

      {p.memories.length > 0 && (
        <section className="space-y-2">
          <h3 className={h3}>
            {tx('Souvenirs', 'Memories')} <span className="font-normal text-[var(--text-secondary)]">{tx(`${memories.size} choisi${s(memories.size)} sur ${p.memories.length}`, `${memories.size} chosen of ${p.memories.length}`)}</span>
          </h3>
          <p className={note}>{tx('Ce que vous cochez attend ensuite votre accord dans Mémoire, ligne par ligne. Aucun modèle ne le lit avant.', 'What you tick then waits for your consent in Memory, line by line. No model reads it before.')}</p>
          <ul className={`${panel} max-h-56 overflow-y-auto p-3 space-y-1`} tabIndex={0} aria-label={tx('Souvenirs de l’export', 'Memories of the export')}>
            {p.memories.map((m, i) => (
              <li key={i}>
                <Check
                  checked={memories.has(i)}
                  onChange={(on) => {
                    const next = new Set(memories);
                    if (on) next.add(i);
                    else next.delete(i);
                    setMemories(next);
                  }}
                >
                  {m}
                </Check>
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.skipped.length > 0 && (
        <section className="space-y-1 text-[13px]" data-testid="import-left-out">
          <h3 className={`${h3} flex items-center gap-1.5`}>
            <TriangleAlert className="w-4 h-4 text-[var(--warning)]" aria-hidden="true" /> {tx('Non repris', 'Left out')}
          </h3>
          <ul className="text-[var(--text-secondary)]">
            {p.skipped.map((x, i) => (
              <li key={i}>
                {x.what} : {x.why}
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {busy && (
          <span role="status" className={`${note} mr-auto`}>
            {tx('Import en cours…', 'Importing…')} {progress}
          </span>
        )}
        <button type="button" onClick={onBack} disabled={busy} className={btn.secondary}>
          {tx('Annuler', 'Cancel')}
        </button>
        <button
          type="button"
          data-testid="import-run"
          disabled={busy || nothing}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              // A project with nothing in it is not made.
              const used = new Set(p.conversations.filter((c) => chats.has(c.id)).map((c) => groups[c.id] ?? c.group));
              const kept = wanted.filter((x) => used.has(x.key) || p.projects.some((y) => y.key === x.key && y.named));
              onDone((await api.runImport({ token: p.token, conversations: [...chats], projects: kept.map(({ key, name }) => ({ key, name })), groups, memories: [...memories], branches, files })).counts);
            } catch (e: any) {
              setError(e.message || String(e));
              setBusy(false);
            }
          }}
          className={btn.primary}
        >
          {tx('Importer la sélection', 'Import what is ticked')}
        </button>
      </div>
    </div>
  );
};

// --- The window ----------------------------------------------------------------------------------------

export const ImportChats: React.FC<{ open: boolean; onClose: () => void; onOpenMemory: () => void }> = ({ open, onClose, onOpenMemory }) => {
  const [source, setSource] = useState<Source>('chatgpt');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<ImportRecord['counts'] | null>(null);
  const [past, setPast] = useState<ImportRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const close = () => {
    if (preview) api.forgetExport(preview.token).catch(() => {});
    setPreview(null);
    setDone(null);
    setError('');
    onClose();
  };
  const ref = useDialog(open, close);
  useEffect(() => {
    if (open)
      api
        .imports()
        .then((r) => setPast(r.imports))
        .catch(() => {});
  }, [open, done]);
  if (!open) return null;

  const read = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError('');
    setDone(null);
    try {
      const p = await api.readExport(file);
      setSource(p.source);
      setPreview(p);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onMouseDown={(e) => e.target === e.currentTarget && !preview && close()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="import-title" tabIndex={-1} data-testid="import-chats" className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-[var(--radius-dialog)] border border-[var(--border-subtle)] bg-[var(--bg-main)] p-5 space-y-5">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h2 id="import-title" className="text-lg font-semibold text-[var(--text-primary)]">
              {tx('Importer depuis ChatGPT ou Claude', 'Import from ChatGPT or Claude')}
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)]">{tx('Avec l’export officiel que le service vous envoie. Aucun mot de passe, aucune connexion à votre compte.', 'With the official export the service sends you. No password, no connection to your account.')}</p>
          </div>
          <button type="button" onClick={close} aria-label={tx('Fermer', 'Close')} title={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {preview ? (
          <Preview
            key={preview.token}
            p={preview}
            onBack={() => {
              api.forgetExport(preview.token).catch(() => {});
              setPreview(null);
            }}
            onDone={(counts) => {
              setPreview(null);
              setDone(counts);
            }}
          />
        ) : (
          <>
            {done && (
              <div role="status" className={`${panel} p-4 space-y-2`} data-testid="import-done">
                <p className="text-sm text-[var(--text-primary)]">
                  <strong className="font-medium">{tx('Import terminé :', 'Import finished:')}</strong> {said(done)}.
                </p>
                <div className="flex flex-wrap gap-2">
                  {done.memories > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        onOpenMemory();
                      }}
                      className={btn.secondary}
                    >
                      {tx('Valider les souvenirs', 'Accept the memories')}
                    </button>
                  )}
                  <button type="button" onClick={close} className={btn.primary}>
                    {tx('Voir mes discussions', 'See my chats')}
                  </button>
                </div>
              </div>
            )}
            <div role="group" aria-label={tx('Service d’origine', 'Original service')} className="flex gap-1">
              {(['chatgpt', 'claude'] as Source[]).map((x) => (
                <button key={x} type="button" aria-pressed={source === x} onClick={() => setSource(x)} className={source === x ? `${btn.secondary} bg-[var(--bg-surface)] !border-[var(--border-strong)]` : btn.secondary}>
                  {NAMES[x]}
                </button>
              ))}
            </div>
            <ol className="space-y-2">
              {[...steps(source), tx('Déposez ici le fichier .zip, tel quel.', 'Drop the .zip file here, as it is.')].map((t, i) => (
                <li key={i} className="flex gap-3 text-[13px] text-[var(--text-primary)]">
                  <span className="shrink-0 w-6 h-6 flex items-center justify-center rounded-full border border-[var(--border-strong)] text-xs" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{t}</span>
                </li>
              ))}
            </ol>
            <button
              type="button"
              data-testid="import-drop"
              disabled={busy}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                read(e.dataTransfer.files[0]);
              }}
              className={`w-full flex flex-col items-center gap-2 px-4 py-8 rounded-[var(--radius-panel)] border border-dashed text-[13px] ${over ? 'border-[var(--accent)] bg-[var(--bg-surface)]' : 'border-[var(--border-strong)] hover:bg-[var(--bg-surface)]'} text-[var(--text-primary)]`}
            >
              <FileUp className="w-6 h-6 text-[var(--text-secondary)]" aria-hidden="true" />
              {busy ? tx('Lecture du fichier…', 'Reading the file…') : tx('Déposer l’export ici, ou cliquer pour le choisir', 'Drop the export here, or click to choose it')}
            </button>
            <input
              ref={input}
              type="file"
              accept=".zip,.json"
              className="hidden"
              data-testid="import-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                read(f).finally(() => input.current && (input.current.value = ''));
              }}
            />
            {error && (
              <p role="alert" className="text-[13px] text-[var(--danger)]">
                {error}
              </p>
            )}
            {past.length > 0 && (
              <section className="space-y-1">
                <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Imports précédents', 'Earlier imports')}</h3>
                <ul data-testid="import-history">
                  {past.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-b border-[var(--border-subtle)] last:border-0 text-[13px]">
                      <span className="flex-1 basis-64 min-w-0 text-[var(--text-primary)]">
                        {NAMES[i.source]}, {fmtDate(i.at)}
                        <span className="block text-xs text-[var(--text-secondary)]">{i.undone_at ? tx(`Supprimé le ${fmtDate(i.undone_at)}`, `Removed on ${fmtDate(i.undone_at)}`) : said(i.counts)}</span>
                      </span>
                      {!i.undone_at && (
                        <Sure
                          label={tx('Supprimer cet import', 'Remove this import')}
                          consequence={tx(
                            'Tout ce qu’il a apporté sera effacé : discussions, projets, documents et souvenirs, avec ce que vous avez ajouté depuis dans ces discussions. Vos artéfacts restent.',
                            'Everything it brought will be erased: chats, projects, documents and memories, with what you added in these chats since. Your artifacts stay.'
                          )}
                          onConfirm={async () => setPast((await api.undoImport(i.id)).imports)}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

/** The way in, from the settings. */
export const ImportEntry: React.FC = () => (
  <div className={`${panel} p-4 flex flex-wrap items-center gap-3`}>
    <div className="flex-1 basis-64">
      <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Importer depuis ChatGPT ou Claude', 'Import from ChatGPT or Claude')}</h3>
      <p className="text-xs text-[var(--text-secondary)] mt-1">{tx('Discussions, projets, documents et souvenirs, depuis votre export officiel.', 'Chats, projects, documents and memories, from your official export.')}</p>
    </div>
    <button type="button" onClick={() => window.dispatchEvent(new Event('openlab:import-chats'))} className={btn.secondary} data-testid="open-import">
      <ArrowLeft className="w-4 h-4 rotate-180" aria-hidden="true" /> {tx('Commencer', 'Start')}
    </button>
  </div>
);
