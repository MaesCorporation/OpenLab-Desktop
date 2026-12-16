# Agents visibles, mémoire Markdown, messageries : suivi des phases 9 à 18

Suite de `docs/proactive-progress.md` (phases 0 à 8). Une section par phase : ce qui est fait, les décisions, ce qui est vérifié et comment.

## Phase 9 — Navigation et fondation visuelle

- Barre latérale : Agents, Activité, Projets, Tâches, Artéfacts, Mémoire, Design, Plug-ins. Largeur réglable à la souris ou au clavier, repli en barre d'icônes avec noms au survol. Les deux choix sont retenus.
- En bas : une ligne de coût, une ligne d'état (local ou en ligne, modèle, pause). Le détail s'ouvre au clic.
- `Ctrl+K` : aller partout, créer, mettre en pause, chercher dans les conversations.
- Raccourcis ajoutés, modifiables comme les autres : Agents `Ctrl+Maj+A`, Activité `Ctrl+Maj+I`, Mémoire `Ctrl+Maj+M`, pause `Ctrl+Maj+P`.
- Conversations épinglables. Épingler ne change pas la date.
- `src/components/ui.tsx` : en-tête d'écran, onglets, état vide, boutons, champs. Jetons ajoutés dans `src/index.css` : rayons et couleur du focus. Le focus est visible partout, les animations se coupent si le système le demande.

Inventaire avant refonte : huit écrans avec chacun son en-tête, quatre styles d'onglets, six formes d'état vide, trois définitions de champ de saisie (`field`), des boutons principaux recopiés dans quinze fichiers. Les en-têtes sont unifiés ici, le reste en phase 16.

Renommages : « Objectifs et mémoire » devient « Mémoire », « Tâches planifiées » devient « Tâches ». Aucune fonction retirée.

Vérifié : `tests/e2e/interface.test.mjs` sur l'application Windows construite (navigation, clavier, 900, 1280 et 1600 px, clair et sombre).

## Phase 10 — Mémoire en Markdown

Migration 15. Le dossier `OpenLabWorkspace` contient `USER.md`, `MEMORY.md`, `GOALS.md`, `HEARTBEAT.md`, `memory/AAAA-MM-JJ.md`, et un dossier par agent et par projet.

- Au premier démarrage, la base est copiée (`pre-markdown`), puis les fichiers sont écrits. Retour en arrière : Mémoire › Fichiers › « Ne plus utiliser de fichiers ». La base est alors complète et les fichiers restent en place.
- Fusion ligne par ligne à partir de trois versions : la dernière vue, le fichier, la base. Une modification faite à la main gagne toujours. Si les deux ont changé, l'autre version revient comme proposition.
- Un fichier supprimé ou vidé, ou un dossier absent, ne fait rien oublier. Pour oublier, on retire la ligne.
- Un texte qui ressemble à une clé est refusé à l'écriture. Écrit à la main, il reste dans le fichier mais n'est ni indexé ni envoyé.

Décisions : le dossier est créé dans les données d'OpenLab et non dans Documents, souvent copié en ligne par OneDrive. Les suivis datés restent dans la base, car ils pilotent des exécutions. Les fichiers ne sont pas chiffrés, l'écran le dit.

## Phase 11 — Agents

Migration 16. `server/agents/`, `src/components/agents/`.

- Nom, mission, personnalité et conseils d'outils viennent des fichiers de l'agent. Les autorisations sont dans la base : un texte n'en donne jamais.
- Outils, dossiers, modèle local ou en ligne : vérifiés par le moteur à chaque appel, pas seulement dans l'écran.
- Les discussions d'agents sont dans Récents, mélangées aux autres, avec image, point d'état et nombre de messages non lus.
- Le travail d'un agent se fait dans une conversation à part, ouverte depuis l'historique. Seul ce qui vaut la peine arrive dans la discussion, avec la raison et le coût.
- Aucun agent n'est créé tout seul. Archiver garde tout.

