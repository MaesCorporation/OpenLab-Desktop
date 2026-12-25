// An application that a study made: opened in its own window, stopped, found in its folder, changed for a new version.
import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, FolderOpen, Pencil, Square } from 'lucide-react';
import type { MadeApplication, ResearchStudy } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, field } from '../ui';
import { AppSheet } from './AppSheet';
import { Gaps } from './Gaps';

export const Application: React.FC<{ id: string; app: MadeApplication; busy?: boolean }> = ({ id, app, busy }) => {
  const [doing, setDoing] = useState('');
  const [error, setError] = useState('');
  const [wish, setWish] = useState('');
  const [editing, setEditing] = useState<ResearchStudy | null>(null);
  // The screen hears of every change by itself (`openlab:research`).
  const act = async (what: string, more: object = {}) => {
    setDoing(what);
    setError('');
    try {
      await api.changeResearch(id, 'application', { do: what, ...more });
      if (what === 'change') setEditing(null);
      if (what === 'ask') setWish('');
    } catch (e) {
      setError((e as Error).message);
    }
    setDoing('');
  };
  if (!app.done) return null;
  return (
    <div className="space-y-2" data-testid="application" data-running={app.running} data-complete={app.complete}>
      <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--text-primary)]">
        {app.complete ? (
          <CheckCircle2 className="w-4 h-4 text-[var(--success)]" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-4 h-4 text-[var(--warning)]" aria-hidden="true" />
        )}
        <strong className="font-semibold">{app.title}</strong>
        <span className="text-[var(--text-secondary)]">
          {app.complete ? tx('Application complète locale', 'Complete local application') : tx('Application incomplète', 'Incomplete application')} ·{' '}
          {tx('version', 'version')} {app.version}
          {app.running && ` · ${tx('en marche', 'running')}`}
        </span>
      </p>
      {app.missing.filter((m) => !app.gaps.some((g) => m.includes(g.said))).length > 0 && (app.gaps.length > 0 || app.missing.length > 1) && (
        <ul className="list-disc pl-5 text-xs text-[var(--text-secondary)]">
          {app.missing
            .filter((m) => !app.gaps.some((g) => m.includes(g.said)))
            .map((m) => (
              <li key={m}>{m}</li>
            ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {app.window && (
          <button type="button" disabled={!app.ready || busy || Boolean(doing)} onClick={() => act('open')} className={btn.primary} data-testid="app-open">
            <ExternalLink className="w-4 h-4" aria-hidden="true" />{' '}
            {doing === 'open' ? tx('Ouverture…', 'Opening…') : tx('Ouvrir l’application', 'Open the application')}
          </button>
        )}
        {app.running && (
          <button type="button" disabled={Boolean(doing)} onClick={() => act('stop')} className={btn.secondary} data-testid="app-stop">
            <Square className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
          </button>
        )}
        {app.folder && (
          <button type="button" disabled={Boolean(doing)} onClick={() => act('folder')} className={btn.secondary} data-testid="app-folder">
            <FolderOpen className="w-4 h-4" aria-hidden="true" /> {tx('Ouvrir son dossier', 'Open its folder')}
          </button>
        )}
        {!editing && (
          <button
            type="button"
            disabled={busy || Boolean(doing)}
            onClick={() =>
              api
                .getResearch(id)
                .then((r) => setEditing(r.study))
                .catch((e) => setError(e.message))
            }
            className={btn.ghost}
            data-testid="app-change"
          >
            <Pencil className="w-4 h-4" aria-hidden="true" /> {tx('Changer la fiche', 'Change the sheet')}
          </button>
        )}
      </div>
      {app.mended && (
        <p className={`text-[13px] ${app.mended.ok ? 'text-[var(--text-primary)]' : 'text-[var(--warning)]'}`} data-testid="app-mended" role="status">
          {app.mended.ok
            ? tx('Dernier changement fait, et tout a été réessayé.', 'Last change made, and everything was tried again.')
            : tx(
                `Le dernier changement n’a pas tenu : la version d’avant est gardée. ${app.mended.why || ''}`,
                `The last change did not hold: the version before is kept. ${app.mended.why || ''}`
              )}
          {app.mended.ok && app.mended.changed?.length ? (
            <span className="block text-xs text-[var(--text-secondary)]">{app.mended.changed.join(' ; ')}</span>
          ) : null}
        </p>
      )}
      <Gaps gaps={app.gaps} busy={busy || Boolean(doing)} onMend={(said) => act('mend', { said })} onMeant={(said) => act('meant', { said })} />
      {(app.beginner || []).length > 0 && !editing && (
        <section className="space-y-1 text-[13px]" data-testid="app-beginner">
          <h3 className="font-semibold text-[var(--text-primary)]">{tx('Testeur débutant : est-ce que je comprends ?', 'Beginner: do I understand?')}</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {tx('Lu par un modèle, pas par une vraie personne.', 'Read by a model, not by a real person.')}
          </p>
          <ul className="space-y-1">
            {app.beginner!.map((r) => (
              <li key={r.what} className="flex flex-wrap items-baseline gap-x-2 text-[var(--text-primary)]">
                <span className="min-w-0 flex-1 basis-72 break-words">
                  {r.where && (
                    <span className="text-[var(--text-secondary)]">
                      {r.where}
                      {tx(' : ', ': ')}
                    </span>
                  )}
                  {r.what}
                </span>
                <button
                  type="button"
                  disabled={busy || Boolean(doing)}
                  onClick={() => act('ask', { text: `${r.where} : ${r.what}` })}
                  className="min-h-6 underline"
                  data-do="mend-remark"
                >
                  {tx('Corriger', 'Correct')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!editing && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (wish.trim().length > 3) void act('ask', { text: wish });
          }}
        >
          <label className="flex-1 basis-72 space-y-1 text-[13px] text-[var(--text-primary)]">
            <span className="block font-medium">{tx('Demander un changement, en une phrase', 'Ask for a change, in one sentence')}</span>
            <input
              value={wish}
              maxLength={600}
              onChange={(e) => setWish(e.target.value)}
              placeholder={tx('Par exemple : ajoute un numéro de téléphone', 'For example: add a phone number')}
              className={field}
              data-testid="app-wish"
            />
          </label>
          <button type="submit" disabled={busy || Boolean(doing) || wish.trim().length < 4} className={btn.secondary} data-testid="app-ask">
            {tx('Proposer', 'Suggest')}
          </button>
          <p className="basis-full text-xs text-[var(--text-secondary)]">
            {tx('Vous verrez ce qui change avant toute construction.', 'You will see what changes before anything is built.')}
          </p>
        </form>
      )}
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Vos données restent dans son dossier. Hors d’OpenLab, elle se lance avec « npm start » : son README l’explique.',
          'Your data stay in its folder. Outside OpenLab, it is started with “npm start”: its README explains it.'
        )}
      </p>
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      {editing?.report.build?.sheet?.form === 'application' && (
        <AppSheet
          study={editing}
          sheet={editing.report.build.sheet}
          busy={Boolean(doing)}
          again
          onAgree={(sheet, network) => act('change', { sheet, network })}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
};
