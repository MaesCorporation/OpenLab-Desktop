// Skill, MCP server, connector, plugin: what each one is, with an example. Folded once it has been read.
import React, { useState } from 'react';
import { ChevronDown, CircleHelp } from 'lucide-react';
import { tx } from '../../i18n';
import { panel } from '../ui';

const KEY = 'openlab.what-is-what';

export const WhatIsWhat: React.FC = () => {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'read');
  const list = [
    [
      tx('Connecteur', 'Connector'),
      tx('Un accès déjà dans OpenLab : vos fichiers, le web, une base de données.', 'An access already in OpenLab: your files, the web, a database.'),
      tx('« Résume les PDF de ce dossier »', '“Summarise the PDFs of this folder”'),
    ],
    [
      'Skill',
      tx(
        'Un savoir-faire : des instructions que le modèle suit, parfois avec de petits programmes.',
        'A know-how: instructions the model follows, sometimes with small programs.'
      ),
      tx('« Fais mon compte rendu comme d’habitude »', '“Write my report the usual way”'),
    ],
    [
      tx('Serveur MCP', 'MCP server'),
      tx(
        'Les outils d’un service précis : une application, un site, une base. MCP est la prise commune à ces services.',
        'The tools of a precise service: an application, a site, a database. MCP is the plug these services share.'
      ),
      tx('« Ajoute ce rendez-vous à mon agenda »', '“Add this appointment to my calendar”'),
    ],
    [
      'Plugin',
      tx('Un ajout à OpenLab lui-même : un bouton, un panneau, un petit outil.', 'An addition to OpenLab itself: a button, a panel, a small tool.'),
      tx('Un bouton qui insère la date du jour', 'A button that inserts today’s date'),
    ],
  ];
  return (
    <section className={panel} data-testid="what-is-what">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          localStorage.setItem(KEY, open ? 'read' : 'open');
          setOpen(!open);
        }}
        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-[13px] text-[var(--text-primary)]"
      >
        <CircleHelp className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <span className="flex-1">{tx('Connecteur, skill, serveur MCP, plugin : lequel choisir ?', 'Connector, skill, MCP server, plugin: which one?')}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 px-4 pb-4 pt-1">
          {list.map(([name, what, example]) => (
            <div key={name}>
              <dt className="text-[13px] font-medium text-[var(--text-primary)]">{name}</dt>
              <dd className="text-xs text-[var(--text-secondary)]">
                {what}
                <span className="block text-[var(--text-primary)]">{example}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
};
