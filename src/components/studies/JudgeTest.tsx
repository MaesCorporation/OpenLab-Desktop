// "Test my models": the models of this computer read sentences whose true answer is known, and the code marks them. The result is
// said in plain words, the best one is proposed, and nothing changes without a click (server/research/exam.mjs).
import React, { useEffect, useRef, useState } from 'react';
import { FlaskConical, Loader2, Square } from 'lucide-react';
import type { AIModel, ResearchJudges } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn } from '../ui';
import { bestJudge, judgeText, testable } from './entries';

export const JudgeTest: React.FC<{ models: AIModel[]; judges: ResearchJudges; onJudges: (j: ResearchJudges) => void; onChoose: (id: string) => void }> = ({
  models,
  judges,
  onJudges,
  onChoose,
}) => {
  const here = testable(models);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [running, setRunning] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** The test under way: its key, to stop it on the server too. Closing the panel stops it. */
  const key = useRef('');
  const stop = () => {
    if (key.current) void api.stopJudgeTest(key.current).catch(() => {});
    key.current = '';
  };
  useEffect(() => stop, []);
  const run = async () => {
    const mine = Math.random().toString(36).slice(2);
    key.current = mine;
    setErrors({});
    for (const id of picked) {
      if (key.current !== mine) break;
      setRunning(id);
      try {
        onJudges(await api.testJudge(id, mine));
      } catch (e: any) {
        if (key.current === mine) setErrors((l) => ({ ...l, [id]: e.message || String(e) }));
      }
    }
    if (key.current === mine) key.current = '';
    setRunning('');
  };
  const choose = async (id: string) => {
    onJudges(await api.chooseJudge(id));
    onChoose(id);
  };
  const best = bestJudge(
    judges.results,
    here.map((m) => m.fullId)
  );
  const small = 'text-xs text-[var(--text-secondary)]';
  return (
    <section className="space-y-2" aria-label={tx('Tester mes modèles', 'Test my models')} data-testid="judge-test">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open && !picked.length) setPicked(here.filter((m) => m.fit?.verdict === 'fits' && !judges.results[m.fullId]).map((m) => m.fullId));
          setOpen(!open);
        }}
        className={btn.secondary}
        data-testid="judge-test-open"
      >
        <FlaskConical className="w-4 h-4" aria-hidden="true" /> {tx('Tester mes modèles', 'Test my models')}
      </button>
      {!open && <p className={small}>{tx('Pour savoir lequel fait le meilleur juge.', 'To know which one makes the best judge.')}</p>}
      {open && !here.length && (
        <p className={small}>{tx('Aucun modèle sur cet ordinateur. Ajoutez-en un dans Modèles.', 'No model on this computer. Add one in Models.')}</p>
      )}
      {open && here.length > 0 && (
        <div className="space-y-3">
          <p className={small}>
            {tx(
              'Chaque modèle lit 60 phrases dont la réponse est connue. Tout reste sur cet ordinateur. Comptez quelques minutes par modèle, et laissez ce panneau ouvert.',
              'Each model reads 60 sentences whose answer is known. Everything stays on this computer. Allow a few minutes for each model, and keep this panel open.'
            )}
          </p>
          <ul className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-panel,12px)] border border-[var(--border-subtle)]">
            {here.map((m) => {
              const r = judges.results[m.fullId];
              return (
                <li key={m.fullId} className="flex items-center gap-3 px-4 py-3" data-judge={m.fullId}>
                  <label className="min-w-0 flex-1 flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={picked.includes(m.fullId)}
                      disabled={Boolean(running)}
                      onChange={(e) => setPicked((l) => (e.target.checked ? [...l, m.fullId] : l.filter((x) => x !== m.fullId)))}
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-[var(--text-primary)] break-words">
                        {m.name}
                        {best === m.fullId && <span className="font-normal text-[var(--accent)]"> · {tx('proposé', 'suggested')}</span>}
                      </span>
                      <span className={`block ${small}`} role={running === m.fullId ? 'status' : undefined}>
                        {running === m.fullId
                          ? tx('Test en cours…', 'Being tested…')
                          : errors[m.fullId] || (r ? judgeText(r) : tx('Pas encore testé', 'Not tested yet'))}
                      </span>
                    </span>
                  </label>
                  {running === m.fullId && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                  {!running && r && (
                    <button
                      type="button"
                      onClick={() => void choose(judges.model === m.fullId ? '' : m.fullId)}
                      className={btn.secondary}
                      aria-label={
                        judges.model === m.fullId
                          ? tx(`Ne plus prendre ${m.name} comme juge`, `Stop using ${m.name} as the judge`)
                          : tx(`Choisir ${m.name} comme juge`, `Choose ${m.name} as the judge`)
                      }
                    >
                      {judges.model === m.fullId ? tx('Retirer', 'Remove') : tx('Choisir', 'Choose')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {running ? (
            <button type="button" onClick={stop} className={btn.secondary} data-testid="judge-test-stop">
              <Square className="w-4 h-4" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
            </button>
          ) : (
            <button type="button" disabled={!picked.length} onClick={() => void run()} className={btn.primary} data-testid="judge-test-run">
              {tx('Lancer le test', 'Start the test')}
            </button>
          )}
          <p className={small}>
            {tx(
              'Une erreur grave : une phrase fausse acceptée. Un refus à tort ajoute seulement une marque « non vérifié ». Le modèle choisi devient le juge de vos prochaines études, et vous pouvez en changer à chaque fois.',
              'A serious mistake: a false sentence accepted. A wrong refusal only adds a “not verified” mark. The model you choose becomes the judge of your next studies, and you can change it each time.'
            )}
          </p>
        </div>
      )}
    </section>
  );
};
