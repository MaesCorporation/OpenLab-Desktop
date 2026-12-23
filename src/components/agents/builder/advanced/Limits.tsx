// How far it goes alone. Only what is set here counts: no Markdown file gives a right.
import React from 'react';
import { FolderLock, FolderPlus, NotebookText, ShieldCheck, ShoppingCart, SlidersHorizontal, Wallet, X } from 'lucide-react';
import { tx } from '../../../../i18n';
import { MoneyField, RateNote } from '../../../MoneyField';
import { money } from '../../../studies/shared';
import { btn, field } from '../../../ui';
import { Check } from '../../AgentFields';
import { JournalPanel, LevelChoice, LimitFields } from '../../Freedom';
import { api } from '../../../../services/api';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Group, note, Row, Setting } from './ui';

const Folders: React.FC<SectionProps> = (p) => {
  const { spec, set } = p;
  const { o } = useOptions(p);
  const bridge = (window as any).electronAPI;
  const own = spec.folders;
  const list = [...new Set([...(own || []), ...o.read_only])];
  const put = (folders: string[] | null, read_only: string[]) => set({ folders, options: { ...o, read_only } });
  const without = (l: string[], f: string) => l.filter((x) => x !== f);
  const add = async (readOnly: boolean) => {
    const f = await bridge.selectFolder();
    if (f && !list.includes(f)) put(own && [...own, f], readOnly ? [...o.read_only, f] : o.read_only);
  };
  return (
    <Group
      id="folders"
      testId="adv-folders"
      icon={FolderLock}
      title={tx('Dossiers autorisés', 'Allowed folders')}
      help={tx('Les fichiers qu’il peut ouvrir.', 'The files it may open.')}
      value={[
        own === null ? tx('Les mêmes qu’OpenLab', 'The same as OpenLab') : own.length ? tx(`${own.length} dossier(s)`, `${own.length} folder(s)`) : tx('Aucun', 'None'),
        o.read_only.length ? tx(`${o.read_only.length} protégé(s)`, `${o.read_only.length} protected`) : '',
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      <Check
        checked={own === null}
        onChange={(on) => put(on ? null : [], o.read_only)}
        label={tx('Les mêmes qu’OpenLab', 'The same as OpenLab')}
        help={tx('Ceux de Plug-ins › Connecteurs › Système de fichiers.', 'Those of Plug-ins › Connectors › File system.')}
      />
      {list.length > 0 && (
        <ul className="divide-y divide-[var(--border-subtle)]">
          {list.map((f) => {
            const locked = o.read_only.includes(f);
            const given = own !== null;
            return (
              <li key={f} className="flex flex-wrap items-center gap-2 py-2" data-testid="folder">
                <code className="flex-1 min-w-40 truncate text-xs text-[var(--text-primary)]" title={f}>
                  {f}
                </code>
                <select
                  value={locked ? 'read' : 'write'}
                  aria-label={tx(`Accès à ${f}`, `Access to ${f}`)}
                  onChange={(e) => put(own, e.target.value === 'read' ? [...o.read_only, f] : without(o.read_only, f))}
                  className={`${field} !w-44 !py-1.5`}
                >
                  {(given || !locked) && <option value="write">{tx('Lecture et écriture', 'Read and write')}</option>}
                  <option value="read">{tx('Lecture seule', 'Read only')}</option>
                </select>
                <button
                  type="button"
                  aria-label={`${tx('Retirer', 'Remove')} ${f}`}
                  onClick={() => put(own && without(own, f), without(o.read_only, f))}
                  className={btn.icon}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {own !== null && !own.length && <p className={note}>{tx('Aucun dossier : il ne lit aucun fichier.', 'No folder: it reads no file.')}</p>}
      {bridge?.selectFolder && (
        <button type="button" onClick={() => void add(own === null)} className={btn.ghost}>
          <FolderPlus className="w-4 h-4" aria-hidden="true" />{' '}
          {own === null ? tx('Protéger un dossier : lecture seule', 'Protect a folder: read only') : tx('Ajouter un dossier', 'Add a folder')}
        </button>
      )}
    </Group>
  );
};

export const Limits: React.FC<SectionProps> = (p) => {
  const { spec, set, agentId, onTaken } = p;
  const { o, change } = useOptions(p);
  const rules = Object.values(spec.perms).filter((r) => typeof r === 'object').length;
  const alone = spec.freedom.level === 'free' || rules > 0;
  const { minutes, hosts, recipients, pay } = spec.freedom;
  const some = (l: string[], none: string) => (l.length ? l.slice(0, 2).join(', ') + (l.length > 2 ? ` +${l.length - 2}` : '') : none);
  return (
    <>
      <Group
        id="level"
        fixed
        icon={ShieldCheck}
        title={tx('Niveau de liberté', 'Level of freedom')}
        help={tx('Réglé ici seulement : aucun fichier Markdown ne donne de droit.', 'Set here only: no Markdown file gives a right.')}
      >
        <LevelChoice
          wide
          name="adv-freedom"
          value={spec.freedom.level}
          onChange={(level) => set({ freedom: { ...spec.freedom, level }, execution_mode: level === 'read' ? 'Plan' : 'Auto' })}
        />
        <Setting id="read-ask">
          <Check
            checked={spec.execution_mode === 'Demander'}
            disabled={spec.freedom.level !== 'ask'}
            onChange={(on) => set({ execution_mode: on ? 'Demander' : 'Auto' })}
            label={tx('Me demander aussi avant de lire', 'Ask me before reading too')}
          />
        </Setting>
      </Group>
      <Group
        id="alone"
        icon={SlidersHorizontal}
        value={[
          minutes ? tx(`Durée : ${minutes} min`, `Time: ${minutes} min`) : tx('Durée : habituelle', 'Time: usual'),
          tx(`Sites : ${some(hosts, 'tous')}`, `Sites: ${some(hosts, 'all')}`),
          recipients.length ? tx(`Destinataires : ${recipients.length}`, `Recipients: ${recipients.length}`) : tx('Destinataires : tous', 'Recipients: all'),
        ].join(' · ')}
        title={tx('Ses limites quand il agit seul', 'Its limits when it acts alone')}
        help={
          alone
            ? tx('Au-delà, il vous demande ou il s’arrête.', 'Beyond them, it asks you or it stops.')
            : tx(
                'Elles comptent dès qu’il agit seul : en liberté totale, ou pour un outil « toujours autorisé ».',
                'They count as soon as it acts alone: in full freedom, or for a tool “always allowed”.'
              )
        }
      >
        <LimitFields only="alone" id="adv-free" value={spec.freedom} onChange={(freedom) => set({ freedom })} />
      </Group>
      <Group
        id="purchases"
        icon={ShoppingCart}
        title={tx('Achats et paiements', 'Purchases and payments')}
        help={tx('Plafond et sites où il peut payer seul.', 'Cap and sites where it may pay alone.')}
        value={`${tx('Plafond', 'Cap')}${tx(' :', ':')} ${pay.cap.toLocaleString(tx('fr-FR', 'en-US'), { style: 'currency', currency: 'EUR' })} ${tx('par mois', 'a month')} · ${tx('Sites', 'Sites')}${tx(' :', ':')} ${some(pay.payees, tx('aucun', 'none'))}`}
      >
        <LimitFields only="pay" id="adv-free" value={spec.freedom} onChange={(freedom) => set({ freedom })} />
      </Group>
      <Group
        id="budget"
        icon={Wallet}
        title={tx('Budget des modèles payants', 'Budget of paid models')}
        help={<RateNote />}
        value={
          [
            o.month_cap_usd > 0 && tx(`${money(o.month_cap_usd)} par mois`, `${money(o.month_cap_usd)} a month`),
            spec.daily_cap_usd > 0 && tx(`${money(spec.daily_cap_usd)} par jour`, `${money(spec.daily_cap_usd)} a day`),
          ]
            .filter(Boolean)
            .join(' · ') || tx('sans limite propre', 'no limit of its own')
        }
      >
        <Row
          id="month_cap"
          label={tx('Par mois, au plus', 'A month, at most')}
          help={tx(
            'Atteint, il s’arrête et vous le dit. Vide : pas de limite propre à lui.',
            'Once reached, it stops and tells you. Empty: no limit of its own.'
          )}
        >
          <MoneyField
            testId="opt-month-cap"
            usd={o.month_cap_usd}
            onChange={(month_cap_usd) => change({ month_cap_usd })}
            ariaLabel={tx('Budget du mois', 'Monthly budget')}
          />
        </Row>
        <Row id="alert" label={tx('Me prévenir avant', 'Tell me before')}>
          <select
            value={o.alert_pct}
            data-testid="opt-alert"
            onChange={(e) => change({ alert_pct: Number(e.target.value) })}
            disabled={!o.month_cap_usd}
            className={`${field} !w-44`}
          >
            <option value={0}>{tx('Seulement à la fin', 'Only at the end')}</option>
            {[50, 80, 90].map((n) => (
              <option key={n} value={n}>
                {tx(`À ${n} % du budget`, `At ${n}% of the budget`)}
              </option>
            ))}
          </select>
        </Row>
        <Row id="day_cap" label={tx('Par jour, au plus', 'A day, at most')}>
          <MoneyField
            testId="agent-budget"
            usd={spec.daily_cap_usd}
            onChange={(daily_cap_usd) => set({ daily_cap_usd })}
            ariaLabel={tx('Budget par jour', 'Budget per day')}
          />
        </Row>
      </Group>
      <Folders {...p} />
      <Group
        id="alone-journal"
        icon={NotebookText}
        title={tx('Ce qu’il a fait seul', 'What it did alone')}
        help={tx(
          'Un journal à lire : personne ne peut le modifier, lui non plus. Mots de passe et cartes restent dans le coffre chiffré.',
          'A journal to read: nobody can change it, nor can it. Passwords and cards stay in the encrypted vault.'
        )}
      >
        {agentId ? (
          <JournalPanel kind="agent" id={agentId} freedom={spec.freedom} rules={rules} onTakenBack={() => void api.agent(agentId).then(onTaken)} />
        ) : (
          <p className={note}>{tx('Il commence à la création de l’agent.', 'It starts when the agent is created.')}</p>
        )}
      </Group>
    </>
  );
};