## Phase 12 — Activité et Mémoire

- Activité : À traiter, En cours, Historique (filtres par agent, type, état, date), Autorisations, Santé. Le badge compte les accords, les souvenirs proposés, les erreurs et les rappels. Un simple résultat n'y compte pas.
- Surveillance passe dans Tâches.
- Demande d'accord : qui, pour quoi, conséquence, et autorisation durable possible pour un seul agent.

## Phase 13 — Telegram

Migration 17. `server/channels/gateway.mjs` ne connaît pas Telegram : il reçoit un message, choisit l'agent, vérifie qui parle.

- En privé : même conversation que sur l'ordinateur. Code court à usage unique, dix minutes, cinq essais.
- En groupe : autorisé sur l'ordinateur, mention obligatoire, sans mémoire, projets ni fichiers. Le moteur le garantit même si le modèle demande un outil privé.
- `/pause` arrête l'agent en cours, `/pause tout` arrête OpenLab, qui ne se relance que depuis l'ordinateur.
- Les réponses passent par une file d'envoi : elles partent quand Telegram revient. Une réponse trop longue part en fichier.

## Phase 14 — Proactivité par agent

Migration 18. Discret, équilibré ou très présent : écart entre vérifications, confiance minimale, délai avant de reparler d'un sujet, nombre de messages par jour. Chaque décision est dans l'historique, y compris le silence. « Pas utile » écarte le sujet une semaine, « Moins souvent » double l'écart.

## Phase 15 — Discord, Slack, WhatsApp officiel

- Discord et Slack : connexion sortante, aucun port ouvert. Commandes avec « ! ».
- WhatsApp : API officielle, webhook signé, fenêtre de 24 h. Désactivé, et l'accord depuis WhatsApp aussi. **Depuis le 15 janvier 2026, les conditions de WhatsApp Business n'autorisent les assistants d'IA généralistes que là où la loi l'impose, et Meta facture au-delà de 1 000 messages par mois depuis octobre 2026.** L'écran le dit.
- Signal et Matrix : non faits.

## Phase 16 — Les autres écrans

- `src/components/dialog.tsx` : fenêtres où le clavier reste à l'intérieur, et confirmation qui dit ce qui est perdu et ce qui reste.
- Projets en liste et détail (consignes, documents, agents, activité). Artéfacts en grille ou en liste, avec la conversation d'origine. Tâches : vue Semaine et pause par tâche.
- Paramètres en quatre groupes, recherche par mots, sections Accessibilité, Messageries et Aide. Le bloc Telegram de « Agent proactif » y a déménagé.
- Premier lancement : après le modèle, heures de silence, budget, emplacement de la mémoire, premier agent. Tout est facultatif.
- Pas touché : zone de saisie et affichage des pièces jointes, modifiés en parallèle dans la branche `visionneuse`.

## Phase 17 — Accessibilité

`tests/e2e/audit.mjs` cherche dans la page : élément sans nom, contraste sous AA, cible sous 24 px, défilement horizontal, titre principal. Un élément volontairement mauvais vérifie que l'outil voit bien.

## Phase 18 — Livraison

- Fenêtre « Ce qui change » pour qui utilisait déjà OpenLab, une seule fois.
- Revue de sécurité : `SECURITY_MODEL.md`, partie 5.9. Guide et retour en arrière : `docs/agents-guide.md`.

**État au 16 décembre 2026 :** types, style, 481 tests sans fenêtre et 42 tests dans l'application Windows construite (`release/agents`, sans installateur) passent. Ces derniers tournent avec `OPENLAB_HEADLESS=1`, donc sans fenêtre.

Pas vérifié : les messageries avec de vrais comptes, les agents avec de vrais modèles, les 15 scénarios d'acceptation déroulés en entier, macOS et Linux. Pas fait : mesures de démarrage et de fluidité, installateur Windows, rapport final.
