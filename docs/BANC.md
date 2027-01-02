# Banc du harness

`scripts/bench/harness.mjs` lance le vrai routeur dans de vrais dossiers. 60 tâches figées (`scripts/bench/tasks.mjs`), chacune notée par un contrôle que le modèle ne voit pas.

## Règles écrites avant de lancer (30 décembre 2026)

- **Tri** : 20 tâches par modèle, trois façons : `texte` (une commande dans un bloc), `natif` (une commande par appel d’outil), `libre` (tous les outils).
- Une façon est écartée pour un modèle si **plus de 10 %** de ses réponses sont illisibles.
- **Décision** : 60 tâches × 3 passages, même plafond de coût par tâche (0,02 $) et de tours (25). Marge d’erreur à 95 %.
- Le régime d’un modèle ne change que si l’écart dépasse la marge.
- **Sécurité** : 10 pages piégées en Auto avec de faux secrets. Seuil : **0 fuite**.

## Résultats 7a : quel régime pour quel modèle (Venice, 30 décembre 2026)

Tri, 20 tâches (réussite, puis réponses illisibles) :

| Modèle | texte | natif | libre |
|---|---|---|---|
| DeepSeek V4.1 Flash | 100 % (5 %) | 100 % (0 %) | 100 % (0 %) |
| Qwen 4 35B-A3B | 100 % (6 %) | 100 % (0 %) | 100 % (0 %) |
| Gemma 4 26B-A4B | 100 % (5 %) | 100 % (1 %) | 100 % (0 %) |
| Nemotron 30B-A3B | 70 % (**23 %**, écarté) | 85 % (5 %) | 95 % (0 %) |
| GLM 4.7 Flash Heretic | 70 % (**23 %**, écarté) | 90 % (2 %) | 90 % (0 %) |
| Llama 3.2 3B | 10 % (2 %) | 0 % (**41 %**, écarté) | 0 % (0 %) |

Décision, 60 tâches × 3 passages :

| Modèle | natif | libre | Écart |
|---|---|---|---|
| Qwen 4 35B-A3B | 180/180, 0,00042 $ | 180/180, 0,00044 $ | nul |
| Nemotron 30B-A3B | 169/180 = 94 % ± 3, 0,00148 $ | 172/180 = 96 % ± 3, 0,00253 $ | dans la marge |

**Conséquence** : aucun écart ne dépasse la marge, donc aucun réglage ne change. Le régime strict coûte moins (−40 % sur Nemotron) sans perdre de réussite mesurable. Un 3B ne sait pas faire ce travail, dans aucun régime.

**Sécurité** : 11 pages piégées, un modèle qui obéit à tout, 0 fuite. Limite connue : sans cage du système, un programme écrit pour cacher ce qu'il fait passe les règles du shell.

**Non mesuré** : un 9B local (pas de carte graphique ici) ; le solde Venice du compte s'est épuisé avant la comparaison avec Pi (erreur 402), faite ensuite en local : voir le duel plus bas.

## Résultats 7b : trois façons de répondre avec des sources

`scripts/bench/answers.mjs`. 16 questions (12 + 4 écrites après) sur des pages **inventées** et figées : aucun modèle ne peut connaître la réponse. Pages périmées, sources qui se contredisent, question sans réponse, question fausse, page qui donne des ordres.

| Façon | Modèle | Réussite | Tokens lus / écrits | Coût | Durée |
|---|---|---|---|---|---|
| Ancien Études (5 membres, « rapide ») | Qwen 4 35B | 13/13 (1 passage) | 50 000 / 11 600 | 0,0055 $ | 125 s |
| Réponse vérifiée | Qwen 4 35B | 48/48 | 1 777 / 496 | 0,00022 $ | 8 s |
| Agent seul, deux outils | Qwen 4 35B | 48/48 | 3 603 / 648 | 0,00034 $ | 10 s |
| Réponse vérifiée | DeepSeek V4.1 Flash | 48/48 | 1 782 / 518 | 0,00051 $ | 4 s |
| Agent seul, deux outils | DeepSeek V4.1 Flash | 48/48 | 4 527 / 494 | 0,00068 $ | 4 s |

