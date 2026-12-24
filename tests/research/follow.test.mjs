// Following a subject: a scheduled task wakes a finished study. The code looks first; a model is asked only when what
// matters in a page changed, and only for the parts that stand on it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { difference } from '../../server/research/follow.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';
import { answers, boot as bootResults, setDown } from './results.helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  await setDown();
  vi.restoreAllMocks();
});

const ABOUT = 'Où en est le télétravail des salariés dans la région ?';
const page = (share, more = '') =>
  `${'Présentation de la région. '.repeat(10)}En 2025, ${share} % des salariés de la région pratiquent le télétravail au moins un jour par semaine. ${more}`;

async function boot(extra = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const web = { urls: ['https://insee.exemple/tele-1', 'https://insee.exemple/tele-2'], text: {}, reads: [], searches: 0, down: false, error: '' };
  const model = await fakeModel((r) => {
    const asked = String(r.messages.at(-1).content);
    if (web.down) return { status: 500 };
    if (/recherches web courtes/.test(asked)) return 'télétravail région salariés';
    if (/Des sources ont changé/.test(asked)) return '- Désormais 55 % des salariés télétravaillent [S1].';
    if (/Estimations et avis/.test(asked)) return '- La tendance devrait durer.';
    return '- 42 % des salariés télétravaillent [S1].';
  });
  const srv = await startWithModel(model, {
    researchOptions: {
      search: async () => {
        web.searches++;
        if (web.error) return { results: [], error: web.error };
        return { results: web.urls.map((url, i) => ({ title: url.includes('velos') ? 'Vélos cargo en ville' : `Télétravail des salariés ${i + 1}`, url, snippet: 'Extrait' })) };
      },
      read: async (url) => {
        if (web.error) throw new Error(web.error);
        web.reads.push(url);
        return { title: '', text: web.text[url] ?? `${page(42)} Page ${url}` };
      },
    },
    ...extra,
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const study = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
  const out = await srv.api('POST', '/api/research', { question: ABOUT, team: [{ role: 'researcher' }, { role: 'writer' }], level: 'quick', new_project: '' });
  await until(async () => (await study(out.study.id)).status === 'done', 'done', 20_000);
  const id = out.study.id;
  const usage = () => srv.db.db.prepare('SELECT COUNT(*) AS n FROM usage_logs').get().n;
  const task = async (more = {}) => {
    const res = await srv.api('POST', '/api/tasks', { name: 'Suivre : télétravail', prompt: 'Suivre : télétravail', cron_expr: '0 9 * * *', study_id: id, study_minutes: 10, ...more });
    return { ...res, task: res.tasks?.find((t) => t.study_id === id) };
  };
  const runs = (t) => srv.proactive.queue.list({ sourceId: t.id });
  const ended = async (t, n) => (await until(() => runs(t).filter((r) => ['succeeded', 'failed'].includes(r.status)).length >= n, 'run', 15_000), runs(t)[0]);
  const wake = async (t) => {
    const n = runs(t).length;
    await srv.api('POST', `/api/tasks/${t.id}/run`);
    return ended(t, n + 1);
  };
  const told = () => srv.proactive.notifications.list().filter((x) => x.sourceType === 'scheduled_task' || x.source_type === 'scheduled_task');
  web.reads.length = 0;
  model.seen.length = 0;
  return { ...srv, id, web, model, study, usage, task, runs, ended, wake, told };
}

describe('what matters in a page', () => {
  const subject = ABOUT;
  it('is not an advertisement, a counter nor a date line', () => {
    const before = `Mis à jour le 3 mai 2026. ${page(42)} Profitez de nos soldes, tout à 9 € ! 1 204 vues.`;
    const after = `Mis à jour le 12 décembre 2026. ${page(42)} Nouveau : votre abonnement à 4 € ! 5 877 vues.`;
    expect(difference(before, after, subject)).toBeNull();
  });
  it('is a sentence on the subject whose figure changed', () => {
    const d = difference(page(42), page(55), subject);
    expect(d.gone.join()).toMatch(/42 %/);
    expect(d.came.join()).toMatch(/55 %/);
  });
});

describe('a followed study', () => {
  it('asks no model when nothing changed, and says so in one line', async () => {
    const { task, wake, model, usage, web, study, id } = await boot();
    const { task: t } = await task();
    const calls = usage();
    web.text['https://insee.exemple/tele-1'] = `Publicité du jour. ${page(42)} Page https://insee.exemple/tele-1 Mis à jour le 24/12/2026.`;
    for (let i = 0; i < 2; i++) {
      const run = await wake(t);
      expect(run.status).toBe('succeeded');
      expect(run.output_text).toMatch(/rien de nouveau/);
    }
    expect(model.seen).toHaveLength(0);
    expect(usage()).toBe(calls);
    expect(web.searches).toBeGreaterThan(1);
    expect(web.reads.length).toBeGreaterThan(1);
    expect((await study(id)).events.filter((e) => /rien de nouveau/.test(e.body))).toHaveLength(2);
  }, 30_000);

  it('does again only what a changed page touches, says what changed first, and tells once', async () => {
    const { task, wake, model, web, study, id, told } = await boot();
    const { task: t } = await task();
    const first = await study(id);
    web.text['https://insee.exemple/tele-1'] = `${page(55)} Page https://insee.exemple/tele-1`;
    const run = await wake(t);
    expect(run.output_text).toMatch(/Du nouveau : 1 page/);
    const now = await study(id);
    expect(now.report.sections[0]).toMatchObject({ key: 'changes' });
    expect(now.markdown.indexOf('## Ce qui a changé')).toBeGreaterThan(0);
    expect(now.markdown.indexOf('## Ce qui a changé')).toBeLessThan(now.markdown.indexOf('## En bref'));
    expect(now.markdown).toMatch(/Disait : « .*42 %/);
    const body = (s, key) => s.report.sections.find((x) => x.key === key)?.body;
    expect(body(now, 'facts')).toMatch(/55 %/);
    expect(body(now, 'estimates')).toBe(body(first, 'estimates'));
    expect(body(now, 'unknown')).toBe(body(first, 'unknown'));
    const calls = model.seen.length;
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(3);
    expect(told().filter((n) => /terminée/.test(n.title))).toHaveLength(1);
    // The same page the next time: nothing more, and nobody is told again.
    expect((await wake(t)).output_text).toMatch(/rien de nouveau/);
    expect(model.seen).toHaveLength(calls);
    expect(told().filter((n) => /terminée/.test(n.title))).toHaveLength(1);
  }, 30_000);

  it('takes a new result that speaks of the subject and is dated since the last look', async () => {
    const { task, wake, web, study, id } = await boot();
    const { task: t } = await task();
    web.urls.push('https://insee.exemple/tele-neuf', 'https://velos.exemple/cargo', 'https://insee.exemple/tele-ancien');
    // Shown for the first time, but old or with no date: a search engine does that, and it is not news.
    web.text['https://insee.exemple/tele-ancien'] = `Publié le 3 mai 2021. ${page(30)}`;
    web.text['https://insee.exemple/tele-neuf'] = `Publié le ${new Date().toLocaleDateString('fr-FR')}. ${page(57)}`;
    web.text['https://velos.exemple/cargo'] = 'Les vélos cargo électriques se vendent bien en ville. '.repeat(8);
    expect((await wake(t)).output_text).toMatch(/1 nouvelle\(s\) source/);
    const urls = (await study(id)).sources.map((x) => x.url);
    expect(urls).toContain('https://insee.exemple/tele-neuf');
    expect(urls).not.toContain('https://velos.exemple/cargo');
    expect(urls).not.toContain('https://insee.exemple/tele-ancien');
    expect((await wake(t)).output_text).toMatch(/rien de nouveau/);
  }, 30_000);

  it('keeps what it found when the model server is absent, without a second run', async () => {
    const { task, wake, web, study, id, runs } = await boot();
    const { task: t } = await task({ max_attempts: 1 });
    web.text['https://insee.exemple/tele-1'] = `${page(55)} Page https://insee.exemple/tele-1`;
    web.down = true;
    expect((await wake(t)).status).toBe('failed');
    expect(runs(t)).toHaveLength(1);
    web.down = false;
    const run = await wake(t);
    expect(run.status).toBe('succeeded');
    expect(run.output_text).toMatch(/Du nouveau : 1 page/);
    expect((await study(id)).markdown).toMatch(/55 %/);
  }, 30_000);

  it('stops at the money chosen, keeps what is done and says it', async () => {
    const { task, wake, web, study, id, research } = await boot();
    const { task: t } = await task({ study_minutes: 0, max_cost_usd: 0.01 });
    web.text['https://insee.exemple/tele-1'] = `${page(55)} Page https://insee.exemple/tele-1`;
    // Each call costs more than what was chosen.
    const real = research.router.streamChat.bind(research.router);
    vi.spyOn(research.router, 'streamChat').mockImplementation(async (p) => ({ ...(await real(p)), cost: { costUsd: 0.4, known: true } }));
    const run = await wake(t);
    expect(run.status).toBe('succeeded');
    expect(run.cost_usd).toBeCloseTo(0.4);
    expect(run.output_text).toMatch(/Non refait, la dépense choisie/);
    const now = await study(id);
    expect(now.markdown).toMatch(/55 %/);
    expect(now.markdown).toMatch(/Non refait/);
  }, 30_000);

  it('asks for a limit', async () => {
    const { task } = await boot();
    const out = await task({ study_minutes: 0 });
    expect(out.status_code).toBe(400);
    expect(out.error).toMatch(/limite/);
  }, 30_000);

  it('makes one run after the computer was off, none when not caught up, none on pause', async () => {
    const { task, ended, runs, proactive, db } = await boot();
    const { task: t } = await task({ catch_up: true });
    const later = new Date(Date.now() + 4 * 86_400_000);
    const due = () => db.db.prepare('UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?').run(new Date(Date.now() + 86_400_000).toISOString(), t.id);
    due();
    proactive.setPaused({ paused: true });
    proactive.scheduler.reconcile(later);
    expect(runs(t)).toHaveLength(0);
    proactive.setPaused({ paused: false });
    due();
    proactive.scheduler.reconcile(later);
    proactive.scheduler.reconcile(later);
    await ended(t, 1);
    expect(runs(t)).toHaveLength(1);
    // The application was closed, and the task does not catch up: nothing runs.
    db.db.prepare('UPDATE scheduled_tasks SET catch_up = 0 WHERE id = ?').run(t.id);
    due();
    proactive.scheduler.reconcile(later);
    expect(runs(t)).toHaveLength(1);
  }, 30_000);

  it('in local-only mode says it could not look, and is not taken for nothing new', async () => {
    const { task, wake, api, web, model } = await boot();
    const { task: t } = await task();
    web.error = 'Mode local uniquement.';
    const off = await api('POST', '/api/settings/capabilities', { value: { localOnly: true } });
    expect(off.status_code).toBe(200);
    const run = await wake(t);
    expect(run.output_text).toMatch(/Impossible de vérifier/);
    expect(model.seen).toHaveLength(0);
  }, 30_000);
});

describe('the documents of a followed study', () => {
  it('marks those that say a figure that changed, without a second notice', async () => {
    const srv = await bootResults((a, r) =>
      /Des sources ont changé/.test(a) ? '- L’abonnement mensuel à une salle de sport coûte 29,99 € en moyenne dans la ville [S2].' : answers(a, r)
    );
    const s = await srv.study();
    const plan = await srv.reach((await srv.make(s.id, 'business-plan')).study.id);
    const real = srv.research.read;
    srv.research.read = async (url, o) => {
      const page = await real(url, o);
      return { ...page, text: page.text.replace('24,99', '29,99') };
    };
    const told = vi.spyOn(srv.research, 'tell');
    const out = await srv.research.followStudy(s.id, { minutes: 5 });
    expect(out.text).toMatch(/À mettre à jour, si vous le voulez : Business plan/);
    expect((await srv.get(plan.id)).report.living.due.changes).toEqual(expect.arrayContaining([expect.objectContaining({ old: '24,99 €', now: '29,99 €' })]));
    expect(told).not.toHaveBeenCalled();
  }, 60_000);
});
