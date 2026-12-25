// The making of an application, from its sheet to its archive. What is the same everywhere is written by the code, the business
// by a model, one short file at a time, each one tried before the next. Everything made and tried is kept as it goes: taken up
// after a cut or a budget, nothing is done twice.
import crypto from 'node:crypto';
import fs from 'node:fs';
import JSZip from 'jszip';
import { holdsSecret } from '../../../proactive/policy.mjs';
import { getServerLang, tr } from '../../../i18n.mjs';
import { REGISTRY } from './application.mjs';
import { addedText, documents, levelName, missingOf } from './docs.mjs';
import { lost } from '../../readers.mjs';
import { realMissing } from './real.mjs';
import { askWords, makeFree, ownScreens } from './free.mjs';
import { freeJourney, journey } from './journey.mjs';
import { chooseLevel, levelWords, roomOf } from './level.mjs';
import { MAP } from './map.mjs';
import { proveFree } from './proof-free.mjs';
import { prove } from './proof.mjs';
import { agrees, casesOf, cleanCase, dated, fitExamples } from './cases.mjs';
import { cleanForm, formFile, namesOf } from './forms.mjs';
import { askBreak, askExamples, askFor, askForm, askTexts, askWho, businessIndex, cleanAppTexts, codeIn, contractFile, faultsIn, modulesOf, signOf } from './modules.mjs';
import { cleanExamples, secondReading, settleJudges, tablesText } from './sheet.mjs';
import { appJson, freeFiles, migrationFor, skeleton, slugOf, textsFile } from './skeleton.mjs';

/** The same error is corrected this many times, then OpenLab stops and says so. */
export const SAME = 3;
/** And all errors together, for one file: two errors that call each other never go round for ever. */
const ALL = 6;
/** Online, this many files are written at once. */
const AT_ONCE = 3;
const sum = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const PLAIN = { raw: true, code: true, sources: false, notes: false, figures: false };

/** Said by a run in the box: its failures, the useful line only. */
/** A sheet that says something else is another version. */
export const markOfSheet = (sheet) => sum(JSON.stringify([sheet, getServerLang()]));
const failures = (r) => r.said.filter((x) => x.test && !x.ok).map((x) => `${x.test.replace(/^business\/\S+ \| /, '')}${tr(' : ', ': ')}${x.why}${x.line ? ` (${x.line})` : ''}`);
/** Its own words when it did not even begin: a file that cannot be read. */
const crash = (r) => {
  const lines = r.output.split('\n').filter((l) => l.trim() && !l.startsWith('{') && !/ExperimentalWarning|--trace-warnings|^\s+at |^Node\.js v/.test(l));
  return lines.slice(0, 6).join('\n').slice(0, 700) || r.stopped || tr('arrêt sans message', 'stopped without a message');
};

/**
 * @param {object} ctx   what a recipe works with (build.mjs)
 * @param {import('./application.mjs').Applications} apps
 */
