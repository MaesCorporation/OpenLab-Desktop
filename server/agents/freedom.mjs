// How far an agent or a study may go alone: a level, limits, and a rule by tool, all chosen by the user.
// Nothing here is a refusal of principle: what is not allowed ahead is asked. Two things stay out of the reach of a
// model: raising its own level, and spending without a cap and named payees.
import crypto from 'node:crypto';
import path from 'node:path';
import { judgeAuto } from '../security/auto.mjs';
import { tr } from '../i18n.mjs';
import { isAllowedByRoots } from '../security/paths.mjs';
import { redactText } from '../proactive/policy.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';
import { permOf } from './spec.mjs';

export const FREEDOM_LEVELS = ['read', 'ask', 'free'];

const words = (list, max = 50) => [
  ...new Set(
    (Array.isArray(list) ? list : String(list || '').split(/[\n,;]/))
      .map((x) =>
        String(x || '')
          .trim()
          .slice(0, 200)
      )
      .filter(Boolean)
  ),
].slice(0, max);
/** "https://www.Shop.example/x" and "shop.example" are the same site. */
export const siteOf = (v) =>
  String(v || '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/^www\./, '');
const sites = (list) => words(words(list).map(siteOf));
const amount = (v, max) => Math.max(0, Math.min(max, Math.round((Number(v) || 0) * 100) / 100));

/** @returns {{level:'read'|'ask'|'free', minutes:number, hosts:string[], recipients:string[], pay:{cap:number, payees:string[]}}} */
export function cleanFreedom(f, before) {
  const v = { ...(before || {}), ...(f && typeof f === 'object' && !Array.isArray(f) ? f : {}) };
  return {
    level: FREEDOM_LEVELS.includes(v.level) ? v.level : 'ask',
    /** Longest work, in minutes. 0: the usual limit. */
    minutes: Math.round(Math.max(0, Math.min(1440, Number(v.minutes) || 0))),
    /** Empty: any public site. An address of the private network is always asked, unless it is written here. */
    hosts: sites(v.hosts),
    /** Who it may write to alone: ids of discussions, addresses. Empty: anyone it can reach. */
    recipients: words(v.recipients),
    /** Euros in a month, and the sites that may be paid. Without both, each payment is asked. */
    pay: { cap: amount(v.pay?.cap, 100_000), payees: sites(v.pay?.payees) },
  };
}

const RANK = { read: 0, ask: 1, free: 2 };
/** Someone else's file, or an old version, never gives more freedom than there is now. */
export function neverMore(freedom, now) {
  const f = cleanFreedom(freedom);
  const limit = cleanFreedom(now);
  if (RANK[f.level] >= RANK[limit.level]) return limit;
  return { ...f, pay: limit.pay, hosts: limit.hosts, recipients: limit.recipients };
}

export const withinSites = (host, list) => list.some((h) => host === h || host.endsWith(`.${h.replace(/^\*\./, '')}`));
const within = withinSites;
const hostOf = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};
const bare = (host) => host.replace(/:\d+$/, '');

/** Tools of others whose name says that money moves: the amount they would really take cannot be checked. */
const MONEY_NAME = /(^|[_\-. ])(pay(ment|out|ments)?|purchase|checkout|charge|refund|transfer|buy|payer|paiement|achat|virement|order_create|create_order|place_order)([_\-. ]|$)/i;
export const movesMoney = (name) => /^(mcp|plugin)__/.test(name) && MONEY_NAME.test(name.split('__').slice(2).join('__').replace(/([a-z])([A-Z])/g, '$1_$2'));

