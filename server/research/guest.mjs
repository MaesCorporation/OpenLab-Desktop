// An agent of the user in a study works as it does at home: same instructions, model, settings, skills, tools, helpers, blocks,
// memory and documents, never more rights. What cannot work here is told, before the launch and in the thread. Nothing is run by
// a second engine: its blocks go through agents/flow.mjs, what it hands over through proactive/delegate.mjs.
import { runFlow, toolsOf } from '../agents/flow.mjs';
import { tr } from '../i18n.mjs';
import { delegateTool, helperOnly } from '../proactive/delegate.mjs';
import { proactivity } from '../proactive/policy.mjs';
import { classifyTool } from '../security/policy.mjs';
import { fail } from './common.mjs';

const yes = (how) => ({ used: true, how });
const no = (how) => ({ used: false, how });
/**
 * Every setting of an agent, and what a study does with it. tests/research/guest.test.mjs fails when one is missing here: a new
 * setting has to be thought of. `used: false` says why it has no meaning in a study.
 */
export const FIELDS = {
  agent: {
    id: yes('its rights, its memory and its spending are found by it'),
    name: yes('its name in the team'),
    avatar: yes('its face in the team'),
    mission: yes('instructions'),
    personality: yes('instructions'),
    system: yes('instructions'),
    tool_notes: yes('instructions'),
    model: yes('its model, unless another one is chosen for this study'),
    fallback_model: yes('taken when the first one fails'),
    reasoning: yes('its level of thinking'),
    locality: yes('a model that is not where it stays is refused'),
    project_ids: yes('the documents of its projects'),
    folders: yes('the folders it may read'),
    tools: yes('the tools it has'),
    skill_ids: yes('its skills'),
    execution_mode: yes('asks before each action when it does at home'),
    freedom: yes('see below'),
    shared_memory: yes('what it may read of the common memory'),
    daily_cap_usd: yes('what it spends in studies counts too'),
    max_searches: yes('never more than at home, nor than the study allows'),
    flow: yes('its blocks are played for its own work; when it writes or codes they guide it, as in a conversation'),
    helpers: yes('it can hand work to them'),
    perms: yes('its permissions, the lasting ones too'),
    options: yes('see below'),
    status: yes('an archived agent is refused; a paused one works, because it was asked'),
    proactivity: no('when it wakes up by itself: a study is asked for'),
    template: no('where it was made from'),
    state: no('what it noticed when it watches by itself'),
    seen: no('the state of its files on disk'),
    files: no('the state of its files on disk'),
    conversation_id: no('its own conversation: a study has its thread'),
    created_at: no('a date'),
    updated_at: no('a date'),
    archived_at: no('a date'),
  },
  options: {
    language: yes('instructions'),
    tone: yes('instructions'),
    limits: yes('instructions'),
    format: yes('instructions; what the study asks for its files comes first'),
    variables: yes('put in its instructions'),
    examples: yes('instructions'),
    never: yes('instructions'),
    cite: yes('a study asks more: each fact with its source'),
    temperature: yes('its calls'),
    max_tokens: yes('its calls, never more'),
    seed: yes('its calls'),
    auto: yes('its model, when it has none of its own'),
    month_cap_usd: yes('what it spends in studies counts too'),
    alert_pct: yes('told from the same count'),
    blocked_sites: yes('refused when a tool is called'),
    read_only: yes('refused when a tool is called'),
    confirm: yes('asked when a tool is called'),
    tool_seconds: yes('its calls'),
    tries: yes('its calls'),
    together: yes('its calls'),
    zone: yes('the date it is given'),
    delegations: yes('how many times it may hand work over'),
    watch: yes('put in its instructions, where they name it'),
    keep_days: no('how long its memory is kept: looked at every day, not in a study'),
    model_note: no('a note for the user, never sent to a model'),
    scenarios: no('its exam questions'),
  },
  freedom: {
    level: yes('its own; lower when it was lowered in this study, or when the study only reads'),
    minutes: yes('the longest time of one of its calls'),
    hosts: yes('checked when a tool is called'),
    recipients: yes('checked when a tool is called'),
    pay: yes('checked when a tool is called'),
  },
  helper: {
    id: yes('found by it'),
    name: yes('to whom'),
    does: yes('told to the agent'),
    mission: yes('its instructions'),
    personality: yes('its instructions'),
    when: yes('told to the agent'),
    model: yes('its model'),
    context: yes('what a block shows it'),
    tools: yes('only those'),
    on: yes('left out when it is off'),
  },
  block: {
    id: yes('found by it'),
    kind: yes('its tools, and what comes next'),
    text: yes('what it does'),
    model: yes('its model'),
    temperature: yes('its call'),
    helper: yes('who does it'),
    together: yes('at the same time as the one before'),
    back: yes('goes back to it'),
    times: yes('at most'),
  },
};