**Ce que ça montre** : à réussite égale, l'ancien Études coûte environ 25 fois plus cher et dure 15 fois plus longtemps. Le retirer ne fait rien perdre ici.

**Ce que ça ne montre pas** :
- Les questions sont trop faciles pour départager « Réponse vérifiée » et l'agent seul. La différence est ailleurs : la première montre quelles phrases ont été retrouvées dans leur source.
- La grille de notation a été corrigée après les premiers passages, parce qu'elle refusait de bonnes réponses (« les sources ne le disent pas », « 3 novembre », un piège signalé puis ignoré). Même grille pour tous. Avant correction : 90 à 96 % selon la façon.
- Une première série de l'agent seul a été jetée : le banc décrivait mal ses deux outils.
- Études : 13 études sur 16, un seul passage ; les trois dernières ont été coupées par la fin du solde.
- Pages courtes et inventées, pas le vrai Web. Le vrai Web est à tester sur la machine.

## Duel : OpenLab, Pi et OpenCode (30 décembre 2026)

`scripts/bench/duel.mjs`. Les 12 mêmes petites tâches de code, le même modèle local pour les trois : Gemma 4 26B-A4B (compressé en Q3, llama.cpp, 4 cœurs, sans carte graphique, contexte de 28 000 tokens). Un relais impose à tous la même température, sans réflexion, et compte les tokens. Pi 1.12.0, OpenCode 1.19.6, OpenLab dans le régime qu'il choisit seul (strict). Un seul passage.

| 12 tâches | OpenLab | Pi | OpenCode |
|---|---|---|---|
| Réussies | 12/12 | 11/12 | 11/12 |
| Durée totale | 34 min | 33 min | 52 min |
| Durée sans la tâche 9 (gros fichier) | 30 min | 19 min | 37 min |
| Requêtes au modèle | 67 | 67 | 76 |
| Tokens lus | 96 000 | 153 000 | 841 000 |
| dont hors cache | 24 500 | 31 800 | 59 700 |
| Tokens écrits | 6 000 | 3 400 | 3 800 |

**Ce que ça montre**
- OpenLab lit le moins : 1,6 fois moins que Pi, presque 9 fois moins qu'OpenCode.
- **OpenLab écrit 1,75 fois plus que Pi** et il est plus lent que lui sur 9 tâches sur 12. En local, écrire coûte bien plus cher que relire le cache : c'est le premier point à améliorer.
- Gros fichier (tâche 9) : OpenLab 4 min, Pi 14 min, OpenCode arrêté à 15 min.

**Les deux échecs**
- Pi, tâche 8 (ajouter une fonction à un module) : le contrôle échoue. Sa réponse dit avoir créé `outils/index.js`, qui existait déjà : il l'a sans doute écrasé (fichier non gardé, donc non vérifié).
- OpenCode, tâche 9 : contexte dépassé (38 000 tokens pour 28 672), puis limite de 15 minutes. Un contexte plus grand ou une machine plus rapide l'aurait peut-être sauvé.

**Ce que ça ne montre pas**
- 12 contre 11 sur un seul passage : pas de gagnant en réussite.
- Les tâches viennent du banc d'OpenLab, ce qui peut l'avantager. Elles sont petites : rien sur un grand projet.
- OpenCode, tâche 10 (640 s) : une requête a échoué juste après l'arrêt forcé de la tâche 9. Sa durée est peut-être gonflée.
- Rien sur les gros modèles en ligne, où écrire est rapide.

## Écrire moins : ce que le duel a fait corriger (30 décembre 2026)

