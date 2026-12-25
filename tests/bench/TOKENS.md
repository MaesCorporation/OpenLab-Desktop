# Où vont les tokens

25 décembre 2026, modèle local de 9 milliards de paramètres. Entrée et sortie additionnées, cache compris.

## Par montage et par résultat obtenu

| Montage | Tokens | Résultat | Tokens par résultat |
| --- | --: | --: | --: |
| Deep Search, un appel sur les pages de l’équipe (recherche comprise) | 131 075 | 44 faits sur 54 | 2 979 |
| Deep Search, rédacteur unique | 241 359 | 38 faits sur 54 | 6 352 |
| Deep Search, équipe (défaut) | 263 286 | 36 faits sur 54 | 7 314 |
| Atelier, fiche sans correction | 134 657 | 25 cas cachés sur 54 | 5 386 |
| Atelier, chaque écart corrigé | 178 914 | 51 cas cachés sur 54 | 3 508 |

Deep Search : 8 questions, 2 passages. Atelier : 6 demandes, 2 passages, fiche seulement, sans la construction.

## Par rôle, équipe Deep Search (16 études)

| Qui, étape | Appels | Lus | Écrits | Part |
| --- | --: | --: | --: | --: |
| Rédacteur, rédaction | 48 | 94 208 | 13 533 | 41 % |
| Vérificateur, relecture | 27 | 57 896 | 1 078 | 22 % |
| Chercheur, recherche | 36 | 42 543 | 8 547 | 19 % |
| Rédacteur, calcul | 12 | 23 577 | 7 754 | 12 % |
| Chercheur, hors étape | 6 | 9 932 | 4 218 | 5 % |

## Les trois plus gros postes

1. **La rédaction en trois appels** : chacun relit les mêmes sources. Le rédacteur unique la ramène à un appel. Il n’est pas devenu le défaut : voir `RESULTS.md`.
2. **La relecture phrase par phrase** : gardée, c’est elle qui dit ce qui est prouvé.
3. **La recherche** : gardée.

**Retiré** : la recherche d’un cas qui casse le code, par le contradicteur (5 lectures, rien trouvé). **Évité** : la correction d’une règle est d’abord cherchée par le code, sans appel. Le même banc coûtait 262 607 tokens avant, pour 46 cas réussis. **Pas essayé** : un petit modèle pour chercher et un gros pour écrire.
