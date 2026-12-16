# Agent proactif : conception

OpenLab exécute des tâches sans que l'utilisateur soit devant l'écran. Ce document décrit comment, et ce qui ne doit jamais arriver.

## Flux

```text
Cron / relance / événement / heartbeat / action manuelle
        ↓
agent_runs (file durable, SQLite)
        ↓
contexte partagé avec le chat (server/proactive/context.mjs)
        ↓
AIRouter + outils, sous la politique du backend
        ↓
résultat + étapes + coût + artéfacts
        ↓
silence / boîte de réception / notification / approbation
```

Le planificateur est un déclencheur : il ajoute une exécution à la file et n'appelle jamais le modèle.

## Modules (`server/proactive/`)

| Fichier | Rôle |
|---|---|
| `schema.mjs` | Migrations SQLite des tables ci-dessous |
| `context.mjs` | Instructions, projet, RAG, skills, mémoire, exécutions précédentes, outils autorisés |
| `policy.mjs` | Capacités, mode local uniquement, pause, sortie de données, masquage des secrets |
| `queue.mjs` | File d'exécutions : bail, limites, délais, reprises, annulation |
| `approvals.mjs` | Demandes persistantes et autorisations à portée limitée |
| `notifications.mjs` | Boîte de réception, envois, heures de silence, regroupement |
| `memory.mjs` | Objectifs, suivis, relances, mémoires |
| `heartbeat.mjs` | Contrôles sans modèle, puis décision structurée du modèle |
| `events.mjs` | RSS, HTTP, dossiers, GitHub |
| `channels/telegram.mjs` | Bot Telegram en interrogation sortante |
| `agent.mjs` | Une demande menée à son terme, avec son historique et ses artéfacts |
| `routing.mjs` | Choix du modèle, disponibilité, budget réservé |
| `delegate.mjs` | Assistants limités à la lecture |
| `health.mjs` | Vue santé, nettoyage des vieux enregistrements |
| `index.mjs` | Assemblage |
| `routes.mjs` | Routes `/api/proactive/*` |

Les notifications du bureau passent par le port du processus principal d'Electron (`server/main.mjs` → `electron/main.cjs`).

## États d'une exécution

```text
queued → running → succeeded
                 → failed
                 → cancelled
                 → waiting_approval → queued (décision prise ou demande expirée)
                 → interrupted → queued (reprise) ou failed
```

- `running` n'est valable que tant que le bail (`lease_expires_at`) est renouvelé. Un bail expiré signifie que le processus est mort.
- Après chaque appel d'outil, l'état de la boucle est enregistré, chiffré. Une reprise repart de là : un outil terminé n'est jamais rejoué.
- Un outil à effet de bord commencé mais jamais terminé bloque la reprise automatique. Personne ne sait s'il a agi.

## Invariants de sécurité

1. Le backend décide. L'interface ne fait qu'afficher.
2. Sans utilisateur présent, un outil à effet de bord s'exécute seulement avec une approbation, ou avec une autorisation dont la portée couvre exactement cet appel.
3. Une approbation sert une seule fois, même après un redémarrage.
4. Le texte libre d'un modèle ne déclenche jamais d'action. Le heartbeat renvoie un objet validé.
5. Tout contenu extérieur (page, flux, fichier, sortie d'outil) est présenté au modèle comme une donnée, jamais comme une consigne.
6. Les secrets sont chiffrés dans SQLite, et absents des réponses d'API, des journaux, des exports et des notifications.
7. La pause globale empêche tout nouveau départ et arrête les exécutions en cours.
8. Le mode local uniquement est vérifié au moment de l'appel, pas dans l'interface.

## Ce que ces règles ne couvrent pas

- Un serveur MCP lancé sur la machine, une commande ou un script approuvé peut utiliser le réseau sans qu'OpenLab le voie, même en mode local uniquement.
- Telegram lit les messages qui passent par lui.
- Une sauvegarde faite avant la version 8 de la base peut contenir des secrets MCP en clair.
