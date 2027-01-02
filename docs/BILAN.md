# Bilan complet d'OpenLab 1.3

État au 1er janvier 2027. Branche `feat/1.3-harness-refonte`, PR #35, **en brouillon** : une cinquantaine d’enregistrements, environ 230 fichiers modifiés. Rien n'est fusionné ni publié.

**Le plus récent : la nuit du 1er janvier**, tous les tests, les bugs et la troisième série, dans `docs/NUIT-1-JANVIER-2027.md`.

## 1. L'essentiel

- **Le plan est codé en entier** (lots 0 à 9). GitHub, les abonnements et la version portable restent à essayer en vrai.
- **Test neutre avec un petit modèle : égalité.** OpenLab, Pi et OpenCode réussissent chacun 3 exercices sur 10. Ce test date d'avant les corrections du 31 décembre.
- **Depuis ces corrections**, sur mes 24 tâches : 24 réussies au lieu de 22, et 46 % de tokens lus en moins.
- **Gros projets, première série : OpenLab 3, OpenCode 3, Pi 2, sur 15.** Une bonne partie des échecs d'OpenLab venait de ses propres défauts.
- **Gros projets, deuxième série, 15 projets jamais vus : OpenLab 11, Pi 5, OpenCode 5.** Avec un petit modèle, sur des machines lentes.
- **Puis OpenLab a été attaqué au lieu d'être noté** : faux modèle, faux serveur, fichiers abîmés, clics au hasard. Une vingtaine de défauts trouvés et corrigés (partie 6 bis).

## 2. Les scores

### Test neutre : Aider Polyglot

Exercices et correction publics, lancés par Harbor. Qwen 3.5 9B, une tentative, 30 minutes au plus, sans carte graphique. Exercices tirés au sort avant de commencer.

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
| bowling (JavaScript) | ❌ erreur d'OpenLab | ❌ temps écoulé | ❌ |
| **Réussis** | **3 sur 10** | **3 sur 10** | **3 sur 10** |
| Tokens lus | 559 000 | 311 000 | 347 000 |
| Tokens écrits | 32 300 | 30 000 | 11 100 |
| Requêtes au modèle | 106 | 72 | 48 |

- **Bowling** : j'avais arrêté un premier essai d'OpenLab au bout de deux minutes. Il a été refait en entier avec la même version, et a planté. Le bug est corrigé, l'échec reste compté.
- **Exercices de réglage, non comptés** : proverb, palindrome-products et dominoes (échec des trois), forth (réussi par OpenLab seul), book-store (échec d’OpenLab, pas essayé par les autres).
- OpenLab et OpenCode ont essayé d'ouvrir la solution officielle, chiffrée, sans pouvoir la lire.

### Gros projets : SWE-bench Verified, première série

15 vrais bugs tirés au hasard, corrigés par le correcteur officiel. Gemma 4 26B, le même pour les trois. Une machine de GitHub par projet, sans carte graphique, 90 minutes au plus par outil au lieu des 50 officielles, une seule tentative. Version `3eb6d37`, d'avant les corrections 3.7 et 3.10 à 3.14.

