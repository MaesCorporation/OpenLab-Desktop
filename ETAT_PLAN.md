# État du plan Études

## Questions pour vous
- Je pousse les commits de la branche `etudes-plan` sur la PR 33 ? Rien n'a été envoyé.

## Fait
- **Accueil et lancement** : un champ, trois entrées, questions du modèle, une ligne « Qui fait le travail », panneau à droite. Fichiers : `src/components/studies/` `entries.ts`, `Start.tsx`, `WhoWorks.tsx`, `Advice.tsx`, `NewStudy.tsx` (`start`). Captures : `node tests/bench/screens.mjs`.
- **A, Atelier** : « Corriger » et « C'est voulu » sur la fiche et après la construction, 3 essais au plus, ancienne version gardée ; changement en une phrase. `build/application/mend.mjs`, `_regard` (`build.mjs`), `Gaps.tsx`.
- **P et S** : Product Manager (proposé, ajouté d'un clic), Contradicteur et Testeur débutant (`readers.mjs`), correction unique d'une faute trouvée par le code (`_tradeFix`, `trades.mjs`), spécialiste proposé seulement s'il apporte quelque chose.
- **T et E** : coût par membre et par étape, bilan d'une page par le code (`bilan.mjs`, migration 42).
- **B** : rédacteur unique (`_solo`, `write.mjs`), en option tant que le banc n'a pas parlé.
- **C** : Le Projet, étude puis business plan puis présentation, un clic par étape (`path.mjs`, `Path.tsx`).

## Reste
- Parcours réels : `tests/bench/parcours.mjs`. Bancs : `atelier.mjs`, `run.mjs --solo`, puis `TOKENS.md`, `MODELES.md`.

## Pièges
- Toutes les méthodes de `Research` sont dans la même classe : jamais deux fois le même nom.
- `new-study-button` est sous « Plus » et ouvre l'ancien écran complet : les essais s'en servent, et les réglages fins (réflexion, skill, MCP) n'existent que là.
- `C'est voulu` recalcule la complétude tout de suite, mais le README de l'archive déjà remise ne change qu'à la prochaine construction.
- Un modèle ne peut pas interrompre Deep Search pour poser une question : cela n'existe pas. Ce qu'il suppose est écrit dans le bilan.
