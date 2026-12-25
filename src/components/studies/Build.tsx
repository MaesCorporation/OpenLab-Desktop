// What a study builds: the construction sheet, that the user validates before anything is made, then the page itself, really
// shown and tried here. What the trial sees goes back to the study, which corrects it.
import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Plus, X } from 'lucide-react';
import type { Artifact, BuildSheet, ResearchStudy } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { ArtifactFrame } from '../ArtifactFrame';
import { btn, field, panel } from '../ui';
import { AppSheet } from './AppSheet';

const card = `${panel} bg-[var(--bg-main)]`;
const label = 'block text-[13px] font-medium text-[var(--text-primary)]';
const kinds = (): [string, string][] => [
  ['home', tx('Accueil', 'Home')],
  ['list', tx('Liste', 'List')],
  ['form', tx('Formulaire', 'Form')],
  ['stats', tx('Chiffres', 'Figures')],
  ['agenda', tx('Calendrier', 'Calendar')],
  ['info', tx('Informations', 'Information')],
  ['contact', tx('Demande', 'Request')],
];
const types = (): [BuildSheet['data']['fields'][number]['type'], string][] => [
  ['text', tx('Texte', 'Text')],
  ['number', tx('Nombre', 'Number')],
  ['date', tx('Date', 'Date')],
  ['yesno', tx('Oui ou non', 'Yes or no')],
  ['choice', tx('Choix', 'Choice')],
];

