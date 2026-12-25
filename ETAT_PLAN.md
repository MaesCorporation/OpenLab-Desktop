# État du plan Études

## Questions pour vous
- Je pousse les commits de la branche `etudes-plan` sur la PR 33 ? Rien n'a été envoyé.
- Lot G (gros modèles gratuits) : je n'ai pas la clé OpenRouter dans mon environnement, et l'accès à la conversation où elle avait été donnée m'a été refusé. Je n'ai pas cherché à contourner. Pour le lancer : mettre la clé dans `OPENLAB_BENCH_KEY`, puis
  `node tests/bench/grands.mjs --from OpenLab-captures/bench/deep/C1 --out OpenLab-captures/bench/grands/p1 --model z-ai/glm-5.3:free --model nvidia/nemotron-3-ultra-550b-a55b:free` (16 requêtes), et la même chose avec `C2` et `p2`.

## Fait
- **Accueil et lancement** : un champ, trois entrées, questions du modèle, une ligne « Qui fait le travail », panneau à droite. Fichiers : `src/components/studies/` `entries.ts`, `Start.tsx`, `WhoWorks.tsx`, `Advice.tsx`, `NewStudy.tsx` (`start`). Captures : `node tests/bench/screens.mjs`.
- **A, Atelier** : « Corriger » et « C'est voulu » sur la fiche et après la construction, 3 essais au plus, ancienne version gardée ; changement en une phrase. `build/application/mend.mjs`, `_regard` (`build.mjs`), `Gaps.tsx`.
- **P et S** : Product Manager (proposé, ajouté d'un clic), Contradicteur et Testeur débutant (`readers.mjs`), correction unique d'une faute trouvée par le code (`_tradeFix`, `trades.mjs`), spécialiste proposé seulement s'il apporte quelque chose.
- **T et E** : coût par membre et par étape, bilan d'une page par le code (`bilan.mjs`, migration 42).
- **B** : rédacteur unique (`_solo`, `write.mjs`), en option tant que le banc n'a pas parlé.
- **C** : Le Projet, étude puis business plan puis présentation, un clic par étape (`path.mjs`, `Path.tsx`).

## Mesuré
- `tests/bench/RESULTS.md` (dernière partie), `TOKENS.md`, `PARCOURS.md`.
- Atelier : défaut (51 cas cachés sur 54 contre 25). Deep Search : défaut inchangé. Rédacteur unique : dans le code (`use.solo`), sans bouton.

## Reste
- G : gros modèles gratuits, voir la question ci-dessus.
- S : banc avec et sans spécialistes sur des questions que le modèle seul rate. Pas fait.
- T : un petit modèle pour chercher, un gros pour écrire. Pas mesuré.
- Contradicteur : son effet seul n'est pas mesuré, seulement mêlé au modèle de 20B.
- « Budget » : quand la fiche n'a pas de limite par catégorie, « Corriger » n'y arrive pas. Piste : proposer le champ manquant.
- Deep Search : comprendre pourquoi un appel sur les pages trouve plus de faits que l'équipe.

## Pièges
- Toutes les méthodes de `Research` sont dans la même classe : jamais deux fois le même nom.
- `new-study-button` est sous « Plus » et ouvre l'ancien écran complet : les essais s'en servent, et les réglages fins (réflexion, skill, MCP) n'existent que là.
- `C'est voulu` recalcule la complétude tout de suite, mais le README de l'archive déjà remise ne change qu'à la prochaine construction.
- Un modèle ne peut pas interrompre Deep Search pour poser une question : cela n'existe pas. Ce qu'il suppose est écrit dans le bilan.
