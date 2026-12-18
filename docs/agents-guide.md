# Agents : guide et dépannage

La version courte est dans l'application : Paramètres › Aide.

## Relier une messagerie

Tout est désactivé au départ. Les réglages sont dans Paramètres › Messageries, ou Agents › Canaux. Dans tous les cas, l'ordinateur doit être allumé et OpenLab ouvert.

| | À faire soi-même | Connexion |
|---|---|---|
| Telegram | Écrire `/newbot` à @BotFather, coller le jeton, puis envoyer au bot le code affiché. | Sortante, aucun port ouvert |
| Discord | Créer une application sur discord.com/developers/applications, copier le jeton du bot, l'inviter sur un serveur à soi (« bot », Envoyer des messages, Joindre des fichiers). Commandes avec `!`. | Sortante |
| Slack | Créer une application sur api.slack.com/apps, activer Socket Mode, créer un jeton `xapp-` avec `connections:write`. Droits du bot : `chat:write`, `im:history`, `app_mentions:read`, `files:read`, `files:write`, `users:read`. Événements : `message.im`, `app_mention`. | Sortante |
| WhatsApp | Compte WhatsApp Business et numéro dédié sur developers.facebook.com. Le webhook `/webhooks/whatsapp` doit être joignable en HTTPS par Meta : relais ou tunnel. | Entrante |

Le code de liaison a huit caractères, sert une fois et expire après dix minutes.

**WhatsApp.** Depuis le 15 janvier 2026, les conditions de WhatsApp Business n'autorisent les assistants d'IA généralistes que là où la loi l'impose. Depuis octobre 2026, Meta facture au-delà de 1 000 messages par mois. Au-delà de 24 h sans message de votre part, seul un modèle de message approuvé peut partir.

**Groupes.** Un agent y répond seulement si le groupe est autorisé sur l'ordinateur et si on le mentionne. Il n'y a accès ni à la mémoire, ni aux projets, ni aux fichiers.

## Venir d'une version précédente

1. Au premier démarrage, la base est copiée dans `backups` (`pre-v18`), puis mise à jour.
2. Si vous aviez des objectifs ou des souvenirs, elle est copiée une seconde fois (`pre-markdown`) et les fichiers sont écrits dans `OpenLabWorkspace`.
3. Une fenêtre dit ce qui change. Aucun agent n'est créé, et ni les vérifications ni les messageries ne sont activées.

Retour en arrière :
- **La mémoire seulement :** Mémoire › Fichiers › « Ne plus utiliser de fichiers ». Rien n'est effacé.
- **Toute la version :** fermer OpenLab, installer l'ancienne version, puis restaurer la copie `pre-v18` dans Paramètres › Application de bureau › Sauvegardes. Ce qui a été fait depuis la mise à jour est perdu. Une ancienne version n'ouvre pas une base plus récente.

## Dépannage

| Ce qui se passe | Quoi regarder |
|---|---|
| Un agent ne répond pas | Le point à côté de son nom : en pause, accord attendu, échec. Puis Activité › Santé. |
| « modèle indisponible » | L'agent est limité à cet ordinateur et le modèle local n'est pas lancé, ou l'inverse. Fiche de l'agent › Réglages. |
| « budget atteint » | Plafond de l'agent, du jour ou du mois : fiche de l'agent, Paramètres › Agent proactif, Paramètres › Utilisation. |
| Une tâche n'est pas partie | OpenLab était fermé ou en pause. « Rattraper une exécution manquée » la lance au démarrage. |
| Un agent proactif ne dit rien | C'est normal sans nouveauté. Activité › Historique › Décisions donne la raison de chaque silence. |
| Telegram : « jeton refusé » | Le jeton a été remplacé chez BotFather : « Supprimer », puis recommencer. |
| Un message Telegram n'arrive pas | Il attend dans la file, au plus trois jours. Agents › Canaux montre combien attendent et la dernière erreur. |
| « Il ne peut pas chercher sur le web » | Le message donne la raison : clé absente ou refusée, connecteur désactivé, mode local uniquement. Plug-ins › Connecteurs › Recherche web, puis « Tester ». |
| Les recherches ne donnent rien | DuckDuckGo ne donne que des définitions. Tavily (clé gratuite) ou votre SearXNG font une vraie recherche. |
| Un skill est « à configurer » | Sa carte dit ce qui manque : programme, clé, système. Relancez OpenLab si vous venez d'installer un programme. |
| Conflit dans un fichier | Il a changé des deux côtés. Les deux versions sont affichées, rien n'est effacé avant votre choix. |
| Dossier de mémoire introuvable | Disque débranché ou dossier déplacé. « Indiquer où il est ». La base garde objectifs et souvenirs. |
