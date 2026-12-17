# API et MCP

OpenLab peut être utilisé par d'autres programmes : un script, Claude Code, un raccourci du téléphone. Ils passent
par un **jeton** que vous créez dans **Paramètres › API et MCP**.

## Ce qu'un jeton peut faire

Seulement ce que vous cochez :

| Droit | Ce qu'il permet |
|---|---|
| `agents:read` | Voir la liste des agents et des projets |
| `agents:talk` | Parler à un agent, lire ses réponses et ses relances |
| `tasks:write` | Créer une tâche planifiée pour un agent |
| `approvals:ask` | Vous poser une question qui attend votre accord |
| `activity:read` | Lire les dernières exécutions et le coût du mois |
| `memory:read` | Chercher dans la mémoire, sans ce que vous avez marqué sensible |
| `documents:read` | Chercher dans les documents d'un projet |

Un jeton ne lit jamais vos clés, vos mots de passe, vos fichiers ni vos réglages. Ce qu'un agent ferait avec un effet
(envoyer, écrire, supprimer…) vous demande votre accord, exactement comme depuis l'application ou Telegram.

Un jeton a une fin (7 jours à un an), il est affiché une seule fois, gardé sous forme d'empreinte, limité à 60 appels
par minute, et chaque appel est noté. Le révoquer le refuse aussitôt. Il ne marche que sur cet ordinateur : une
requête qui arrive par le réseau, un tunnel ou Tailscale est refusée.

## Appels

L'adresse est donnée dans **Paramètres › API et MCP** (par exemple `http://127.0.0.1:3847`). Chaque appel porte
l'en-tête `Authorization: Bearer olk_…`.

| Méthode | Adresse | Droit |
|---|---|---|
| `GET` | `/api/v1/agents` | `agents:read` |
| `GET` | `/api/v1/projects` | `agents:read` |
| `POST` | `/api/v1/agents/{nom ou id}/messages` `{ "text": "…" }` | `agents:talk` |
| `GET` | `/api/v1/agents/{nom ou id}/messages?since=2026-12-17T00:00:00Z` | `agents:talk` |
| `GET` | `/api/v1/runs/{id}` | `agents:talk` |
| `POST` | `/api/v1/tasks` `{ "agent": "…", "prompt": "…", "schedule": "tous les lundis à 9h" }` | `tasks:write` |
| `POST` | `/api/v1/approvals` `{ "title": "…", "details": "…" }` | `approvals:ask` |
| `GET` | `/api/v1/approvals/{id}` | `approvals:ask` |
| `GET` | `/api/v1/activity` | `activity:read` |
| `GET` | `/api/v1/memory?q=…` | `memory:read` |
| `GET` | `/api/v1/projects/{id}/search?q=…` | `documents:read` |

Exemple, avec PowerShell :

```powershell
$h = @{ Authorization = "Bearer olk_…" }
$r = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3847/api/v1/agents/Assistant/messages -Headers $h -ContentType 'application/json' -Body '{"text":"Bonjour"}'
Invoke-RestMethod -Uri "http://127.0.0.1:3847/api/v1/runs/$($r.run)" -Headers $h
```

Les erreurs ont un code HTTP propre (400, 401, 403, 404, 409, 429) et un message en français dans `error`.

## Serveur MCP

Dans **Paramètres › API et MCP**, « Préparer le serveur MCP » copie un petit programme sans dépendance
(`openlab-mcp.mjs`, Node.js 18 ou plus) dans votre dossier de données, et donne la commande à lancer, par exemple pour
Claude Code :

```powershell
claude mcp add openlab -e OPENLAB_URL=http://127.0.0.1:3847 -e OPENLAB_TOKEN=olk_… -- node "C:\…\openlab-mcp.mjs"
```

Ses outils : `list_agents`, `list_projects`, `ask_agent`, `agent_messages`, `create_task`, `ask_user`,
`approval_status`, `activity`, `search_memory`, `search_documents`. Chacun ne fait que ce que le jeton permet.
