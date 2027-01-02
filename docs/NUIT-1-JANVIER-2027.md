# La nuit du 1er janvier 2027 : tests, bugs et corrections

Ce fichier dit tout ce qui a été fait après la version `1.3.0-essai-final-5` : les tests, leurs vrais résultats, chaque bug, sa correction, et ce qui reste imparfait. Écrit le 1er janvier à 10 h 50. Les heures sont celles de la France.

**Le but n'était pas la note d'OpenLab, mais sa solidité.** Les machines ont travaillé toute la nuit pour essayer de le casser.

## Sommaire
1. En bref
2. Les tests et leurs résultats
3. Tous les bugs trouvés et corrigés
4. Les erreurs de mes propres tests
5. Les changements, heure par heure
6. Ce qui n'est pas résolu
7. Ce que ces tests ne prouvent pas
8. Les sources
9. En cours et la suite

## 1. En bref

| | |
|---|---|
| Plantages de l'application | **0** |
| Données perdues ou actions faites deux fois après une coupure | **0** sur 720 coupures |
| Défauts corrigés | **30** (21 dans le moteur, 9 dans l'application) |
| Code changé depuis `final-5` | 31 fichiers, environ 1 400 lignes ajoutées, dont 430 de tests |
| Face à Pi et OpenCode, 15 projets jamais vus | **OpenLab 9, Pi 4, OpenCode 2** |
| Projets abandonnés par OpenLab dans cette série | **0** |

**Le bug le plus grave :** avec certains petits modèles, une simple question pouvait tourner 20 minutes sans réponse. Elle en reçoit maintenant une en une minute environ.

## 2. Les tests et leurs résultats

### 2.1 Attaques au hasard, sur Windows, Mac et Linux

Trois passages complets, sur des machines gratuites de GitHub.

| Attaque | Ce qu'on fait | Quantité | Résultat |
|---|---|--:|---|
| Modèle fou | Un faux modèle répond n'importe quoi, et l'ordinateur s'éteint au hasard | 810 000 parties | ✅ 0 erreur |
| Serveur en panne | Le serveur du modèle coupe, ment, se tait ou envoie des morceaux abîmés | 228 000 parties | ✅ 0 erreur |
| Fichiers changés au hasard | Modifier un fichier sans abîmer le reste : accents, fins de ligne, clés | 30 000 par système et par passage, pour les deux derniers | ✅ 0 fichier abîmé |
| Demandes absurdes | Envoyer n'importe quoi à toutes les adresses internes | 4,5 millions, dont 3,9 millions arrivées | ✅ 0 plantage ; 15 mauvaises réponses, corrigées |
| Coupures de courant | Tuer OpenLab en plein travail, puis le relancer | 720 coupures, 3 655 actions | ✅ rien fait deux fois, base intacte |

Dans le premier passage, mon faux serveur refusait toutes les actions : ses 48 000 parties valent donc moins. Les 180 000 suivantes laissent vraiment agir le modèle.

**Détail par système**

| Passage | Système | Demandes envoyées | Coupures | Actions | Faites deux fois |
|---|---|--:|--:|--:|--:|
| 1 (`d965680`) | Linux | 678 200 | 60 | 577 | 0 |
| | Windows | 570 950 | 60 | 193 | 0 |
| | Mac | 797 686 | 60 | 395 | 0 |
| 2 (`210ad76`) | Linux | 579 191 | 90 | 634 | 0 |
| | Windows | 144 597 | 90 | 324 | 0 |
| | Mac | 464 698 | 90 | 500 | 0 |
| 3 (`79601ee`) | Linux | 665 306 | 90 | 400 | 0 |
| | Windows | 143 381 | 90 | 262 | 0 |
| | Mac | 466 883 | 90 | 370 | 0 |

Au passage 1, 644 043 demandes ont été coupées avant d'arriver, car mon programme épuisait les connexions de Windows et de Mac. Il attend maintenant.

### 2.2 Clics et textes au hasard dans l'écran

Un robot clique, tape, recharge et redimensionne la fenêtre sans réfléchir.

| | |
|---|--:|
| Parties | 324 |
| Gestes | 289 825 |
| Plantages, écrans vides | 0 |
| Vrais défauts | 2, corrigés (un refus ne s'affichait pas) |

Les autres erreurs relevées sont normales dans cet essai : pas d'Internet pour les catalogues, pas assez de place pour télécharger un modèle, serveur d'extension qui n'existe pas.

### 2.3 Dix vrais petits modèles

Chacun reçoit des demandes de tous les jours : dire bonjour, poser une question, créer un fichier, modifier une valeur, renommer, lancer un programme… **On ne juge pas son talent, mais ce qu'OpenLab en fait** : est-ce que ça finit, est-ce que l'erreur est dite, est-ce que les fichiers sont respectés ?

- **Passage 1** : 11 étapes. **Passages suivants** : 14 étapes, avec des contrôles plus sévères. Les notes ne se comparent donc pas directement.
- **« Texte trop long » n'est jamais compté réussi**, même quand OpenLab le dit en clair. Le maximum est donc 10 sur 11, puis 13 sur 14.

| Modèle | Passage 1 | Passage 2 | Dernier passage (`79601ee`) |
|---|--:|--:|--:|
| Qwen 3 4B | 10 / 11 | 13 / 14 | en cours |
| Gemma 4 E4B | 10 / 11 ¹ | 13 / 14 | en cours |
| Qwen 2.5 Coder 7B | 10 / 11 | 12 / 14 | en cours |
| Gemma 3 4B | 7 / 11 | 11 / 14 | 12 / 14 |
| Mistral 7B | 6 / 11 | 9 / 14, puis 12 / 14 ² | en cours |
| Llama 3.2 3B | 9 / 11 | **6 / 14** | 10 / 14 |
| Phi-4 mini | 7 / 11 | 12 / 14 | 9 / 14 |
| SmolLM2 1,7B | 5 / 11 | 8 / 14 | 9 / 14 |
| Granite 3.3 8B | 7 / 11 | 9 / 14, puis 8 / 14 ² | en cours |
| DeepSeek R1 7B | pas essayé | 7 / 14 | en cours |

¹ Note trop gentille : il avait modifié `app.py` alors qu'on lui posait une question. Mon contrôle ne le voyait pas encore.
² Relancé avec `1b7a98d`.

**Ce qui n'allait pas, étape par étape**

| Verdict | Sens | Passage 1 | Passage 2 | Dernier passage (4 modèles) |
|---|---|---|---|---|
| Jamais fini (coupé à 20 min) | Le plus grave | Granite 3 | Llama 6, DeepSeek 4, Granite 1, Mistral 1 | **aucun** |
| Faux « c'est fait » | Le modèle ment, OpenLab ne dit rien | Gemma 3 2, Mistral 1 | **aucun** | Llama 1, Phi-4 1 |
| Fichier abîmé | Du contenu est perdu | Mistral 1 | **aucun** | Gemma 3 1, Llama 1 |
| Fichier modifié sans demande | Une question change le projet | pas encore contrôlé | **aucun** | **aucun** |

- Granite, relancé entre-temps, a encore eu 4 étapes jamais finies, et Mistral 1 fichier abîmé.
- Le faux « c'est fait » de Phi-4 et le fichier abîmé de Llama ont été corrigés juste après (`5422855`). Il reste à le vérifier sur ces modèles.
- Recul de Phi-4 (12 puis 9) : deux de ses trois nouveaux échecs sont de vraies erreurs du modèle, dites à l'utilisateur. Un seul passage ne dit pas s'il s'agit du hasard.

**Llama 3.2 rejoué sur ma machine** pour trouver la cause du blocage :

| Demande | Avant | Après |
|---|---|---|
| « Que fait app.py ? » | 20 min, pas de réponse | 41 à 79 s, quatre essais sur quatre |
| « Pourquoi app.py affiche 180 ? » | 20 min, pas de réponse | 51 à 101 s, quatre essais sur quatre |
| « Mets la remise à 20 » | 20 min, sans finir | 25 à 254 s |

Les réponses arrivent, mais elles ne sont pas toutes justes : c'est un très petit modèle.

### 2.4 Le moteur cassé exprès

J'ai ajouté 130 défauts, un par un, dans une copie du moteur, pour voir si mes tests les remarquent. **50 passaient inaperçus.** J'ai écrit les tests qui manquaient sur les clés secrètes et les répétitions. C'est ainsi qu'un vrai bug a été trouvé : une clé montrée au modèle.

### 2.5 Face à Pi et OpenCode : troisième série

SWE-bench Verified : de vrais bugs de grands projets, notés par les tests officiels. Gemma 4 26B, sans carte graphique, une seule tentative, 280 minutes au plus. Le tirage et les règles étaient écrits avant (`docs/BANC.md`).

**Le moteur mesuré est celui d'hier soir** (`4f8f7f6`), sans les corrections de cette nuit.

| Projet | OpenLab | Pi | OpenCode |
| :-- | :-: | :-: | :-: |
| django-13112 | ❌ | ❌ | ❌ |
| django-13363 | ✅ | ✅ | ✅ |
| django-13417 | ✅ | ❌ | ❌ |
| django-14915 | ✅ | ✅ | ❌ |
| django-14999 | ❌ | ❌ | ❌ |
| django-16116 | ✅ | ❌ | ❌ |
| matplotlib-20676 | ❌ | ❌ | ❌ |
| pylint-4970 | ❌ | ❌ | ❌ |
| sphinx-9320 | ✅ | ✅ | ❌ |
| sympy-15345 | ❌ | ❌ | ❌ |
| sympy-16450 | ✅ | ❌ | ❌ |
| sympy-16886 | ✅ | ✅ | ✅ |
| sympy-20916 | ❌ | ❌ | ❌ |
| django-12209 | ✅ | ❌ | ❌ |
| sympy-19954 | ✅ | ❌ | ❌ |
| **Réussis sur 15** | **9** | **4** | **2** |

Deux épreuves ont été refaites à l'identique, parce que la machine était tombée : django-12209 pour Pi, sympy-19954 pour OpenCode. Les deux ont échoué.

| Sur les 15 projets | OpenLab | Pi | OpenCode |
|---|--:|--:|--:|
| Tokens lus | 7,1 M | 11,3 M | 11,2 M |
| Tokens écrits | 110 000 | 148 000 | 106 000 |
| Durée totale | 15 h 38 | 38 h 40 | 32 h 28 |
| Coupés par le temps | 0 | 5 | 3 |
| Finis sans toucher au code du projet | 0 | au moins 1 | au moins 4 |

**Les six échecs d'OpenLab**

| Projet | Ce qui s'est passé |
|---|---|
| django-13112, matplotlib-20676, pylint-4970, django-14999 | Code modifié et travail terminé en 28 à 58 minutes, mais la correction n'est pas la bonne |
| sympy-20916 | Même chose, après presque 4 heures |
| sympy-15345 | Arrêté à la limite de 300 étapes, après 47 modifications |

**Avec la deuxième série**, aussi sur des projets jamais vus, cela fait 30 projets : OpenLab 20, Pi 9, OpenCode 7.

### 2.6 Les tests automatiques

- **1 453 tests** : 1 446 réussis, 2 non lancés, 5 échecs connus propres à ma machine (la cage de sécurité). Ces 5 passent sur les machines de GitHub.
- Les vérifications en ligne (Windows, Mac, Linux, application installée, sécurité) étaient vertes sur `c7a3be0`. Celles du dernier envoi sont en cours.

### 2.7 De vrais modèles en ligne (l'après-midi)

Avec les crédits Venice de Staline, dans le vrai OpenLab : 18 modèles, dont six très gros.

| Test | Résultat |
|---|---|
| 13 demandes du quotidien | 13 sur 13 pour les 18 modèles |
| Applications de réservation | 11 sur 13 gardent la réservation et refusent le doublon |
| Pages ouvertes dans un navigateur | 24, aucune erreur de programme |
| Vrais bugs de SymPy, ratés par les trois outils avec Gemma 4 26B | 4 corrigés sur 5 essais terminés |
| Plafond de coût | respecté 3 fois sur 3 |

**Trouvé et corrigé** : Claude repayait tout le texte à chaque étape (0 % en mémoire, 84 % depuis) ; beaucoup de logos de sites manquaient ; une recherche en panne montrait une consigne écrite pour le modèle.

**Essayé et retiré** : une consigne pour lancer les tests proches seulement. DeepSeek V4.1 Flash relançait quand même toute la suite de SymPy, 15 à 20 minutes sur 25.

## 3. Tous les bugs trouvés et corrigés

Presque tous ont maintenant un test qui empêche leur retour.

### 3.1 Le modèle tourne sans finir

| # | Ce qui se passait | Vu avec | Correction |
|--:|---|---|---|
| 1 | **Une question ne recevait jamais de réponse** : OpenLab répétait « lance un outil », et le modèle obéissait sans fin | Llama 3.2 | Il lui retire ses outils et lui demande sa réponse |
| 2 | Une modification déjà faite n'était jamais conclue | Llama 3.2 | Même chose un tour sur deux. S'il répond qu'il manque quelque chose, le travail reprend |
| 3 | Après sa commande, le modèle inventait le résultat, puis vos prochains messages | Granite | Un modèle de votre ordinateur est arrêté dès que sa commande est complète |
| 4 | Avec Ollama, une ligne répétée sans fin n'était pas arrêtée | Lecture du code | La même surveillance que pour les autres |
| 5 | Une commande réussie qui n'affiche rien était relancée | Granite | OpenLab dit : « la commande a réussi et n'a rien affiché » |

### 3.2 Le modèle n'est pas compris

| # | Ce qui se passait | Vu avec | Correction |
|--:|---|---|---|
| 6 | Une action écrite en JSON partait telle quelle au terminal | Granite | Elle est lue et exécutée |
| 7 | Une commande entre `<shell>` et `</shell>`, dans un bloc `tool_code` ou sans bloc n'était pas lue | Granite, SmolLM2, Gemma 3, Phi-4 | Ces formes sont comprises |
| 8 | Plusieurs blocs dans une réponse : tout était refusé, jusqu'à l'arrêt | Mistral | Après un rappel, la première commande est lancée et le vrai résultat montré |
| 9 | « Le travail est terminé », écrit à la place d'une commande, partait au terminal | Granite, Llama 3.2 | C'est compris comme la fin |
| 10 | Une commande donnée seule à la fin était prise pour une phrase de fin | Phi-4 | Elle est lancée |
| 11 | Gemma 3 et Mistral refusaient la conversation | Gemma 3, Mistral | Elle est réécrite à tour de rôle : vous, le modèle, vous |
| 12 | Une réponse illisible arrivée en cours de route arrêtait le travail | Llama 3.2 | Elle est redemandée |

### 3.3 Le modèle dit faux, ou touche à ce qu'il ne doit pas

| # | Ce qui se passait | Vu avec | Correction |
|--:|---|---|---|
| 13 | **« C'est fait », alors qu'aucun fichier n'a changé** | Gemma 3, Mistral | OpenLab compare le dossier, redemande une fois, puis vous le dit |
| 14 | **Une question modifiait vos fichiers** | Gemma 4 | La modification est refusée, et le modèle doit répondre |
| 15 | Un fichier laissé cassé était annoncé comme vérifié | Mistral | Python, JavaScript et JSON sont relus sans être lancés. L'erreur est donnée au modèle, puis à vous |
| 16 | « C'est fait » après une modification refusée | Llama 3.2 | C'est dit au modèle, puis à vous |
| 17 | « Lance app.py » réécrivait parfois `app.py` | Granite | Lancer ne permet plus de modifier |

### 3.4 Les conseils d'OpenLab au modèle

| # | Ce qui se passait | Vu avec | Correction |
|--:|---|---|---|
| 18 | Pour ajouter des lignes, OpenLab conseillait un outil que le modèle n'a pas | Llama 3.2 | Le message explique comment faire, et un vrai bloc est ajouté à la fin du fichier |
| 19 | Un texte déjà présent recevait une mauvaise explication, et le modèle abîmait un fichier juste | Llama 3.2 | « Cette modification est déjà faite » |
| 20 | Au nouveau départ, OpenLab disait « tu n'as rien changé » après un fichier créé par une commande | Granite | Ce fichier est retenu |
| 21 | Un éditeur qui attend le clavier (`nano`, `vim`) faisait perdre du temps | Mistral | OpenLab dit tout de suite qu'il n'y a pas de clavier |

### 3.5 L'application

| # | Ce qui se passait | Trouvé par | Correction |
|--:|---|---|---|
| 22 | **Une clé rangée à plus de quatre sous-dossiers était montrée au modèle** | Moteur cassé exprès | Elle est cachée à toute profondeur |
| 23 | Une adresse ou une clé refusée ne s'affichait pas | Clics au hasard | Le refus est toujours dit, sur tout l'écran |
| 24 | Ouvrir une discussion supprimée ailleurs ne disait rien | Clics au hasard | C'est dit |
| 25 | Un texte trop long donnait un message incompréhensible | Petits modèles | Phrase simple, avec les chiffres |
| 26 | « Bonjour » dans Code lançait des commandes | Llama 3.2, SmolLM2 | Réponse directe, sans outil |
| 27 | La commande interne de fin s'affichait parfois | SmolLM2 | Elle est cachée |
| 28 | Dans Chat, trois appels d'outil ratés donnaient l'erreur brute du serveur | Llama 3.2 | Le modèle répond sans outils, et c'est dit |
| 29 | Des demandes absurdes recevaient « erreur interne » | Demandes absurdes | « Demande invalide » |
| 30 | Un titre de discussion qui n'est pas un texte était accepté | Contrôle sous Windows | Il est refusé |

### 3.6 Un exemple de correction

Voici la règle qui a réglé le bug n° 1, dans `server/harness/strict.mjs` (commentaires traduits) :

```js
// Tourne en rond : on lui demande ses mots quand il a peut-être fini.
// Tout de suite pour une question ; une fois sur deux pour un travail qui a changé quelque chose.
const mayEnd = () => question || ((worked || !leaves) && ++circles % 2 === 0);
```

Un travail qui n'a encore rien changé n'est jamais conclu de cette façon : **OpenLab n'abandonne pas à sa place.**

## 4. Les erreurs de mes propres tests

Je les note, car elles ont failli fausser des résultats.

- **Mon faux serveur refusait toutes les actions** au premier passage.
- **Mon contrôle des questions était trop gentil** : il notait « réussi » alors que Gemma 4 avait modifié `app.py`.
- **Mon programme d'attaque épuisait les connexions** de Windows et de Mac.
- **Quatre modèles n'ont pas démarré** au premier passage, à cause de mon script de préparation.
- **Ma première version du bug n° 1 était fausse** : un appel restait sans réponse. Mon test au hasard l'a vu avant l'envoi.
- **Ma règle « ajoute à la fin » était trop large** : Llama a écrit un nom de fichier dans un autre. Elle demande maintenant plusieurs lignes.
- **Un test prenait 55 secondes sur 60 sous Windows**, puis a dépassé : il parcourait tout le dossier temporaire. Il prend maintenant environ une seconde.
- **Ma correction n° 28 ne marchait pas en vrai** : l'erreur arrive au milieu de la réponse, avec un autre code. Mon faux serveur ne l'imitait pas. Vérifiée depuis avec le vrai Llama : trois fois sur trois.
- **Quatre erreurs d'écran** venaient de mon faux ordinateur, pas d'OpenLab.

## 5. Les changements, heure par heure

| Heure | Code | Changement |
|---|---|---|
| 2 h 42 | `d965680` | Départ de la nuit d'attaques : dix modèles, trois systèmes |
| 2 h 54 | `0bff643` | Un refus est toujours affiché |
| 2 h 54 | `08c69fa` | Préparation des modèles réparée |
| 2 h 56 | `cb7f7c5` | Clés cachées à toute profondeur |
| 2 h 57 | `37e5580` | Remarque de l'analyse de sécurité, dans un script d'essai |
| 3 h 07 | `9b051e4` | Trois modèles relancés |
| 3 h 08 | `132bf57` | Demandes absurdes dites invalides |
| 3 h 11 | `c62a21e` | L'attaque attend quand Windows n'a plus de connexion |
| 3 h 20 | `49a44e9` | Quatre défauts vus avec de très petits modèles |
| 3 h 21 | `f5c3d12` | Titre qui n'est pas un texte refusé |
| 3 h 32 | `81cde4c` | Faux « c'est fait » vu, modèles sans outil compris |
| 3 h 50 | `9bd3cbc` | Ce contrôle reste rapide sur un gros projet |
| 4 h 01 | `6a37a91` | Un faux modèle de test note une demande inattendue |
| 4 h 27 | `210ad76` | Une question ne modifie plus rien, un fichier cassé est vu |
| 5 h 04 | `f257b03` | Autres façons d'appeler et de finir |
| 6 h 27 | `1b7a98d` | Actions en JSON, plusieurs blocs, fichiers créés par commande |
| 10 h 14 | `79601ee` | **Un modèle qui n'arrête pas ses outils donne sa réponse** |
| 10 h 23 | `c7a3be0` | Le test trop lent sous Windows |
| 10 h 49 | `5422855` | Commande seule lancée, nom de fichier jamais ajouté à un fichier |

## 6. Ce qui n'est pas résolu

- **Un petit modèle peut encore abîmer un fichier** en le réécrivant par une commande du terminal (`echo … > app.py`). Gemma 3 et Mistral l'ont fait. L'onglet des changements permet de revenir en arrière.
- **Un faux « c'est fait » peut encore passer** quand le modèle a bien changé quelque chose, mais pas ce qui était demandé. OpenLab ne peut pas le deviner.
- **Llama 3.2, SmolLM2 et Phi-4 mini restent trop faibles** pour travailler seuls sur du code. Ils conviennent mieux à la discussion.
- **Un serveur d'extension local éteint** donne encore « vérifiez votre connexion à Internet », ce qui n'aide pas.
- **Les vrais comptes n'ont pas été essayés** : abonnements et GitHub n'ont vu que de faux programmes.

## 7. Ce que ces tests ne prouvent pas

- **Un seul passage par projet, et un seul modèle** dans la série 3. Sur ces 15 projets seuls, l'écart avec Pi peut encore venir en partie du hasard.
- **Des machines lentes, sans carte graphique.** Pi et OpenCode y sont plus souvent coupés par le temps.
- **La série 3 ne mesure pas les corrections de cette nuit.**
- **Ce n'est pas un score officiel** : j'ai lancé ces tests moi-même, avec les notes officielles de SWE-bench.
- **Les attaques ne trouvent que ce qu'elles cherchent.** Zéro plantage ne veut pas dire zéro bug.

## 8. Les sources

| Idée | Source |
|---|---|
| Juger la solidité du programme, pas le modèle ; chercher les faux « c'est fait » | AgentChaos, arXiv 2608.06790 |
| Rejouer les pannes vécues par les utilisateurs d'autres outils | ABTest, arXiv 2604.03362 |
| Arrêter la réponse là où le vrai résultat doit commencer | ReAct, arXiv 2210.03629 |
| Dire qu'une commande a réussi sans rien afficher ; voir un fichier cassé | SWE-agent, arXiv 2405.15793 |
| Ajouter à la fin quand il n'y a rien à remplacer | Code d'Aider (`editblock_coder.py`) |
| Répondre à une question avant de modifier | Consignes d'OpenCode et de Claude Code |
| Une seule action par réponse | Mini-SWE-agent |
| Repérer une réponse qui se répète | Gemini CLI (`loopDetectionService.ts`) |
| Modèles à qui le serveur cache les outils | llama.cpp, ticket 27129 |

## 9. En cours et la suite

1. **Dernier passage des petits modèles** : 4 sur 10 finis. Les trois systèmes ont déjà réussi.
2. **Série 3** : complète, les deux épreuves ont été refaites.
3. **`1.3.0-essai-final-6`**, en brouillon privé, si rien de grave n'en sort. La `final-5` n'a aucune des corrections de ce fichier.
4. **Quatrième série, avec le moteur corrigé** : OpenLab 6, OpenCode 6, Pi 3, sur 9 projets jamais vus. Le détail est dans `docs/BANC.md`.

Rien n'est publié ni fusionné.
