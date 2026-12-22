// The builder: an agent from one sentence, a try before it exists, drafts, a frozen set of questions, a file to share.
import crypto from 'node:crypto';
import { egressHost, readsPrivateData, redactText } from '../proactive/policy.mjs';
import { checkAnswer } from '../projects/studies.mjs';
import { spoken, strayFigures } from '../research/text.mjs';
import { parseNaturalSchedule } from '../scheduler/cron.mjs';
import { classifyTool } from '../security/policy.mjs';
import { tr } from '../i18n.mjs';
import { runFlow, toolsOf } from './flow.mjs';
import { cleanFlow, cleanHelpers, cleanPerms, withoutAlways, kindName } from './spec.mjs';
import { cleanFreedom, neverMore } from './freedom.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const iso = () => new Date().toISOString();
const text = (v, max) =>
  String(v ?? '')
    .trim()
    .slice(0, max);
const FORMAT = 'openlab-agent';
const CHECKS = ['contains', 'absent', 'equals', 'number'];
const MAX_CASES = 30;

/** Tools a sentence can ask for, in plain words. Nothing here acts without the user. */
const TOOLS = {
  web: ['connector_web_search', 'connector_http_fetch'],
  files: ['connector_fs_'],
  browser: ['browser_'],
  code: ['sandbox_'],
};
const ASKS = {
  web: /\b(web|internet|cherch|surveill|veille|actualit|prix|offre|site|news|search|watch|monitor|price|find)/i,
  files: /\b(fichier|dossier|document|facture|pdf|file|folder|invoice)/i,
  code: /\b(calcul|analys|tableur|excel|csv|graphi|statisti|script|programme|python|code|spreadsheet|chart|comput|program)/i,
  browser: /\b(navigateur|formulaire|réserv|browser|form\b|book)/i,
};
/** A step done in the closed box: nothing leaves it, so nobody has to agree first. */
const COMPUTES = /\b(calcul|comput|programme|program|script|python|csv|excel|tableau|table|graphi|chart)/i;
const REPEATS = /surveill|veille|chaque|tous les|toutes les|quotidien|hebdo|every|daily|weekly|watch|monitor/i;
/** Words that ask for more than reading, searching and telling. */
const ACTS =
  /\b(envo|écri|ecri|répon|repon|cré[eé]|cree|publi|supprim|effac|range|class|déplac|renomm|prépar|prepar|rempli|ajout|modifi|réserv|command|achet|enregistr|send|writ|repl|creat|publish|delet|remov|sort|move|renam|prepar|fill|add\b|chang|edit|book|order|buy|sav)/i;
const KIND_WORDS = {
  read: /^(lire|lis|read)/i,
  search: /^(cherch|search|recherch)/i,
  decide: /^(d[ée]cid|v[ée]rifi|compar|decide|check)/i,
  ask: /^(demand|ask)/i,
  act: /^(agi|act|faire|do\b|calcul|comput|ex[ée]cut|run\b)/i,
  tell: /^(pr[ée]ven|tell|inform|notif|r[ée]dig|write)/i,
};

/** The agent without any model: always something the user can correct. */
export function plainAgent(wish) {
  const w = text(wish, 2000).replace(/\s+/g, ' ');
  const tools = Object.keys(TOOLS).filter((k) => ASKS[k].test(w));
  // "Every morning at 8, ...": a moment is not a name.
  const [first, ...rest] = w.split(/,\s*/);
  const words = (rest.length && parseNaturalSchedule(first) ? rest.join(', ') : w)
    .replace(/[.,;:!?].*$/, '')
    .split(' ')
    .slice(0, 5)
    .join(' ');
  // The moment alone, not the whole sentence, when saying it gives the same one.
  const moment = parseNaturalSchedule(w);
  const said = moment && parseNaturalSchedule(moment.label)?.cron === moment.cron ? moment.label : w;
  return {
    name: text(words ? words[0].toUpperCase() + words.slice(1) : tr('Mon agent', 'My agent'), 60),
    mission: w,
    tools: [...new Set(tools.flatMap((k) => TOOLS[k]))],
    when: moment ? said : REPEATS.test(w) ? tr('tous les jours à 8h', 'every day at 8am') : '',
    flow: [],
  };
}