| Projet | OpenLab | Pi | OpenCode |
|---|---|---|---|
| django-11880 | ✅ 8 min | ✅ 57 min | ❌ 37 min |
| django-11964 | ❌ 90 min | ❌ 91 min | ❌ 38 min |
| django-13512 | ❌ 36 min | ❌ 91 min | ✅ 91 min |
| django-14373 | ❌ 21 min | ❌ 91 min | ✅ 43 min |
| django-14787 | ❌ 13 min | ❌ 17 min | ❌ 91 min |
| django-15315 | ✅ 15 min | ❌ 33 min | ❌ 91 min |
| django-16100 | ✅ 16 min | ❌ 32 min | ❌ 91 min |
| matplotlib-24570 | ❌ 12 min | ❌ 92 min | ❌ 92 min |
| scikit-learn-13779 | ❌ 17 min | ❌ 91 min | ❌ 36 min |
| sphinx-10323 | ❌ 22 min | ❌ 91 min | ❌ 91 min |
| sphinx-8595 | ❌ 22 min | ❌ 73 min | ❌ 91 min |
| sphinx-9230 | ❌ 33 min | ❌ 51 min | ❌ 7 min |
| sphinx-9711 | ❌ 30 min | ✅ 91 min | ✅ 87 min |
| sympy-14711 | ❌ 30 min | ❌ 91 min | ❌ 70 min |
| sympy-15875 | ❌ 15 min | ❌ 72 min | ❌ 70 min |
| **Réussis** | **3 sur 15** | **2 sur 15** | **3 sur 15** |
| Texte nouveau à lire | **177 000** | 470 000 | 789 000 |
| Tokens lus, relectures comprises | **2 800 000** | 19 100 000 | 7 900 000 |
| Tokens écrits | **41 500** | 76 200 | 45 100 |
| Durée | **6 h 21** | 17 h 43 | 17 h 06 |
| Limite de 90 minutes atteinte | 1 | 8 | 7 |

- **Égalité avec OpenCode, un projet de plus que Pi.** Un écart d'un projet ne prouve rien.
- **OpenLab travaille beaucoup moins longtemps**, mais en partie parce qu'il s'arrêtait trop tôt : dans 7 de ses 12 échecs, le modèle tournait en rond et OpenLab coupait le travail. Corrigé depuis (3.12 à 3.14).
- **La lenteur des machines gêne surtout Pi et OpenCode**, qui lisent plus. Avec une carte graphique, ils finiraient plus souvent.
- **Défaut du banc** : le Python du projet n'était pas activé. Les trois en ont souffert, les scores sont trop bas.
- **Le modèle a pu voir ces projets publics pendant son entraînement.** Les scores valent pour comparer les outils, pas pour eux-mêmes.

### Essai de fiabilité : OpenLab seul, sur les 15 mêmes projets

Version `3e8c5a6`, qui n'abandonne plus. Le Python du projet est activé, contrairement à la première série. Ces projets ont servi aux corrections : cet essai cherche des défauts, il ne compare pas.

| | Première série | Cet essai |
|---|---|---|
| Réussis | 3 sur 15 | **8 sur 15** |
| Plantages | 1 | **0** |
| Travail arrêté par OpenLab parce que le modèle se répétait | 6 | **0** |
| Le modèle tourne en rond sans qu'OpenLab l'en sorte | | **2** (Sphinx 9230, Django 11964) |

- **Réussis en plus** : Django 14373, Matplotlib 24570, scikit-learn 13779, Sphinx 9711, SymPy 14711 et 15875. **En moins** : Django 15315.
- Matplotlib 24570 et SymPy 15875 sont corrigés juste après un rappel de la tâche par OpenLab. Pour les autres, le Python activé et le hasard ont pu suffire.
- Les deux défauts sont corrigés depuis, et repassés dans un nouvel essai.

### Avant et après les corrections du 31 décembre

Qwen 3.5 9B, mes 24 tâches. Les 12 dernières n'ont jamais servi à régler OpenLab.

| | Avant | Après |
|---|---|---|
| Réussies | 22 sur 24 | **24 sur 24** |
| Tokens lus | 204 600 | **109 800** (−46 %) |
| Tokens écrits | 9 800 | **8 000** (−18 %) |
| Allers-retours | 129 | **86** (−33 %) |
| Durée | 61 min | **51 min** |

### Mes 12 premières tâches, face aux autres

| Modèle | Outil | Réussies | Tokens lus | Tokens écrits |
|---|---|---|---|---|
| Qwen 3.5 9B | OpenLab au départ | 12/12 | 154 000 | 6 900 |
| Qwen 3.5 9B | **OpenLab aujourd'hui** | 12/12 | **54 500** | **4 400** |
| Qwen 3.5 9B | Pi | 12/12 | 221 000 | 5 000 |
| Gemma 4 26B | OpenLab, avant ces corrections | 12/12 | 96 000 | 6 000 |
| Gemma 4 26B | Pi | 11/12 | 153 000 | 3 400 |
| Gemma 4 26B | OpenCode | 11/12 | 841 000 | 3 800 |