const SheetCard: React.FC<{ study: ResearchStudy; sheet: BuildSheet; busy: boolean; onValidate: (sheet: BuildSheet) => void }> = ({
  study,
  sheet,
  busy,
  onValidate,
}) => {
  const [s, setS] = useState(sheet);
  const screen = (i: number, patch: Partial<BuildSheet['screens'][number]>) =>
    setS({ ...s, screens: s.screens.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const one = (i: number, patch: Partial<BuildSheet['data']['fields'][number]>) =>
    setS({ ...s, data: { ...s.data, fields: s.data.fields.map((x, k) => (k === i ? { ...x, ...patch } : x)) } });
  const source = (cites: number[] = []) =>
    cites
      .map((n) => study.sources.find((x) => x.n === n))
      .filter((x) => x !== undefined)
      .map((x) => `[${x.n}] ${x.title}`)
      .join(', ');
  const reasons = [
    ...s.choices,
    ...s.screens.filter((x) => x.why).map((x) => ({ what: tx(`Écran « ${x.title} »`, `Screen “${x.title}”`), why: x.why!, cites: x.cites || [] })),
  ];
  const ready =
    s.goal.trim() &&
    s.screens.every((x) => x.title.trim()) &&
    s.data.fields.every((f) => f.label.trim() && (f.type !== 'choice' || (f.choices || []).filter((c) => c.trim()).length > 1));
  return (
    <section className={`${card} !border-[var(--accent)] p-4 space-y-4`} data-testid="sheet" aria-label={tx('Fiche de construction', 'Construction sheet')}>
      <div>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {tx('Fiche de construction : à vous de valider', 'Construction sheet: yours to validate')}
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx('Rien n’est construit avant votre accord. Changez ce que vous voulez.', 'Nothing is built before you agree. Change what you want.')}
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-[14rem_1fr]">
        <label className={label}>
          {tx('Nom', 'Name')}
          <input value={s.name} maxLength={40} onChange={(e) => setS({ ...s, name: e.target.value })} className={`${field} mt-1.5`} />
        </label>
        <label className={label}>
          {tx('But', 'Goal')}
          <input value={s.goal} maxLength={300} onChange={(e) => setS({ ...s, goal: e.target.value })} className={`${field} mt-1.5`} data-testid="sheet-goal" />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className={label}>{tx('Écrans, de 3 à 5', 'Screens, from 3 to 5')}</legend>
        {s.screens.map((x, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              value={x.title}
              maxLength={28}
              onChange={(e) => screen(i, { title: e.target.value })}
              aria-label={tx(`Titre de l’écran ${i + 1}`, `Title of screen ${i + 1}`)}
              className={`${field} !w-56`}
              data-testid="sheet-screen"
            />
            <select
              value={x.kind}
              onChange={(e) => screen(i, { kind: e.target.value })}
              aria-label={tx(`Sorte de l’écran ${i + 1}`, `Kind of screen ${i + 1}`)}
              className={`${field} !w-40`}
            >
              {kinds().map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={s.screens.length <= 3}
              onClick={() => setS({ ...s, screens: s.screens.filter((_x, k) => k !== i) })}
              aria-label={tx(`Retirer l’écran ${x.title}`, `Remove the screen ${x.title}`)}
              className={btn.icon}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={s.screens.length >= 5}
          onClick={() => setS({ ...s, screens: [...s.screens, { title: '', kind: 'info' }] })}
          className={btn.secondary}
        >
          <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un écran', 'Add a screen')}
        </button>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={label}>{tx(`Données : ${s.data.many}`, `Data: ${s.data.many}`)}</legend>
        {s.data.fields.map((f, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              value={f.label}
              maxLength={40}
              onChange={(e) => one(i, { label: e.target.value })}
              aria-label={tx(`Nom du champ ${i + 1}`, `Name of field ${i + 1}`)}
              className={`${field} !w-56`}
            />
            <select
              value={f.type}
              disabled={!i}
              onChange={(e) => one(i, { type: e.target.value as typeof f.type })}
              aria-label={tx(`Sorte du champ ${i + 1}`, `Kind of field ${i + 1}`)}
              className={`${field} !w-40`}
            >
              {types().map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            {f.type === 'choice' && (
              <input
                value={(f.choices || []).join(', ')}
                onChange={(e) => one(i, { choices: e.target.value.split(/,\s?/) })}
                aria-label={tx(`Choix du champ ${f.label}, séparés par des virgules`, `Choices of the field ${f.label}, separated by commas`)}
                placeholder={tx('Au moins deux, séparés par des virgules', 'Two at least, separated by commas')}
                className={`${field} !w-64`}
              />
            )}
            <button
              type="button"
              disabled={s.data.fields.length <= 2}
              onClick={() => setS({ ...s, data: { ...s.data, fields: s.data.fields.filter((_x, k) => k !== i) } })}
              aria-label={tx(`Retirer le champ ${f.label}`, `Remove the field ${f.label}`)}
              className={btn.icon}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={s.data.fields.length >= 7}
          onClick={() => setS({ ...s, data: { ...s.data, fields: [...s.data.fields, { label: '', type: 'text' }] } })}
          className={btn.secondary}
        >
          <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un champ', 'Add a field')}
        </button>
      </fieldset>
      {reasons.length > 0 && (
        <div className="space-y-1">
          <h3 className={label}>{tx('Pourquoi ces choix', 'Why these choices')}</h3>
          <ul className="space-y-1 text-[13px] text-[var(--text-secondary)]">
            {reasons.map((c, i) => (
              <li key={i}>
                <span className="text-[var(--text-primary)]">{c.what}</span>
                {c.why && ` : ${c.why}`}{' '}
                <span className="text-xs">({source(c.cites) || tx('choix de l’équipe, sans source', 'choice of the team, without a source')})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex-1 basis-72 text-xs text-[var(--text-secondary)]">
          {tx(
            'Ce sera un prototype, avec des données inventées : ni vraie base de données, ni comptes, ni garantie de sécurité.',
            'This will be a prototype, with invented data: no real database, no accounts, no guarantee of security.'
          )}
        </p>
        <button type="button" disabled={busy || !ready} onClick={() => onValidate(s)} className={btn.primary} data-testid="sheet-validate">
          <Check className="w-4 h-4" aria-hidden="true" /> {tx('Valider et construire', 'Validate and build')}
        </button>
      </div>
    </section>
  );
};

type Page = { title: string; kind: Artifact['type']; content: string; version: number };

const PageCard: React.FC<{ study: ResearchStudy; version: number; onStudy: (p: Promise<{ study: ResearchStudy }>) => void }> = ({
  study,
  version,
  onStudy,
}) => {
  const [page, setPage] = useState<Page | null>(null);
  const [gone, setGone] = useState('');
  const trial = study.report.build?.trial;
  const over = study.status === 'done';
  const trying = trial?.state === 'wait' ? study.status === 'running' : trial?.state === 'late' && over;
  useEffect(() => {
    let live = true;
    api
      .researchPage(study.id)
      .then((r) => live && setPage(r.page))
      .catch((e) => live && setGone(e.message || String(e)));
    return () => {
      live = false;
    };
  }, [study.id, version]);
  // A page that cannot be read says so before its trial begins.
  const errors = useRef<{ of: string; list: string[]; there: boolean }>({ of: '', list: [], there: false });
  if (gone) return <p className="text-[13px] text-[var(--text-secondary)]">{gone}</p>;
  if (!page) return null;
  const id = `${version}-${trial?.n}`;
  if (errors.current.of !== id || !trying) errors.current = { of: id, list: [], there: false };
  /** A screen is there: the study waits for what it sees. */
  const there = () => {
    if (errors.current.there) return;
    errors.current.there = true;
    void api.changeResearch(study.id, 'tried', { version, started: true }).catch(() => {});
  };
  const tell = (report: { errors?: string[] }) =>
    onStudy(
      api.changeResearch(study.id, 'tried', {
        version,
        report: { ...report, errors: [...new Set([...errors.current.list, ...(report.errors || [])].map((e) => e.slice(0, 300)))] },
      })
    );
  return (
    <section className={`${card} p-4 space-y-3`} data-testid="page-made" data-trial={trial?.state || ''} aria-label={page.title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{page.title}</h2>
        <span role="status" className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]" data-testid="trial-state">
          {trying ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />{' '}
              {tx('OpenLab affiche la page et presse chaque bouton…', 'OpenLab shows the page and presses each button…')}
            </>
          ) : trial?.state === 'done' ? (
            trial.problems?.length ? (
              tx(`${trial.problems.length} point(s) à corriger, dits dans le rapport`, `${trial.problems.length} point(s) to correct, told in the report`)
            ) : (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--success)]" aria-hidden="true" />{' '}
                {tx('Essayé : tous les boutons agissent', 'Tried: every button acts')}
              </>
            )
          ) : null}
        </span>
      </div>
      {trying ? (
        // At the width of a phone, where a page is most often too wide.
        <div
          className={`mx-auto w-[390px] max-w-full overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] ${(window as any).electronAPI ? 'pointer-events-none' : ''}`}
        >
          <ArtifactFrame
            key={`try-${id}`}
            kind={page.kind}
            code={page.content}
            title={page.title}
            style={{ width: 390, height: 640 }}
            onError={(m) => (errors.current.list.push(m), there())}
            onRendered={there}
            onTried={tell}
          />
        </div>
      ) : (
        <ArtifactFrame
          key={`see-${version}`}
          kind={page.kind}
          code={page.content}
          title={page.title}
          className="w-full rounded-[var(--radius-control)] border border-[var(--border-subtle)]"
          style={{ width: '100%', height: 560 }}
        />
      )}
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Vous la retrouvez dans la Bibliothèque, où elle peut être changée et exportée.',
          'You find it in the Library, where it can be changed and exported.'
        )}
      </p>
    </section>
  );
};

export const Build: React.FC<{ study: ResearchStudy; busy: boolean; onStudy: (p: Promise<{ study: ResearchStudy }>) => void }> = ({ study, busy, onStudy }) => {
  const b = study.report.build;
  if (!b) return null;
  if (study.awaiting === 'sheet' && b.sheet?.form === 'application')
    return (
      <AppSheet key={study.id} study={study} sheet={b.sheet} busy={busy} onAgree={(sheet, network) => onStudy(api.changeResearch(study.id, 'sheet', { sheet, network }))} onMend={(said, sheet) => onStudy(api.changeResearch(study.id, 'application', { do: 'mend', said, sheet }))} onAsk={(text, sheet) => onStudy(api.changeResearch(study.id, 'application', { do: 'ask', text, sheet }))} />
    );
  if (study.awaiting === 'sheet' && b.sheet && b.sheet.form !== 'application')
    return (
      <SheetCard key={study.id} study={study} sheet={b.sheet} busy={busy} onValidate={(sheet) => onStudy(api.changeResearch(study.id, 'sheet', { sheet }))} />
    );
  return b.artifact_id && b.version ? <PageCard key={study.id} study={study} version={b.version} onStudy={onStudy} /> : null;
};
