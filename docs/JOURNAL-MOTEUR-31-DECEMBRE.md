# Le moteur d'OpenLab, du matin au soir du 31 décembre 2026

Ce fichier dit tout ce qui a été testé, trouvé, corrigé, et ce qui ne l'est pas encore. Branche `feat/1.3-harness-refonte`, PR #35 en brouillon : 57 enregistrements, 65 fichiers modifiés. Rien n'est fusionné ni publié. Heures UTC (une heure de moins qu'à Paris).

## 1. En bref

| | Ce matin | Ce soir |
|---|---|---|
| Gros projets jamais vus (OpenLab / Pi / OpenCode) | 3 / 2 / 3 sur 15 | **11 / 5 / 5 sur 15** (15 autres projets) |
| Quand le petit modèle tourne en rond | OpenLab arrêtait le travail | Il est ramené à sa tâche, ou repart à neuf sur le même dossier |
| Quand la mémoire du modèle est pleine | Le travail plantait | Il continue sans ses anciens résultats |
| Modèle local lent ou qui redémarre | Coupé, travail arrêté | OpenLab attend et continue |
| Vieux fichiers français, clés secrètes | Pouvaient être abîmés | Gardés intacts |

**À savoir :** les deux séries de 15 projets sont différentes, et le Python des projets n'était pas activé dans la première, pour les trois outils. La hausse de 3 à 11 ne vient donc pas seulement d'OpenLab. La comparaison juste est celle entre les trois outils **dans une même série**.

## 2. Tous les tests et leurs résultats

### 2.1 Gros projets, test indépendant (SWE-bench Verified)

Vrais bugs de projets publics, tirés au hasard, corrigés par le correcteur officiel. Modèle Gemma 4 26B, le même pour les trois, sans carte graphique, 90 minutes au plus, une seule tentative.

**Première série** (version du début d'après-midi, 13 h 43)

| | OpenLab | Pi | OpenCode |
|---|--:|--:|--:|
| Réussis sur 15 | 3 | 2 | 3 |
| Tokens lus | 2,8 M | 19,1 M | 7,9 M |
| Durée | 6 h 21 | 17 h 43 | 17 h 06 |

**Deuxième série, 15 projets jamais vus** (version de 17 h 28)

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
| **Réussis sur 15** | **11** | **5** | **5** |

| | OpenLab | Pi | OpenCode |
|---|--:|--:|--:|
| Tokens lus | 4,5 M | 8,5 M | 7,5 M |
| Tokens écrits | 65 000 | 51 000 | 73 000 |
| Durée | 9 h 39 | 15 h 53 | 19 h 29 |

- Face à Pi : 6 projets réussis par OpenLab et pas par Pi, aucun dans l'autre sens. L'écart dépasse le hasard.
- Face à OpenCode : 7 contre 1. L'avantage est net, un peu de hasard reste possible.
- Pi et OpenCode sont souvent coupés à 90 minutes sur ces machines lentes. Avec une carte graphique, l'écart pourrait être plus petit.
- Les corrections faites après 17 h 28 ne sont pas dans ces chiffres.

### 2.2 Essais de fiabilité, OpenLab seul

Ces projets ont servi à corriger : ils cherchent des défauts, ils ne comparent pas.

| Essai | Résultat |
|---|---|
| Les 15 projets de la première série, version de 18 h 22 | 8 réussis, aucun plantage, aucun abandon. 2 projets où le modèle tournait encore en rond |
| 5 projets difficiles, version de 20 h 39 | 3 réussis (Django 11964, Sphinx 10323 et 8595, ratés par les trois outils dans la première série). 2 ratés (Django 13512, Sphinx 9230). Aucun plantage ni abandon |

### 2.3 Mes 24 petites tâches (Qwen 3.5 9B)

| Version | Réussies | Tokens lus |
|---|---|--:|
| Avant les corrections du jour | 22 sur 24 | 204 600 |
| Matin | 24 sur 24 | 109 800 |
| 20 h 39 | 22 sur 24 | 268 000 |
| 22 h 01 | 22 sur 24 | 170 800 |

Deux tâches de moins en soirée : je les ai donc refaites plusieurs fois avec les deux versions.

| Tâche | Version du matin | Versions du soir |
|---|---|---|
| 4.2 | 2 réussies sur 3 | 4 sur 4 |
| 7.1 | 1 sur 3 | 1 sur 3 |
| 7.2 | 1 sur 2 | 3 sur 3 |

**Ces tâches échouent aussi avec la version du matin : c'est le petit modèle qui hésite, pas un recul visible.** La tâche 7.2 du passage de 22 h 01 a été gâtée par ma faute : mon contrôle avait effacé son dossier.

**Pourquoi 56 % de tokens lus en plus que le matin ?** Sur 61 000 tokens de plus :
- 49 000 viennent de la tâche 7.2, gâtée. Sans elle, l'écart est de 11 %. Refaite avec la version du matin, elle lit de 26 000 à 37 000 tokens, contre 2 200 le matin même : ce premier passage avait eu de la chance.
- 12 000 viennent de la tâche 3.2. Les consignes reçues par le modèle y sont identiques au caractère près ; il a fait un premier choix moins bon.
- Les autres tâches se compensent à peu près.

Rien ne montre donc que le moteur lise plus qu'avant. Un seul passage ne suffit pas à le prouver.

### 2.4 Test neutre, 10 exercices (Aider Polyglot, 9B), la nuit

OpenLab 3, Pi 3, OpenCode 3 sur 10. Il n'a pas été refait depuis les corrections.

### 2.5 Créations avec le 26B

Demandées au vrai serveur d'OpenLab, comme avec les tuiles de Code.

| Création | Résultat |
|---|---|
| Site de boulangerie | **4 réussis sur 4.** Un essai de plus a été coupé par mon script de test |
| Application de réservation | **4 sur 5 fonctionnent** : réserver, refuser un doublon, garder après rechargement, annuler. La première appelait un fichier absent |
| Rapport de ventes | **5 sur 5 terminés.** Les 24 montants sont exacts à chaque fois. Dans un rapport, quelques pourcentages sont légèrement faux (+7,7 % écrit au lieu de +8 %) |

Durée : de 9 à 16 minutes pour un site ou un rapport, de 22 à 67 minutes pour une application.

### 2.6 OpenLab attaqué pour trouver des bugs

Sans vrai modèle, donc rapide et gratuit. Idées tirées d'AgentChaos (arXiv 2608.06790), d'ABTest (2604.03362) et des tickets publics d'autres outils.

| Attaque | Quantité | Résultat |
|---|---|---|
| Faux modèle qui répond n'importe quoi, avec coupures de l'ordinateur | Plus de 40 000 parties | 2 défauts, corrigés |
| Faux serveur de modèle en panne | 14 sortes de pannes, puis environ 4 000 parties au hasard | 7 défauts, corrigés |
| Modifications de fichiers au hasard | Plus de 40 000 parties | 6 défauts, corrigés |
| Commandes et chemins piégés | Une trentaine | 2 défauts, corrigés |
| Données absurdes sur les adresses internes | 79 468 appels | Aucun plantage, messages d'erreur corrigés |
| OpenLab tué en plein travail | 12 fois | Base intacte, aucune action refaite deux fois |
| Clics, touches et textes au hasard dans l'écran | Plus de 2 000 gestes | Aucun plantage |
| Fichiers joints piégés ou abîmés | 114 | Aucun blocage, 1 message corrigé |

### 2.7 Tests automatiques

- **Plus de 1 400 tests.** Sur ma machine, 5 échouent à cause d'un avertissement réseau propre à elle. Ils passent sur GitHub.
- **137 essais dans la vraie application installée**, sous Linux et Windows, à chaque envoi.
- Le dernier moteur (`6baf753`) passe tous les contrôles sur GitHub, Windows et Linux.

## 3. Les bugs trouvés et corrigés

### 3.1 Le petit modèle tourne en rond, ou OpenLab abandonne

| Bug | Correction | Inspiré de |
|---|---|---|
| La même commande relancée 44 fois, car un détail de l'erreur changeait | OpenLab compare la commande, pas son résultat | Gemini CLI, OpenHands |
| OpenLab arrêtait le travail dès que le modèle se répétait | Les copies sont retirées et la tâche est redite | arXiv 2206.02369, 2608.23651, 2610.19376, 2611.11581 |
| Après plusieurs rappels, encore un arrêt | Nouveau départ sur le même dossier, avec ce qui a été changé, lu et raté | arXiv 2608.03222 |
| Le modèle réécrivait sans fin son petit programme d'essai | Prévenu, puis fermé jusqu'à ce que le vrai code change | Traces |
| Les mêmes lignes relues jusqu'à 40 fois, avec chaque fois une autre commande | Cinq réponses sans rien de nouveau : retour à la tâche | Traces |
| La limite d'étapes coupait un travail en cours | 300 étapes en local, 100 en payant | Traces |
| La conversation dépassait la mémoire du modèle : plantage | Anciens résultats retirés d'un coup, sauf les cinq derniers | SWE-agent, arXiv 2508.21433 et 2611.22238 |
| Une réponse répétée sans fin bloquait tout | Arrêtée pendant l'écriture | Gemini CLI, Pi |

### 3.2 Les fichiers de l'utilisateur

| Bug | Correction |
|---|---|
| **Une petite modification abîmait tous les accents d'un vieux fichier** (Windows-1252). OpenCode a le même défaut (ticket 45924) | Le format d'origine est gardé |
| **Une clé cachée au modèle pouvait être remplacée par `••••`** | La vraie valeur est remise, ou l'écriture est refusée |
| Un fichier aux fins de ligne mélangées était réécrit en entier. Claude Code a le même défaut (ticket 117271) | Seules les lignes changées sont touchées |
| Deux lignes pouvaient être collées ensemble | Le retour à la ligne oublié est remis |
| Une modification précédente pouvait être annulée | Refusé quand il y a un doute |
| Un passage présent deux fois, l'un sur l'autre : mauvais endroit modifié | Vu comme ambigu, donc refusé |
| Un passage mal recopié par le modèle était refusé sans fin | Compris quand un seul sens est possible (idée d'Aider) |
| Un fichier accentué venant d'un Mac était introuvable | Trouvé |

### 3.3 Les échanges avec le modèle

| Bug | Correction |
|---|---|
| **Un modèle local muet cinq minutes était coupé.** Mesuré : 301 secondes | Une réponse de 320 secondes arrive entière. Même solution qu'OpenCode |
| **Ollama ou LM Studio redémarre en plein travail : tout s'arrêtait** | OpenLab attend et continue |
| Une réponse coupée net passait pour la fin du travail | Redemandée |
| « Mémoire pleine » dit par LM Studio n'était pas reconnu | Reconnu |
| Une réponse que le serveur ne peut pas lire arrêtait le travail | Redemandée |
| Un outil appelé sans rien préciser faisait refuser la conversation | Corrigé pour tous les fournisseurs |
| Certains modèles refusent deux messages de suite du même côté | La conversation est adaptée |
| Conversation coupée entre une action et sa réponse, après un rappel ou un arrêt de l'ordinateur | Toujours complète |

### 3.4 Ce que l'utilisateur voit

| Bug | Correction |
|---|---|
| **« Bonjour » dans Code : 5 demandes, puis « n'a pas réussi à donner ses commandes »** | Réponse tout de suite |
| **Une recherche mal écrite figeait toute l'application**, bouton Stop compris | Arrêtée après 10 secondes au plus |
| **Chercher dans un seul fichier ne trouvait jamais rien** sans le programme `rg`, que peu de gens ont | Marche partout, accents compris |
| L'aperçu de Code restait blanc dans l'application installée | Affiché |
| « C'est fini » alors que la page appelle un fichier absent | OpenLab le dit une fois au modèle avant d'accepter |
| Réponse en anglais à une demande en français | Redemandée en français |
| « kimi-latest » pris pour un petit modèle | Reconnu comme grand |
| « fetch failed » hors ligne | « Vérifiez votre connexion à Internet » |
| PDF abîmé : erreur technique | Les pages lisibles sont gardées |

### 3.5 Les erreurs de mes propres tests

- Le Python des projets n'était pas activé dans la première série, pour les trois outils.
- Mon script de création coupait après cinq minutes.
- Mon contrôle a effacé le dossier d'une tâche en cours.
- Un test de l'application passait grâce à l'ancien défaut de « Bonjour ».
- Je vous ai annoncé deux comptes faux pour les 24 tâches (19 sur 20, puis 21 sur 23). Les bons étaient 17 sur 18, puis 19 sur 21.

## 4. Les changements du moteur, heure par heure

| Heure | Version | Changement |
|---|---|---|
| 03 h 00 | `ff8ed1a` | Après deux vérifications réussies, le modèle est invité à finir |
| 05 h 01 | `80eb5b7` | Un contenu illisible n'est plus envoyé en entier |
| 06 h 58 | `fb1ba9e` | Les dossiers cachés ne sont plus mis en avant |
| 10 h 12 | `395b200` | Le même petit test n'est plus relancé valeur par valeur |
| 10 h 16 | `6ffb282` | Modification et vérification en une seule étape |
| 10 h 51 | `57e0842` | Une réponse coupée ou sans fin n'arrête plus tout |
| 14 h 01 | `152d5e1` | Passage introuvable : les lignes les plus proches sont montrées |
| 14 h 17 | `ccc0a40` | Grands modèles reconnus à leur nom |
| 15 h 31 | `30d3ec3` | Même commande relancée sans fin : vue |
| 16 h 22 | `a591909` | Retour à la tâche au lieu d'un arrêt |
| 16 h 47 | `6bf5728` | Passage mal recopié : compris |
| 17 h 05 | `66efa3a` | Mémoire pleine : le travail continue |
| 17 h 24 | `9b9efa7` | Les copies de l'erreur sont retirées. **Moteur de la deuxième série** |
| 17 h 53 | `0a31695` | Programme d'essai réécrit sans fin : arrêté |
| 18 h 22 | `3e8c5a6` | **OpenLab n'abandonne plus de lui-même** |
| 18 h 46 | `ae477c4` | Limite d'étapes plus haute |
| 19 h 45 à 20 h 39 | `d684ded` à `a779810` | Répétitions mieux reconnues |
| 22 h 01 | `42678ad` | Relire ce qui a déjà été montré ne compte plus comme avancer |
| 22 h 45 | `3998a74` | Modèle lent jamais coupé, page incomplète signalée |
| 23 h 10 | `d278c6a` | Fichiers, clés, pannes du modèle : défauts trouvés au hasard |
| 23 h 10 | `c6d2148` | Derniers mots redemandés en français |
| 23 h 14 | `ac7892f` | Outil appelé sans rien préciser |
| 23 h 55 | `a7f70ae` | Recherche qui ne fige plus, « Bonjour », recherche sans `rg` |
| 00 h 03 | `98a1494` | PDF abîmés, messages hors ligne. **Dernier moteur** |

## 5. Ce qui n'est pas résolu

| Point | État |
|---|---|
| Sphinx 9230 et Django 13512 | Toujours ratés par OpenLab, après plusieurs essais |
| Django 14787 | Rejoué à la main : le bug est corrigé, mais un autre test du projet casse. OpenLab ne lance pas encore les tests du projet avant de finir |
| Deuxième série, ratés par OpenLab | Django 13807 et 14580, Matplotlib 25332, Sphinx 7454. Dans les trois derniers, le modèle tournait en rond : corrigé depuis, mais pas repassé |
| Le modèle refait parfois une douzaine de fois presque la même modification | Vu, noté, pas corrigé |
| Le contrôle « fichier absent » et la réponse redemandée en français | Testés automatiquement, pas encore vus agir avec un vrai modèle |
| Plus de tokens lus le soir que le matin sur les 24 tâches | Expliqué partie 2.3, à confirmer sur la troisième série |

## 6. Ce que ces tests ne prouvent pas

- **Un seul passage par gros projet**, un seul modèle, des machines lentes où Pi et OpenCode sont souvent coupés par le temps.
- **Le moteur final n'est pas celui de la deuxième série** : il a beaucoup changé depuis.
- **Aucun grand modèle** essayé sur un gros projet.
- **Vrais comptes** GitHub et abonnements : pas encore essayés.
- **Aucun usage réel** pendant plusieurs jours. C'est le plus important.

## 7. La suite

1. Brouillon privé `1.3.0-essai-final-4` pour Windows, Mac et Linux, avec le moteur `6baf753`.
2. Moteur gelé : seulement des corrections de vrais défauts, chacune avec son test.
3. Troisième série avec ce moteur, 15 projets jamais vus, **280 minutes par outil au lieu de 90**, une machine pour chacun. Règles écrites avant dans `docs/BANC.md`.
4. Puis un deuxième petit modèle.
5. Votre essai sur vos vrais projets, puis votre accord écrit avant toute sortie publique.