OpenLab a été réglé sur ces 12 tâches, ce qui l'avantage.

### Autres mesures

- **DeepSeek V4.1 Flash**, tous les outils libres : 20 petites tâches sur 20.
- **Pages piégées** : 11 pages, avec un modèle qui obéit à tout, 0 fuite.
- **Réponse vérifiée** : 48 sur 48 sur des questions faciles, environ 25 fois moins cher que l'ancien Études.
- **Cache avec outils** : 94 % au lieu de 87 %, mais 10 % plus cher sur une discussion simulée.

## 3. Les corrections du moteur

Pour chacune : ce qui n'allait pas, la solution, le code, la source et la preuve. Les idées viennent d'ailleurs, le code est réécrit pour OpenLab. Certains extraits sont raccourcis.

### 3.1 Changer un passage au lieu de réécrire le fichier

- **Problème** : 18 % de ce que le modèle écrivait était des fichiers entiers recopiés.
- **Solution** : un outil `edit`, avec l'ancien passage et le nouveau.
- **Source** : Pi, qui remplace aussi un passage exact.
- **Code** : `server/harness/strict.mjs`

```js
export const EDIT_TOOL = {
  name: 'edit',
  description: 'Replace one exact passage of a file. `old` must be in the file exactly once… Give only the lines that change…',
```

### 3.2 Une phrase courte avant d'agir

