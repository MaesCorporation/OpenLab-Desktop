# Bilan d'OpenLab 1.3 : travail fait, corrections et scores

État au 31 décembre 2026. Tout est sur la branche `feat/1.3-harness-refonte`, PR #35, **en brouillon**. Rien n'est fusionné ni publié.

## En bref

- **Le plan est codé en entier** (lots 0 à 9). Il reste vos essais sur votre machine : `docs/ESSAI.md` et `docs/ABONNEMENTS.md`.
- **Test neutre, petit modèle 9B : 3 exercices réussis sur 9 pour OpenLab, Pi et OpenCode.** Égalité.
- **Tokens écrits** : OpenLab est au niveau de Pi (+5 %). OpenCode écrit presque trois fois moins.
- **Tokens lus** : OpenLab lit encore environ deux fois plus que Pi sur ce test.
- **Pas encore mesuré** : les gros projets (SWE-bench Verified).

## Est-ce bon signe ?

Oui : sur des exercices publics qu'il n'avait jamais vus, OpenLab fait jeu égal avec deux outils connus. Mais ce résultat ne prouve pas qu'ils se valent :

- 9 exercices, un seul passage : un écart d'une ou deux réussites peut venir du hasard.
- Les scores sont bas pour tous. Le modèle est petit et la machine n'a pas de carte graphique : 8 essais sur 27 ont atteint la limite de 30 minutes.
- Les exercices et la correction sont publics, mais c'est moi qui ai lancé le test. Ce n'est pas un score officiel.

## 1. Test neutre : Aider Polyglot

Plateforme Harbor. Même modèle pour les trois (Qwen 3.5 9B), une seule tentative, 30 minutes au plus, tests de correction cachés. Exercices tirés au sort avant de lancer.

| Exercice | OpenLab | Pi | OpenCode |
|---|---|---|---|
| food-chain (Python) | ❌ temps écoulé | ✅ | ❌ |
| bottle-song (JavaScript) | ❌ | ❌ | ❌ |
| pov (Python) | ❌ temps écoulé | ❌ temps écoulé | ❌ |
| pig-latin (JavaScript) | ✅ | ✅ | ✅ |
| zebra-puzzle (Python) | ✅ | ❌ temps écoulé | ❌ |
| zebra-puzzle (JavaScript) | ❌ temps écoulé | ❌ temps écoulé | ✅ |
| simple-linked-list (Python) | ❌ | ❌ | ❌ |
| phone-number (JavaScript) | ✅ | ✅ | ✅ |
| transpose (Python) | ❌ temps écoulé | ❌ temps écoulé | ❌ |
| **Réussis** | **3 sur 9** | **3 sur 9** | **3 sur 9** |
| Tokens écrits | 26 100 | 24 800 | 9 500 |
| Tokens lus | 546 000 | 269 000 | 320 000 |
| Requêtes au modèle | 101 | 63 | 44 |

Un dixième exercice (bowling) a été mis en pause pour corriger un défaut. Il sera refait.

**Version testée** : celle d'avant les trois dernières corrections (contenu encodé, dossiers cachés, vérifications répétées).

**Pourquoi OpenCode écrit si peu** : il rend souvent son code sans l'avoir essayé. OpenLab essaie et corrige, ce qui coûte des tokens.

**À savoir** : le dossier de chaque exercice contient la solution officielle, chiffrée. OpenLab et OpenCode ont essayé de l'ouvrir sur certains exercices. Aucun n'a pu la lire : les scores restent valables.

**Exercices de réglage, non comptés ci-dessus** : ils ont servi à corriger OpenLab, donc ils l'avantagent. proverb, palindrome-products et dominoes : échec des trois. forth : réussi par OpenLab seul. book-store : échec d'OpenLab, pas essayé par les autres.

## 2. Mes 12 petites tâches

Ces tâches viennent du banc d'OpenLab, ce qui peut l'avantager.

**Avec Gemma 4 26B** (avant les corrections sur les tokens) :

| | OpenLab | Pi | OpenCode |
|---|---|---|---|
| Réussies | 12/12 | 11/12 | 11/12 |
| Durée | 34 min | 33 min | 52 min |
| Tokens lus | 96 000 | 153 000 | 841 000 |
| Tokens écrits | 6 000 | 3 400 | 3 800 |

**Avec Qwen 3.5 9B**, avant et après les corrections :

| | Réussies | Tokens écrits | Tokens lus |
|---|---|---|---|
| OpenLab avant | 12/12 | 6 903 | 154 000 |
| **OpenLab après** | 12/12 | **4 339** (−37 %) | 86 000 (−44 %) |
| Pi | 12/12 | 5 028 | 221 000 |

## 3. Autres mesures

