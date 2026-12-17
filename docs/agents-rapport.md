# Agents et refonte (phases 9 à 18) : rapport final

17 décembre 2026, version 1.1.0. Guide et dépannage : [agents-guide.md](agents-guide.md). Suivi : [agents-progress.md](agents-progress.md).

## Fait

- **Agents** : mission, modèle, mémoire, outils, dossiers, budget, tâches. Créés depuis la barre latérale, discussions dans Récents.
- **Mémoire en Markdown** : modifiable à la main, fusionnée ligne par ligne, avec retour à la base seule.
- **Activité** : accords, souvenirs proposés, travaux, historique, autorisations, santé.
- **Messageries** : Telegram, Discord, Slack, WhatsApp officiel. Toutes désactivées au départ.
- **Initiative** : trois niveaux, raison affichée, plafonds par jour, « Moins souvent ».
- **Création sur une page** : nom, mission, modèle, initiative. Le reste est dans « Personnaliser ». Outils et skills limités à ce que demande la mission.
- **Modèles locaux d'abord**, avec l'état de chaque serveur. « Sur cet ordinateur seulement » vaut aussi pour le modèle de secours.
- **Écrans refaits** : projets, tâches, artéfacts, design, plug-ins, paramètres, premier lancement, téléphone relié.
- **Mise à jour guidée**, aide dans l'application, revue de sécurité (`SECURITY_MODEL.md`, 5.9).

## Réellement testé

- 503 tests automatiques, et 58 tests dans l'application construite, sous Windows, macOS et Linux (GitHub Actions).
- Les 15 scénarios du plan : `tests/proactive/acceptance.test.mjs` (2 à 13 et 15), `tests/e2e/agents.test.mjs` (1), `tests/e2e/quality.test.mjs` (14).
- Tous les écrans en clair et en sombre à 640 (zoom 200 %), 900, 1280 et 1600 px : noms, contrastes, taille des cibles, débordements.
- Création d'un agent, discussion et tâche avec de vrais modèles locaux, depuis l'application construite : Ollama (`qwen3.5:4b`) et llama.cpp (`llama-server`, LFM3-VL 2B). Rien n'est parti en ligne, coût nul.
- Mise à jour d'une copie d'une vraie base 1.0.1 : aucune ligne perdue, base intacte.
- Vitesse sur le PC de développement : démarrage 1,7 s, changement d'écran 23 ms au plus, palette 16 ms au plus, recherche 37 ms au plus, avec peu de données.

## Testé avec de faux services seulement

- Telegram, Discord, Slack, WhatsApp. Aucun vrai compte n'a servi.
- La qualité du tri et des initiatives avec de vrais modèles n'est pas mesurée : les tests automatiques utilisent un faux modèle.

## À faire à la main

- Relier chaque messagerie avec son propre compte.
- Installer avec `OpenLab-Setup-1.1.0-x64.exe` : il est construit par GitHub, pas essayé à la main.
- Essayer macOS et Linux à la main : l'application y est testée par GitHub, pas par une personne. Essayer un lecteur d'écran.
- Fusionner la branche `visionneuse` : des conflits sont probables dans la zone de saisie.

## Risques

- **WhatsApp** : ses conditions n'autorisent les assistants généralistes que dans certains pays, et Meta facture au-delà de 1 000 messages par mois.
- Les fichiers de mémoire ne sont pas chiffrés.
- L'application n'est pas signée : Windows affiche un avertissement.
- Une ancienne version n'ouvre plus la base après la mise à jour. La copie `pre-v18` permet de revenir.
- Deux versions d'OpenLab ne s'ouvrent pas ensemble. À partir de celle-ci, OpenLab demande laquelle garder.
- Signal et Matrix ne sont pas faits.
