// The short manual, inside the app: it works without a connection.
import React from 'react';
import { tx } from '../i18n';

const Topic: React.FC<{ title: string; open?: boolean; children: React.ReactNode }> = ({ title, open, children }) => (
  <details open={open} className="border-b border-[var(--border-subtle)] last:border-0">
    <summary className="py-3 text-sm font-medium text-[var(--text-primary)] cursor-pointer">{title}</summary>
    <div className="pb-4 text-[13px] leading-relaxed text-[var(--text-secondary)] space-y-2">{children}</div>
  </details>
);

export const HelpPanel: React.FC<{ onOpen: (tab: string) => void }> = ({ onOpen }) => {
  const go = (tab: string, label: string) => (
    <button onClick={() => onOpen(tab)} className="underline text-[var(--text-primary)]">
      {label}
    </button>
  );
  return (
    <div data-testid="help">
      <Topic open title={tx('Commencer avec un agent', 'Start with an agent')}>
        <p>
          {tx(
            'Un agent a une mission, une mémoire et ses propres tâches. Créez-le avec le « + » à côté d’Agents, puis parlez-lui dans Récents comme dans n’importe quelle conversation.',
            'An agent has a mission, a memory and its own tasks. Create it with the “+” next to Agents, then talk to it in Recents like in any chat.'
          )}
        </p>
        <p>{tx('Un nouvel agent ne fait rien de lui-même. Pour qu’il prenne des initiatives, ouvrez sa page, onglet Réglages.', 'A new agent does nothing by itself. To let it take initiatives, open its page, Settings tab.')}</p>
      </Topic>
      <Topic title={tx('Ce qu’un agent peut faire sans demander', 'What an agent may do without asking')}>
        <p>
          {tx(
            'Lire, chercher, préparer. Envoyer, modifier, supprimer ou lancer une commande attend votre accord dans Activité. Vous autorisez une fois, ou pour de bon. Activité › Autorisations montre tout ce qui est permis, et permet de le retirer.',
            'Read, search, prepare. Sending, changing, deleting or running a command waits for your consent in Activity. You allow once, or for good. Activity › Permissions shows everything that is allowed, and lets you take it back.'
          )}
        </p>
      </Topic>
      <Topic title={tx('Votre mémoire est dans des fichiers', 'Your memory is in files')}>
        <p>
          {tx(
            'USER.md (votre profil), MEMORY.md (ce qui est retenu) et GOALS.md (vos objectifs) se modifient dans Mémoire, ou avec votre éditeur. Retirer une ligne fait oublier ce souvenir. Vider ou supprimer un fichier ne fait rien oublier.',
            'USER.md (your profile), MEMORY.md (what is remembered) and GOALS.md (your goals) can be edited in Memory, or with your editor. Removing a line forgets that memory. Emptying or deleting a file forgets nothing.'
          )}
        </p>
        <p>{tx('Ces fichiers ne sont pas chiffrés : n’y mettez ni mot de passe ni clé.', 'These files are not encrypted: put no password and no key in them.')}</p>
      </Topic>
      <Topic title={tx('Tout arrêter', 'Stop everything')}>
        <p>
          {tx(
            'Le bouton pause en bas de la barre latérale arrête les tâches, les vérifications et les messages des agents. Vos conversations continuent de marcher. Vous pouvez aussi écrire /pause tout depuis Telegram ; seul cet ordinateur peut relancer.',
            'The pause button at the bottom of the sidebar stops the tasks, the checks and the messages of the agents. Your chats keep working. You can also send “/pause all” from Telegram; only this computer can start again.'
          )}
        </p>
      </Topic>
      <Topic title={tx('Parler à ses agents depuis le téléphone', 'Talk to your agents from your phone')}>
        <p>
          {tx('Le plus simple est Telegram : ', 'The simplest is Telegram: ')}
          {go('channels', tx('Messageries', 'Messaging'))}
          {tx(' explique chaque étape. Pour utiliser OpenLab lui-même sur le téléphone : ', ' explains every step. To use OpenLab itself on the phone: ')}
          {go('remote', tx('Contrôle à distance', 'Remote control'))}.
        </p>
        <p>{tx('L’ordinateur doit être allumé et OpenLab ouvert, même réduit.', 'The computer must be on and OpenLab open, even minimized.')}</p>
      </Topic>
      <Topic title={tx('Rien ne part en ligne', 'Nothing goes online')}>
        <p>
          {go('privacy', tx('Mode local uniquement', 'Local-only mode'))}
          {tx(' bloque les modèles en ligne, le web et les messageries. Un agent peut aussi être limité à cet ordinateur, seul.', ' blocks the online models, the web and the messaging apps. A single agent can be kept on this computer too.')}
        </p>
      </Topic>
      <Topic title={tx('Dépannage', 'Troubleshooting')}>
        <dl className="space-y-3">
          {(
            [
              [tx('Un agent ne répond pas', 'An agent does not answer'), tx('Regardez le point à côté de son nom : en pause, en attente d’un accord ou en échec. Activité › Santé dit ce qui manque.', 'Look at the dot next to its name: paused, waiting for your consent or failed. Activity › Health says what is missing.')],
              [tx('Une tâche n’est pas partie', 'A task did not run'), tx('OpenLab était fermé ou en pause. Cochez « Rattraper une exécution manquée » dans la tâche.', 'OpenLab was closed or paused. Tick “Catch up on a missed run” in the task.')],
              [tx('Le modèle local est introuvable', 'The local model is not found'), tx('Lancez Ollama ou LM Studio, puis rouvrez le choix du modèle.', 'Start Ollama or LM Studio, then open the model picker again.')],
              [tx('Telegram se tait', 'Telegram is silent'), tx('Agents › Canaux affiche la dernière erreur. Un jeton refusé se remplace au même endroit. Les messages en attente partent au retour de la connexion.', 'Agents › Channels shows the last error. A refused token is replaced in the same place. Waiting messages leave when the connection is back.')],
              [tx('Un fichier de mémoire affiche un conflit', 'A memory file shows a conflict'), tx('Il a changé à deux endroits. OpenLab montre les deux versions, et n’en efface aucune avant votre choix.', 'It changed in two places. OpenLab shows both versions, and erases neither before you choose.')],
              [tx('Revenir en arrière', 'Go back'), tx('OpenLab copie sa base avant chaque changement de version : Application de bureau › Sauvegardes.', 'OpenLab copies its database before each change of version: Desktop app › Backups.')],
            ] as const
          ).map(([q, a]) => (
            <div key={q}>
              <dt className="font-medium text-[var(--text-primary)]">{q}</dt>
              <dd>{a}</dd>
            </div>
          ))}
        </dl>
      </Topic>
    </div>
  );
};
