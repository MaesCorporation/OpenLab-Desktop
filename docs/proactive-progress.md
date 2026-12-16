# Agent proactif : suivi

Conception : [proactive-agent.md](proactive-agent.md).

| Phase | État |
|---|---|
| 0 Baseline | terminée |
| 1 Fondations | terminée |
| 2 File durable | en cours |
| 3 Approbations persistantes | à faire |
| 4 Notifications et Telegram | à faire |
| 5 Mémoire et relances | à faire |
| 6 Heartbeat | à faire |
| 7 Événements | à faire |
| 8 Routage, budget, délégation | à faire |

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
