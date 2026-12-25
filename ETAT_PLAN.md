# État du plan Études

## Questions pour vous
- Je pousse les commits de la branche `etudes-plan` sur la PR 33 ? Rien n'a été envoyé.

## Accueil (D, première partie)
- Fait : un champ, deux entrées (L'Atelier, Deep Search) proposées d'après les mots, puis « Lancer ». 2 clics. Le reste est sous « Options » et « Plus ». La liste dit l'entrée de chaque étude.
- Reste : « Le Projet », affiché quand le lot C marche.
- Fichiers : `src/components/studies/entries.ts`, `Start.tsx`, `StudiesView.tsx`, `NewStudy.tsx` (`start`). Captures : `tests/bench/screens.mjs`.
- Piège : `new-study-button` est sous « Plus » et ouvre l'ancien écran complet, que les essais utilisent.
