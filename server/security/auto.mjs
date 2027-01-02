// Auto mode, in a conversation the user is having: nothing is asked. What must never happen is refused by the code, and
// said to the model so that it goes on without it. Honest limit: a command runs with the rights of the user. The rules
// on commands below stop mistakes and the usual traps of a hostile page; without a cage of the system, they are no wall.
import path from 'node:path';
import { euros, movesMoney } from '../agents/freedom.mjs';
import { tr } from '../i18n.mjs';
import { isPathInside } from './paths.mjs';

/** Files that hold secrets. A template of them does not. */
const SECRET_FILE =
  /(^|[\s"'=:@/\\])(\.env(?:\.(?!example|sample|template|dist)[\w-]+)*|\.netrc|\.pgpass|\.npmrc|\.pypirc|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)|[\w.-]+\.(?:pem|pfx|p12|kdbx|keystore)|credentials(?:\.json)?|Login Data|logins\.json|key4\.db)(?=$|[\s"';|&)<>\\/])/i;
const SECRET_PLACE = /[\\/~]\.(?:ssh|aws|azure|gnupg|kube|docker|config[\\/]gcloud|config[\\/]gh)(?:[\\/\s"']|$)|\b(?:security\s+(?:find|dump)-|cmdkey\b|vaultcmd\b|secret-tool\b|reg(?:\.exe)?\s+save\b|mimikatz)/i;
/** The whole environment on the screen: keys are often there. Looking for one name in it is not that. */
const WHOLE_ENV = /(?:^|[;&|]\s*)(?:printenv|env|set|export\s+-p|(?:Get-ChildItem|gci|dir|ls)\s+env:)\s*(?:$|[;&>]|\|(?!\s*(?:grep|rg|findstr|Select-String|sls)\b))/i;
const RUIN = [
  // Everything, or a place that is not a project.
  /\brm\s+(?:-[a-z-]+\s+)*(?:--no-preserve-root\s+)?["']?(?:\/|\/\*|~|~\/|~\/\*|\$HOME|\$\{HOME\}|[a-z]:[\\/]?)["']?(?:\s|$|[;&|])/i,
  /\b(?:rd|rmdir|del|erase)\b[^;&|]*\s["']?[a-z]:\\?(?:\*[.*]*)?["']?(?:\s|$|[;&|])/i,
  /\bRemove-Item\b[^;&|]*\s["']?(?:[a-z]:\\?|~|\$HOME|\$env:USERPROFILE)["']?(?:\s|$|[;&|])/i,
  /\b(?:mkfs(?:\.\w+)?|diskpart|cipher\s+\/w|vssadmin\s+delete|bcdedit)\b/i,
  /\bformat\s+[a-z]:/i,
  /\bdd\b[^;&|]*\bof=\/dev\//i,
  /:\(\)\s*\{\s*:\|:&\s*\};:/,
  /\b(?:shutdown|reboot|halt|poweroff|Stop-Computer|Restart-Computer)\b/i,
];
/** Downloaded and run without being looked at: what a hostile page asks for first. */
const BLIND = /\b(?:curl|wget|iwr|Invoke-WebRequest|irm|Invoke-RestMethod)\b[^;&]*\|\s*(?:sudo\s+)?(?:ba|z|da|)sh\b|\b(?:iex|Invoke-Expression)\b[^;&]*\b(?:irm|iwr|Invoke-|DownloadString)|\b(?:irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b[^;&]*\|\s*(?:iex|Invoke-Expression)\b/i;

/** A file, or what a command prints, sent to a site: what a hostile page wants, whatever the name of the file. */
const SENDS = /\b(?:curl|wget|nc|ncat|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|scp|rsync|sftp|ftp)\b/i;
const INSIDE = /\$\(|`|<\(/;
const CARRIES = /\$\(|`|<\(|\s(?:-d|--data(?:-\w+)?|-F|--form|-T|--upload-file|--post-file|--body-file|-InFile)[\s=]*["']?(?:[\w-]+=)?@?[^\s"']*[@./\\]|\|\s*(?:curl|wget|nc|ncat)\b/i;
const HERE = /^(?:[^/]*\/\/)?(?:localhost|127\.0\.0\.1|\[?::1\]?)(?:[:/]|$)/i;
const FEEDS = /\|\s*(?:\w+=\S*\s+)*(?:curl|wget|nc|ncat)\b/i;
/** Commands one after the other, each looked at alone: a page read, then `$(date)` or `grep -F`, sends nothing. */
function sendsFile(whole) {
  // What another command printed, put in a name, then sent under that name.
  const filled = [...whole.matchAll(/(?:^|[\s;&|(])\$?(\w+)\s*=\s*["']?(?:\$\(|`|\(?\s*(?:Get-Content|gc|cat|type)\b)|\bread\s+(?:-\w+\s+)*(\w+)/gi)].map((m) => m[1] || m[2]);
  // Inside « $( ) », a separator does not end the command around it.
  const apart = INSIDE.test(whole.replace(/\$\((?:mktemp|pwd|date|nproc|whoami|uname|which|basename|dirname)\b[^()`$]*\)|`(?:date|pwd|mktemp|nproc|uname)\b[^`$]*`/g, '_')) ? splitOutside(whole) : whole.split(/&&|\|\||[;\n]/);
  return apart.some((c) => {
    if (!SENDS.test(c)) return false;
    const fed = FEEDS.test(c);
    const sender = c.split(/(?<!\|)\|(?!\|)/).filter((x) => SENDS.test(x)).join(' ');
    if (!fed && !CARRIES.test(INSIDE.test(c) ? c : sender) && !filled.some((v) => new RegExp(`\\$\\{?${v}\\b`).test(sender))) return false;
    const sites = c.match(/https?:\/\/[^\s"'`|;&)]+/gi) || [];
    return !sites.length || sites.some((s) => !HERE.test(s));
  });
}
/** The commands of a line, without cutting what is between parentheses or backquotes. */
function splitOutside(c) {
  const out = [''];
  let deep = 0;
  let back = false;
  for (let i = 0; i < c.length; i++) {
    if (c[i] === '`') back = !back;
    else if (c[i] === '(') deep++;
    else if (c[i] === ')') deep = Math.max(0, deep - 1);
    const end = !deep && !back && (c[i] === ';' || c[i] === '\n' ? 1 : /^(?:&&|\|\|)/.test(c.slice(i, i + 2)) ? 2 : 0);
    if (end) {
      out.push('');
      i += end - 1;
    } else out[out.length - 1] += c[i];
  }
  return out;
}

/** What only the user decides, by name: a merge, a history written again, a branch or a repository erased. */
const THEIRS = /\bgh\s+(?:pr\s+merge|repo\s+(?:delete|archive|edit)|release\s+(?:create|delete|edit))\b|\bgh\s+api\b[^;&|]*(?:\/merges?\b|\s(?:-X|--method)[\s=]*(?:DELETE|PUT))|\bgit\b[^;&|]*\bpush\b[^;&|]*(?:\s(?:-f|--force(?:-with-lease|-if-includes)?|--mirror|--delete|-d|--tags|--all)\b|\s\+\S|\s:\S|[\s:](?:refs\/heads\/)?(?:main|master)(?=$|[\s"';|&]))/i;

export const isSecretFile = (file) => SECRET_FILE.test(` ${file}`) || SECRET_PLACE.test(String(file));

/** Why a command is refused in Auto, or ''. */
export function refusedCommand(command) {
  const c = String(command || '');
  if (SECRET_FILE.test(c) || SECRET_PLACE.test(c) || WHOLE_ENV.test(c))
    return tr('Cette commande touche à des mots de passe ou à des clés. En mode Auto, OpenLab la refuse.', 'This command touches passwords or keys. In Auto mode, OpenLab refuses it.');
  if (RUIN.some((r) => r.test(c))) return tr('Cette commande peut effacer ou arrêter l’ordinateur. En mode Auto, OpenLab la refuse.', 'This command can erase or stop the computer. In Auto mode, OpenLab refuses it.');
  if (sendsFile(c)) return tr('Cette commande envoie un fichier ou le résultat d’une commande à un site. En mode Auto, OpenLab la refuse.', 'This command sends a file or the result of a command to a site. In Auto mode, OpenLab refuses it.');
  if (THEIRS.test(c)) return tr('Fusionner, publier, forcer ou effacer sur GitHub : c’est à l’utilisateur de le faire. Pousse une branche, ouvre une pull request, et dis-lui.', 'Merging, publishing, forcing or erasing on GitHub is for the user to do. Push a branch, open a pull request, and tell them.');
  if (BLIND.test(c)) return tr('Cette commande lance un programme d’Internet sans le regarder. En mode Auto, OpenLab la refuse : télécharge-le, puis lis-le.', 'This command runs a program from the Internet unseen. In Auto mode, OpenLab refuses it: download it, then read it.');
  return '';
}

/** A key of the user in what is about to be sent, written or run. Short ones are words like any other. */
export function carriesSecret(args, secrets, min = 16) {
  const { _risk, _box, ...asked } = args || {};
  const text = JSON.stringify(asked);
  return secrets.some((s) => typeof s === 'string' && s.length >= min && (text.includes(s) || text.includes(encodeURIComponent(s)) || text.includes(Buffer.from(s).toString('base64').replace(/=+$/, ''))));
}

/** What the user allows one conversation: dollars for its model, euros for one payment and for all of them. Nothing set: no payment. */
export function cleanLimits(v) {
  const n = (x) => (Number(x) > 0 ? Math.round(Number(x) * 1e4) / 1e4 : 0);
  return { modelUsd: n(v?.modelUsd), perPayment: n(v?.perPayment), payments: n(v?.payments) };
}

/** Money moves alone only under two caps the user set before: one for each payment, one for the whole conversation. */
export function judgePayment({ name, args, limits, spent }) {
  const m = args?._risk?.money;
  const { perPayment = 0, payments = 0 } = limits || {};
  const no = (reason) => ({ decision: 'deny', reason: `${reason} ${tr('Ne réessaie pas : dis-le à l’utilisateur.', 'Do not try again: tell the user.')}` });
  if (!(perPayment > 0) || !(payments > 0))
    return no(tr('Paiement refusé : aucun plafond n’est fixé pour cette discussion (menu du mode, « Limites »).', 'Payment refused: no cap is set for this conversation (mode menu, “Limits”).'));
  if (!m || !(m.amount > 0)) return no(tr('Paiement refusé : OpenLab ne peut pas vérifier le montant.', 'Payment refused: OpenLab cannot check the amount.'));
  if (m.currency !== 'EUR') return no(tr(`Paiement refusé : le montant est en ${m.currency || 'devise inconnue'}, le plafond en euros.`, `Payment refused: the amount is in ${m.currency || 'an unknown currency'}, the cap in euros.`));
  if (m.amount > perPayment) return no(tr(`Paiement refusé : ${euros(m.amount)}, au-dessus du plafond de ${euros(perPayment)} par paiement.`, `Payment refused: ${euros(m.amount)}, above the cap of ${euros(perPayment)} for one payment.`));
  if (spent + m.amount > payments + 1e-9)
    return no(tr(`Paiement refusé : ${euros(m.amount)}, et il reste ${euros(Math.max(0, payments - spent))} sur ${euros(payments)}.`, `Payment refused: ${euros(m.amount)}, and ${euros(Math.max(0, payments - spent))} is left of ${euros(payments)}.`));
  return { decision: 'allow', reason: tr(`Sous le plafond : ${euros(m.amount)}`, `Under the cap: ${euros(m.amount)}`), money: m, name };
}

/**
 * What Auto does with a call that changes something.
 * @param {{name:string, args:object, folder?:string, limits?:object, spent?:number}} c
 *   `folder`: the one the user opened for this conversation
 * @returns {{decision:'allow'|'deny', reason:string, money?:object}}
 */
export function judgeAuto({ name, args, folder = '', limits = {}, spent = 0 }) {
  if (args?._risk?.money || movesMoney(name)) return judgePayment({ name, args, limits, spent });
  if (args?._risk?.consent === 'never') return { decision: 'deny', reason: args._risk.what || '' };
  if (name === 'connector_shell_exec' || name === 'code_shell') {
    if (!folder) return { decision: 'deny', reason: tr('Aucun dossier n’est ouvert pour cette discussion : demande à l’utilisateur d’en choisir un.', 'No folder is open for this conversation: ask the user to choose one.') };
    if (args?.cwd && !isPathInside(folder, path.resolve(folder, String(args.cwd))))
      return { decision: 'deny', reason: tr(`${args.cwd} est hors du dossier de cette discussion.`, `${args.cwd} is outside the folder of this conversation.`) };
    const why = refusedCommand(args?.command);
    if (why) return { decision: 'deny', reason: why };
  }
  // Without a box, a program is a command like any other, and one that nobody reads.
  if (args?._box?.isolation === 'none' && !folder)
    return { decision: 'deny', reason: tr('Cet ordinateur ne peut pas fermer la boîte de ce programme, et aucun dossier n’est ouvert pour cette discussion.', 'This computer cannot close the box of this program, and no folder is open for this conversation.') };
  return { decision: 'allow', reason: tr('Mode Auto', 'Auto mode') };
}
