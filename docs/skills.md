# Skills : guide

Un skill apprend un savoir-faire à un agent. C'est un dossier avec un fichier `SKILL.md`, et parfois des scripts. OpenLab lit le format ouvert [AgentSkills](https://agentskills.io/specification) tel quel, y compris les skills écrits pour d'autres applications.

## Installer

Plug-ins › Skills › « Installer un skill ». Un seul champ accepte :

| Vous écrivez | Source |
|---|---|
| `nom`, `nom@1.2.0`, `@auteur/nom` | ClawHub |
| `propriétaire/dépôt/dossier@version` | GitHub |
| Une adresse `clawhub.ai` ou `github.com` | l'un ou l'autre |
| Un chemin complet | Dossier de l'ordinateur |

Les boutons ouvrent un dossier ou une archive `.zip`. Si plusieurs skills correspondent, OpenLab demande lequel.

L'aperçu montre tous les fichiers, ce que le skill demande, sa provenance et les signes à regarder. **Ces signes aident à lire, ils ne garantissent rien.** Rien n'est écrit ni lancé avant « Installer », et rien n'est lancé à l'installation.

## Donner à un agent

Un skill installé ne sert à personne tant que vous ne l'avez pas donné : sur sa carte, « Donné à ». Vous pouvez aussi l'ouvrir aux discussions ordinaires, ou le choisir pour un seul message avec `/`.

Il n'obtient aucun outil. S'il contient des scripts, l'agent doit aussi avoir l'outil « Scripts des skills ».

## « À configurer »

Il manque quelque chose, et aucun modèle ne reçoit le skill en attendant :
- **un programme** (`requires.bins`) : à installer vous-même. OpenLab montre la commande de l'auteur, sans la lancer ;
- **une clé** (`requires.env`) : à saisir sur la carte. Elle est chiffrée, et seuls les scripts de ce skill la reçoivent ;
- **un système** (`os`) : le skill n'est pas prévu pour votre ordinateur ;
- **un réglage propre à OpenClaw** (`requires.config`) : OpenLab n'a pas d'équivalent.

## Scripts

Python et Node.js, livrés avec OpenLab, Bash et PowerShell si le programme est installé. Python a déjà les bibliothèques courantes (Word, Excel, PowerPoint, PDF, tableaux, graphiques) ; le vôtre sert pour celles que vous seul avez. Chaque lancement demande votre accord et montre le script, ses arguments, son dossier et son empreinte. « Autoriser aussi la suite » ne vaut que pour ce script, tant qu'il ne change pas.

Un script tourne dans `skills-work/<skill>/<agent>`, sans vos variables d'environnement, deux minutes au plus. Il tourne dans une boîte fermée : il ne voit que son dossier et les fichiers du skill, et ne joint que les sites que vous acceptez. Réglages › Bac à sable dit si la boîte tient sur votre ordinateur. **Si elle ne tient pas, la demande dit « SANS bac à sable » : le script aurait alors vos droits.** N'acceptez que ce que vous avez lu.

En mode local uniquement, OpenLab ne télécharge pas de skill et bloque les scripts qui communiquent avec l'extérieur.

## Mettre à jour, désinstaller

- **« Chercher une mise à jour »** relit la source et montre les différences. Rien ne change avant votre accord. Pour une archive, choisissez la nouvelle.
- **« Désinstaller »** efface les fichiers, les clés, les accords et les liens avec les agents. Ce que ses scripts ont écrit reste dans `skills-work`.

Activité › Historique › Skills garde la trace de tout cela. `skills/skills-lock.json` contient la source, la version et l'empreinte de chaque fichier.

## Ce qui est traduit d'autres applications

| Dans le skill | Dans OpenLab |
|---|---|
| `{baseDir}/scripts/x.py` | l'outil de ses scripts |
| `allowed-tools: Bash`, `Read` | ses scripts et ses fichiers ; sinon « Lancer des commandes » et « Lire vos fichiers », à cocher |
| `WebSearch`, `WebFetch`, `mcp__serveur__outil` | l'outil correspondant, à cocher |
| `metadata.openclaw` (ou `clawdbot`) | programmes, clés et système demandés |