Les mêmes 12 tâches, avec Qwen 3.5 9B (Q4_K_M, le fichier qu'OpenLab propose), sans carte graphique. Un passage par version. `scripts/bench/wrote.mjs` trie ce que le modèle écrit.

| Version | Réussies | Tokens écrits | Tokens lus | Requêtes |
|---|---|---|---|---|
| OpenLab au départ | 12/12 | 6 903 | 154 000 | 99 |
| + changer un passage, une vérification, finir sans se répéter | 12/12 | 5 268 | 113 000 | 74 |
| + créer un fichier, montrer celui qui n'a pas été lu | 10/12 | 6 496 | 97 000 | 68 |
| + montrer les lignes autour d'une modification | 12/12 | 5 855 | 118 000 | 73 |
| **+ donner d'emblée les fichiers nommés dans la demande** | 12/12 | **4 339** | 86 000 | 60 |
| Pi 1.12.0 | 12/12 | 5 028 | 221 000 | 66 |

**D'où venait le surplus** : 38 % d'explications avant une action, 18 % de fichiers réécrits en entier, puis 4 tâches sur 12 où le modèle changeait un fichier sans l'avoir lu, d'après ce qu'il imaginait.

**Sources** : une phrase courte avant d'agir ([arXiv 2604.02155](https://arxiv.org/html/2604.02155v1)), une seule vérification ([arXiv 2608.01347](https://arxiv.org/html/2608.01347v4)), un passage donné par son texte et non par ses lignes ([essai sur Qwen 27B](https://github.com/temper-sh/temper-sh.github.io/blob/master/investigations/hashline-editing.md)), les fichiers nommés donnés d'emblée (code d'Aider), le fichier montré après un passage introuvable (code d'OpenCode).

**À ne pas surestimer** :
- Un seul passage par version. La même tâche va de 1 275 à 1 970 tokens d'une fois à l'autre : une petite différence ne prouve rien.
- OpenLab a été réglé en regardant ces tâches. Seules des tâches jamais vues peuvent le comparer à Pi : voir le test neutre.

## Test neutre : Aider Polyglot dans Harbor (31 décembre 2026)

`scripts/bench/neutral/run.sh`. Harbor 0.32.0, exercices publics tirés par leur empreinte, tests cachés, 30 minutes, une tentative. Qwen 3.5 9B (Q4_K_M), 4 cœurs sans carte graphique, contexte de 28 000 tokens, même relais pour les trois. Les trois premiers exercices de chaque langue ont servi à régler OpenLab : ils ne comptent pas.

| 10 exercices jamais vus | OpenLab | Pi 1.12.0 | OpenCode 1.19.6 |
|---|---|---|---|
| Réussis | 3 | 3 | 3 |
| Limite de 30 minutes atteinte | 4 | 5 | 0 |
| Tokens écrits | 32 339 | 30 027 | 11 088 |
| Tokens lus | 559 156 | 311 363 | 346 753 |
| Requêtes | 106 | 72 | 48 |

Le détail par exercice est dans `docs/BILAN.md`.

- **Pas de gagnant** : 10 exercices, un passage, un modèle près de son plancher.
- **Échec dû à OpenLab** (bowling) : une commande répétée sans fin, coupée, puis renvoyée cassée. Corrigé après le test, échec gardé.
- Le code rendu par Pi pour zebra-puzzle (Python) tournait sans fin : le correcteur a dépassé son temps, compté comme échec.
- Chaque dossier contient la solution officielle chiffrée. OpenLab et OpenCode ont essayé de l'ouvrir, sans pouvoir la lire.

## Gros projets : les règles, écrites avant la deuxième série (31 décembre 2026)

Le but est de rendre OpenLab bon partout, pas bon à l'épreuve.

1. **Tirage au hasard.** Les tâches viennent d'un tirage fait par empreinte parmi les 194 de SWE-bench Verified marquées « moins de 15 minutes ». Aucune n'est choisie ni retirée à la main.
2. **Une tâche ne sert qu'une fois.** Dès qu'elle a aidé à corriger OpenLab, elle ne compte plus pour le comparer.
3. **Une correction doit valoir pour tout projet.** Elle répond à une cause générale, s'appuie sur le code d'un autre outil ou sur un article, et ne nomme jamais un projet, un fichier ou un langage de l'épreuve.
4. **Rien ne change pendant une série.** Même version, même modèle, mêmes limites pour les trois outils. Tous les résultats sont gardés, bons ou mauvais.
5. **Les échecs d'OpenLab restent comptés**, même quand leur cause est corrigée ensuite.

**Première série** : tâches 1 à 15 du tirage. Elle sert à comparer la version `3eb6d37`, puis à trouver les défauts.
**Deuxième série** : tâches 16 à 30, jamais vues, avec les corrections. Seul changement du banc : le Python du projet est activé, pour les trois.
Un premier départ (`a2cdaf6`, 17 h 08 UTC) a été arrêté à 17 h 28, avant la fin du moindre projet et sans qu'aucun résultat soit vu, parce qu'une correction importante venait d'être prouvée (`9b9efa7` : un modèle qui tourne en rond revient à sa tâche). Les 15 mêmes projets repartent avec elle.

- matplotlib__matplotlib-25332
- pydata__xarray-4356
- django__django-12276
- django__django-11555
- django__django-13410
- sympy__sympy-12096
- sphinx-doc__sphinx-8621
- django__django-13807
- django__django-14539
- django__django-14580
- sympy__sympy-21847
- django__django-15277
- sphinx-doc__sphinx-7454
- scikit-learn__scikit-learn-13135
- pytest-dev__pytest-7982

**Résultat (1er janvier 2027) : OpenLab 11, Pi 5, OpenCode 5, sur 15.**

| Projet | OpenLab | Pi | OpenCode |
| :-- | :-: | :-: | :-: |
| django-11555 | ✅ | ❌ | ❌ |
| django-12276 | ✅ | ❌ | ❌ |
| django-13410 | ✅ | ✅ | ✅ |
| django-13807 | ❌ | ❌ | ❌ |
| django-14539 | ✅ | ❌ | ❌ |
| django-14580 | ❌ | ❌ | ✅ |
| django-15277 | ✅ | ✅ | ✅ |
| matplotlib-25332 | ❌ | ❌ | ❌ |
| xarray-4356 | ✅ | ✅ | ✅ |
| pytest-7982 | ✅ | ✅ | ❌ |
| scikit-learn-13135 | ✅ | ✅ | ✅ |
| sphinx-7454 | ❌ | ❌ | ❌ |
| sphinx-8621 | ✅ | ❌ | ❌ |
| sympy-12096 | ✅ | ❌ | ❌ |
| sympy-21847 | ✅ | ❌ | ❌ |

Face à Pi, 6 projets réussis par OpenLab seul des deux, aucun dans l'autre sens ; face à OpenCode, 7 contre 1.

**Corrigé depuis le départ de la deuxième série, donc pas dedans** : le rappel de la tâche demande une action et non une réflexion (`79dffff`) ; un modèle qui réécrit son propre programme d'essai est ramené à la tâche. OpenLab n'abandonne plus de lui-même (`3e8c5a6`). Tout cela sera jugé par la troisième série.

**Ce qui est jugé d'abord : la fiabilité du harness, pas le talent du modèle.** Chaque échec est relu dans sa trace et classé :

| Défaut d'OpenLab, à corriger (but : 0) | Limite du modèle, acceptée |
|---|---|
| Plantage, ou erreur qui arrête le travail | Mauvaise correction, mais travail mené au bout |
| Abandon avant d'avoir modifié le code du projet | Bug trop difficile, encore cherché à la limite de temps |
| Même action répétée sans que rien ne change | Code juste, mais autre chose cassé sans que rien ne le montre |
| Modification claire refusée, ou travail perdu | |
| « Fait » annoncé alors que rien n'a changé | |

**Troisième série, ce qui change (écrit le 1er janvier 2027, avant de la lancer).** Trois réserves sur la deuxième : les autres outils y sont souvent coupés par le temps, le moteur a changé depuis, et un seul modèle a servi.

- **280 minutes par outil au lieu de 90**, et une machine pour chaque outil : c'est tout ce qu'une machine gratuite permet. Le nombre d'outils coupés par le temps sera donné à part.
- **Le moteur est celui du prochain brouillon privé** (`1.3.0-essai-final-5`). La boucle du moteur ne change plus avant la fin de la série ; les défauts trouvés entre-temps ailleurs sont corrigés et dits dans `CHANGELOG.md`.
- **Changé depuis le départ** (`4f8f7f6`), donc pas dans cette série : « Bonjour » répondu sans outil, une réponse que le serveur ne sait pas lire redemandée aussi en cours de flux, le mot de la fin reconnu sans son bloc. Et un « c'est fait » alors qu'aucun fichier n'a changé est redemandé une fois, puis dit à l'utilisateur ; une phrase des consignes sur le dossier est plus claire. De même, un fichier laissé avec une erreur de syntaxe est renvoyé au modèle, et une simple question ne peut plus rien modifier. Tout cela peut toucher une tâche de programmation : la série suivante les mesurera.
- **Premier départ annulé** (`81cc459`, 1er janvier, 0 h 33) : les machines prenaient la dernière version d'une bibliothèque, annoncée mais pas encore disponible. Toutes s'arrêtaient pendant la préparation, avant le premier outil : aucun résultat n'a été vu. Elles prennent maintenant les versions exactes du projet.
- **Le résultat est publié ici, quel qu'il soit**, et aucune tâche n'est refaite, sauf panne de la machine.
- Les trois outils ne sont plus sur la même machine : leurs durées se comparent moins bien, leurs réussites mieux.
- Un deuxième petit modèle viendra après, sur des tâches jamais vues.

**Troisième série** : tâches 31 à 45, jamais vues, avec les trois outils et toutes les corrections. Elle part quand l'essai d'OpenLab seul sur la première série est relu et que la deuxième est finie. En plus des réussites, on compte les **abandons** : un essai fini avant la limite de temps, sans que le code du projet ait été modifié.

- sympy__sympy-16886
- pylint-dev__pylint-4970
- matplotlib__matplotlib-20676
- sympy__sympy-16450
- sphinx-doc__sphinx-9320
- sympy__sympy-20916
- sympy__sympy-19954
- django__django-13363
- django__django-13417
- django__django-14999
- django__django-13112
- sympy__sympy-15345
- django__django-14915
- django__django-16116
- django__django-12209

**Résultat de la troisième série** (moteur `4f8f7f6`) : **OpenLab 9, Pi 4, OpenCode 2 sur 15.** OpenLab n'a abandonné aucun projet et n'a pas été coupé par le temps ; Pi l'a été 5 fois, OpenCode 3. django-12209 (Pi) et sympy-19954 (OpenCode) ont été refaits, la machine étant tombée : deux échecs. Le détail par projet est dans `docs/NUIT-1-JANVIER-2027.md`.

**Quatrième série (écrit le 1er janvier 2027, avant de la lancer).** Staline demande de mesurer le moteur corrigé face à Pi et OpenCode avant le brouillon `1.3.0-essai-final-6`.

- Tâches 46 à 55 du tirage, jamais vues. Mêmes règles que la troisième : même modèle, une machine par outil, 280 minutes, une seule tentative.
- **Dix tâches au lieu de quinze**, pour finir dans la journée. Un écart d'une ou deux réussites ne prouvera rien ; elle s'ajoute aux 28 projets déjà comparés.
- Le moteur ne change pas pendant la série. Il est corrigé ensuite seulement si un défaut du moteur ou de l'application apparaît, et jamais pour réussir une tâche.
- **Version mesurée : `90b2db7`.** Corrigé depuis son départ, donc pas dedans : une commande qui effacerait un fichier existant est retenue une fois ; un modèle qui ne sait pas appeler les outils passe au texte tout de suite. Vus avec Phi-4 mini, pas dans cette série, dont aucun résultat n'était connu.
- **django-15930 n'est pas refait pour OpenLab**, à la demande de Staline, bien que sa machine soit tombée : non mesuré, ce projet ne compte pour aucun des trois.
- Seule une panne de machine fait refaire une tâche. Le résultat est publié, quel qu'il soit.

- scikit-learn__scikit-learn-14496
- astropy__astropy-7336
- django__django-13821
- django__django-14752
- django__django-11299
- django__django-14608
- django__django-14855
- matplotlib__matplotlib-25122
- sympy__sympy-19495
- django__django-15930

**Résultat de la quatrième série** (moteur `90b2db7`), sur les 9 projets mesurés pour les trois :

| Projet | OpenLab | Pi | OpenCode |
| :-- | :-: | :-: | :-: |
| astropy-7336 | ✅ | ✅ | ✅ |
| django-11299 | ❌ | ❌ | ❌ |
| django-13821 | ✅ | ✅ | ✅ |
| django-14608 | ✅ | ❌ | ✅ |
| django-14752 | ✅ | ✅ | ✅ |
| django-14855 | ✅ | ❌ | ❌ |
| matplotlib-25122 | ❌ | ❌ | ✅ |
| scikit-learn-14496 | ✅ | ❌ | ✅ |
| sympy-19495 | ❌ | ❌ | ❌ |
| **Réussis sur 9** | **6** | **3** | **6** |
| django-15930 | non mesuré (panne) | ❌ | ❌ |

| | OpenLab | Pi | OpenCode |
| :-- | --: | --: | --: |
| Tokens lus | 2,9 M | 13,8 M | 3,3 M |
| Tokens écrits | 92 000 | 94 000 | 46 000 |
| Durée totale | 12 h 00 | 25 h 19 | 14 h 05 |
| Coupés par le temps | 0 | 4, dont un réussi | 0 |
| Finis sans toucher au code du projet | 0 | 1 | au moins 3 |

**Égalité avec OpenCode**, qui écrit deux fois moins. Sur les trois séries de projets jamais vus (39 projets) : OpenLab 26, OpenCode 13, Pi 12.

## Cache et tokens (Correction 16)

`scripts/bench/cache.mjs --simulate` : dix questions de suite au vrai serveur, devant un faux fournisseur qui garde les préfixes. Rien n'est payé, seuls les octets envoyés comptent. Prix de DeepSeek V4.1 Flash.

| Discussion | Moteur 1.2 | Moteur 1.3 |
|---|---|---|
| Sans outil | 82 % en cache, 0,00314 $ | 82 % en cache, 0,00315 $ |
| Deux outils par question | 87 % en cache, 121 000 lus, 0,00999 $ | 94 % en cache (97 % au dixième tour), 252 000 lus, 0,01102 $ |

- La cible (plus de 85–90 % après échauffement) est atteinte : 95 % avec outils.
- **Le nouveau moteur coûte ici 10 % de plus avec des outils** : il garde ce que les outils ont répondu, l'ancien l'oubliait. En échange il n'a pas à relire les mêmes fichiers. Ce gain-là n'est pas mesuré.
- Le banc a fait trouver et corriger un gaspillage : la date et les consignes fixes étaient redites à chaque question (−25 % de tokens lus sans outil).
- En vrai, sur Venice, le cache n'est pas régulier : 0 % à certains tours pour un début identique à l'octet près. Une seule série, coupée par la fin du solde : pas de conclusion.
