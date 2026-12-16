# Agent proactif : suivi

Conception : [proactive-agent.md](proactive-agent.md). Essais réels : [validation-reelle.md](validation-reelle.md).

| Phase | État |
|---|---|
| 0 Baseline | terminée |
| 1 Fondations | terminée |
| 2 File durable | terminée |
| 3 Approbations persistantes | terminée |
| 4 Notifications et Telegram | terminée |
| 5 Mémoire et relances | terminée |
| 6 Heartbeat | terminée |
| 7 Événements | terminée |
| 8 Routage, budget, délégation | terminée |

## Phase 0 — Baseline (2026-12-16, commit `ccbf399`)

Commandes disponibles : `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npm run test:e2e` (application construite).

Résultat avant tout changement : 275 tests sur 275, typecheck et format propres, lint sans erreur (42 avertissements déjà présents).

### Constats vérifiés

| Constat du plan | Verdict | Où |
|---|---|---|
| Les tâches n'ont ni projet, ni RAG, ni skills, ni continuité | confirmé | `server/index.mjs` (exécuteur du `CronScheduler`) |
| Artéfacts et appels d'outils des tâches non enregistrés | confirmé | idem |
| Pas de délai, d'annulation, de reprise ni de limite | confirmé | `server/scheduler/cron.mjs` |
| Approbation impossible sans utilisateur, broker en mémoire | confirmé | `server/security/policy.mjs`, `server/ai/router.mjs` |
| Notifications éphémères | confirmé | `src/App.tsx` (perdues si la fenêtre est fermée) |
| Démarrage MCP non attendu | confirmé | `MCPManager.init()` |
| Appels MCP HTTP sans délai | confirmé | `_rpcHttp` |
| Requêtes MCP en attente rejetées à l'arrêt | en partie : oui sur « arrêter », non si le processus meurt | `server/mcp/manager.mjs` |
| `localOnlyMode` sans effet | confirmé | aucun lecteur côté serveur |
| Capacités sans effet | confirmé, sauf `artifactsEnabled` | idem |
| `storeHistoryLocally`, `anonymizeLogs` sans effet | confirmé | idem |
| Permissions des connecteurs sans effet | confirmé | `server/connectors/registry.mjs` |
| Budget mensuel et blocage | déjà appliqué côté backend | `server/ai/router.mjs` |
| Secrets MCP en clair | confirmé : SQLite, `mcp_config.json`, `/api/bootstrap`, WebSocket, export | `server/mcp/manager.mjs` |

### Trouvé en plus

- Un appareil appairé recevait les secrets MCP par `/api/bootstrap`, par le WebSocket et par `GET /api/mcp/export`.
- Modifier une tâche effaçait son historique (`INSERT OR REPLACE` avec suppression en cascade).
- Désactiver le compte local rendait la clé de recherche web illisible.
- La protection réseau laissait passer `[::ffff:7f00:1]`, une écriture IPv6 de `127.0.0.1`.

## Phase 1 — Fondations

Migration 8 : table `secrets`, colonnes `skill_ids_json`, `execution_mode`, `updated_at` des tâches, permissions des connecteurs.

- Chat et tâches utilisent le même `ContextBuilder` : instructions, projet, documents, skills, modèle du projet, trois derniers résultats de la tâche.
- Les appels d'outils, les artéfacts et l'usage d'une exécution en échec partiel sont enregistrés. Un outil qui n'a pas été proposé au modèle est refusé.
- Serveurs MCP : le rattrapage attend leur démarrage, les appels HTTP ont un délai, un processus mort fait échouer ses appels puis redémarre (trois essais), un `ping` par minute.
- Appliqués par le backend : capacités, mode local uniquement, permissions des connecteurs, historique.
- Secrets MCP chiffrés dans SQLite, masqués dans l'API, les journaux, l'export et `mcp_config.json`.
- Pause persistante. Un appareil appairé peut la mettre, seul l'ordinateur peut la lever.

Décisions :

- Les secrets MCP utilisent la clé du système et non le coffre du compte : ces serveurs démarrent avant le déverrouillage.
- `write: false` était enregistré pour tous les connecteurs sans être appliqué. La migration donne `write: true` au terminal et au connecteur HTTP, pour garder leur comportement actuel. Chaque écriture demande toujours un accord.
- « Anonymiser les journaux de télémétrie » est retiré des paramètres : il n'existe aucune télémétrie. « Conserver l'historique », décoché, rend maintenant les nouvelles conversations temporaires.
- Le nom complet et l'e-mail du profil ne sont jamais envoyés au modèle.
- Les téléchargements lancés par l'utilisateur (modèles, plug-ins, mises à jour) restent possibles en mode local uniquement.

