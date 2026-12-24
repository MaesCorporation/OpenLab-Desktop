# OpenLab

Application Electron, React et Node 24. Base SQLite (`node:sqlite`).

## Commandes

- Test ciblé : `npx vitest run <fichier> --reporter=dot 2>&1 | tail -20`
- Types : `npm run typecheck`
- Style : `npm run lint`
- Suite complète : `npm test`, une fois avant la fusion
- Études de référence, sur une application empaquetée : voir le début de `tests/bench/run.mjs`. Vingt questions (`cases.json`, `--tag`, `--file` pour des questions secrètes) ; un modèle seul avec les mêmes pages : `alone.mjs` ; phrases tirées au sort à juger : `sample.mjs` ; tableaux de `RESULTS.md` : `report.mjs`, jamais à la main

Deux tests de `tests/research/calc.test.mjs` demandent le Python du bac à sable : `node scripts/python-runtime.cjs`.

## Repères

- Études : `server/research/` et `src/components/studies/`
  - `research.mjs` : création, déroulement, routes. La classe `Research` reçoit les méthodes des fichiers suivants.
  - `team.mjs` : l'équipe. `prompt.mjs` : ce que lit un membre et l'appel à son modèle. `search.mjs` : recherche et lecture.
  - `calc.mjs` : chiffres calculés. `verify.mjs` : contrôle avec les sources. `review.mjs` : relecture du rapport, phrase par phrase ; `general.mjs` : les phrases sans source ni chiffre (dispensées, comparées ou envoyées à la relecture avec un passage trouvé par le code). `write.mjs` : rapport et fichiers remis ; un changement demandé sur un rapport fini ne touche que la partie nommée (`_aimed`, `_change`).
  - `cover.mjs` : les questions d’une étude et ce qui y répond, décidé par le code (`report.coverage`). La boucle est `_rounds` dans `search.mjs` : un tour, le tableau, puis un tour pour ce qui reste ouvert, un seul appel court à chaque fois. Tours par niveau : `LEVELS` (`common.mjs`). Pour essayer une règle, la rejouer sur de vraies pages enregistrées.
  - `rank.mjs` : tri sans modèle (BM25, date, type de site). `cards.mjs` : fiche d’une source, faite par le code. `edits.mjs` : appliquer seulement les lignes changées.
  - Un message commence toujours par le commun (règles, sujet, sources, notes) et finit par le rôle et la demande : ne rien mettre de variable au début, le cache en dépend. Marques de cache : `server/ai/cache.mjs`.
  - `filing.mjs` : le projet d’une étude et de ses résultats ; un artéfact fait par une étude porte `message_id: markOf(id)`, rien d’autre à dire.
  - `facts.mjs` : les faits d’une étude, faits par le code (table `research_facts`, numéro `F12` jamais redonné, version, versions d’avant dans `before_json`). `settle` met les chiffres à la place des repères `{{fait:F12}}`. Un autre résultat est une petite étude à part (`from_id`), avec sa copie des faits : `report.build.used` dit lesquels il emploie, `deps_json` de quoi un total est fait. Mesure réelle : `tests/bench/results.mjs`, puis `check-results.mjs`.
  - `ticked.mjs` : les résultats cochés au lancement (`use.ticked`). L’étude fait son travail, remet son rapport (étape `hand`) s’il est coché, puis mène chaque autre résultat (étape `result`) : une petite étude `from_id` avec `use.led`, id de l’étape. Une case seule sans rapport : l’étude suit la recette directement (`use.quiet`). `outcomes(id)` : l’état de chacun, pour l’écran et le dernier message. Une recette devient une case par sa place dans `TICKS` (`recipes/index.mjs`) ; elle dit son avancement avec `progress(build)`. `build/budget.mjs` : le budget commun au business plan et à l’Excel financier. Mesure réelle : `tests/bench/ticked.mjs`.
  - `living.mjs` : un fait change (`changeFact`, la suite de l’étude, un point), `_follow` marque les documents qui le disent (`report.living.due`), `updateResult` les change sur place. Le code trouve chaque endroit et refait les totaux ; le modèle ne reçoit que les phrases dont le sens a changé, et n’y met aucun chiffre. `units.mjs` : lire et changer un fichier ligne à ligne, retrouver ce que l’utilisateur a changé. Version d’avant : `asMade` (`facts.mjs`). Mesure : `tests/bench/living.mjs`, sur une copie du profil. Les méthodes de tous ces fichiers vont dans la même classe : jamais deux fois le même nom (un test le vérifie).
  - `library.mjs` : bibliothèque de sources (tables `library_sources`, `library_uses`, FTS5). Seuls les pages web publiques lues et les documents donnés à une étude y entrent ; un document privé ne se lit que dans son projet (`_libraryTitle`). Une source reprise porte `library_id` (-1 : retirée par l’utilisateur). Les études faites pour voir ce qui a changé (`parent_id`) relisent tout. Mesure : `tests/bench/library.mjs`. À ne pas confondre avec `server/storage/library.mjs` (les fichiers).
  - `follow.mjs` : suivre une étude (tâche avec `study_id`, limite obligatoire). Au réveil le code refait les recherches et relit les pages : compte seulement une phrase sur le sujet qui change (sans ses dates), ou une page neuve datée depuis le dernier passage (un moteur ne répond pas deux fois pareil). Rien : aucun appel. Sinon seules les parties qui citent la source sont réécrites, « Ce qui a changé » en tête (écrit par le code), puis `_follow` sans second avis. Mesure réelle : `tests/bench/follow.mjs`.
  - `sources/` : les bases consultées en plus du web, un fichier par base, trouvé tout seul. En ajouter une : son fichier et sa réponse enregistrée dans `tests/research/sources/`. `index.mjs` : choix, délais, pannes, réglages.
  - `able.mjs` : ce qu’un membre reçoit (recherches, taille des extraits), selon ce que son modèle sait faire (`server/ai/ability.mjs`) et ce qu’on a vu de lui pendant l’étude ; jamais selon « local ou en ligne ». `seek.mjs` : un spécialiste cherche lui-même (`study_search`, `study_read`), `private.mjs` : rien des documents de l’utilisateur ne part dans une recherche. `moderate.mjs` : l’orchestrateur modère, seulement avec `orchestrator = 'model'` et deux spécialistes.
  - `trades.mjs` : les sites de référence, les contrôles et la liste d’un spécialiste (`first`, `proofs`, `review` dans `specialists/`) ; `proofs.mjs` : ce que le code recalcule ou reconnaît. Rien n’est corrigé, tout est dit dans le rapport. Examens : `tests/bench/exams.json`, à relire par l’utilisateur ; comparer deux dossiers de mesure : `versus.mjs`.
  - `human.mjs` : un moteur demande une vérification humaine : l’utilisateur choisit (`report.human`), jamais de bascule seule. La recherche web d’une étude passe toujours par `this._webOf(id)`. Une base n’est dite interrogée que selon `state` (`answered`, `failed`, `unsent`), donné par `Bases.search`. Un serveur MCP trouvé n’est appelé que par `testServer` (clic « Tester »).
  - Essais de l’application construite sans réseau : `OPENLAB_CATALOG_URL` (profil de test seulement) remplace les catalogues publics, voir `tests/e2e/studies-specialists.test.mjs`.
  - `text.mjs` : textes, citations, page du rapport. `common.mjs` : petites aides partagées. `roles.mjs` : les rôles.
  - `recipes/` : une recette par sorte de résultat, un fichier chacune (contrat en tête de `recipes/index.mjs`). `build/` : ce qu’elles partagent (étapes, sommaire, fiche, gabarit, essai de la page). Taux de prototypes qui s’affichent : `tests/bench/prototype.mjs` ; rapport de dix parties : `tests/bench/run.mjs --case detailed`. Dernières mesures : `tests/bench/recipes.json`.
  - `build/application/` : l’application complète. `sheet.mjs` (fiche, noms sûrs), `skeleton.mjs` et `template/` (tout ce que le code écrit), `modules.mjs` (les seuls fichiers d’un modèle, `business/`, un contrat chacun), `make.mjs` (déroulement, corrections, reprise), `inside.mjs` (ce qui tourne dans la boîte), `application.mjs` (dossier, boîte, serveur, fenêtre), `journey.mjs` (essai dans une vraie fenêtre : `electron/app-pages.cjs`), `docs.mjs` (niveau et documents, par le code). Règles courantes : `forms.mjs` (formes strictes, vérifiées nom par nom et dites en mots), `cases.mjs` (exemples calculés par le code, bords compris, et contradictions), `template/server/forms.mjs` (leur exécution) ; pour le reste, les exemples de la fiche jugent le fichier du modèle, qui ne peut pas les changer. `level.mjs` : pas à pas, plus souple ou libre, selon le contexte ouvert et un court essai, jamais selon un nom ; `free.mjs` : tout est du modèle, plusieurs fichiers par étape, et l’accueil du niveau souple ; `map.mjs` : la carte `openlab.json` qu’il remet (où se trouve chaque champ, dans ses mots) ; `proof-free.mjs` : preuve à travers la carte, avec des valeurs d’OpenLab et des exemples que le modèle n’a pas vus ; `proof.mjs` : preuve de l’extérieur sur l’ossature. Une phrase changée par la personne est relue (`rereadSheet`) et remontrée avant la construction. Les tests du gabarit s’appellent `template/tests/x.mjs`, sans `.test` : l’empaquetage les ôterait. Mesure : `tests/bench/application.mjs`.
  - `recipe-file.mjs` : recettes partagées (donnée seule : format, refus, le seul constructeur, retrait des données d’une étude) ; `my-recipes.mjs` : « Mes recettes », table `research_recipes`. Étude avec `use.recipe.shared` (sa copie) : aucun outil, textes du fichier présentés comme des données.
  - `specialists/` : le catalogue, un fichier par spécialiste. `card.mjs` : ce qu’une fiche peut contenir. `advice.mjs` : proposer l’équipe, poser trois questions au plus (`use.precise`), proposer un skill et un serveur MCP (`extras` ; à l’écran, `Extras.tsx`). Seul `_given` (`team.mjs`) attache un skill ou un serveur : jamais une fiche ni une recette. Ce que sait faire un modèle : `canOf`. `mine.mjs` : « Mes spécialistes », leurs documents et l’essai.
- Tokens et coût : `server/ai/usage.mjs`, table `usage_logs`. Ceux d'une étude : champ `measure` de l'étude.
- Réseau : recherche, lecture de pages et outils passent toujours par `guardedRequest` (`server/security/netguard.mjs`). Seuls les appels aux modèles ont leur propre chemin (`server/ai/router.mjs`).
- Fichiers produits : `server/files/write.mjs`
- Artéfacts : `server/artifact/`
- Migrations : `server/db.mjs` et les `schema.mjs`. Prendre le prochain numéro libre.

## Règles

- Lire seulement les fichiers utiles au travail en cours, par morceaux
- Textes en français et en anglais : `tr()` côté serveur, `tx()` côté interface
- Ne jamais modifier une migration publiée
- Un modèle n'écrit jamais une source : OpenLab la numérote
- Ni dépendance ni refonte hors du sujet
- `prettier --check` avant de formater : ne pas reformater un fichier qui ne l'était pas
