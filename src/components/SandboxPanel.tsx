// Settings › Sandbox: what this computer can really close, the limits, the network, the boxes and their journal.
import React, { useCallback, useEffect, useState } from 'react';
import { RotateCw, Trash2 } from 'lucide-react';
import type { SandboxBox, SandboxRun, SandboxState } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { languageName, sizeOf, statusName, wallsName } from '../lib/sandbox';
import { Sure, SwitchRow } from './dialog';
import { SandboxCard, useSandboxEvents } from './SandboxCard';
import { btn, field, panel } from './ui';

const when = (d: string) => new Date(d).toLocaleString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ownerName = (o: string) =>
  ({
    chat: tx('Conversation', 'Chat'),
    study: tx('Étude', 'Study'),
    run: tx('Tâche d’un agent', 'Task of an agent'),
    trial: tx('Essai d’un agent', 'Trial of an agent'),
    skill: tx('Skill', 'Skill'),
  })[o.split(':')[0]] || o;

export const SandboxPanel: React.FC = () => {
  const [state, setState] = useState<SandboxState | null>(null);
  const [runs, setRuns] = useState<SandboxRun[]>([]);
  const [boxes, setBoxes] = useState<SandboxBox[]>([]);
  const [hosts, setHosts] = useState('');
  const [shown, setShown] = useState('');
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const lists = useCallback(
    () =>
      Promise.all([api.sandboxRuns(), api.sandboxBoxes()])
        .then(([r, b]) => {
          setRuns(r.runs);
          setBoxes(b.boxes);
        })
        .catch((e) => setError(e.message)),
    []
  );
  useEffect(() => {
    api
      .sandbox()
      .then((s) => {
        setState(s);
        setHosts(s.settings.hosts.join('\n'));
      })
      .catch((e) => setError(e.message));
    lists();
  }, [lists]);
  useSandboxEvents(
    useCallback(
      (m) => {
        if (m.type === 'sandbox_updated') lists();
      },
      [lists]
    )
  );

  const save = async (patch: Partial<SandboxState['settings']>) => {
    if (!state) return;
    setError('');
    try {
      const s = await api.saveSandbox({ ...state.settings, ...patch });
      setState(s);
      setHosts(s.settings.hosts.join('\n'));
      setSaid(tx('Enregistré.', 'Saved.'));
    } catch (e: any) {
      setError(e.message);
    }
  };
  const check = async () => {
    setBusy(true);
    setState(await api.checkSandbox().catch((e) => (setError(e.message), state)));
    setBusy(false);
  };

  if (!state)
    return (
      <p className="text-[13px] text-[var(--text-secondary)]" role="status">
        {error || tx('Essai du bac à sable sur cet ordinateur…', 'Trying the sandbox on this computer…')}
      </p>
    );
  const s = state.settings;
  const limit = (key: keyof typeof s.limits, label: string, unit: string) => (
    <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]" key={key}>
      {label}
      <span className="flex items-center gap-1.5">
        <input
          type="number"
          defaultValue={s.limits[key]}
          key={s.limits[key]}
          onBlur={(e) => Number(e.target.value) !== s.limits[key] && save({ limits: { ...s.limits, [key]: Number(e.target.value) } })}
          className={`${field} !w-24 !py-1`}
          data-testid={`sandbox-${key}`}
        />
        {unit}
      </span>
    </label>
  );

  return (
    <div className="space-y-6" data-testid="sandbox-panel">
      <section className={`${panel} p-4 space-y-3`}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Bac à sable', 'Sandbox')}</h3>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(
            'Les programmes écrits par les modèles et les scripts des skills s’exécutent dans une boîte fermée : ils écrivent seulement dans leur dossier, ne voient ni vos fichiers ni vos mots de passe, et n’ont pas Internet sans votre accord.',
            'Programs written by the models and the scripts of the skills run in a closed box: they write only in their folder, see neither your files nor your passwords, and have no Internet without your agreement.'
          )}
        </p>
        <p className={`text-[13px] ${state.ok ? 'text-[var(--success)]' : 'text-[var(--warning)]'}`} data-testid="sandbox-state" data-ok={state.ok}>
          {state.ok
            ? tx(`Essayé sur cet ordinateur : la boîte tient. ${wallsName(state.kind)}.`, `Tried on this computer: the box holds. ${wallsName(state.kind)}.`)
            : state.hosted
              ? tx(
                  `Bac à sable indisponible sur ce serveur : aucun programme n’est exécuté. ${state.why || ''}`,
                  `No sandbox on this server: no program is run. ${state.why || ''}`
                )
              : tx(
                  `Bac à sable indisponible sur cet ordinateur : chaque programme vous sera demandé, un par un. ${state.why || ''}`,
                  `No sandbox on this computer: you will be asked for each program, one by one. ${state.why || ''}`
                )}
        </p>
        {state.system === 'linux' && !state.ok && (
          <p className="text-xs text-[var(--text-secondary)]">
            {tx('Sous Linux, il faut le paquet bubblewrap.', 'On Linux, the bubblewrap package is needed.')}
          </p>
        )}
        {state.system === 'darwin' && (
          <p className="text-xs text-[var(--text-secondary)]">
            {tx(
              'macOS ne limite pas lui-même la mémoire d’une boîte : OpenLab la surveille et arrête le programme, avec un court retard.',
              'macOS does not limit the memory of a box itself: OpenLab watches it and stops the program, with a short delay.'
            )}
          </p>
        )}
        <SwitchRow
          label={tx('Les modèles peuvent exécuter des programmes dans la boîte', 'Models may run programs in the box')}
          checked={s.enabled}
          onChange={(enabled) => save({ enabled })}
          testId="sandbox-enabled"
        />
        <button onClick={check} disabled={busy} className={btn.secondary}>
          <RotateCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" /> {tx('Essayer à nouveau', 'Try again')}
        </button>
      </section>

      <section className={`${panel} p-4 space-y-3`}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Réseau', 'Network')}</h3>
        <p className="text-xs text-[var(--text-secondary)]">
          {tx(
            'Fermé par défaut. Un autre site vous est demandé, et l’accord vaut pour cette boîte seulement. Votre réseau privé est demandé à chaque programme.',
            'Closed by default. Another site is asked for, and the agreement holds for that box only. Your private network is asked for with each program.'
          )}
        </p>
        <SwitchRow
          label={tx('Installer des bibliothèques Python et JavaScript', 'Install Python and JavaScript libraries')}
          help={state.registries.join(', ')}
          checked={s.registries}
          onChange={(registries) => save({ registries })}
          testId="sandbox-registries"
        />
        <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
          {tx('Sites toujours autorisés, un par ligne', 'Sites always allowed, one per line')}
          <textarea
            value={hosts}
            onChange={(e) => setHosts(e.target.value)}
            rows={3}
            placeholder={tx('api.exemple.fr', 'api.example.com')}
            className={field}
            data-testid="sandbox-hosts-field"
          />
        </label>
        <button onClick={() => save({ hosts: hosts.split(/[\s,]+/).filter(Boolean) })} disabled={hosts === s.hosts.join('\n')} className={btn.secondary}>
          {tx('Enregistrer les sites', 'Save the sites')}
        </button>
      </section>

      <section className={`${panel} p-4 space-y-3`}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Limites de chaque programme', 'Limits of each program')}</h3>
        <div className="flex flex-wrap gap-4">
          {limit('seconds', tx('Durée', 'Time'), tx('secondes', 'seconds'))}
          {limit('memoryMb', tx('Mémoire', 'Memory'), tx('Mo', 'MB'))}
          {limit('cpu', tx('Processeur', 'Processor'), '%')}
          {limit('processes', tx('Programmes à la fois', 'Programs at once'), '')}
          {limit('diskMb', tx('Place sur le disque', 'Disk space'), tx('Mo', 'MB'))}
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Boîtes', 'Boxes')}</h3>
        <p className="text-xs text-[var(--text-secondary)]">
          {tx(
            'Une par conversation, étude ou tâche. Effacées avec elle, ou après 7 jours sans usage. Les fichiers gardés dans la Bibliothèque ou un projet restent.',
            'One for each chat, study or task. Erased with it, or after 7 days without use. Files kept in the Library or in a project stay.'
          )}
        </p>
        {boxes.length === 0 && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Aucune boîte pour le moment.', 'No box yet.')}</p>}
        <ul>
          {boxes.map((b) => (
            <li
              key={b.id}
              className="flex flex-wrap items-center gap-x-3 py-1 border-b border-[var(--border-subtle)] last:border-0 text-[13px]"
              data-testid="sandbox-box"
            >
              <span className="text-[var(--text-primary)]">{ownerName(b.owner)}</span>
              <span className="text-xs text-[var(--text-secondary)]">
                {tx(`${b.files} fichier${b.files > 1 ? 's' : ''}`, `${b.files} file${b.files > 1 ? 's' : ''}`)} · {sizeOf(b.size)} · {when(b.used_at)}
              </span>
              <span className="ml-auto">
                <Sure
                  label={tx('Vider', 'Empty')}
                  ariaLabel={tx(`Vider la boîte : ${ownerName(b.owner)}, ${when(b.used_at)}`, `Empty the box: ${ownerName(b.owner)}, ${when(b.used_at)}`)}
                  iconOnly
                  icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  consequence={tx(
                    'Ses programmes s’arrêtent et ses fichiers sont effacés, sans retour possible.',
                    'Its programs stop and its files are erased, for good.'
                  )}
                  onConfirm={() => api.emptySandbox(b.id).then((r) => setBoxes(r.boxes))}
                />
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Journal', 'Journal')}</h3>
        {runs.length === 0 && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Rien n’a encore été exécuté.', 'Nothing has run yet.')}</p>}
        <ul>
          {runs.map((r) => (
            <li key={r.id} className="border-b border-[var(--border-subtle)] last:border-0">
              <button
                onClick={() => setShown(shown === r.id ? '' : r.id)}
                aria-expanded={shown === r.id}
                className="w-full text-left px-2 py-1.5 rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]"
                data-testid="sandbox-run"
              >
                <span className="block text-[13px] text-[var(--text-primary)] truncate">{r.why || languageName(r.language)}</span>
                <span className="block text-xs text-[var(--text-secondary)]">
                  {[when(r.started_at), ownerName(r.owner), r.author, r.model.split(':').slice(1).join(':'), statusName(r)].filter(Boolean).join(' · ')}
                </span>
              </button>
              {shown === r.id && <SandboxCard runId={r.id} />}
            </li>
          ))}
        </ul>
      </section>
      {said && (
        <p role="status" className="text-xs text-[var(--text-secondary)]">
          {said}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
};
