# Reprise
- Branche `feat/1.3-harness-refonte`, PR brouillon #35. Terminés : 0, 1, 1 bis, 4d-1, 4d-2, 5, 2a, 3a, 4a, 4b, 6, 3b, 7a, 7b, 2b, 4c, 4e, 8 (simulé), Bibliothèque, jalons 1 et 2.
- Base de tests : 5 échecs connus de la machine cloud (Node 22 au lieu du Node embarqué : `sandbox`, `skills/packages`), rien d'autre.
- Venice : solde du compte épuisé (erreur 402) après environ 1,7 $ : plus aucun appel payant, suite en simulé.
- CodeQL : le constat du terminal (`server/harness/shell.mjs`) est accepté par le propriétaire le 30 décembre 2026, pour cette seule ligne.
- Lot 9 fait : brouillon privé `1.3.0-essai-final-2`.
- Duel fait (`docs/BANC.md`) : OpenLab 12/12, Pi 11/12, OpenCode 11/12. OpenLab y écrivait 1,75 fois plus que Pi : boucle stricte corrigée (outil `edit`, une phrase courte, une vérification, fin sans commande). Mesures en cours avec Qwen 3.5 9B, puis Aider Polyglot dans Harbor (`scripts/bench/neutral`).
- Test neutre (Aider Polyglot dans Harbor, 9B, 10 exercices jamais vus) : OpenLab, Pi et OpenCode 3/10 chacun. Bilan lisible : `docs/BILAN.md`. Comparaison avant/après sur 24 tâches faite (`docs/BILAN.md`). En cours : SWE-bench Verified, 15 projets, sur les machines de GitHub (`.github/workflows/banc.yml`). Brouillon privé `1.3.0-essai-final-3` : il remplace `-final-2`, dont l'aperçu de Code est blanc.
- Deuxième série : OpenLab 11, Pi 5, OpenCode 5 sur 15. Attaques au hasard (`tests/providers/chaos*.mjs`, `tests/features/keeps.test.mjs`) : une vingtaine de défauts corrigés. Brouillon privé suivant : `1.3.0-essai-final-4`, moteur gelé ensuite. Puis troisième série (tâches 31 à 45).
- Suite : essais sur la machine (`docs/ESSAI.md`, `docs/ABONNEMENTS.md`).