Tests : `tests/proactive/foundation.test.mjs`.

## Phase 2 — File durable

Migration 9 : `agent_runs`, `agent_run_steps`, colonnes `timeout_ms`, `max_attempts`, `max_cost_usd` des tâches. L'ancien historique (`task_runs`) est copié, la table d'origine reste intacte.

- Le planificateur ajoute à la file et n'appelle plus le modèle. Une heure planifiée donne au plus une exécution, même si le minuteur et le réveil de l'ordinateur la voient tous les deux.
- Bail de 45 s renouvelé toutes les 10 s. Après un crash, la reprise repart du dernier outil terminé. Une action commencée et jamais confirmée n'est pas rejouée.
- Délai par exécution, annulation, coût maximal, reprise progressive sur erreur réseau ou fournisseur seulement.
- Deux exécutions à la fois, une seule par fournisseur local. Réglable par `proactivity.maxParallel`.
- Compte verrouillé au démarrage : les exécutions en ligne attendent le déverrouillage sans perdre d'essai.
- Electron redémarre le moteur local s'il meurt (trois fois en cinq minutes), l'arrête proprement, et le prévient au réveil. La pause est dans le menu de la zone de notification.

Décisions :

- `POST /api/tasks/:id/run` répond tout de suite avec l'exécution créée, au lieu d'attendre la fin.
- Une tâche n'a jamais deux exécutions en même temps. Si la précédente attend un accord, la suivante est sautée.
- La politique de rattrapage reste la case « rattraper » : une exécution pour la dernière heure manquée, ou aucune.
- `tool_policy_json` et `context_policy_json` ne sont pas créés : `execution_mode`, `skill_ids` et les autorisations de la phase 3 couvrent le besoin.

Tests : `tests/proactive/queue.test.mjs`.

## Phase 3 — Approbations persistantes

Migration 10 : `approvals`, `tool_grants`.

- Une action à effet de bord met l'exécution en `waiting_approval`. La demande survit au redémarrage, sert une seule fois et expire après 24 h (`proactivity.approvalHours`).
- « Toujours autoriser » devient une autorisation limitée : même action ou même genre d'action, tâche / projet / partout, durée, nombre d'utilisations. Elle est révocable dans Activité › Autorisations.
- Les anciens « toujours » restent valables, sont signalés comme tels et peuvent être convertis ou retirés.
- Une exécution qui connaît les données de l'utilisateur demande avant de lire un site qui n'est pas dans `proactivity.egressHosts`.

Décisions :

- Les arguments exacts sont chiffrés (`args_enc`) et montrés seulement sur l'ordinateur. Ailleurs, si le masquage a caché quelque chose, l'action ne peut pas être acceptée : un texte dangereux pourrait se cacher derrière ce qui ressemble à un mot de passe.
- Un appareil appairé peut toujours accepter une action une fois, comme avant. Il ne peut plus accorder d'autorisation durable. Réglage : `proactivity.deviceApprovals` (`all`, `read`, `none`).
- Le mode « Demander » pose toutes les questions, même si une autorisation couvre l'appel.

Tests : `tests/proactive/approvals.test.mjs`.

## Phase 4 — Notifications, boîte de réception, Telegram

Migration 11 : `notifications`, `notification_deliveries`, `channel_callbacks`, colonne `notify_policy` des tâches.

- Tout message est enregistré avant d'être envoyé. Un canal absent est réessayé pendant un jour environ. Un message lu dans l'application n'est plus envoyé.
- Même sujet : une ligne et une interruption. Heures de silence, limites par heure et par jour, résumé quotidien.
- Notifications du bureau par le processus principal d'Electron : elles marchent fenêtre fermée, et n'affichent que le titre quand OpenLab est verrouillé.
- Telegram : interrogation sortante, une seule conversation privée, reliée depuis l'ordinateur par un lien valable dix minutes et une fois. Un bouton sert une fois et expire avec la demande.

Décisions :

- Telegram ne reçoit que les titres. L'extrait du résultat est une option, car Telegram peut le lire.
- Une action dont les arguments sont masqués ou trop longs pour être lus sur le téléphone ne peut qu'y être refusée.
- `/pause` marche depuis Telegram, la reprise non.
- Le nouveau réglage par défaut d'une tâche est « s'il y a du nouveau » : le modèle signale lui-même l'absence de nouveauté par `[RIEN_DE_NOUVEAU]`.
- Les heures de silence sont désactivées par défaut.
- `paired_device` n'est pas un canal d'envoi : un appareil connecté voit la boîte de réception en direct, mais un téléphone fermé ne reçoit rien. Telegram couvre ce besoin.
- WhatsApp : non fait. Un canal est un objet `{ ready(), send(notification) }` passé à `NotificationCenter`. L'ajout se fait là.