export const euros = (n) => `${Number(n).toLocaleString(tr('fr-FR', 'en-US'), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

const UNDO_NAME = /(^|[_\-. ])(send|delete|remove|drop|erase|purge|publish|post|submit|book|cancel|reply|forward|envoy\w*|suppr\w*|efface\w*|publi\w*)([_\-. ]|$)/i;
/** What stays done: written to somebody, paid, published, sent to a site, a command. A new file in a folder can be taken out again. */
export function cannotUndo(name, args) {
  // The box changes nothing outside; without a box, it is a command like any other.
  if (name === 'sandbox_run') return args?._box?.isolation === 'none';
  if (args?._risk) return args._risk.kind !== 'login';
  if (name === 'channel_send' || name === 'connector_shell_exec' || movesMoney(name)) return true;
  if (name === 'connector_http_fetch') return !['', 'GET', 'HEAD'].includes(String(args?.method || '').toUpperCase());
  if (name === 'connector_sqlite_query') return !/^\s*(select|with|pragma|explain)\b/i.test(String(args?.query || args?.sql || ''));
  return /^(mcp|plugin)__/.test(name) && UNDO_NAME.test(name.split('__').slice(2).join('__').replace(/([a-z])([A-Z])/g, '$1_$2'));
}

/** The sites a call would reach. */
function hostsOf(name, args) {
  if (name === 'sandbox_run') return args?._box?.more || [];
  if (name.startsWith('browser_')) return [args?._risk?.site || hostOf(args?.url)].filter(Boolean);
  return [hostOf(args?.url)].filter(Boolean);
}

export class Freedom {
  /**
   * @param {object} deps
   * @param {(id:string) => object|null} deps.agent read again at each call, so that a freedom taken back stops at once
   * @param {(id:string) => object|null} deps.study
   */
  constructor({ db, agent, study, secrets = () => [], onChange = () => {} }) {
    Object.assign(this, { sql: db.db, agent, study, secrets, onChange });
  }

  /**
   * What the user decided ahead for this call. `undefined`: nothing, the rules of OpenLab apply.
   * @param {{agent?:object|null, studyId?:string, member?:object, name:string, args:object, toolClass:string, conversationId?:string, runId?:string, others?:boolean}} c
   *   `others`: someone else than the user speaks to it. Its freedom is for its user only.
   * @returns {{decision:'allow'|'ask'|'deny', reason:string}|undefined}
   */
  judge(c) {
    const s = this._subject(c);
    if (!s) return undefined;
    const { name, args, toolClass } = c;
    const rule = ruleOf(s.perms, name);
    const say = (decision, reason, extra = {}) => {
      if ((!c.quiet && decision !== 'allow') || !['read', 'gated'].includes(toolClass)) this._write({ ...c, s, decision, reason, ...extra });
      return { decision, reason };
    };
    if (rule.rule === 'deny') return say('deny', tr('Outil interdit pour lui par l’utilisateur.', 'Tool forbidden to it by the user.'));
    if (toolClass !== 'read' && (s.freedom.level === 'read' || rule.rule === 'read'))
      return say('deny', tr('Il lit seulement : c’est le niveau choisi par l’utilisateur.', 'It only reads: this is the level chosen by the user.'));
    if (rule.rule === 'ask') return { decision: 'ask', reason: '' };
    if (s.confirm && toolClass !== 'read' && cannotUndo(name, args)) return { decision: 'ask', reason: tr('Vous avez demandé qu’il confirme ce qui ne se défait pas.', 'You asked it to confirm what cannot be undone.') };
    if (c.others || (s.freedom.level !== 'free' && rule.rule !== 'always')) return movesMoney(name) ? { decision: 'ask', reason: '' } : undefined;
    const risk = args?._risk;
    if (risk?.money || movesMoney(name)) return this._pay(s, c, say);
    if (risk?.kind === 'unknown') return { decision: 'ask', reason: '' };
    const out = this._outside(s, rule, c);
    return out ? say('ask', out) : say('allow', rule.rule === 'always' ? tr('Toujours autorisé pour lui', 'Always allowed for it') : tr('Liberté totale', 'Full freedom'));
  }

  _subject({ agent, studyId, member }) {
    if (studyId) {
      const s = this.study(studyId);
      if (!s) return null;
      const f = cleanFreedom(s.freedom);
      return { kind: 'study', id: studyId, name: member?.name || s.title, freedom: member?.level ? { ...f, level: member.level } : f, perms: member?.perms || {}, folders: null };
    }
    if (!agent?.id || agent.unsaved) return null;
    const now = this.agent(agent.id);
    return now && { kind: 'agent', id: now.id, name: now.name, freedom: cleanFreedom(now.freedom), perms: now.perms, folders: now.folders, confirm: Boolean(now.options?.confirm) };
  }

  /** Why this call is outside the limits the user set, or ''. */
  _outside(s, rule, { name, args }) {
    const hosts = [...s.freedom.hosts, ...(rule.hosts || [])];
    for (const h of hostsOf(name, args)) {
      if (within(bare(h), hosts) || within(h, hosts)) continue;
      if (isPrivateHostUrl(`http://${h}`)) return tr(`${h} est sur votre réseau privé, et n’est pas dans ses sites autorisés.`, `${h} is on your private network, and is not in its allowed sites.`);
      if (hosts.length) return tr(`${h} n’est pas dans ses sites autorisés.`, `${h} is not in its allowed sites.`);
    }
    const target = args?.filePath || args?.dirPath;
    if (target && rule.folders?.length && !isAllowedByRoots(rule.folders, path.resolve(String(target))))
      return tr(`${target} n’est pas dans le dossier autorisé.`, `${target} is not in the allowed folder.`);
    // A command does what it wants on the computer: no limit written here can hold it.
    const loose = name === 'connector_shell_exec' || args?._box?.isolation === 'none';
    if (loose && rule.rule !== 'always' && (hosts.length || s.folders))
      return tr('Hors de la boîte, OpenLab ne peut pas garantir les sites et les dossiers que vous avez fixés.', 'Outside the box, OpenLab cannot guarantee the sites and folders you set.');
    const to = recipientsOf(name, args);
    if (s.freedom.recipients.length)
      for (const r of to) if (!s.freedom.recipients.some((x) => x.toLowerCase() === r.toLowerCase())) return tr(`${args?._to || r} n’est pas dans ses destinataires autorisés.`, `${args?._to || r} is not in its allowed recipients.`);
    return '';
  }

  /** Paid alone only under a cap, to a named site, and when the amount could be read in the page itself. */
  _pay(s, c, say) {
    const m = c.args?._risk?.money;
    const { cap, payees } = s.freedom.pay;
    if (!m) return say('ask', tr('Cet outil peut déplacer de l’argent, et OpenLab ne peut pas en vérifier le montant.', 'This tool can move money, and OpenLab cannot check the amount.'));
    const to = bare(m.payee);
    if (!(cap > 0) || !payees.length) return say('ask', tr('Aucun plafond ni destinataire de paiement n’est fixé.', 'No cap or payee is set for payments.'), { money: m });
    if (!within(to, payees) && !within(m.payee, payees)) return say('ask', tr(`${to} n’est pas dans les destinataires de paiement autorisés.`, `${to} is not in the allowed payees.`), { money: m });
    if (!(m.amount > 0)) return say('ask', tr('Le montant n’a pas pu être lu avec certitude dans la page.', 'The amount could not be read for certain in the page.'), { money: m });
    if (m.currency !== 'EUR') return say('ask', tr(`Le montant est en ${m.currency || 'devise inconnue'}, le plafond en euros.`, `The amount is in ${m.currency || 'an unknown currency'}, the cap in euros.`), { money: m });
    const left = Math.round((cap - this.spent(s.kind, s.id)) * 100) / 100;
    if (m.amount > left)
      return say(
        'deny',
        tr(
          `Paiement refusé : ${euros(m.amount)} à ${to}, et il reste ${euros(Math.max(0, left))} sur le plafond de ${euros(cap)} par mois. Ne réessaie pas : dis-le à l’utilisateur.`,
          `Payment refused: ${euros(m.amount)} to ${to}, and ${euros(Math.max(0, left))} is left of the cap of ${euros(cap)} a month. Do not try again: tell the user.`
        ),
        { money: m }
      );
    // Written before the click: two payments at the same time cannot both use what is left.
    return say('allow', tr(`Sous le plafond : ${euros(m.amount)} à ${to}`, `Under the cap: ${euros(m.amount)} to ${to}`), { money: m, paid: true });
  }

  /** Euros spent alone since the first of the month. */
  spent(kind, id) {
    const from = new Date();
    from.setDate(1);
    from.setHours(0, 0, 0, 0);
    return this.sql.prepare('SELECT COALESCE(SUM(amount), 0) AS n FROM free_actions WHERE subject_kind = ? AND subject_id = ? AND paid = 1 AND at >= ?').get(kind, id, from.toISOString()).n;
  }

  _write({ s, name, args, decision, reason, conversationId = '', runId = '', money = null, paid = false }) {
    const { _risk, _box, _to, ...asked } = args || {};
    const clean = (v, max) => redactText(String(v || ''), this.secrets()).slice(0, max);
    this.sql
      .prepare(
        `INSERT INTO free_actions (id, at, subject_kind, subject_id, author, tool, what, args, decision, reason, conversation_id, run_id, amount, payee, paid)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        new Date().toISOString(),
        s.kind,
        s.id,
        s.name,
        name,
        clean(_risk?.what, 500),
        clean(JSON.stringify(asked), 4000),
        decision,
        clean(reason, 400),
        conversationId || '',
        runId || '',
        money?.amount || 0,
        clean(money?.payee, 200),
        paid ? 1 : 0
      );
    this.onChange(s.kind, s.id);
  }

  /**
   * A conversation in Auto (security/auto.mjs): written like the freedom of an agent, with what it spent.
   * @returns {{decision:'allow'|'deny', reason:string}}
   */
  chat({ conversationId, name, args, toolClass, folder, limits }) {
    const spent = this.sql.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM free_actions WHERE subject_kind = 'chat' AND subject_id = ? AND paid = 1").get(conversationId).n;
    const out = judgeAuto({ name, args, folder, limits, spent });
    // Written before it is done: two payments at the same time cannot both use what is left.
    if (toolClass === 'write') this._write({ s: { kind: 'chat', id: conversationId, name: '' }, name, args, ...out, conversationId, paid: Boolean(out.money) });
    return out;
  }

  journal(kind, id, limit = 200) {
    return {
      spent: this.spent(kind, id),
      actions: this.sql
        .prepare('SELECT * FROM free_actions WHERE subject_kind = ? AND subject_id = ? ORDER BY at DESC, rowid DESC LIMIT ?')
        .all(kind, id, limit)
        .map((a) => ({ ...a, paid: Boolean(a.paid) })),
    };
  }
}

/** A rule is a word, or a word with its reach. One that is over counts for nothing. */
export function ruleOf(perms, name) {
  const v = permOf(perms, name);
  const r = typeof v === 'string' ? { rule: v } : v || { rule: '' };
  return r.until && Date.parse(r.until) < Date.now() ? { rule: '' } : r;
}

/** Who a call would write to, in the arguments that are really sent. */
export function recipientsOf(name, args = {}) {
  if (name !== 'channel_send' && !/^(mcp|plugin)__/.test(name)) return [];
  const found = [];
  for (const [k, v] of Object.entries(args || {}))
    if (/^(to|cc|bcc|recipients?|channel(_id)?|chat(_id)?|email|phone|user_id|destinataires?)$/i.test(k)) found.push(...(Array.isArray(v) ? v : String(v ?? '').split(/[,;]/)).map((x) => String(x?.email || x).trim()));
  return found.filter(Boolean);
}
