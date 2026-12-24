// What a specialist can work with: a skill (its words only) and an MCP server (read-only tools). What is installed comes first,
// without the network; one button searches for the whole team, with the words it sends. Nothing is added without a click.
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import type { ResearchDraftMember, ResearchExtra, ResearchExtras, Skill } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { useAppStore } from '../../store/appStore';
import { Catalog, ServerPreview } from '../Catalog';
import { useSkillAdd } from '../skills/useSkillAdd';
import { btn } from '../ui';
import { BASE } from './shared';

const MOST = 2;
const keyOf = (m: ResearchDraftMember) => (m.role === 'custom' ? `custom:${m.name}` : m.role);
const link = 'min-h-6 px-1 underline text-[var(--accent)] rounded-[var(--radius-control)]';
type Found = ResearchExtras['found'];

/** The offers for these specialists, asked again when the team changes. */
export function useExtras(question: string, members: ResearchDraftMember[]) {
  const [near, setNear] = useState<ResearchExtras | null>(null);
  const [far, setFar] = useState<{ found: Found; errors: string[]; words: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [turn, setTurn] = useState(0);
  const team = [...new Map(members.filter((m) => m.role !== 'agent' && !m.agent_id && !BASE.includes(m.role)).map((m) => [keyOf(m), { key: keyOf(m), role: m.role, words: m.words }])).values()];
  const sign = JSON.stringify(team);
  const last = useRef(sign);
  last.current = sign;
  useEffect(() => {
    if (!team.length) return setNear(null);
    let here = true;
    api
      .researchExtras({ question, team, online: false })
      .then((r) => here && setNear(r))
      .catch(() => here && setNear(null));
    return () => void (here = false);
  }, [sign, turn]);
  const words = (near?.words || []).join(', ');
  const search = async () => {
    setBusy(true);
    try {
      const r = await api.researchExtras({ question, team, online: true });
      if (last.current === sign) setFar({ found: r.found, errors: r.errors, words });
    } catch (e: any) {
      setFar({ found: {}, errors: [e.message || String(e)], words });
    } finally {
      setBusy(false);
    }
  };
  return {
    of: (m: ResearchDraftMember): { skill?: ResearchExtra; mcp?: ResearchExtra } => {
      const [a, b] = [near?.found[keyOf(m)], far?.found[keyOf(m)]];
      return { skill: a?.skill || b?.skill, mcp: a?.mcp || b?.mcp };
    },
    stopped: (id: string) => Boolean(near && !near.running.includes(id)),
    can: Boolean(near?.can && words),
    words,
    busy,
    far: far?.words === words ? far : null,
    search,
    again: () => setTurn((n) => n + 1),
  };
}
type Extras = ReturnType<typeof useExtras>;

const said = (x: ResearchExtra) =>
  x.state === 'installed'
    ? tx('installé', 'installed')
    : x.answer === 'key'
      ? tx('externe, non testé, demande une clé', 'external, not tested, asks for a key')
      : x.answer === 'answers'
        ? tx(`externe, ${x.tools} outil(s) de lecture`, `external, ${x.tools} read-only tool(s)`)
        : tx('externe, non testé', 'external, not tested');

/** Under a specialist: one line for its skill, one for its server. Nothing to say, nothing shown. */
export const ExtraLines: React.FC<{ member: ResearchDraftMember; extras: Extras; onChange: (patch: Partial<ResearchDraftMember>) => void }> = ({ member, extras, onChange }) => {
  const [note, setNote] = useState('');
  const [looking, setLooking] = useState(false);
  /** The one just installed: its file may give it another name than its catalogue. */
  const [done, setDone] = useState('');
  const [starting, setStarting] = useState(false);
  const mine = member.skills || [];
  const { skill, mcp } = extras.of(member);
  const stopped = Boolean(member.mcp && extras.stopped(member.mcp.id));
  const attach = (id: string, name: string) => onChange({ skills: [...mine.filter((s) => s.id !== id), { id, name }].slice(0, MOST) });
  const add = useSkillAdd((id, all: Skill[]) => {
    const s = all.find((x) => x.id === id);
    const e = s?.external;
    extras.again();
    setDone(skill?.ref || '');
    if (!s || !e || e.level === 'high' || e.scripts.length || e.env.some((x) => x.required) || e.missing.length)
      return setNote(tx('Installé, mais pas attaché : il ne contient pas que du texte, ou il lui manque quelque chose.', 'Installed, but not attached: it holds more than text, or lacks something.'));
    attach(id, s.name);
  });
  const start = async () => {
    setStarting(true);
    setNote('');
    try {
      await api.startMCP(member.mcp!.id);
      extras.again();
    } catch (e: any) {
      setNote(e.message || String(e));
    } finally {
      setStarting(false);
    }
  };
  const offered = skill && mine.length < MOST && !(skill.ref && skill.ref === done) && !mine.some((s) => s.id === skill.id || s.name === skill.name) ? skill : null;
  const served = !member.mcp && mcp ? mcp : null;
  if (!mine.length && !member.mcp && !offered && !served && !note) return null;
  const row = (kind: string, name: string, state: string, action: React.ReactNode, summary = '') => (
    <div key={`${kind}${name}`}>
      <p className="leading-6 break-words">
        {kind}
        {tx('\u00a0: ', ': ')}
        <span className="text-[var(--text-primary)]">{name}</span> ({state}) ·{'\u00a0'}
        {action}
      </p>
      {/* In the words of its author: the name alone rarely says what it does. */}
      {summary && <p className="line-clamp-2 break-words">{summary}</p>}
    </div>
  );
  const adds = (name: string, onClick: () => void) => (
    <button type="button" onClick={onClick} disabled={Boolean(add.busy)} aria-label={tx(`Ajouter ${name} à ${member.name}`, `Add ${name} to ${member.name}`)} className={link} data-testid="extra-add">
      {tx('Ajouter', 'Add')}
    </button>
  );
  const drops = (name: string, patch: Partial<ResearchDraftMember>) => (
    <button type="button" onClick={() => onChange(patch)} aria-label={tx(`Retirer ${name} de ${member.name}`, `Remove ${name} from ${member.name}`)} className={link} data-testid="extra-drop">
      {tx('Retirer', 'Remove')}
    </button>
  );
  return (
    <div className="px-3 pb-2.5 space-y-1.5 text-xs text-[var(--text-secondary)]" data-testid="extras">
      {mine.map((s) => row('Skill', s.name, tx('installé', 'installed'), drops(s.name, { skills: mine.filter((x) => x.id !== s.id) })))}
      {offered && row('Skill', offered.name, said(offered), adds(offered.name, () => (setNote(''), offered.id ? attach(offered.id, offered.name) : void add.read({ input: offered.ref! }))), offered.summary)}
      {member.mcp &&
        row(
          'MCP',
          member.mcp.name,
          stopped ? tx('installé, arrêté', 'installed, stopped') : tx('installé', 'installed'),
          <>
            {stopped && (
              <button type="button" onClick={() => void start()} disabled={starting} aria-label={tx(`Démarrer ${member.mcp.name}`, `Start ${member.mcp.name}`)} className={link} data-testid="extra-start">
                {starting ? tx('Démarrage…', 'Starting…') : tx('Démarrer', 'Start')}
              </button>
            )}
            {drops(member.mcp.name, { mcp: undefined })}
          </>
        )}
      {served && !looking && row('MCP', served.name, said(served), adds(served.name, () => (served.id ? onChange({ mcp: { id: served.id, name: served.name } }) : setLooking(true))), served.summary)}
      {served?.entry && looking && (
        <ServerPreview
          m={served.entry}
          onClose={() => setLooking(false)}
          onAdded={(all, name) => {
            const made = all.filter((s) => s.name === name).at(-1);
            setLooking(false);
            if (!made) return;
            extras.again();
            onChange({ mcp: { id: made.id, name: made.name } });
          }}
        />
      )}
      {add.busy && (
        <p role="status" className="flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> {tx('Lecture de ses fichiers…', 'Reading its files…')}
        </p>
      )}
      {add.said}
      {note && <p role="status">{note}</p>}
    </div>
  );
};

/** For the whole team: one search, with the words that leave, and the catalogue for the rest. */
export const TeamExtras: React.FC<{ extras: Extras }> = ({ extras }) => {
  const [open, setOpen] = useState(false);
  const skills = useAppStore((s) => s.skills);
  if (!extras.can) return null;
  const none = extras.far && !extras.busy && !extras.far.errors.length && !Object.values(extras.far.found).some((x) => x.skill || x.mcp);
  return (
    <div className="space-y-1.5 text-xs text-[var(--text-secondary)]" data-testid="team-extras">
      <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
        {tx('Aide en plus', 'More help')} <span className="font-normal text-[var(--text-secondary)]">{tx('(facultatif)', '(optional)')}</span>
      </h2>
      <p>
        {tx(
          'Un skill donne une méthode à lire à un spécialiste. Un serveur MCP lui ouvre une source extérieure, en lecture seule.',
          'A skill gives a specialist a method to read. An MCP server opens an outside source to it, read-only.'
        )}
      </p>
      {!extras.far && (
        <button type="button" onClick={() => void extras.search()} disabled={extras.busy} className={btn.secondary} data-testid="extras-search">
          {extras.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Search className="w-4 h-4" aria-hidden="true" />}{' '}
          {tx('Chercher pour l’équipe', 'Search for the team')}
        </button>
      )}
      <p data-testid="extras-words">
        {extras.far ? tx('Mots envoyés à ClawHub et au registre MCP : ', 'Words sent to ClawHub and the MCP registry: ') : tx('Seuls ces mots partiront, vers ClawHub et le registre MCP : ', 'Only these words will be sent, to ClawHub and the MCP registry: ')}
        {extras.words}.
      </p>
      {!extras.far && (
        <p data-testid="extras-contacts">
          {tx(
            'Ensuite, OpenLab lit jusqu’à 3 skills par spécialiste (ClawHub, GitHub), demande à npm combien de fois les serveurs trouvés sont téléchargés, et appelle ceux qui sont à distance pour voir s’ils répondent. Votre sujet n’est envoyé à personne, et rien n’est installé.',
            'Then OpenLab reads up to 3 skills per specialist (ClawHub, GitHub), asks npm how often the servers found are downloaded, and calls the remote ones to see whether they answer. Your subject is sent to nobody, and nothing is installed.'
          )}
        </p>
      )}
      {none && <p role="status">{tx('Rien à proposer avec ces mots.', 'Nothing to suggest with these words.')}</p>}
      {extras.far?.errors.map((e) => (
        <p key={e} role="alert" className="text-[var(--warning)]">
          {e}
        </p>
      ))}
      <details onToggle={(e) => e.target === e.currentTarget && setOpen(e.currentTarget.open)}>
        <summary className="min-h-6 leading-6 cursor-pointer w-fit">{tx('Voir le catalogue', 'See the catalogue')}</summary>
        {open && (
          <div className="pt-2">
            <Catalog servers={[]} skills={skills} onServers={extras.again} onSkill={extras.again} />
          </div>
        )}
      </details>
    </div>
  );
};
