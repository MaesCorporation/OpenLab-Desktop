# Reprise : mission « spécialistes »
- Fait : étape 1 (deuxième lecture plus large pour les phrases refusées, `review.mjs`) : fausses marques 24 → 7 sur E1+E2, les 4 fausses restent marquées.
- À faire : 2 (`tests/bench/juge.json`, `juge.mjs`), 3, 4, 5, mesure finale (8 + 4 questions, 2 passages), suite complète.
- Clé OpenRouter : absente de l'environnement (`OPENLAB_BENCH_KEY`) ; je ne la cherche pas ailleurs.
- Rejouer l'étape 1 : `node OpenLab-captures/seconde.mjs <modèle local de 9B> E1 E2` (Ollama : `bash OpenLab-captures/bench/specialistes/ollama-start.sh`).
- Commande suivante : `node tests/bench/juge.mjs --url http://127.0.0.1:11611 --model <local>`