export async function makeApplication(ctx, apps) {
  const { sheet } = ctx.build;
  const { id } = ctx.study;
  const owner = `study:${id}`;
  const state = () => ctx.build.app || {};
  const keep = (patch) => ctx.keep({ app: { ...state(), ...patch } });
  // Being made again: its data are not touched, and nobody writes in them meanwhile.
  await apps.stop(id);

  const mark = markOfSheet(sheet);
  const before = state();
  const name = before.name || `${slugOf(sheet.name)}-${id.replace(/[^a-z0-9]/g, '').slice(0, 8)}`;
  if (before.mark !== mark) {
    // A sheet that was changed is a new version: the database goes from what it had to what it needs.
    const made = before.made || { version: 0, schema: null, migrations: [] };
    const { sql, schema } = migrationFor(sheet, made.schema);
    const version = made.version + 1;
    keep({
      name,
      mark,
      version,
      schema,
      migrations: sql ? [...made.migrations, { name: `${String(made.migrations.length + 1).padStart(3, '0')}-version-${version}.sql`, sql }] : made.migrations,
      made,
      built: '',
      tests: null,
      trial: null,
      stopped: [],
      // Corrected or changed on demand: built in the same way, from the files that are there.
      ...(ctx.build.want || ctx.build.guard ? { free: before.free && { ...before.free, rounds: 0 } } : { power: null, level: '', free: null }),
      downs: [],
      proof: null,
      real: null,
      own: null,
      asks: [],
      upgrade: '',
      network: '',
    });
  }
  keep({ auto: Boolean(ctx.build.auto), done: false, missing: [] });

  // --- The files ---
  const yours = [];
  /** Written only when it changes. A file the user has changed is put aside, never lost. */
  const write = (file, content) => {
    const now = apps.read(name, file);
    const sums = state().sums || {};
    if (now === content) {
      if (sums[file] !== sum(content)) keep({ sums: { ...sums, [file]: sum(content) } });
      return;
    }
    if (now !== null && sums[file] && sums[file] !== sum(now)) {
      apps.write(name, `changed-by-you/${file}`, now);
      yours.push(file);
    }
    apps.write(name, file, content);
    keep({ sums: { ...(state().sums || {}), [file]: sum(content) }, files: apps.list(name).length });
  };
  // A line written by the user has no example yet: they are made before any program, and said not to have been read.
  if (state().judged !== mark) {
    const { rules, computed, actions, indicators } = await settleJudges(ctx, structuredClone({ ...sheet }));
    const found = { rules, computed, actions, indicators };
    keep({
      judged: mark,
      unread: Object.fromEntries(Object.entries(found).map(([k, l]) => [k, l.filter((p, i) => p.judges && !sheet[k][i].judges).map((p) => ({ label: p.label, table: p.table, judges: p.judges }))])),
    });
  }
  const later = (k, p) => (p.form || p.judges ? p : { ...p, ...(state().unread?.[k]?.find((x) => x.label === p.label && x.table === p.table) || {}) });
  const names = namesOf(sheet.tables, sheet.computed);
  const modules = modulesOf({ ...sheet, ...Object.fromEntries(['rules', 'computed', 'actions', 'indicators'].map((k) => [k, sheet[k].map((p) => later(k, p))])) });
  // What the team found after the examples of the sheet, for a file that has not changed since.
  for (const m of modules) if (state().added?.[m.file]?.mark === m.mark) m.more = state().added[m.file].cases;
  // The gap is in the program, not on the sheet: this case joins the trials of the rule it speaks of.
  const wanted = ctx.build.want?.said && sheet.real?.find((c) => c.said === ctx.build.want.said);
  if (wanted && !wanted.gap && !wanted.cannot) {
    const own = modules.filter((m) => m.kind === 'rules' && !m.part.form && m.part.table === wanted.table);
    const modulesNow = { ...state().modules };
    for (const m of wanted.refused ? own.slice(0, 1) : own) {
      m.more = [...(m.more || []), ...dated([{ record: wanted.record, others: wanted.others, refused: wanted.refused }], 'rules', m.part, names)];
      delete modulesNow[m.file];
    }
    keep({ modules: modulesNow, ...(state().free ? { free: { ...state().free, rounds: 0 } } : {}) });
  }
  const critic = ctx.as?.('critic') ?? ctx;
  const checker = ctx.as?.('checker') ?? ctx;
  const teamed = critic !== ctx || checker !== ctx;
  const done = () => modules.filter((m) => state().modules?.[m.file]?.mark === m.mark && state().modules[m.file].ok && apps.read(name, m.file) !== null);
  /** business/index.mjs and its contract name only the files that are there: one that fails never takes the others with it. */
  const gather = (list) => {
    write('business/index.mjs', businessIndex(list));
    write('business/contract.json', contractFile(list));
  };
  const closed = ctx.study.freedom.level === 'read' ? tr('cette étude est en lecture seule.', 'this study is read only.') : await apps.closed();
  keep({ closed });
  const box = { owner, title: 'OpenLab', signal: ctx.signal };
  if (!state().power) {
    const power = await chooseLevel(ctx, apps, { sheet, id, box, closed, made: apps.hasData(name) ? state().made?.level || 'guided' : '' });
    keep({ power, level: power.level });
    ctx.tell(tr(`Façon de construire : ${levelWords(power.level)} (${power.why}).`, `Way of building: ${levelWords(power.level)} (${power.why}).`));
  }
  /** One level less, said, and what works is kept. */
  const down = (to, why) => {
    keep({ downs: [...(state().downs || []), { from: state().level, to, why: why.slice(0, 300) }], level: to });
    ctx.tell(
      tr(
        `Façon de construire : de « ${levelWords(state().downs.at(-1).from)} » à « ${levelWords(to)} ». ${why}`,
        `Way of building: from “${levelWords(state().downs.at(-1).from)}” to “${levelWords(to)}”. ${why}`
      ),
      'error'
    );
  };
  const parts = modules.map(({ kind, part }) => ({ kind, part }));
  /** Room for an application of another shape. */
  function emptied() {
    const sums = state().sums || {};
    for (const file of apps.list(name)) {
      if (/^(?:drafts|changed-by-you|captures)\//.test(file)) continue;
      const now = apps.read(name, file);
      if (sums[file] && sums[file] !== sum(now)) {
        apps.write(name, `changed-by-you/${file}`, now);
        yours.push(file);
      }
      apps.drop(name, file);
    }
  }

  if (state().level === 'free') {
    // Of an earlier try nothing is left, but what the user changed.
    if (!state().free?.plan) emptied();
    ctx.tell(
      tr('L’architecture, les écrans et le code sont ceux du modèle. OpenLab ne fait que les prouver.', 'The architecture, the screens and the code are those of the model. OpenLab only proves them.')
    );
    const why = await makeFree(ctx, { sheet, parts, context: state().power.context, read: (f) => apps.read(name, f), write, keep, state, check: (map) => tryAll(true, map), drop: (f) => apps.drop(name, f), localOnly: apps.sandbox.localOnly() });
    if (why && !apps.hasData(name)) {
      // Kept beside, to be read; the agreed sheet, its forms and its examples serve again.
      for (const f of state().free?.plan?.files || []) {
        const code = apps.read(name, f.path);
        if (code !== null) write(`drafts/free/${f.path}.txt`, code);
      }
      emptied();
      keep({ built: '', tests: null, trial: null, proof: null });
      down('supple', why);
    } else if (why) keep({ stuck: why });
    else keep({ stuck: '' });
  }
  const framed = state().level !== 'free';
  const files = framed ? skeleton(sheet, { version: state().version, migrations: state().migrations }) : {};
  for (const [file, content] of Object.entries(files)) if (!['business/index.mjs', 'web/texts.mjs'].includes(file) && !state().own?.includes(file)) write(file, content);
  // Files of an earlier version that this one has no use for.
  if (framed)
    for (const file of apps.list(name)) if (/^(?:business|tests)\//.test(file) && !(file in files) && file !== 'business/contract.json' && !modules.some((m) => m.file === file)) apps.drop(name, file);
  if (framed) gather(done());
  if (framed) ctx.tell(tr(`Les fichiers communs sont créés : ${apps.list(name).length}.`, `The common files are made: ${apps.list(name).length}.`));

  // --- Its words and its examples: data only ---
  const known = [ctx.study.question, sheet.goal].join(' | ');
  const about = sum([sheet.name, sheet.goal, tablesText(sheet), JSON.stringify(sheet.rules), getServerLang()].join('\n'));
  if (framed && state().words !== about) {
    const texts = cleanAppTexts(
      await ctx.json(askTexts(sheet), (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null), { sources: false, notes: false, figures: false, maxTokens: 1500, cite: false }),
      sheet,
      known
    );
    write('web/texts.mjs', textsFile(texts));
    const examples = fitExamples(
      cleanExamples(
        await ctx.json(askExamples(sheet), (v) => (v && typeof v === 'object' ? v : null), { sources: false, notes: false, figures: false, loose: true, maxTokens: 3500, cite: false }),
        sheet
      ),
      sheet
    );
    write('server/examples.json', `${JSON.stringify(examples, null, 1)}\n`);
    keep({ words: about });
  }

  // --- Its business: one file, tried, then the next ---
  /** What is wrong with a file, once it is in its place among the others. @returns {Promise<string[]>} */
  const tryModule = async (m, content) => {
    // Only what a model wrote is looked at with suspicion: a file of a form is the code's, word for word.
    const first = ours.has(content) ? [] : faultsIn(content, m);
    if (first.length || closed) return first;
    write(m.file, content);
    gather([...done().filter((x) => x.file !== m.file), m]);
    const r = await apps.run(name, 'test', { ...box, files: ['business.test.mjs'], why: tr(`Essayer ${m.file}`, `Try ${m.file}`) });
    const wrong = failures(r);
    return wrong.length ? wrong.slice(0, 6) : r.ok ? [] : [crash(r)];
  };
  /** The program of a form is the same everywhere: only what was agreed to is in its file. */
  const ours = new Set();
  const formed = (m, part) => {
    const content = formFile(m.kind, part, names, dated(casesOf(m.kind, part, names), m.kind, part, names));
    ours.add(content);
    return content;
  };
  /** The same line said with a strict form; '' when it does not say what the examples say. */
  const reformed = async (m) => {
    const given = await ctx.json(askForm(m, sheet), (v) => (v && typeof v === 'object' ? v : null), { sources: false, notes: false, figures: false, cite: false, maxTokens: 900 });
    const own = namesOf(
      sheet.tables,
      sheet.computed.filter((c) => c.key !== m.part.key)
    );
    const r = cleanForm(m.kind, given, m.table && own.tableOf(m.table), own);
    const part = r.form && { ...m.part, ...r };
    // Without an agreed example, nothing says that the form means the same thing.
    if (!part || !m.part.judges || !m.part.judges.list.every((c) => agrees(m.kind, part, own, c)) || !casesOf(m.kind, part, own)) return '';
    ctx.tell(tr(`${m.file} : dit avec une forme stricte, que les exemples acceptés confirment.`, `${m.file}: said with a strict form, that the agreed examples confirm.`));
    return formed(m, part);
  };
  /** A small model answers short, without thinking first; another one has the room to think. */
  const how = () => (state().level === 'guided' ? { judge: true, maxTokens: 2500 } : { judge: false, maxTokens: Math.min(8000, roomOf(state().power.context)) });
  const makeModule = async (m, draft) => {
    const seen = new Map();
    let content = m.part.form ? formed(m, m.part) : (draft ?? codeIn(await ctx.ask(askFor(m, sheet), { ...PLAIN, ...how() })));
    for (let turn = 0; ; turn++) {
      const problems = await tryModule(m, content);
      if (!problems.length) {
        write(m.file, content);
        keep({
          modules: { ...state().modules, [m.file]: { mark: m.mark, ok: true, tries: turn, ...(ours.has(content) ? { formed: true } : {}) } },
          fixed: (state().fixed || 0) + (turn ? 1 : 0),
          stopped: (state().stopped || []).filter((s) => s.file !== m.file),
        });
        if (teamed && !ours.has(content)) (m.rescued ? critic : ctx).say(tr(`J’ai écrit ${m.file} : ses essais passent.`, `I wrote ${m.file}: its trials pass.`));
        return;
      }
      const sign = signOf(problems[0]);
      seen.set(sign, (seen.get(sign) || 0) + 1);
      const over = m.part.form || m.rescued || seen.get(sign) > SAME || turn >= ALL;
      // Before giving up for good, one try by the other model of the team.
      if (over && !m.part.form && !m.rescued && critic.model !== ctx.model && state().level === 'guided') {
        m.rescued = true;
        critic.say(tr(`${m.file} : ${turn} corrections n’ont pas suffi. Je l’écris moi-même, une seule fois.`, `${m.file}: ${turn} corrections were not enough. I write it myself, once.`));
        content = codeIn(await critic.ask(askFor(m, sheet, { code: '', problems }), { ...PLAIN, ...how() }));
        continue;
      }
      if (over) {
        // It stops here: the application is made without this file, that is kept beside, and the level says so.
        gather(done().filter((x) => x.file !== m.file));
        apps.drop(name, m.file);
        write(`drafts/${m.file.split('/').slice(1).join('-')}.txt`, content);
        keep({
          modules: { ...state().modules, [m.file]: { mark: m.mark, ok: false, tries: turn } },
          stopped: [...(state().stopped || []).filter((s) => s.file !== m.file), { file: m.file, what: m.part.label, why: problems[0].slice(0, 300), tries: turn }],
        });
        ctx.tell(
          tr(
            `${m.file} : toujours la même erreur après ${turn} corrections. Arrêt sur ce fichier. ${problems[0]}`,
            `${m.file}: still the same error after ${turn} corrections. Stopped on this file. ${problems[0]}`
          ),
          'error'
        );
        return;
      }
      ctx.tell(tr(`${m.file} : erreur trouvée par les tests, correction ${turn + 1}. ${problems[0]}`, `${m.file}: error found by the tests, correction ${turn + 1}. ${problems[0]}`), 'check');
      keep({ errors: (state().errors || 0) + 1 });
      // The same thing twice: another way before another try.
      const other = seen.get(sign) === 2 && !m.reformed && (await reformed(m));
      if (seen.get(sign) === 2) m.reformed = true;
      if (other) {
        content = other;
        continue;
      }
      const who = !m.examples && askWho(m, sheet, problems[0]);
      const told = who && who.verdict(await critic.ask(who.task, { ...PLAIN, judge: true, maxTokens: 900 }));
      if (told) problems.unshift(told);
      // Failed twice in the same way: it starts again from nothing, then has one more correction.
      content = codeIn(await ctx.ask(askFor(m, sheet, { code: seen.get(sign) === 2 ? '' : content.trim(), problems }), { ...PLAIN, ...how() }));
    }
  };
  for (let again = true; framed && again;) {
    again = false;
    const left = modules.filter((m) => !done().includes(m));
    for (let i = 0; i < left.length; i += ctx.local ? 1 : AT_ONCE) {
      const group = left.slice(i, i + (ctx.local ? 1 : AT_ONCE));
      // Written side by side online: their files never overlap. Tried one after the other, in the same box.
      const drafts = group.length > 1 ? await Promise.all(group.map((m) => (m.part.form ? undefined : ctx.ask(askFor(m, sheet), { ...PLAIN, ...how() }).then(codeIn)))) : [];
      for (const [k, m] of group.entries()) await makeModule(m, drafts[k]);
    }
    const dead = modules.filter((m) => !m.part.form && !done().includes(m));
    if (dead.length && !closed && state().level === 'supple') {
      down(
        'guided',
        tr(
          `${dead.length} fichier(s) métier toujours en échec : ${dead.map((m) => m.part.label).join(', ')}`,
          `${dead.length} business file(s) still failing: ${dead.map((m) => m.part.label).join(', ')}`
        )
      );
      for (const m of dead) m.reformed = false;
      again = true;
    }
  }
  if (framed) gather(done());

  // --- Read again by the critic: what a model wrote, once everything passes ---
  /** A case that breaks a file counts only when the checker, who has not seen the program, finds the same result. */
  async function reviewed() {
    const list = done().filter((m) => !m.part.form && !state().modules[m.file].formed && state().reviewed?.[m.file] !== sum(apps.read(name, m.file)));
    const known = (m, c) => [...(m.part.judges?.list || []), ...(state().unread?.[m.kind]?.find((x) => x.label === m.part.label && x.table === m.part.table)?.judges?.list || [])].some((x) => JSON.stringify([x.record, x.others]) === JSON.stringify([c.record, c.others]));
    const found = [];
    // All the files with one model, then with the other: on a computer, each change of model is a load.
    for (const m of list) {
      const given = await critic.json(askBreak(m, sheet, apps.read(name, m.file)), (v) => (v && typeof v === 'object' && 'example' in v ? v : null), { sources: false, notes: false, figures: false, cite: false, maxTokens: 900 });
      const c = cleanCase(m.kind, m.part, names, given?.example);
      if (c && !known(m, c)) found.push({ m, c });
    }
    const agreed = [];
    for (const x of found) if ((await secondReading(checker, sheet, names, x.m, [x.c])).length) agreed.push(x);
    if (list.length)
      critic.say(tr(`J’ai relu ${list.length} fichier(s) : ${found.length} cas à risque proposé(s), ${agreed.length} confirmé(s) à part.`, `I read ${list.length} file(s) again: ${found.length} risky case(s) proposed, ${agreed.length} confirmed apart.`));
    for (const { m, c } of agreed) {
      const old = apps.read(name, m.file);
      const more = [...(m.more || []), ...dated([c], m.kind, m.part, names)];
      const problems = await tryModule({ ...m, more }, old);
      if (!problems.length) continue;
      ctx.say(tr(`${m.file} : ce cas casse mon programme, je le corrige une fois. ${problems[0]}`, `${m.file}: this case breaks my program, I correct it once. ${problems[0]}`));
      const content = codeIn(await ctx.ask(askFor(m, sheet, { code: old.trim(), problems }), { ...PLAIN, ...how() }));
      const left = await tryModule({ ...m, more }, content);
      const fixed = !left.length;
      if (fixed) m.more = more;
      else write(m.file, old);
      keep({
        ...(fixed ? { fixed: (state().fixed || 0) + 1 } : {}),
        added: { ...state().added, [m.file]: { mark: m.mark, what: m.part.label, cases: fixed ? more : m.more || [], said: JSON.stringify(more.at(-1)), fixed } },
      });
      checker.say(
        fixed
          ? tr(`${m.file} : corrigé, tous ses essais passent. Cet exemple ajouté n’est pas validé par vous.`, `${m.file}: corrected, all its trials pass. This added example was not validated by you.`)
          : tr(`${m.file} : la correction ne tient pas (${left[0]}). L’ancienne version est gardée, et ce cas est à vérifier par vous.`, `${m.file}: the correction does not hold (${left[0]}). The version before is kept, and this case is for you to check.`),
        fixed ? 'status' : 'error'
      );
    }
    gather(done());
    keep({ reviewed: { ...state().reviewed, ...Object.fromEntries(list.map((m) => [m.file, sum(apps.read(name, m.file))])) } });
  }
  // Asleep unless it is asked for: see `hunt` in application.mjs.
  if (apps.hunt && framed && !closed && critic !== ctx) await reviewed();

  if (framed && !closed) await tryAll(false);
  // A model whose trial was nearly right may draw its own first screen on this frame. The frame's one comes back when it fails.
  const wrong = () => missingOf(state(), sheet).filter((x) => !/fenêtre : cela demande|window: that needs/.test(x));
  const able = state().power.trial?.right >= 3 || (state().power.chosen && state().power.level === 'supple');
  if (framed && !closed && able && state().level === 'supple' && !state().own && state().built && !wrong().length) {
    const tests = state().tests;
    const own = await ownScreens(ctx, {
      sheet,
      context: state().power.context,
      read: (f) => apps.read(name, f),
      write,
      drop: (f) => apps.drop(name, f),
      check: async () => {
        await tryAll(false);
        return wrong();
      },
    });
    keep({ own });
    ctx.tell(own.length ? tr(`Écrans du modèle, essayés et gardés : ${own.join(', ')}.`, `Screens of the model, tried and kept: ${own.join(', ')}.`) : tr('L’accueil reste celui d’OpenLab.', 'The first screen stays the one of OpenLab.'));
    // What is handed over is what was proved: the frame's screen is built and tried again.
    if (!own.length && state().tests !== tests) await tryAll(false);
  }

  // --- Everything, really: tests, packages, screens, a window ---
  /** The same proof for every level. @returns {Promise<string[]>} what is wrong, for who has to correct it */
  async function tryAll(free, map = null) {
    if (free) for (const [file, content] of Object.entries(freeFiles(sheet, { version: state().version, map }))) write(file, content);
    // Without packages there is nothing to install nor to build: the screens are given as they are written.
    const bundled = !free || map.packages.length > 0;
    const shown = free ? (bundled ? `${map.build.to}/index.html` : MAP) : 'dist/index.html';
    const all = await apps.run(name, 'test', { ...box, why: tr('Tous les tests de l’application', 'All the tests of the application') });
    const results = all.said.filter((x) => x.test);
    if (!results.length && free) {
      keep({ tests: null });
      return [tr(`Les tests n’ont pas pu commencer. ${crash(all)}`, `The tests could not begin. ${crash(all)}`)];
    }
    if (!results.length) throw new Error(tr(`Les tests n’ont pas pu commencer. ${crash(all)}`, `The tests could not begin. ${crash(all)}`));
    const skipped = results.filter((x) => x.skip !== undefined).length;
    const failed = results.filter((x) => !x.ok).length;
    // Stopped before its end: what was not tried is never counted as passed.
    const cut = !all.said.some((x) => 'tests' in x);
    keep({
      tests: {
        passed: results.length - failed - skipped,
        failed: failed + Number(cut),
        skipped,
        list: [
          ...results.map(({ test, file, ok, skip, why }) => ({ test, file, ok, ...(skip === undefined ? {} : { skip }), ...(why ? { why: why.slice(0, 200) } : {}) })),
          ...(cut ? [{ test: tr('tous les tests vont à leur fin', 'all the tests go to their end'), ok: false, why: crash(all) }] : []),
        ],
      },
    });
    ctx.tell(tr(`Tests : ${results.length - failed - skipped} réussis, ${failed} en échec.`, `Tests: ${results.length - failed - skipped} passed, ${failed} failed.`), failed ? 'error' : 'check');

    const screens = sum(['web/texts.mjs', ...apps.list(name).filter((f) => (free ? !/^(?:drafts|captures|changed-by-you)\//.test(f) && !f.endsWith('.md') && !(bundled && f.startsWith(`${map.build.to}/`)) : /^(?:web|shared)\/|^package|^vite/.test(f)))].map((f) => apps.read(name, f)).join('\0'));
    if (state().built !== screens || apps.read(name, shown) === null) keep({ built: bundled ? '' : screens, network: '' });
    if (!state().built) {
      const need = apps.missing(JSON.parse(apps.read(name, 'package-lock.json')));
      const allowed = ctx.build.network !== false;
      const local = apps.sandbox.localOnly();
      if (need.length && (!allowed || local))
        keep({
          network: allowed
            ? tr(
                'les écrans n’ont pas été construits : OpenLab est en mode local uniquement, et il manque des paquets à télécharger',
                'the screens were not built: OpenLab is in local-only mode, and packages have to be downloaded'
              )
            : tr(`les écrans n’ont pas été construits : vous n’avez pas autorisé le téléchargement depuis ${REGISTRY}`, `the screens were not built: you did not allow the download from ${REGISTRY}`),
        });
      else {
        ctx.tell(
          need.length
            ? tr(
                `Téléchargement de ${need.length} paquets depuis ${REGISTRY}, et de rien d’autre. Leurs programmes d’installation ne sont pas lancés.`,
                `Downloading ${need.length} packages from ${REGISTRY}, and nothing else. Their install programs are not run.`
              )
            : tr('Les paquets sont déjà sur cet ordinateur : aucun téléchargement.', 'The packages are already on this computer: nothing is downloaded.')
        );
        const got = await apps.install(name, { ...box, hosts: need.length ? [REGISTRY] : [], why: tr('Installer les paquets de l’application', 'Install the packages of the application') });
        const end = got.said.find((x) => 'installed' in x);
        if (!end)
          keep({
            network: tr(
              `les paquets n’ont pas pu être installés : ${got.said.find((x) => x.error)?.error || crash(got)}`,
              `the packages could not be installed: ${got.said.find((x) => x.error)?.error || crash(got)}`
            ),
          });
        else {
          keep({ packages: { count: end.installed, fetched: end.fetched } });
          const out = await apps.run(name, 'build', { ...box, why: tr('Construire les écrans', 'Build the screens') });
          if (!out.ok)
            keep({
              network: tr(
                `les écrans n’ont pas pu être construits : ${out.said.find((x) => x.error)?.error || crash(out)}`,
                `the screens could not be built: ${out.said.find((x) => x.error)?.error || crash(out)}`
              ).slice(0, 400),
            });
          else keep({ built: screens });
        }
      }
    }
    // Spoken to from outside, with the examples of the sheet: its own tests are not enough.
    if (free && !state().built) return [state().network || tr('les écrans n’ont pas été construits', 'the screens were not built')];
    const proof = free
      ? await proveFree({ apps, name, sheet, parts, map, signal: ctx.signal })
      : await prove({ apps, name, sheet, parts: done().map(({ kind, part }) => ({ kind, part })), signal: ctx.signal });
    keep({ proof: { steps: proof.steps, untried: proof.untried }, real: proof.real });
    const gaps = realMissing(sheet, proof.real);
    if (sheet.real) ctx.tell(gaps.length ? tr(`Écart avec les cas réels, à regarder vous-même : ${gaps.join(' ; ')}`, `Gap with the real cases, for you to look at: ${gaps.join('; ')}`) : tr(`Cas réels : ${sheet.real.length} joués, tous comme prévu.`, `Real cases: ${sheet.real.length} played, all as expected.`), gaps.length ? 'error' : 'check');
    const bad = proof.steps.filter((x) => !x.ok);
    ctx.tell(
      tr(
        `Prouvée de l’extérieur : ${proof.steps.length - bad.length} épreuves réussies sur ${proof.steps.length}.${bad[0] ? ` ${bad[0].said} : ${bad[0].why}` : ''}`,
        `Proved from outside: ${proof.steps.length - bad.length} of ${proof.steps.length} checks passed.${bad[0] ? ` ${bad[0].said}: ${bad[0].why}` : ''}`
      ),
      bad.length ? 'error' : 'check'
    );
    if (free && bad.length) return bad.map((x) => `${x.said}: ${x.why}`);
    if (state().built) {
      // The data of the user first: this version must read them before it takes the place of the other.
      if (apps.hasData(name)) {
        const why = await apps
          .serve(name, { data: apps.trial(name, { copy: true }), signal: ctx.signal })
          .then((s) => s.stop().then(() => ''))
          .catch((err) => (ctx.signal.throwIfAborted(), err.message));
        keep({ upgrade: why });
      }
      const seen = await (free ? freeJourney : journey)({
        apps,
        name,
        app: appJson(sheet, state().version),
        map,
        examples: free ? null : JSON.parse(apps.read(name, 'server/examples.json')),
        signal: ctx.signal,
        onStep: (s) => ctx.tell(`${s.ok ? '✓' : '✗'} ${s.said}${s.why ? tr(` : ${s.why}`, `: ${s.why}`) : ''}`, s.ok ? 'check' : 'error'),
      });
      for (const s of seen?.shots || []) apps.write(name, `captures/${s.name}`, s.data);
      keep({ trial: seen && { steps: seen.steps, problems: seen.problems, buttons: seen.buttons, screens: seen.screens, shots: seen.shots.map((s) => s.name) } });
      // The first screen and the main list, as they were seen: the others are in the archive.
      for (const s of (seen?.shots || []).filter((x) =>
        [sheet.screens[0].key, sheet.main].some((k) => x.name === `${k}-${tr('ordinateur', 'computer')}.png` || x.name === `${k}-${tr('telephone', 'phone')}.png`)
      ))
        ctx.data(s.name, s.data);
    }
    return free
      ? [
          ...results.filter((x) => !x.ok).map((x) => `${x.test}: ${x.why}${x.line ? ` (${x.line})` : ''}`),
          // The only gap that was asked to be corrected: the others are shown, never corrected in silence.
          ...(wanted && !wanted.cannot ? realMissing({ real: [wanted] }, proof.real).filter((x) => x.includes(wanted.said)) : []),
          ...missingOf({ ...state(), proof: null }, { ...sheet, real: undefined }).filter((x) => !/fenêtre : cela demande|window: that needs/.test(x)),
        ]
      : [];
  }

  // Read once by someone who has never seen it: a model, and it is said. It changes nothing.
  if (ctx.study.use?.readers && state().built && state().beginner?.mark !== mark) {
    const words = apps.read(name, 'web/texts.mjs') || '';
    const screens = `${sheet.screens.map((x) => `- ${x.title}`).join('\n')}\n${sheet.tables.map((t) => `${t.many} : ${t.fields.map((f) => f.label).join(', ')}`).join('\n')}\n${sheet.actions.map((x) => `[${x.label}]`).join(' ')}\n${words.slice(0, 4000)}`;
    const remarks = await lost(critic, sheet.goal, screens).catch((err) => (ctx.signal.throwIfAborted(), ctx.tell(err.message, 'error'), []));
    keep({ beginner: { mark, remarks } });
  }

  // --- What is handed over ---
  const a = state();
  for (const [file, content] of Object.entries(documents({ sheet, a, sources: ctx.sources(), date: new Date().toLocaleDateString(tr('fr-FR', 'en-GB')) }))) write(file, content);
  if (yours.length)
    ctx.tell(tr(`Vous aviez changé ${yours.join(', ')} : votre version est gardée dans « changed-by-you ».`, `You had changed ${yours.join(', ')}: your version is kept in “changed-by-you”.`));
  if (!closed) apps.tidy(name);
  const zip = await archive(apps, name, slugOf(sheet.name), ctx.secrets());
  ctx.data(`${slugOf(sheet.name)}.zip`, zip);
  const missing = missingOf(a, sheet);
  keep({
    missing,
    done: true,
    files: apps.list(name).length,
    made: { version: a.version, schema: a.level === 'free' ? null : a.schema, migrations: a.level === 'free' ? [] : a.migrations, level: a.level },
  });
  if (missing.length) throw Object.assign(new Error(tr(`Application incomplète : ${missing[0]}`, `Incomplete application: ${missing[0]}`).replace(/([^.!?…])$/, '$1.')), { final: true });
}

/** The archive, looked at one last time: neither packages, nor data, nor anything that looks like a secret. @returns {Promise<Buffer>} */
export async function archive(apps, name, folder, secrets = []) {
  const zip = new JSZip();
  for (const file of apps.list(name)) {
    const data = fs.readFileSync(apps.file(name, file));
    if (!file.endsWith('.png') && holdsSecret(data.toString('utf8'), secrets))
      throw Object.assign(new Error(tr(`« ${file} » contient ce qui ressemble à un secret : l’archive n’a pas été faite.`, `“${file}” holds what looks like a secret: the archive was not made.`)), {
        final: true,
      });
    zip.file(`${folder}/${file}`, data);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// --- What is said of it ---------------------------------------------------------------------------------------------

/** While it is made and after, one short line each. */
export function appProgress(a) {
  if (!a) return [];
  const n = Object.values(a.modules || {}).filter((m) => m.ok).length;
  return [
    a.files > 0 && tr(`${a.files} fichiers créés`, `${a.files} files made`),
    n > 0 && tr(`${n} fichier${n > 1 ? 's' : ''} métier écrit${n > 1 ? 's' : ''} et essayé${n > 1 ? 's' : ''}`, `${n} business file${n > 1 ? 's' : ''} written and tried`),
    a.tests && tr(`${a.tests.passed} tests réussis sur ${a.tests.passed + a.tests.failed}`, `${a.tests.passed} of ${a.tests.passed + a.tests.failed} tests passed`),
    a.errors > 0 && tr(`${a.errors} correction${a.errors > 1 ? 's' : ''} après une erreur trouvée par les tests`, `${a.errors} correction${a.errors > 1 ? 's' : ''} after an error found by the tests`),
    a.trial &&
      tr(
        `Essayée dans une vraie fenêtre : ${a.trial.steps.filter((s) => s.ok).length} étapes sur ${a.trial.steps.length}, ${a.trial.buttons} boutons pressés`,
        `Tried in a real window: ${a.trial.steps.filter((s) => s.ok).length} of ${a.trial.steps.length} steps, ${a.trial.buttons} buttons pressed`
      ),
    a.trial?.shots.length > 0 && tr(`${a.trial.shots.length} captures d’écran`, `${a.trial.shots.length} screenshots`),
  ].filter(Boolean);
}
/** The application in the report. */
export function appText(build) {
  const a = build?.app;
  if (!a?.files) return '';
  return [
    `**${build.sheet.name}** : ${a.done ? levelName(a.missing) : tr('construction en cours', 'being made')}.`,
    a.missing?.length > 0 && a.missing.map((m) => `- ${m}`).join('\n'),
    appProgress(a)
      .map((l) => `- ${l}`)
      .join('\n'),
    addedText(a).map((l) => `- ${l}`).join('\n'),
    a.asks?.length > 0 && a.asks.map((x) => `- ${askWords(x)}`).join('\n'),
    a.done && tr('Son archive, son README et ses limites sont remis avec elle. Rien n’a été publié.', 'Its archive, its README and its limits are handed over with it. Nothing was published.'),
  ]
    .filter(Boolean)
    .join('\n\n');
}