- **Sécurité** : 11 pages piégées, avec un modèle qui obéit à tout : 0 fuite. Limite connue : un programme écrit exprès pour se cacher peut contourner les règles sur les commandes.
- **Réponse vérifiée** : 48 bonnes réponses sur 48, pour environ 25 fois moins cher que l'ancien Études. Les questions étaient faciles.
- **Cache avec outils** : 94 % au lieu de 87 %, mais 10 % plus cher sur une discussion simulée, car OpenLab garde maintenant les réponses des outils.

Le détail est dans `docs/BANC.md`.

## 4. Ce qui a été construit

- **Code** : une session complète avec dossier, modifications précises, recherche, terminal, tests, aperçu et retour en arrière.
- **GitHub dans Code** : cloner, enregistrer, envoyer, ouvrir une PR en brouillon. Seul vous pouvez fusionner.
- **Abonnements** : ChatGPT, Gemini et Claude, par leur programme officiel. À essayer avec vos comptes.
- **Réponse vérifiée** dans le Chat : OpenLab retrouve chaque passage dans sa source.
- **Deux façons de travailler** : une action à la fois pour les petits modèles, tous les outils pour les grands.
- **Réglages par discussion** : modèle, niveau de réflexion, dossier et limites.
- **Mode Auto** : il ne demande rien, mais refuse ce qui est dangereux.
- **Études** retiré de l'écran. Les anciennes études sont gardées.
- **Bibliothèque** réparée. **Version portable** ajoutée.

## 5. Corrections venues des tests

### Écrire et lire moins
| Défaut | Correction |
|---|---|
| Le modèle réécrivait tout un fichier | Il change seulement le passage utile |
| Longues explications avant chaque action | Une phrase courte suffit |
| Il modifiait un fichier sans l'avoir lu | Les fichiers nommés dans la demande sont donnés d'emblée |
| Il relisait le fichier après une modification | Les lignes changées lui sont montrées |
| Il se répétait à la fin | Ses derniers mots terminent le travail |
| Il continuait de vérifier un travail fini | Il est invité à finir après deux essais réussis |
| Il relançait le même petit test, une valeur à la fois (12 fois) | Au-delà de deux, OpenLab ne le lance plus et demande de tout regrouper |
| Un contenu encodé, illisible, était envoyé en entier | Seuls le début et la taille sont donnés |
| Les dossiers cachés attiraient le modèle | Ils ne sont plus annoncés, mais la recherche les trouve |

**Dernière correction (tests répétés), essayée avec le vrai modèle 9B** en repartant du début des deux exercices touchés :
- phone-number : 2 vérifications au lieu de 12. La règle a joué, et le modèle a fini aussitôt.
- pig-latin : 5 vérifications au lieu de 12. Le modèle a regroupé ses cas de lui-même : la règle n'a pas eu à jouer.

Dans les deux cas, le code n'a pas changé depuis l'essai qui avait réussi. C'est un seul essai par exercice : l'effet sur des exercices jamais vus reste à mesurer.

### Vrais bugs
- OpenLab disait « modifié » quand rien n'avait changé. Il le signale maintenant.
- Le détail des étapes se refermait tout seul à la fin d'une réponse.
- Terminal Windows : `dir` et `copy` ne marchaient plus.

### Sécurité
- Failles corrigées dans deux composants externes : `ws` et `js-yaml`.
- Fichiers lus et mesurés sans risque d'échange entre les deux ; adresses GitHub contrôlées.
- L'alerte du terminal sur GitHub est acceptée par vous, pour cette seule ligne.

### Le test lui-même
- Pi était parfois compté à 0 token : corrigé. Les chiffres déjà publiés n'étaient pas touchés.
- OpenLab était coupé à 20 minutes au lieu de 30 : corrigé, tous ont la même limite.

## 6. Sources utilisées

- Phrase courte avant d'agir : [arXiv 2604.02155](https://arxiv.org/html/2604.02155v1).
- Vérifications inutiles : [arXiv 2608.01347](https://arxiv.org/html/2608.01347v4).
- Code des concurrents : Mini-SWE-Agent (une commande à la fois), Aider (fichiers nommés), OpenCode (fichier montré quand un passage est introuvable), Pi (refus d'une modification qui ne change rien).

## 7. Ce qui reste

1. Refaire « bowling », puis lancer 5 gros projets (SWE-bench Verified, modèle 26B) avec toutes les corrections : environ 10 heures.
2. Réduire ce qu'OpenLab lit sur les exercices longs.
3. Préparer une nouvelle version d'essai privée : `1.3.0-essai-final-2` ne contient pas les corrections du 31 décembre.
4. Vos essais sur votre machine.
5. Avant une sortie publique avec Claude : demander l'accord d'Anthropic.