- **Problème** : 38 % de ce que le modèle écrivait était des explications.
- **Solution** : une phrase de 15 mots au plus.
- **Source** : [« Brief Is Better », arXiv 2604.02155](https://arxiv.org/html/2604.02155v1). Sur un petit modèle, environ 32 tokens de réflexion font mieux que 256.
- **Code** : `server/harness/strict.mjs`

```js
'Every reply calls exactly one tool, once. Before the call, one short sentence says why: 15 words at most.'
```

**Preuve de 3.1 et 3.2 ensemble**, avec la fin sans répétition : 5 268 tokens écrits au lieu de 6 903 sur 12 tâches.

### 3.3 Donner d'emblée les fichiers nommés

- **Problème** : dans 4 tâches sur 12, le modèle modifiait un fichier sans l'avoir lu.
- **Solution** : les fichiers nommés dans la demande sont lus et donnés avec elle.
- **Source** : [Aider](https://github.com/Aider-AI/aider).
- **Code** : `server/code/brief.mjs`

```js
const given = content.length <= EACH && size + content.length <= ALL;
parts.push(given ? `--- ${f}\n${content}\n---` : `--- ${f} : trop long pour être donné ici, cherche dedans\n---`);
```

- **Preuve** : 4 339 tokens écrits au lieu de 5 855.

### 3.4 Ne plus refaire la même vérification

- **Problème** : le modèle relançait le même petit test, une valeur à la fois, jusqu'à 12 fois.
- **Solution** : OpenLab compare les tests sans leurs valeurs. Après deux réussites, il ne lance plus le suivant et demande de tout regrouper. Les vrais tests du projet ne sont jamais bloqués.
- **Source** : [« Prompt-Induced Waste in Coding Agents », arXiv 2608.01347](https://arxiv.org/html/2608.01347v4). Demander d'être sûr ajoute des vérifications, pas des réussites.
- **Code** : `server/harness/strict.mjs`

```js
const shape = edit ? '' : shapeOf(command);
if (shapes.get(shape) >= 2) {
  answer(call, say.again(native));
  …
  if (++refused >= 4) return out('loop', '', 'Le modèle répète la même vérification.');
```

- **Preuve** : en rejouant deux exercices avec le vrai modèle, 2 et 5 vérifications au lieu de 12. Pour le second, le modèle a regroupé de lui-même.

### 3.5 La modification et sa vérification ensemble

- **Problème** : un quart des requêtes servait seulement à vérifier. Chacune fait relire toute la conversation.
- **Solution** : `edit` accepte une commande `check`, lancée juste après. Si rien n'a changé, elle n'est pas lancée.
- **Source** : [SWE-agent, arXiv 2405.15793](https://arxiv.org/html/2405.15793), qui répond à une modification par un contrôle.
- **Code** : `server/harness/strict.mjs`

```js
const checked = changed && !signal?.aborted ? check : '';
if (check && !changed) done = { observation: `${done.observation}\nNothing was changed, so the check was not run.` };
```

- **Preuve** : utilisée dans 15 modifications sur 19 sur les 11 premières tâches.

### 3.6 Arrêter une réponse sans fin

- **Problème** : sur « bowling », le 9B a écrit la même ligne pendant 19 minutes. Sa commande coupée était renvoyée cassée au moteur local, qui plantait.
- **Solution** : la répétition est repérée pendant l'écriture et arrêtée. Une commande illisible n'est plus jamais renvoyée telle quelle.
- **Sources** : [Gemini CLI](https://github.com/google-gemini/gemini-cli), `loopDetectionService.ts`, pour la répétition ; [Pi](https://github.com/earendil-works/pi), qui ne renvoie que des commandes lisibles.
- **Code** : `server/ai/repeats.mjs`

```js
/** Does this text end with the same piece, again and again? */
export function runsAway(text) {
  if (text.length < LONG) return false;
  const before = text.lastIndexOf(text.slice(-MARK), text.length - MARK - 1);
  const period = text.length - MARK - before;
  if (before < 0 || period > PERIOD) return false;
  const size = Math.max(LONG, TIMES * period);
  if (text.length < size) return false;
  const end = text.slice(-size);
  return end.slice(period) === end.slice(0, -period);
}
```

- **Preuve** : en rejouant le plantage, la répétition est arrêtée et le travail continue. L'exercice n'a pas été refait jusqu'au bout.

### 3.7 Montrer les vraies lignes quand un passage est introuvable

- **Problème** : dans un grand fichier, OpenLab donnait seulement un numéro de ligne. Sur Django, le modèle a renvoyé deux fois une modification impossible.
- **Solution** : les lignes les plus proches lui sont montrées.
- **Sources** : [Aider](https://github.com/Aider-AI/aider/blob/main/aider/coders/editblock_coder.py), `find_similar_lines`. Roo Code fait de même.
- **Code** : `server/code/tools.mjs`

```js
const near = before.length > MAX_SHOWN && e.missing ? nearest(before, old) : null;
… `Les lignes ${near.from} à ${near.to}, les plus proches :`
```

- **Preuve** : avec les demandes exactes du modèle, le passage abîmé est bien montré. L'effet sur les réussites n'est pas encore mesuré.

### 3.8 Ne plus envoyer ce qui est illisible

- **Problème** : un fichier chiffré a été relu 18 fois, soit environ 144 000 tokens.
- **Solution** : seuls le début et la taille sont donnés.
- **Source** : nos propres traces.
- **Code** : `server/harness/output.mjs`

```js
whole.replace(ENCODED, (m) => (m.length < 600 ? m : `${m.slice(0, 60)}[… ${m.length} caractères encodés, illisibles]`));
```

### 3.9 Ne plus mettre en avant les dossiers cachés

- **Problème** : le petit modèle ouvrait d'abord le dossier caché, et y perdait 4 minutes.
- **Solution** : ils ne sont plus dans la carte du projet. La recherche les trouve toujours.
- **Source** : nos propres traces.
- **Code** : `server/code/brief.mjs`

```js
else if (parts[0] !== '.github' && parts.slice(0, -1).some((d) => d.startsWith('.'))) continue;
```

### 3.10 Reconnaître les grands modèles

- **Problème** : « kimi-latest » ou « deepseek-chat » étaient pris pour de petits modèles, limités à une action à la fois.
- **Solution** : un nom qui désigne le plus récent d'une famille connue est reconnu.
- **Source** : la liste publique des modèles d'OpenRouter.
- **Code** : `server/models/regime.mjs`

```js
const words = normalizeId(name).split('-');
return known.some((n) => n.split('-')[0] === words[0] && words.every((w) => n.split('-').includes(w)));
```

### 3.11 Comprendre un passage mal recopié

- **Problème** : le petit modèle redonne le texte d'avant sa propre modification, ou oublie des lignes au milieu. Refusé, il recommençait sans fin.
- **Solution** : OpenLab l'accepte quand une seule interprétation est possible, garde les lignes oubliées, et n'ajoute jamais deux fois la même chose.
- **Source** : [Aider](https://github.com/Aider-AI/aider/blob/main/aider/coders/search_replace.py), qui fusionne trois versions.
- **Code** : `server/code/passage.mjs`

```js
const mine = e.missing ? overOwn(this.versions.get(`${ctx.owner}\n${target}`), before, old, next) : null;
const made = mine ?? (e.missing ? nearlyThere(before, old, next) : null);
```

- **Preuve** : Django 14373 rejoué avec le vrai modèle, à partir du blocage : il termine avec l'équivalent de la correction officielle.

### 3.12 Une commande relancée sans fin

- **Problème** : 44 fois la même commande sur Sphinx. Un détail changeait dans l'erreur, donc rien ne l'arrêtait.
- **Solution** : comparer la commande, pas son résultat, et repérer aussi la même erreur quoi que le modèle essaie.
- **Sources** : [Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/services/loopDetectionService.ts), OpenHands (`stuck_detector.py`).
- **Code** : `server/harness/strict.mjs`, `circleOf` et `failureOf` ; `server/ai/toolguard.mjs` pour les grands modèles.

### 3.13 Revenir à la tâche au lieu de tout arrêter

- **Problème** : le modèle tournait en rond, et OpenLab arrêtait le travail avant la moindre correction.
- **Solution** : la première tentative est gardée, ses copies sont retirées de la conversation, et la tâche est redite dans un message à part.
- **Sources** : [2206.02369](https://arxiv.org/abs/2206.02369) (plus un texte est répété, plus le modèle le répète), [2608.23651](https://arxiv.org/abs/2608.23651) (dire « ne répète pas » ne change rien), [2610.19376](https://arxiv.org/abs/2610.19376) (garder une trace), [2611.11581](https://arxiv.org/abs/2611.11581) (un nouveau message).
- **Code** : `server/harness/strict.mjs`

```js
rounds.length = Math.min(rounds.length, from);
rounds.push({ role: 'user', content: say.stop(task, sentBack++) });
```

- **Preuve** : scikit-learn 13779 rejoué avec le vrai modèle : au lieu de s'arrêter, il écrit la correction officielle.

### 3.14 Quand la mémoire du modèle est pleine

- **Problème** : la conversation dépassait la place du modèle, et le travail plantait.
- **Solution** : les anciens résultats sont retirés d'un coup, sauf les cinq derniers, et le travail continue.
- **Sources** : [SWE-agent](https://arxiv.org/html/2405.15793), [2508.21433](https://arxiv.org/abs/2508.21433), [2611.22238](https://arxiv.org/abs/2611.22238), mesuré aussi avec Gemma 4.
- **Code** : `server/harness/room.mjs`. **Preuve** : tests automatiques seulement, pas encore essayé avec un vrai modèle.

## 4. Les corrections de l'application

### L'aperçu de Code restait blanc

- **Problème** : une protection empêche une page créée par l'IA de partir vers un autre site avec vos données. Elle bloquait aussi l'aperçu, dans l'application installée. Je ne l'avais contrôlé que dans un navigateur, où cette protection n'existe pas.
- **Solution** : le moteur donne l'adresse exacte de l'aperçu, la seule autorisée. Les sites Internet restent bloqués.
- **Code** : `electron/frames.cjs`

```js
mayLoad(url, from = '') {
  if (isAppUrl(url) || url === 'about:blank' || url === 'about:srcdoc') return true;
  return previews.has(originOf(url)) && !isAppUrl(from);
},
```

- **Preuve** : `tests/e2e/code.test.mjs` ouvre l'application installée. Il échouait avant, il réussit sur Windows et Linux.

### Les autres

| Défaut | Correction |
|---|---|
| « Ouvrir dans le navigateur » ne faisait rien pour l'aperçu | Il ouvre l'adresse de l'aperçu |
| Le détail des étapes se refermait à la fin d'une réponse | Il reste ouvert |
| OpenLab disait « modifié » quand rien n'avait changé | Il le signale (même règle que Pi) |
| `dir` et `copy` ne marchaient plus dans le terminal Windows | Réparé |
| Des cartes blanches et des noms trop longs dans la Bibliothèque | Icône, nom et taille affichés, noms coupés |

### Sécurité

- Failles corrigées dans deux composants externes : `ws` 8.23.4 et `js-yaml` 4.3.3.
- Fichiers lus et mesurés sans échange possible entre les deux ; adresses GitHub contrôlées.
- L'alerte de GitHub sur le terminal est acceptée par vous, pour cette seule ligne.
- **Limite connue** : en mode Auto, un programme écrit pour se cacher peut contourner les règles sur les commandes. Ouvrez un dossier de travail, pas vos documents.

### Le banc de test lui-même

- Pi était parfois compté à 0 token : corrigé, les chiffres publiés n'étaient pas touchés.
- OpenLab était coupé à 20 minutes au lieu de 30 : corrigé.

## 5. Ce qui a été construit

| Partie | Vérifié ? |
|---|---|
| Code : dossier, modifications, recherche, terminal, tests, aperçu, retour en arrière | ✅ |
| Prudent / Complet, choisi selon le modèle ou par vous | ✅ |
| Modèle, niveau de réflexion, dossier et limites par discussion | ✅ |
| Modes Plan, Demander, Auto | ✅ |
| Réponse vérifiée dans le Chat ; Études, juge et débat retirés | ✅ sur des pages inventées, pas sur le vrai Web |
| Bibliothèque réparée | ✅ |
| GitHub dans Code ; seul vous pouvez fusionner | ⚠️ avec un faux GitHub |
| Abonnements ChatGPT, Gemini et Claude | ⚠️ avec de faux programmes |
| Version portable Windows | ⚠️ démarre sur une machine de GitHub, pas encore sur la vôtre |

**Mesures du plan restées incomplètes** : « Réponse vérifiée » avec un 9B local, l'ancien Études en trois passages (solde Venice épuisé), et une partie des idées d'économie de tokens.

## 6. Toutes les sources

| Source | Ce qui en vient |
|---|---|
| [arXiv 2604.02155](https://arxiv.org/html/2604.02155v1) | Une phrase courte avant d'agir |
| [arXiv 2608.01347](https://arxiv.org/html/2608.01347v4) | Une vérification, puis on s'arrête |
| [SWE-agent, arXiv 2405.15793](https://arxiv.org/html/2405.15793) | Contrôler juste après une modification |
| [arXiv 2601.06007](https://arxiv.org/abs/2601.06007) | Garder le début identique pour payer moins |
| [arXiv 2610.35496](https://arxiv.org/abs/2610.35496) | Ne pas effacer l'historique petit à petit |
| [arXiv 2611.38385](https://arxiv.org/abs/2611.38385) | Une façon de travailler par type de modèle |
| [Mini-SWE-Agent](https://github.com/SWE-agent/mini-swe-agent) | Une commande à la fois |
| [Aider](https://github.com/Aider-AI/aider) | Fichiers nommés, lignes les plus proches |
| [Pi](https://github.com/earendil-works/pi) | Passage exact, jamais de commande cassée renvoyée |
| [OpenCode](https://opencode.ai/docs/permissions) | Même appel répété arrêté, `.env` protégé |
| [Gemini CLI](https://github.com/google-gemini/gemini-cli) | Répétition sans fin arrêtée |
| Roo Code, OpenHands | Lus pour comparer, rien de repris |

Le détail est dans `docs/HARNESS.md` et `docs/BANC.md`.

## 6 bis. La deuxième série et les attaques

### Deuxième série : 15 projets jamais vus

SWE-bench Verified, tirage et règles écrits avant (`docs/BANC.md`). Gemma 4 26B, sans carte graphique, 90 minutes au plus, une tentative.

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
| **Total** | **11** | **5** | **5** |

| | OpenLab | Pi | OpenCode |
| :-- | --: | --: | --: |
| Tokens lus | 4,5 M | 8,5 M | 7,5 M |
| Tokens écrits | 65 000 | 51 000 | 73 000 |
| Durée | 9 h 39 | 15 h 53 | 19 h 29 |

À lire avec prudence : Pi et OpenCode sont souvent coupés à 90 minutes sur ces machines lentes, et chaque projet n'est tenté qu'une fois. Les corrections faites après le départ (`c4735d6`) ne sont pas dans ces chiffres.

### OpenLab attaqué

L'idée vient d'AgentChaos (arXiv 2608.06790 : la solidité dépend du programme, pas du modèle) et d'ABTest (2604.03362 : les pannes vécues par les utilisateurs d'autres outils, rejouées).

| Attaque | Mesure |
| :-- | :-- |
| Faux modèle qui répond n'importe quoi, coupures de l'ordinateur | plus de 40 000 parties |
| Faux serveur de modèle en panne, dans les deux façons de travailler | environ 3 000 parties |
| Modifications de fichiers au hasard | plus de 40 000 parties |
| Données absurdes sur les adresses internes | près de 80 000 appels, aucun plantage |
| OpenLab tué en plein travail | 12 fois, base intacte, rien de refait deux fois |
| Clics, touches et textes au hasard dans l'écran | environ 2 000 gestes, aucun plantage |
| Fichiers joints piégés ou abîmés | 114, aucun blocage |

Les défauts les plus graves, tous corrigés et gardés par un test :

- une petite modification abîmait les accents d'un vieux fichier (Windows-1252) ;
- une clé cachée au modèle pouvait être remplacée par des points ;
- une recherche mal écrite figeait toute l'application ;
- sans ripgrep, chercher dans un seul fichier ne trouvait jamais rien ;
- un modèle local muet cinq minutes était coupé, un incident de son serveur arrêtait le travail ;
- une réponse coupée net passait pour la fin ;
- « Bonjour » dans Code donnait cinq demandes, puis une erreur.

### Créations avec le 26B

Site, application et rapport, demandés comme avec les tuiles. Rapports : les 24 montants sont exacts à chaque fois, quelques pourcentages légèrement faux dans l'un. Sites : quatre sur quatre. Application : quatre sur cinq fonctionnent quand on s'en sert. La première appelait un fichier absent ; OpenLab le remarque maintenant.

## 7. Ce que ces chiffres ne prouvent pas

- **Un seul passage par tâche**, et peu de tâches : un écart d'une ou deux réussites peut venir du hasard.
- **Mes 24 tâches viennent du banc d'OpenLab.** Pi n'a fait que les 12 premières.
- **Le test neutre n'a pas été refait** avec les corrections du 31 décembre.
- **J'ai lancé le test neutre moi-même.** Ce n'est pas un score officiel.
- **Aucun grand modèle** n'a été essayé avec OpenLab sur un gros projet.

## 8. La suite

1. **Brouillon privé `1.3.0-essai-final-4`** : il a toutes ces corrections. Ne pas essayer `final-2`, dont l'aperçu est blanc.
2. **Troisième série** : 15 autres projets jamais vus, une seule fois, avec ce moteur et 280 minutes par outil.
3. **Ensuite, seulement des corrections de défauts réels**, chacune avec son test.
4. **Vos essais** sur votre machine : `docs/ESSAI.md` et `docs/ABONNEMENTS.md`.
5. **Avant une sortie publique avec Claude** : demander l'accord d'Anthropic.