À faire à la main : créer un bot avec @BotFather et coller son jeton dans Paramètres › Agent proactif. Testé contre une fausse API, pas contre Telegram.

Tests : `tests/proactive/notifications.test.mjs`.

## Phase 5 — Objectifs, relances, mémoire

Migration 12 : `goals`, `tracked_items`, `memories`.

- Nouvel écran « Objectifs et mémoire » : voir, corriger, supprimer, exporter.
- Le modèle propose une mémoire, l'utilisateur l'accepte. Une correction remplace l'ancienne version. Une suppression efface le texte, y compris dans les versions remplacées.
- Une relance due donne un rappel ou une exécution, une seule fois. Un objectif en pause ne déclenche rien.
- Le contexte reçoit au plus 2 000 caractères de mémoires et 1 500 d'objectifs.

Décisions :

- Une mémoire marquée sensible (santé, religion, politique, salaire, pièces d'identité…) n'est jamais envoyée à un modèle en ligne. Le repérage se fait par mots, il n'est donc pas complet : un cadenas permet de la marquer à la main.
- Une phrase qui contient un secret est refusée.
- Le modèle peut créer un suivi et un rappel, mais pas une exécution différée.
- Les conversations temporaires ne lisent et n'écrivent aucune mémoire.
- Capacité `memoryEnabled`, active par défaut. Elle ajoute six outils au modèle.

Tests : `tests/proactive/memory.test.mjs`.

Échec isolé, non expliqué : `local-engine.test.mjs › downloads through the API…` a dépassé 30 s une fois. Pas reproduit en 12 passages seul et 9 passages complets.

## Phase 6 — Vérification périodique (heartbeat)

Pas de migration : l'état est dans le réglage interne `heartbeatState`.

- Contrôles sans modèle : échéances, suivis bloqués, objectifs sans mouvement, échecs, tâches en retard, budget, événements. Le modèle est interrogé seulement si l'un d'eux est nouveau.
- Le modèle n'a aucun outil et répond par un objet vérifié champ par champ. Une réponse invalide ne fait rien.
- Mode observation : propositions dans Activité, avec un bouton pour les lancer. Seul ce qui est important ou urgent interrompt.
- Mode « agir » : les propositions deviennent des exécutions ordinaires, qui demandent toujours avant une action à effet de bord.
- Budget par vérification et par jour. Une fois dépensé, les faits bruts vont dans le résumé quotidien.

Décision : désactivée par défaut, alors que le plan recommande « actif, en observation ». Elle peut interroger un modèle payant, donc l'utilisateur l'active lui-même. Elle commence alors en observation.

Tests : `tests/proactive/heartbeat.test.mjs`.

## Phase 7 — Sources surveillées

Migration 13 : `event_sources`, `events`, `event_watermarks`.

- RSS/Atom, page web, dossier autorisé, GitHub (versions, issues, pull requests, vérifications en échec). Écran : Activité › Surveillance.
- Requêtes conditionnelles (`ETag`, `Last-Modified`), intervalle avec 10 % d'écart, attente croissante après une erreur, respect de `Retry-After` et de la limite GitHub.
- La première lecture retient l'existant sans rien signaler. Une nouveauté donne au plus une exécution ou une notification, même après un crash.
- Même protection réseau que le connecteur HTTP, y compris à chaque redirection. Le jeton GitHub n'est pas transmis à un autre site.
- Le contenu lu est passé au modèle comme une donnée. Une action qu'il demanderait attend l'accord de l'utilisateur.

Décisions :

- Une adresse qui contient une clé ou un jeton est refusée, car elle serait gardée en clair.
- Les flux sont lus par un petit analyseur interne, pour ne pas ajouter de dépendance. Un flux très mal formé peut donner une erreur.
- Les liens symboliques d'un dossier surveillé sont ignorés. Limite : 5 000 fichiers.
- E-mail et calendrier : non faits, le plan les place plus tard.

Testé contre de faux serveurs, pas contre GitHub.

Tests : `tests/proactive/events.test.mjs`.

## Phase 8 — Modèles, budget, assistants, santé

Migration 14 : `cost_estimated`, index.

- Choix du modèle : celui du projet ou par défaut, toujours local, toujours en ligne, ou les deux. Le modèle choisi dans une tâche passe avant. Le modèle utilisé et la raison sont dans le détail de l'exécution.
- Modèle de secours, si l'utilisateur l'active. Les données d'un projet ne partent jamais en ligne par ce biais.
- Budget quotidien de l'agent. Le coût estimé est réservé avant le départ, donc deux exécutions simultanées ne dépensent pas le même argent.
- Assistants (délégation) : un seul niveau, trois par exécution, deux minutes, outils de lecture seulement. Ils ne peuvent pas demander d'accord.
- Activité › Santé : pannes, coûts, prochaines échéances, part des vérifications sans nouveauté, notifications jugées inutiles.
- Nettoyage quotidien des enregistrements terminés de plus de 90 jours (réglable). Les conversations restent.

Décisions : choix « manuel », secours et délégation désactivés, aucun plafond quotidien par défaut. Rien ne change donc pour un utilisateur existant.

Corrigé au passage : le système peut donner un port que `fetch()` et la fenêtre refusent (6000, 10080…). Un modèle local restait alors bloqué dix minutes au chargement. C'est très probablement la cause de l'échec isolé noté en phase 5.

Tests : `tests/proactive/routing.test.mjs`, `tests/security/ports.test.mjs`.

### Agents de code : évaluation, rien n'est fait

- **Branchement possible** : lancer un agent en ligne de commande, ou parler le protocole ACP, depuis une exécution de la file. La file apporte déjà le délai, l'annulation, le journal et la reprise.
- **Ce qui manque** : un dossier de travail isolé par exécution (git worktree), la revue des différences avant fusion, et le relais des demandes d'accord de l'agent vers `approvals`.
- **Risque** : ces agents lancent des commandes sans passer par les outils d'OpenLab. Sans bac à sable, les autorisations et le mode local uniquement ne les contrôlent pas.
- **Avis** : un projet séparé, en commençant par un seul agent, en lecture seule, dans un worktree.

## Vérification finale (2026-12-16)

- Tests automatiques : voir `npm test`, dont 125 dans `tests/proactive/`.
- Application Windows construite : `tests/e2e/packaged.test.mjs` (22) et `tests/e2e/proactive.test.mjs` (4) : accord donné à la souris après un redémarrage, moteur tué pendant une exécution, fermeture pendant une exécution, tous les nouveaux écrans en français et en anglais.
- Base de la version 1.0.1 (schéma 7) mise à jour sans perte, après sauvegarde : `tests/proactive/upgrade.test.mjs`.
- Modèles réels par Ollama (`qwen3.5:4b`, `qwen2.5:3b`, `lfm2.5-thinking:1.2b`) : le mécanisme fonctionne. Deux défauts trouvés ainsi et corrigés : un modèle qui réfléchit épuisait sa limite avant de répondre à la vérification périodique, et une réponse vide était annoncée comme un résultat. Les deux plus petits modèles inventent souvent le contenu qu'ils envoient.
- Une exécution de `qwen2.5:3b` a dépassé quatre minutes sans raison trouvée, une fois sur dix. La limite de dix minutes l'aurait arrêtée.

### Activé ou non par défaut

| Activé | Désactivé |
|---|---|
| File durable, approbations, boîte de réception, notifications du bureau | Vérification périodique (puis observation) |
| Mémoire et objectifs, avec accord | Telegram |
| Choix du modèle « manuel », comme avant | Heures de silence, plafond quotidien, modèle de secours, assistants |

### Non vérifié

- Telegram et GitHub réels : testés contre de faux serveurs. Il faut un bot créé par @BotFather, et un jeton GitHub pour un dépôt privé.
- macOS et Linux.
- Mise en veille réelle de l'ordinateur : le réveil est simulé dans les tests.
- L'affichage des notifications Windows et le menu de la zone de notification : le message part, son affichage n'a pas été contrôlé.
- Modèles en ligne payants : aucun appel réel.

### Essayer de bout en bout

1. Créer une tâche qui envoie une requête HTTP, la lancer avec ▶, ouvrir Activité et accepter.
2. Relancer, quitter OpenLab pendant l'attente, le rouvrir : la demande est toujours là.
3. Objectifs et mémoire › Nouveau suivi, avec un rappel dans deux minutes.
4. Activité › Surveillance : ajouter un dossier autorisé, y déposer un fichier, cliquer sur « Lire maintenant ».
5. Paramètres › Agent proactif : activer la vérification périodique, puis relier Telegram.
6. Mettre en pause depuis la zone de notification : plus rien ne démarre.