/** "Search: the news", or "Search the news" when the model forgets the colon. */
function stepOf(line) {
  const l = line.replace(/^[\s\-*•\d.)]+/, '').trim();
  const at = l.indexOf(':');
  const find = (k) => Object.keys(KIND_WORDS).find((x) => KIND_WORDS[x].test(k));
  if (at > 1 && at < 25) {
    const kind = find(l.slice(0, at).trim());
    const text = l.slice(at + 1).trim();
    if (kind && text) return { kind, text };
  }
  const words = l.split(/\s+/);
  const kind = words.length > 2 && find(words[0]);
  return kind ? { kind, text: words.slice(kind === 'ask' && /^(accord|for)$/i.test(words[1]) ? 2 : 1).join(' ') } : null;
}

/** What a model wrote, line by line. A line that is missing or strange keeps the plain value. */
export function readCard(answer, plain) {
  const t = spoken(answer).replace(/\*\*/g, '');
  const line = (re) => re.exec(t)?.[1]?.trim() || '';
  const name = line(/^\W*(?:NOM|NAME)\s*:\s*(.+)$/im)
    .replace(/^["«\s]+|["»\s.]+$/g, '')
    .slice(0, 60);
  const mission = line(/^\W*MISSION\s*:\s*(.+)$/im).slice(0, 1200);
  const said = line(/^\W*(?:OUTILS|TOOLS)\s*:\s*(.+)$/im).toLowerCase();
  // Without the box, a model asked to compute makes the figures up.
  const computes = ASKS.code.test(plain.mission);
  const tools = said
    ? [
        ...(/web/.test(said) ? TOOLS.web : []),
        ...(/fichier|file/.test(said) ? TOOLS.files : []),
        ...(/navigateur|browser/.test(said) && ASKS.browser.test(plain.mission) ? TOOLS.browser : []),
        ...(computes || /calcul|comput/.test(said) ? TOOLS.code : []),
      ]
    : plain.tools;
  const when = line(/^\W*(?:QUAND|WHEN)\s*:\s*(.+)$/im);
  const steps = (/^\W*(?:[ÉE]TAPES|STEPS)\s*:\s*([\s\S]+)$/im.exec(t)?.[1] || '')
    .split('\n')
    .map(stepOf)
    .filter(Boolean)
    // An action nobody asked for is not one of its steps.
    .filter((b) => b.kind !== 'act' || ACTS.test(plain.mission) || (computes && COMPUTES.test(b.text)))
    // Told is not done: a consent is asked before an action, or because the user wants to be asked.
    .filter((b, i, all) => b.kind !== 'ask' || all[i + 1]?.kind === 'act' || /accord|demande|valid|avant de|\bask\b|approv|confirm/i.test(plain.mission));
  // The step that computes, when the model forgot it: without it, the last step would have nothing true to say.
  if (computes && steps.length && !steps.some((b) => b.kind === 'act')) {
    const end = steps.at(-1).kind === 'tell' ? steps.length - 1 : steps.length;
    steps.splice(end, 0, {
      kind: 'act',
      text: tr('calculer avec un programme et créer les fichiers demandés', 'compute with a program and make the files asked for'),
    });
  }
  // Reading the web before having searched: the model would have to invent the addresses.
  const read = steps.findIndex((b) => b.kind === 'read');
  if (read >= 0 && steps[read + 1]?.kind === 'search' && !/https?:|www\.|fichier|dossier|document|file|folder/i.test(plain.mission))
    steps.splice(read, 2, steps[read + 1], steps[read]);
  return {
    name: name || plain.name,
    mission: mission || plain.mission,
    tools,
    // Only a moment OpenLab understands. The sentence of the user wins, and nothing repeats when it does not say so.
    when: plain.when && !parseNaturalSchedule(plain.mission) && parseNaturalSchedule(when) ? when : plain.when,
    flow: cleanFlow(
      steps.length && steps.at(-1).kind !== 'tell' ? [...steps, { kind: 'tell', text: tr('vous dire le résultat', 'tell you the result') }] : steps
    ),
    understood: Boolean(name && mission),
  };
}