const WEB = /^(connector_web_search$|connector_http_fetch$|browser_)/;
const holds = (list, name) => list.some((k) => name === k || (k.endsWith('_') && name.startsWith(k)));

/** Beyond these, an agent chooses badly more often. Said, never decided for the user. */
const MANY_SKILLS = 3;
const MANY_TOOLS = 15;
/** The file of a small model of this computer, in bytes. */
const SMALL = 10e9;

/** Methods of Research. */
export const guest = {
  /** Wired by the server: hands work to a helper of an agent (proactive/delegate.mjs). null: not here. */
  delegate: null,

  /**
   * What an agent of the user brings to one call: its own words, and its tools for this study.
   * @param {object} o  `block`: the block it plays. `plain`: words only, without any tool.
   */
  async _atHome(id, agent, { query, model, local, plain = false, block = null }) {
    const s = this._row(id);
    this.agents.assertModel(agent, model);
    const why = local ? '' : this.agents.overBudget?.(agent) || '';
    if (why) throw fail(tr(`${agent.name} ne peut plus travailler : ${why}.`, `${agent.name} cannot work any more: ${why}.`), 402);
    const helpers = agent.helpers.filter((h) => h.on);
    const hands = !plain && this.delegate && (helpers.length > 0 || proactivity(this.store).delegation.enabled) && (!block || block.kind === 'act');
    const ctx = await this.context.build({
      query,
      // Its own documents; without any, those of the study.
      projectId: agent.project_ids.length ? null : s.use.project ? s.project_id : null,
      interactive: false,
      agent: block ? { ...agent, inFlow: true, helper: block.helper } : agent,
      cloud: !local,
      extraTools: hands ? [delegateTool(helpers)] : [],
    });
    // In a study the web is searched with its own two tools (seek.mjs), whose pages get a number.
    const outside = Boolean(s.use.web || s.use.bases?.length);
    let tools = plain ? [] : ctx.tools.filter((t) => t.name !== 'connector_web_search' && (outside || !WEB.test(t.name)));
    if (block) tools = toolsOf(block.kind, block.helper ? helperOnly(block.helper, tools) : tools);
    // Its memory and its documents: no search of the study may carry them away.
    this._heard(id, ctx.own || []);
    return { ctx, tools };
  },

  /**
   * What an agent has at home and cannot have in this study, each with its reason and how to settle it.
   * @returns {{name:string, reason:string, fix:string}[]}
   */
  _lackOf(agent, { ctx, model, info, study }) {
    const out = [];
    const add = (name, reason, fix = '') => out.some((x) => x.name === name) || out.push({ name, reason, fix });
    const wants = (name) => agent.tools && holds(agent.tools, name);
    let plugins = 0;
    for (const u of ctx.unavailable) {
      if (u.name.startsWith('Skill '))
        add(
          u.name,
          u.reason,
          /trop long|too long/.test(u.reason)
            ? tr('Retirez-lui un autre skill, ou raccourcissez celui-ci.', 'Take another skill away from it, or shorten this one.')
            : tr('Plug-ins › Skills', 'Plug-ins › Skills')
        );
      else if (u.name.startsWith('MCP ')) add(u.name, u.reason, tr('Démarrez-le dans Plug-ins › Serveurs MCP.', 'Start it in Plug-ins › MCP servers.'));
      else if (u.name.startsWith('plugin__')) plugins++;
      else if (wants(u.name)) add(u.name, u.reason, tr('Plug-ins › Connecteurs', 'Plug-ins › Connectors'));
    }
    if (plugins && (!agent.tools || agent.tools.some((t) => t.startsWith('plugin__'))))
      add(tr('Plug-ins', 'Plug-ins'), tr('ils ont besoin de la fenêtre d’une conversation', 'they need the window of a conversation'));
    const there = new Set(ctx.skills.map((x) => x.id));
    const named = ctx.unavailable.map((u) => u.name);
    for (const k of agent.skill_ids) {
      const known = this._packages()?.get(k);
      if (!there.has(k) && !(known && named.includes(`Skill ${known.name}`)))
        add(`Skill ${known?.name || k}`, tr('introuvable ou désactivé', 'not found, or turned off'), tr('Plug-ins › Skills', 'Plug-ins › Skills'));
    }
    const name = model.split(':').slice(1).join(':') || model;
    const other = tr('Choisissez un autre modèle pour cet agent.', 'Choose another model for this agent.');
    const acts = ctx.tools.some((t) => !/^(?:memory_|note_|goal_|tracked_|follow_)/.test(t.name));
    if (study.shared)
      add(
        tr('Tous ses outils', 'All its tools'),
        tr('la recette vient d’un fichier : elle ne donne d’outils à personne', 'the recipe comes from a file: it gives tools to nobody'),
        tr('Prenez une recette d’OpenLab ou une des vôtres.', 'Take a recipe of OpenLab, or one of yours.')
      );
    else if (acts && info?.supportsTools === false)
      add(tr('Ses outils', 'Its tools'), tr(`le modèle ${name} n’appelle pas d’outils`, `the model ${name} calls no tools`), other);
    // About three and a half characters a token: half of the room is for what the study gives it.
    const long = Math.round(ctx.systemPrompt.length / 3.5);
    if (info?.context > 0 && long > info.context / 2)
      add(
        tr('Ses consignes et ses skills', 'Its instructions and skills'),
        tr(
          `trop longs pour le modèle ${name} : environ ${long} tokens sur ${info.context}`,
          `too long for the model ${name}: about ${long} tokens out of ${info.context}`
        ),
        tr(
          `Choisissez un modèle qui lit au moins ${Math.ceil((long * 2) / 1000)} 000 tokens. Rien ne lui est retiré.`,
          `Choose a model that reads at least ${Math.ceil((long * 2) / 1000)},000 tokens. Nothing is taken away from it.`
        )
      );
    if (!study.web && (agent.tools ? agent.tools.some((t) => WEB.test(t)) : true) && !this.agents.blockedReason(agent, 'connector_web_search'))
      add(
        tr('Ses recherches web', 'Its web searches'),
        tr('cette étude ne va pas sur le web', 'this study does not go to the web'),
        tr('Options › Sources', 'Options › Sources')
      );
    if (study.level === 'read' && agent.freedom.level !== 'read' && ctx.tools.some((t) => classifyTool(t.name, {}, t) !== 'read'))
      add(
        tr('Ses actions', 'Its actions'),
        tr('l’équipe de cette étude lit seulement', 'the team of this study only reads'),
        tr('Options › Liberté de l’équipe', 'Options › Freedom of the team')
      );
    // Too much at once: nothing is taken away, the user decides.
    const active = ctx.skills.length;
    if (active > MANY_SKILLS)
      add(
        tr(`${active} skills à la fois`, `${active} skills at once`),
        tr(`un petit ensemble ciblé, ${MANY_SKILLS} au plus, fait mieux`, `a small focused set, ${MANY_SKILLS} at most, does better`),
        tr('Rien n’est retiré : c’est votre choix, dans sa fiche.', 'Nothing is taken away: it is your choice, in its card.')
      );
    const small = (info?.context > 0 && info.context <= 16_384) || (this.isLocal(model) && info?.sizeBytes > 0 && info.sizeBytes < SMALL);
    if (small && info?.supportsTools !== false && ctx.tools.length > MANY_TOOLS)
      add(
        tr(`${ctx.tools.length} outils`, `${ctx.tools.length} tools`),
        tr(`beaucoup pour un petit modèle comme ${name}, qui peut prendre le mauvais`, `many for a small model like ${name}, which can take the wrong one`),
        tr('Donnez-lui moins d’outils dans sa fiche, ou un modèle plus grand.', 'Give it fewer tools in its card, or a larger model.')
      );
    if (!this.delegate && agent.helpers.some((h) => h.on))
      add(tr('Ses sous-agents', 'Its sub-agents'), tr('indisponibles sur ce serveur', 'not available on this server'));
    return out;
  },

  /** Before the launch: what each agent of the user would lack. Nothing is called, nothing leaves. */
  async lacking({ team = [], question = '', model = '', use = {}, freedom = {}, recipe = null }) {
    const out = [];
    for (const m of (Array.isArray(team) ? team : []).filter((x) => x?.agent_id).slice(0, 12)) {
      const agent = this.agents.raw(String(m.agent_id));
      if (!agent) continue;
      const used = m.model || agent.model || this.defaultModel(agent) || model;
      const items = [];
      try {
        this.agents.assertModel(agent, used);
      } catch (err) {
        items.push({
          name: tr('Son modèle', 'Its model'),
          reason: err.message,
          fix: tr('Choisissez un autre modèle pour cet agent.', 'Choose another model for this agent.'),
        });
      }
      const helpers = agent.helpers.filter((h) => h.on);
      const ctx = await this.context.build({
        query: String(question).slice(0, 2000),
        interactive: false,
        agent,
        cloud: !this.isLocal(used),
        extraTools: helpers.length ? [delegateTool(helpers)] : [],
      });
      const probe = this.probe?.known(used);
      const said = await Promise.resolve(this.modelInfo?.(used)).catch(() => null);
      const info = probe ? { ...said, supportsTools: probe.tools } : said;
      const study = {
        web: Boolean(use.web || use.bases?.length),
        level: freedom.level || 'ask',
        shared: String(recipe?.id || recipe || '').startsWith('shared:'),
      };
      if (!m.duty && !['writer', 'developer'].includes(m.role) && this.agents.blockedReason(agent, 'connector_web_search') && (use.web || use.bases?.length))
        items.push({ name: tr('Son rôle « Chercher »', 'Its role “Search”'), reason: tr('sa fiche lui interdit le web', 'its card forbids the web to it'), fix: tr('Donnez-lui plutôt le rôle « Conseiller » ou « Relire ».', 'Rather give it the role “Advise” or “Read again”.') });
      out.push({ agent_id: agent.id, name: agent.name, items: [...items, ...this._lackOf(agent, { ctx, model: used, info, study })] });
    }
    return { agents: out };
  },

  /** The same thing in the thread, once for each agent. */
  _tellLack(id, member, agent, { ctx, model, info }) {
    const s = this._row(id);
    if (s.report.lacked?.includes(member.key)) return;
    this._set(id, { report_json: JSON.stringify({ ...s.report, lacked: [...(s.report.lacked || []), member.key] }) });
    const study = { web: Boolean(s.use.web || s.use.bases?.length), level: s.freedom.level, shared: Boolean(s.use.recipe?.shared) };
    const items = this._lackOf(agent, { ctx, model, info, study });
    if (items.length)
      this._event(id, 'status', {
        author: member.key,
        body: `${tr(`À savoir sur ${member.name} dans cette étude :`, `About ${member.name} in this study:`)}\n${items.map((x) => `- ${x.name}${tr(' : ', ': ')}${x.reason}.${x.fix ? ` ${x.fix}` : ''}`).join('\n')}`,
      });
  },

  /** Hands work to one of its helpers, with what is left of the money and of the searches of this study. */
  async _entrust(id, member, agent, model, seek, args, opts) {
    const purse = this._row(this._purse(id));
    const spent = (usd) => {
      if (usd) this.sql.prepare('UPDATE research SET spent_usd = spent_usd + ? WHERE id IN (?, ?)').run(usd, id, this._purse(id));
    };
    const out = await this.delegate({ id: `study:${id}:${member.key}`, agent_id: agent.id, agent, model, project_id: null }, args, {
      ...opts,
      maxCostUsd: purse.cap_usd > 0 ? Math.max(0.000001, purse.cap_usd - purse.spent_usd) : 0,
      maxSearches: seek ? seek.left() : 0,
      onRead: (e) => this._overheard(id, e),
      onSpent: ({ costUsd, searches }) => {
        spent(costUsd);
        if (searches) this._soughtSet(id, member, (m) => ({ searches: m.searches + searches }));
      },
    });
    this._event(id, 'status', {
      author: member.key,
      body: tr(
        `${member.name} a confié un travail à ${args?.to || 'un sous-agent'} : ${String(args?.task || '').slice(0, 200)}`,
        `${member.name} handed work to ${args?.to || 'a sub-agent'}: ${String(args?.task || '').slice(0, 200)}`
      ),
    });
    return out;
  },

  /** Plays the blocks of an agent for its work in the study. A pause keeps what was done: an action is never done twice. */
  async _play(id, member, agent, task, signal, o) {
    const at = member.step?.id || member.key;
    const keep = (state) => {
      const { report } = this._row(id);
      this._set(id, { report_json: JSON.stringify({ ...report, played: { ...report.played, [at]: state } }) });
    };
    const out = await runFlow({
      flow: agent.flow,
      helpers: agent.helpers.filter((h) => h.on),
      prompt: task,
      state: this._row(id).report.played?.[at] || null,
      onCheckpoint: keep,
      call: async ({ block, prompt, helper, alone }) => ({
        text: await this._ask(id, { ...member, model: block.model || helper?.model || member.model }, prompt, signal, {
          ...o,
          keep: false,
          seek: ['read', 'search', 'act'].includes(block.kind) ? o.seek : null,
          block: { ...block, helper, alone },
        }),
        costUsd: 0,
      }),
      ask: async (block, before) => {
        const no = { allowed: false, reason: tr('vous n’avez pas donné votre accord.', 'you did not agree.') };
        if (!this.approvals) return no;
        const said = await this.approvals.request(
          {
            conversationId: '',
            tool: 'agent_block',
            args: { question: block.text, before, _risk: { consent: 'ask', what: block.text } },
            toolClass: 'write',
            executionMode: 'Auto',
            reason: tr(
              `${block.text} ${member.name}, dans l’étude « ${this._row(id).title} ».`,
              `${block.text} ${member.name}, in the study “${this._row(id).title}”.`
            ),
          },
          signal
        );
        return said === 'allow' ? { allowed: true } : no;
      },
    });
    keep(undefined);
    return out.text;
  },
};
