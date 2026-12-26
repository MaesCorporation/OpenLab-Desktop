# Carte des Études, 26 décembre 2026

**Trois entrées, un socle** (`entries.ts`, `Start.tsx`). L'Atelier : application, site, prototype. Deep Search : rapport, comparatif, données. Le Projet : étude, puis business plan, présentation, prototype (`path.mjs`).

| Ce que demande le plan | Ce qui existe | Écart comblé ici |
| --- | --- | --- |
| Registre des faits et sources | `research_facts`, `research_sources`, version et passage (`facts.mjs`) | aucun, pas de nouvelle table |
| Journal | `research_events` (étude), `usage_logs` avec `study_part` (chaque appel) | aucun |
| Reprise, annulation, budgets | étapes dans `steps_json`, plafonds de temps et d'argent, réserve pour écrire (`research.mjs`) | aucun |
| Dépendances livrable → faits | `report.build.used`, `deps_json`, `living.mjs` | aucun |
| Recettes | `recipes/`, contrat en tête de `index.mjs` | aucun |
| Un seul producteur | `_solo` (`write.mjs`), un codeur (`make.mjs`) | l'agent choisi produit vraiment |
| Orchestration | ordre fixe ; le chef était un modèle dès deux agents | code seul, modèle, ou hybride (recommandé) : le modèle propose, `planFrom` vérifie, le code garde le reste |
| Montage choisi une seule fois | réparti entre l'écran et les recettes | `route.mjs`, table unique et versionnée |
| Rôle d'un agent personnel | seulement « Chercher », rédacteur, codeur | Chercher, Produire, Relire, Conseiller |
| Spécialistes admis | un apport suffisait, sans limite | deux apports propres, sinon « angle de recherche » ; trois proposés au plus |
| Capacités sondées | contexte et outils annoncés ; essai de code (`level.mjs`) | quatre micro-essais datés et gardés (`server/ai/probe.mjs`) |
| Vue finale | état de chaque résultat (`outcomes`) | vérifié, partiel, bloqué, compté sur le total de départ |
| Vérificateurs | citations (`review.mjs`), sommes (`proofs.mjs`), entre livrables (`cross.mjs`), rendu, parcours, persistance | un défaut planté pour chacun |
| Outils externes | serveurs et skills à empreinte | la définition des outils d'un serveur MCP aussi |

**Où le code contredit le plan.** Le mode local global existe et l'utilisateur l'active lui-même ; aucune étude ne l'ajoute. Le modérateur, le débat et le juge sont déjà éteints par défaut.
