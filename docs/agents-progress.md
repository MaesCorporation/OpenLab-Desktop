# Agents visibles, mémoire Markdown, messageries : suivi des phases 9 à 18

Suite de `docs/proactive-progress.md` (phases 0 à 8). Une section par phase : ce qui est fait, les décisions, ce qui est vérifié et comment.

## Phase 9 — Navigation et fondation visuelle

- Barre latérale : Agents, Activité, Projets, Tâches, Artéfacts, Mémoire, Design, Plug-ins. Largeur réglable à la souris ou au clavier, repli en barre d'icônes avec noms au survol. Les deux choix sont retenus.
- En bas : une ligne de coût, une ligne d'état (local ou en ligne, modèle, pause). Le détail s'ouvre au clic.
- `Ctrl+K` : aller partout, créer, mettre en pause, chercher dans les conversations.
- Raccourcis ajoutés, modifiables comme les autres : Agents `Ctrl+Maj+A`, Activité `Ctrl+Maj+I`, Mémoire `Ctrl+Maj+M`, pause `Ctrl+Maj+P`.
- Conversations épinglables. Épingler ne change pas la date.
- `src/components/ui.tsx` : en-tête d'écran, onglets, état vide, boutons, champs. Jetons ajoutés dans `src/index.css` : rayons et couleur du focus. Le focus est visible partout, les animations se coupent si le système le demande.

Inventaire avant refonte : huit écrans avec chacun son en-tête, quatre styles d'onglets, six formes d'état vide, trois définitions de champ de saisie (`field`), des boutons principaux recopiés dans quinze fichiers. Les en-têtes sont unifiés ici, le reste en phase 16.

Renommages : « Objectifs et mémoire » devient « Mémoire », « Tâches planifiées » devient « Tâches ». Aucune fonction retirée.

Vérifié : `tests/e2e/interface.test.mjs` sur l'application Windows construite (navigation, clavier, 900, 1280 et 1600 px, clair et sombre).