export class Builder {
  constructor({ db, router, context, agents, secrets = () => [], isLocal = () => true, mcpServer = () => null, afterUsage = () => {}, afterTrial = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, router, context, agents, secrets, isLocal, mcpServer, afterUsage, afterTrial });
  }

  // --- From one sentence ----------------------------------------------------------------------

  async describe({ text: wish, model = '', file = null }) {
    const w = text(wish, 2000);
    if (w.length < 8) throw fail(tr('Dites en une phrase ce que l’agent doit faire.', 'Say in one sentence what the agent must do.'));
    if (redactText(w, this.secrets()) !== w)
      throw fail(
        tr(
          'Cette phrase contient un mot de passe ou une clé. Retirez-le : il se range dans les réglages, chiffré.',
          'This sentence contains a password or a key. Remove it: it belongs in the settings, encrypted.'
        )
      );
    const plain = plainAgent(w);
    const attached = file?.text ? { name: text(file.name, 120), text: redactText(text(file.text, 5000), this.secrets()) } : null;
    let card = plain;
    let by = 'rules';
    const used = model || this.agents.defaultFor({ locality: 'any' });
    if (used) {
      try {
        const out = await this.router.streamChat({
          conversationId: null,
          messages: [
            {
              role: 'user',
              content: attached ? `${w}\n\n${tr('Document joint', 'Attached document')} « ${attached.name} » :\n${attached.text.slice(0, 2500)}` : w,
            },
          ],
          systemPrompt: tr(
            `Tu crées la fiche d'un agent à partir de la phrase de l'utilisateur. Écris exactement ces lignes, rien d'autre :
NOM : deux à quatre mots
MISSION : une ou deux phrases, ce qu'il fait et pour qui, sans rien promettre de plus que la phrase
OUTILS : parmi web, fichiers, navigateur, calcul, ou aucun. Seulement ceux qui servent. calcul : écrire et lancer un programme, créer un tableau ou un fichier
QUAND : par exemple « tous les jours à 8h » ou « chaque lundi à 9h », ou jamais si rien ne se répète
ÉTAPES :
trois à cinq lignes « type : une phrase simple », type parmi Lire, Chercher, Décider, Demander accord, Agir, Prévenir.
Décider pose une question à laquelle on répond par oui ou non. Agir seulement si la phrase demande une action, et toujours après Demander accord, sauf pour calculer ou créer un fichier : Agir suffit. La dernière est Prévenir.`,
            `You write the card of an agent from the user's sentence. Write exactly these lines, nothing else:
NAME: two to four words
MISSION: one or two sentences, what it does and for whom, promising nothing more than the sentence
TOOLS: among web, files, browser, compute, or none. Only the useful ones. compute: write and run a program, make a table or a file
WHEN: for example “every day at 8am” or “every monday at 9am”, or never if nothing repeats
STEPS:
three to five lines “type: one simple sentence”, type among Read, Search, Decide, Ask, Act, Tell.
Decide asks a question answered by yes or no. Act only if the sentence asks for an action, and always after Ask, except to compute or make a file: Act is enough. The last one is Tell.`
          ),
          fullModelId: used,
          temperature: 0.2,
          // Some models cannot stop thinking: enough for that, then for these few lines.
          maxTokens: 4000,
          reasoningEffort: 'least',
          interactive: false,
          source: 'agent',
          abortSignal: AbortSignal.timeout(90_000),
        });
        card = readCard(out.text, plain);
        if (card.understood) by = 'model';
      } catch {
        // The model did not answer: the plain agent, that the user can change.
      } finally {
        this.afterUsage();
      }
    }
    const names = (id) => this.context.tools({ interactive: true }).tools.some((t) => t.name === id || (id.endsWith('_') && t.name.startsWith(id)));
    const { when, understood: _, ...fields } = card;
    return {
      by,
      agent: {
        ...fields,
        tools: card.tools.filter(names),
        /** Asked for, but turned off in OpenLab: said, not hidden. */
        missing: card.tools.filter((x) => !names(x)),
        system: attached ? `${tr('Document de référence', 'Reference document')} « ${attached.name} » :\n${attached.text}` : '',
        task: when ? { on: true, name: card.name, prompt: card.mission, schedule: when } : null,
      },
    };
  }

  // --- Trying -----------------------------------------------------------------------------------

  /** The agent as it would be, kept nowhere. */
  _unsaved(spec) {
    const helpers = cleanHelpers(spec.helpers);
    const base = spec.id ? this.agents.need(spec.id) : null;
    return {
      ...(base || {}),
      id: base?.id || '',
      unsaved: true,
      status: 'active',
      name: text(spec.name, 80) || tr('Agent', 'Agent'),
      mission: text(spec.mission, 4000),
      personality: text(spec.personality, 4000),
      system: text(spec.system, 8000),
      tool_notes: base?.tool_notes || '',
      model: text(spec.model, 300),
      reasoning: spec.reasoning || '',
      locality: ['local', 'cloud'].includes(spec.locality) ? spec.locality : 'any',
      tools: spec.tools === null ? null : (Array.isArray(spec.tools) ? spec.tools : []).filter((x) => typeof x === 'string'),
      folders: Array.isArray(spec.folders) ? spec.folders.map(String) : null,
      project_ids: Array.isArray(spec.project_ids) ? spec.project_ids.map(String) : [],
      skill_ids: Array.isArray(spec.skill_ids) ? spec.skill_ids.map(String) : [],
      shared_memory: spec.shared_memory !== false,
      max_searches: Math.max(1, Math.min(20, Number(spec.max_searches) || 5)),
      helpers,
      flow: cleanFlow(spec.flow, helpers),
      perms: cleanPerms(spec.perms),
      freedom: cleanFreedom(spec.freedom),
    };
  }

  /** The instructions the model gets, word for word. */
  preview(spec) {
    return { text: this.agents.instructions(this._unsaved(spec)) };
  }

  /**
   * Runs it once without any effect: it can read, and every action it wants to do is refused and written down.
   * @returns {Promise<{text:string, nothingNew:boolean, steps:object[], refused:object[], costUsd:number|null, model:string, ms:number}>}
   */
  async test(spec, { prompt = '', signal, maxCostUsd = 0.25, simple = false } = {}) {
    const agent = this._unsaved(spec);
    const model = agent.model || this.agents.defaultFor(agent);
    if (!model) throw fail(tr('Choisissez d’abord un modèle.', 'Choose a model first.'));
    this.agents.assertModel(agent, model);
    const asked = text(prompt, 8000) || text(spec.task?.prompt, 8000) || agent.mission;
    if (!asked) throw fail(tr('Dites d’abord ce qu’il doit faire.', 'Say what it must do first.'));
    const trial = crypto.randomUUID();
    const steps = [];
    const refused = [];
    /** What it had before its eyes: its figures are compared with that. */
    const seen = [asked, agent.mission, agent.system];
    const started = Date.now();
    let sensitive = false;

    const once = async ({ block = null, n = 0, prompt: words = asked, helper = null, spent = 0 }) => {
      const used = block?.model || helper?.model || model;
      this.agents.assertModel(agent, used);
      const who = { ...agent, inFlow: Boolean(block), helper };
      const ctx = await this.context.build({
        query: words,
        projectId: agent.project_ids[0] || null,
        skillIds: agent.skill_ids,
        interactive: false,
        agent: who,
        cloud: !this.isLocal(used),
      });
      sensitive ||= ctx.sensitive;
      const offered = block ? toolsOf(block.kind, ctx.tools) : ctx.tools;
      const step = { n: n || 1, kind: block?.kind || '', name: block ? kindName(block.kind) : agent.name, model: used, tools: [], text: '' };
      steps.push(step);
      const res = await this.router.streamChat({
        conversationId: '',
        messages: [{ role: 'user', content: words }],
        systemPrompt: `${ctx.systemPrompt}\n\n${tr('[Essai : les actions sont bloquées. Si une étape demande une action, dis ce que tu ferais, sans dire que c’est fait.]', '[Trial: actions are blocked. If a step asks for an action, say what you would do, without saying it is done.]')}`,
        fullModelId: used,
        temperature: block?.temperature ?? 0.5,
        reasoningEffort: agent.reasoning,
        // Nothing of what is written during a trial is kept: its memory tools are left out too.
        tools: offered.filter((t) => classifyTool(t.name, {}, t) === 'read' || !/^(memory_|note_|tracked_|follow_|delegate_)/.test(t.name)),
        interactive: false,
        source: 'agent',
        abortSignal: signal,
        maxCostUsd: spent === null ? maxCostUsd : Math.max(0.001, maxCostUsd - spent),
        maxSearches: agent.max_searches,
        unavailable: ctx.unavailable,
        run: {
          agent,
          agentId: agent.id,
          box: `trial:${trial}`,
          egress: ({ name, args }) => sensitive && Boolean(egressHost(this.store, name, args, this.mcpServer)),
          ask: ({ name, args, toolClass }) => {
            // The script of a skill too, when the box holds: it is there to be tried before the agent is activated.
            const boxed = name.startsWith('skill_exec_') && args?.trial && args._box?.isolation !== 'none' && !args._risk;
            if (toolClass === 'read' || boxed) return { allowed: true };
            refused.push({ tool: name, args: redactText(JSON.stringify(args || {}), this.secrets()).slice(0, 300) });
            return {
              allowed: false,
              reason: tr(
                'C’est un essai : cette action n’a pas été faite. En vrai, l’accord de l’utilisateur serait demandé.',
                'This is a trial: this action was not done. For real, the user would be asked.'
              ),
            };
          },
        },
        onEvent: (ev) => {
          if (ev.type === 'tool_result' && !ev.isError) seen.push(ev.output);
          if (ev.type !== 'tool_run') return;
          step.tools.push(ev.name);
          if (readsPrivateData(ev.name)) sensitive = true;
        },
      });
      step.text = redactText(spoken(res.text), this.secrets()).slice(0, 6000);
      return { text: step.text, costUsd: res.cost.costUsd, search: null };
    };
    try {
      const out =
        agent.flow.length && !simple
          ? await runFlow({
              flow: agent.flow,
              helpers: agent.helpers.filter((h) => h.on),
              prompt: asked,
              call: once,
              ask: (b) => {
                steps.push({
                  n: agent.flow.indexOf(b) + 1,
                  kind: 'ask',
                  name: kindName('ask'),
                  model: '',
                  tools: [],
                  text: tr(`En vrai, il s'arrêterait ici et vous demanderait : ${b.text}`, `For real, it would stop here and ask you: ${b.text}`),
                });
                return { allowed: true };
              },
            })
          : { ...(await once({})), nothingNew: false };
      return {
        text: out.text,
        nothingNew: out.nothingNew,
        steps: steps.sort((a, b) => a.n - b.n),
        refused,
        stray: strayFigures(out.text, seen).slice(0, 8),
        costUsd: out.costUsd,
        model,
        ms: Date.now() - started,
      };
    } finally {
      this.afterUsage();
      this.afterTrial(trial);
    }
  }

  // --- Drafts -----------------------------------------------------------------------------------

  drafts() {
    return this.sql
      .prepare('SELECT * FROM agent_drafts ORDER BY updated_at DESC')
      .all()
      .map((d) => ({ id: d.id, updated_at: d.updated_at, spec: JSON.parse(d.spec_json) }));
  }

  saveDraft({ id, spec }) {
    const raw = JSON.stringify(spec || {});
    if (raw.length > 200_000) throw fail(tr('Brouillon trop long.', 'Draft too long.'));
    if (redactText(raw, this.secrets()) !== raw)
      throw fail(
        tr(
          'Ce brouillon contient un mot de passe ou une clé. Retirez-le avant d’enregistrer.',
          'This draft contains a password or a key. Remove it before saving.'
        )
      );
    const key = id && this.sql.prepare('SELECT 1 FROM agent_drafts WHERE id = ?').get(id) ? id : crypto.randomUUID();
    this.sql
      .prepare(
        'INSERT INTO agent_drafts (id, spec_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET spec_json = excluded.spec_json, updated_at = excluded.updated_at'
      )
      .run(key, raw, iso());
    return { id: key, drafts: this.drafts() };
  }

  removeDraft(id) {
    this.sql.prepare('DELETE FROM agent_drafts WHERE id = ?').run(String(id));
    return { drafts: this.drafts() };
  }

  // --- A frozen set of questions ----------------------------------------------------------------

  evaluation(id) {
    const r = this.sql.prepare('SELECT * FROM agent_evals WHERE agent_id = ?').get(id);
    return r ? { cases: JSON.parse(r.cases_json), hash: r.hash, frozen_at: r.frozen_at, results: JSON.parse(r.results_json) } : null;
  }

  /** Frozen as soon as it is written: another set starts from nothing, so that two results always compare. */
  freeze(id, { cases }) {
    this.agents.need(id);
    const kept = (Array.isArray(cases) ? cases : [])
      .slice(0, MAX_CASES)
      .map((c) => ({ question: text(c?.question, 2000), check: CHECKS.includes(c?.check) ? c.check : 'contains', expected: text(c?.expected, 500) }))
      .filter((c) => c.question && c.expected);
    if (!kept.length) throw fail(tr('Écrivez au moins une question et la réponse attendue.', 'Write at least one question and the expected answer.'));
    const raw = JSON.stringify(kept);
    if (redactText(raw, this.secrets()) !== raw)
      throw fail(tr('Une question contient un mot de passe ou une clé.', 'A question contains a password or a key.'));
    const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12);
    this.sql
      .prepare(
        "INSERT INTO agent_evals (agent_id, cases_json, hash, frozen_at, results_json) VALUES (?, ?, ?, ?, '[]') ON CONFLICT(agent_id) DO UPDATE SET cases_json = excluded.cases_json, hash = excluded.hash, frozen_at = excluded.frozen_at, results_json = '[]'"
      )
      .run(id, raw, hash, iso());
    return this.evaluation(id);
  }

  /** Each question once, as a trial. The code compares: no model gives a mark. */
  async evaluate(id, { signal } = {}) {
    const set = this.evaluation(id);
    if (!set) throw fail(tr('Aucune étude gelée pour cet agent.', 'No frozen set for this agent.'), 404);
    const agent = this.agents.need(id);
    const answers = [];
    let costUsd = 0;
    for (const c of set.cases) {
      if (signal?.aborted) throw fail(tr('Évaluation arrêtée.', 'Evaluation stopped.'), 499);
      let answer = '';
      let error = '';
      try {
        const out = await this.test({ ...agent, id }, { prompt: c.question, signal, simple: true });
        answer = out.text;
        costUsd = costUsd === null || out.costUsd === null ? null : costUsd + out.costUsd;
      } catch (err) {
        error = String(err.message).slice(0, 200);
      }
      answers.push({ ok: !error && checkAnswer(c, answer) === true, answer: answer.slice(0, 1000), error });
    }
    const result = {
      at: iso(),
      version: this.agents.versions(id)[0]?.n || 1,
      model: agent.effective_model,
      ok: answers.filter((a) => a.ok).length,
      total: answers.length,
      costUsd,
      answers,
    };
    this.sql
      .prepare('UPDATE agent_evals SET results_json = ? WHERE agent_id = ? AND hash = ?')
      .run(JSON.stringify([result, ...set.results].slice(0, 20)), id, set.hash);
    return this.evaluation(id);
  }

  // --- A file to share ----------------------------------------------------------------------------

  /** Without any key, folder, project, memory or conversation: only how it is made. */
  export(id, { task = null } = {}) {
    const a = this.agents.need(id);
    const pick = [
      'name',
      'avatar',
      'mission',
      'personality',
      'system',
      'model',
      'fallback_model',
      'locality',
      'reasoning',
      'tools',
      'execution_mode',
      'shared_memory',
      'daily_cap_usd',
      'max_searches',
      'proactivity',
      'flow',
      'helpers',
      'perms',
    ];
    const agent = Object.fromEntries(pick.map((k) => [k, a[k]]));
    // The level says how it was made to work. Sites, folders, payees, recipients and lasting rules stay here.
    agent.freedom = { level: a.freedom.level === 'read' ? 'read' : 'ask' };
    agent.perms = withoutAlways(a.perms);
    // A saved consent never travels, and neither does the name of a private server.
    const raw = JSON.stringify(
      { format: FORMAT, version: 1, exported_at: iso(), agent, ...(task ? { task: { name: task.name, prompt: task.prompt, cron_expr: task.cron_expr } } : {}) },
      null,
      2
    );
    const clean = redactText(raw, this.secrets());
    JSON.parse(clean);
    return {
      filename: `${
        a.name
          .replace(/[^\p{L}\p{N} _-]/gu, '')
          .trim()
          .slice(0, 60) || 'agent'
      }.openlab-agent.json`,
      content: clean,
      hidden: clean !== raw,
    };
  }

  /** Someone else's agent: a draft to read, never an agent that works. */
  import(raw) {
    let d;
    try {
      d = JSON.parse(String(raw || '').slice(0, 500_000));
    } catch {
      d = null;
    }
    if (d?.format !== FORMAT || !d.agent || typeof d.agent !== 'object')
      throw fail(tr('Ce fichier n’est pas un agent exporté par OpenLab.', 'This file is not an agent exported by OpenLab.'));
    if (Number(d.version) > 1) throw fail(tr('Ce fichier vient d’une version plus récente d’OpenLab.', 'This file comes from a newer version of OpenLab.'));
    const a = d.agent;
    const helpers = cleanHelpers(a.helpers);
    const spec = {
      name: text(a.name, 80),
      avatar: [...text(a.avatar, 16)].slice(0, 2).join(''),
      mission: text(a.mission, 4000),
      personality: text(a.personality, 4000),
      system: text(a.system, 8000),
      // Its models, its initiative and "all tools" are choices of its author: they are not taken over.
      tools: (Array.isArray(a.tools) ? a.tools : []).filter((x) => typeof x === 'string').slice(0, 100),
      execution_mode: ['Demander', 'Plan'].includes(a.execution_mode) ? a.execution_mode : 'Auto',
      max_searches: Math.max(1, Math.min(20, Number(a.max_searches) || 5)),
      helpers: helpers.map((h) => ({ ...h, model: '' })),
      flow: cleanFlow(a.flow, helpers).map((b) => ({ ...b, model: '' })),
      // Its author's freedom is not yours: at most, it asks.
      perms: withoutAlways(a.perms),
      freedom: neverMore(a.freedom || { level: a.execution_mode === 'Plan' ? 'read' : 'ask' }, { level: 'ask' }),
      imported: true,
    };
    return this.saveDraft({ spec });
  }
}
