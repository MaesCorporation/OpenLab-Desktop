# Abonnements : Claude, ChatGPT, Gemini

OpenLab parle au **programme officiel** de chaque marque, non modifié, par le protocole ACP v1. Le programme garde lui-même sa connexion. OpenLab ne voit ni mot de passe, ni jeton.

## Conditions officielles, lues le 30 décembre 2026

| | Ce qu'elles disent | Dans OpenLab |
|---|---|---|
| **Gemini** (Antigravity) | Une fenêtre d'une autre marque est permise par `agy acp`, si une personne pilote. Interdit : servir de moteur à un agent autonome, copier les jetons. ([conditions](https://antigravity.google/terms), [réponse de Google](https://github.com/google-antigravity/antigravity-cli/issues/1493)) | Proposé, dans vos discussions seulement |
| **ChatGPT** (Codex) | La connexion par `codex app-server` reste permise à une application locale ou open source. Elle n'a jamais été permise à un service commercial ou hébergé. OpenAI conseille de passer à « Sign in with ChatGPT ». ([page](https://developers.openai.com/codex/app-server)) | Proposé, dans vos discussions seulement |
| **Claude** (Claude Code) | « Anthropic does not permit third-party developers to offer Claude.ai login into their own applications ». Lancer Claude Code dans un produit demande d'accepter les conditions commerciales. ([page](https://code.claude.com/docs/en/legal-and-compliance)) | **Indisponible**, avec cette raison à l'écran. Claude marche avec une clé API |

**À décider par le propriétaire du projet :** demander l'accord d'Anthropic ([contact](https://www.anthropic.com/contact-sales)). Si OpenLab devient payant ou hébergé, refaire le point pour ChatGPT.

## Versions et empreintes

| Programme | Version | Source | Contrôle |
|---|---|---|---|
| Codex | 0.180.0 (148 à 173 Mo) | registry.npmjs.org, publié par OpenAI | SHA-512 fixé dans `server/subscriptions/catalog.mjs`, un par système |
| codex-acp | 2.18.0 (0,5 Mo, Apache-2.0) | registry.npmjs.org, agentclientprotocol | SHA-512 fixé |
| Antigravity CLI | la dernière | manifeste de l'installateur officiel de Google | SHA-512 du manifeste (non signé par Google) |

Rien n'est dans l'installateur d'OpenLab : tout est téléchargé après un clic, dans les données d'OpenLab, sans droit d'administrateur ni changement du `PATH`.

## Ce qui protège

- Aucune clé API n'est donnée au programme : son environnement est une liste blanche. Un Codex connecté avec une clé API est refusé.
- Quota épuisé ou connexion expirée : c'est dit. Aucune API payante ne prend la place.
- Jamais pour un agent, une tâche, un téléphone.
- Les demandes du programme passent par les règles de la discussion : Plan ne change rien, Demander montre une carte, Auto reste dans le dossier.

## Limites

- Pièces jointes, « Réponse vérifiée » et outils d'OpenLab (mémoire, navigateur, skills) ne passent pas encore par un abonnement.
- Serveurs MCP : seuls ceux d'Internet, sans clé, sont transmis. Les serveurs locaux tournent dans une boîte d'OpenLab que l'autre programme ne remettrait pas.
- Dans son dossier, Codex agit dans sa propre cage, sans demander pour chaque fichier, même en mode Demander.

## À tester sur la machine

1. Choix du modèle › **Abonnements** › ChatGPT › « Installer et connecter ». La page de ChatGPT s'ouvre dans le navigateur.
2. Revenir : l'état passe à « Prêt », les modèles du compte apparaissent.
3. Discussion : poser deux questions de suite. La deuxième se souvient de la première.
4. Code : ouvrir un dossier, demander un petit fichier. Il apparaît dans « Changements ».
5. Fermer OpenLab, rouvrir, continuer la même discussion.
6. Paramètres › Utilisation : les tokens sont dans « abonnement », coût 0.
7. Refaire 1 à 5 avec Gemini. Le téléchargement de Google n'a pas pu être essayé en cloud.
8. Sous Windows : vérifier qu'aucune fenêtre noire ne s'ouvre.
