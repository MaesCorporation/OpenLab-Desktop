# Études : ce qui a été mesuré / Studies: what was measured

[Français](#français) · [English](#english) · [Question par question / Question by question](#questions)

## Français

24 décembre 2026, application Windows empaquetée, modèles locaux, recherches web réelles, un seul passage par question. Coût : 0.

**La question.** Une équipe fait-elle mieux qu’un seul modèle qui reçoit les mêmes pages ? **La réponse : non, pas ici.** La petite équipe proposée par défaut (un chercheur, un rédacteur, une relecture) n’est nettement meilleure sur aucune mesure. Elle consomme plus du double de tokens. Les cinq rôles en consomment onze fois plus que le modèle seul, sans couvrir plus de sous-questions.

<!-- figures:fr -->

**Les 20 questions, modèle de 4 milliards de paramètres**

|  | Sous-questions couvertes | Faits attendus retrouvés par le code | Phrases soutenues | Fausses ou absentes de la source | Pas clair | Soutenues, sans la marque « non vérifié » | Appels | Tokens par question | Durée | Échecs |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Un modèle seul | 43,5/66 (66 %) | 30/53 (57 %) | 48/59 (81 %, 70 à 89) | 8 | 3 | 48/59 (81 %) | 1,0 | 4 509 | 8 s | 0/20 |
| Petite équipe (défaut) | 37/66 (56 %) | 35/53 (66 %) | 31/46 (67 %, 53 à 79) | 12 | 3 | 22/28 (79 %) | 6,9 | 10 643 | 21 s | 0/20 |

**Les 5 questions chiffrées, même modèle**

|  | Sous-questions couvertes | Faits attendus retrouvés par le code | Phrases soutenues | Fausses ou absentes de la source | Pas clair | Soutenues, sans la marque « non vérifié » | Appels | Tokens par question | Durée | Échecs |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Un modèle seul | 9/16 (56 %) | 6/10 (60 %) | 27/35 (77 %, 61 à 88) | 6 | 2 | 27/35 (77 %) | 1,0 | 5 970 | 10 s | 0/5 |
| Petite équipe (défaut) | 8,5/16 (53 %) | 6/10 (60 %) | 21/29 (72 %, 54 à 85) | 6 | 2 | 19/25 (76 %) | 7,2 | 12 440 | 24 s | 0/5 |
| Cinq rôles | 9/16 (56 %) | 8/10 (80 %) | 32/49 (65 %, 51 à 77) | 13 | 4 | 23/31 (74 %) | 16,4 | 67 017 | 98 s | 0/5 |

**8 questions, modèle de 9 milliards de paramètres**

|  | Sous-questions couvertes | Faits attendus retrouvés par le code | Phrases soutenues | Fausses ou absentes de la source | Pas clair | Soutenues, sans la marque « non vérifié » | Appels | Tokens par question | Durée | Échecs |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Un modèle seul | 19,5/30 (65 %) | 17/27 (63 %) | 21/24 (88 %, 69 à 96) | 2 | 1 | 21/24 (88 %) | 1,0 | 4 398 | 17 s | 0/8 |
| Petite équipe (défaut) | 18/30 (60 %) | 17/27 (63 %) | 15/19 (79 %, 57 à 91) | 3 | 1 | 15/17 (88 %) | 7,9 | 16 637 | 54 s | 0/8 |

- Les 20 questions, modèle de 4 milliards de paramètres : le modèle seul couvre plus de sous-questions 10 fois, l’équipe 4 fois, égalité 6 fois.
- 8 questions, modèle de 9 milliards de paramètres : le modèle seul couvre plus de sous-questions 3 fois, l’équipe 1 fois, égalité 4 fois.
- Petite équipe (défaut), 4B : sur 19 phrases factuelles marquées « non vérifié » par l’application, 9 étaient pourtant soutenues.
- Cinq rôles, 4B : sur 18 phrases factuelles marquées « non vérifié » par l’application, 9 étaient pourtant soutenues.
- Petite équipe (défaut), 9B : sur 2 phrases factuelles marquées « non vérifié » par l’application, 0 étaient pourtant soutenues.
- Graine du tirage : 20261224.

<!-- /figures -->

**Comment lire.** « Un modèle seul » : un appel, avec les passages que le code choisit dans les pages trouvées par l’équipe. Il ne cherche rien : ses tokens et sa durée ne comptent ni la recherche ni la lecture. Entre parenthèses : la part, puis l’intervalle à 95 %. Les intervalles se recouvrent : l’écart de soutien n’est pas prouvé. Le code cherche les faits attendus par leurs mots et leurs chiffres ; sur ce point, avec le petit modèle, l’équipe est devant.

**Qui a jugé.** Un modèle a lu les passages, pas une personne. Les phrases étaient mélangées, sans le nom de leur mode. Les sous-questions ont été notées sur les rapports entiers : leur forme trahit souvent le mode. La case « jugées à la main » du plan reste donc ouverte.

**Les échecs.**

- Aucun mode n’a vu le total faux du devis A, ni calculé juste la consommation d’électricité (`0,92 MWh` au milieu de kWh). Aucun n’a dit que l’appel à projets était terminé.
- La relecture finale retire ou marque aussi des phrases vraies : avec le petit modèle, près d’une marque « non vérifié » sur deux est à tort. C’est la première chose à améliorer.
- Loi de Nouvelle-Zélande, modèle de 9 milliards : les deux modes la disent en vigueur, alors qu’elle est abrogée. Une source trouvée le disait dans son titre.
- Électricité, modèle de 9 milliards : des parts de 2025 données pour 2023, dans les deux modes.
- Un tableau « calculé » avait des chiffres à la place des titres. Pas corrigé.
- Deux fautes trouvées ainsi ont été corrigées, puis tout a été mesuré de nouveau : une année inventée dans les questions (« en 2024 »), et une année écrite « 2 023 » dans un tableau. Le premier passage, noté sur les sous-questions seulement, allait dans le même sens.

**La décision.** Le plan dit de retirer l’équipe du réglage par défaut si elle ne fait pas nettement mieux. Le réglage n’a pas changé, pour deux raisons : l’écart n’est pas prouvé, et « un modèle seul » n’existe pas dans l’application, seulement dans ce banc d’essai. Il manque : le jugement d’une personne, un second passage, un modèle en ligne, et un vrai mode seul qui cherche lui-même.

**Pas fait.** La comparaison avec Local Deep Research (LDR) : il n’est pas installé ici, et c’est un gros téléchargement. Commandes tirées de sa documentation, jamais lancées ici :

```bash
docker run -d -p 8080:8080 --name searxng searxng/searxng
python -m venv ldr && ldr/Scripts/pip install local-deep-research   # Linux, macOS : ldr/bin/pip
export LDR_LLM_PROVIDER=ollama LDR_LLM_OLLAMA_URL=http://localhost:11434 LDR_LLM_MODEL=qwen3.5:4b
export LDR_SEARCH_ENGINE_WEB_SEARXNG_DEFAULT_PARAMS_INSTANCE_URL=http://localhost:8080
ldr/Scripts/python -m local_deep_research.web.app                   # puis http://localhost:5000
```

Y poser les 20 questions de `cases.json`, garder chaque rapport, puis le noter comme les autres. SearXNG doit accepter le format JSON.

**Refaire la mesure, et vos questions secrètes.** Écrivez-les dans un fichier hors de ce dépôt, sans le montrer à l’outil qui écrit le code : `[{ "id": "secret-1", "question": "…", "level": "balanced", "documents": [] }]`. Les documents vont dans un dossier `documents` à côté.

```bash
export OPENLAB_E2E_BINARY=<application>
node tests/bench/run.mjs --url http://127.0.0.1:11434 --model <modèle> --team small --case all --out <dossier>/team-4b
node tests/bench/run.mjs --url http://127.0.0.1:11434 --model <modèle> --team small --file <vos questions> --out <hors du dépôt>
node tests/bench/alone.mjs --from <dossier>/team-4b --url http://127.0.0.1:11434 --model <modèle> --out <dossier>/alone-4b
node tests/bench/sample.mjs --from <dossier> --modes alone-4b=60,team-4b=60 --out <dossier>/judged/draw-4b
node tests/bench/report.mjs --from <dossier>
```

**Juger vous-même.** `sample.mjs` écrit `to-judge.csv`, qui s’ouvre dans un tableur : une phrase par ligne, ses passages, une colonne vide pour le verdict. L’ordre est tiré au sort : les 60 premières lignes donnent déjà un avis.

## Mesure courte du 24 décembre : un modèle seul, l’équipe, un spécialiste

A : le modèle seul. B : seul avec le skill. C : l’équipe avec ses skills. D : C avec le modérateur. A et B partent des pages trouvées par C, sans compter ces recherches. Niveau « quick ».

| Mode | Faits attendus | Phrases soutenues | Tokens par question | Appels | Durée | Erreurs possibles en silence | Signalées |
| --- | --: | --: | --: | --: | --: | --: | --: |
| A. Seul, un modèle local de 26B | 14/14 | 20/20 | 4685 | 3 | 19 s | 0 | 0 |
| B. Seul + skill, un modèle local de 26B | 14/14 | 19/20 | 5028 | 3 | 12 s | 0 | 0 |
| C. Équipe + skills, un modèle local de 26B | 13/14 | 17/20 | 39569 | 56 | 140 s | 0 | 3 |
| D. C + modérateur, un modèle local de 26B | 12/14 | 16/20 | 41150 | 62 | 157 s | 0 | 1 |
| A. Seul, un modèle local de 20B | 9/14 | 14/19 | 4118 | 3 | 6 s | 7 | 0 |
| B. Seul + skill, un modèle local de 20B | 7/14 | 15/19 | 4293 | 3 | 4 s | 4 | 0 |
| C. Équipe + skills, un modèle local de 20B | 11/14 | 10/19 | 69564 | 52 | 191 s | 4 | 16 |
| D. C + modérateur, un modèle local de 20B | 13/14 | 15/18 | 105833 | 57 | 191 s | 5 | 12 |
| Examen, sans spécialiste, un modèle local de 26B | 12/13 | 17/20 | 9646 | 19 | 83 s | 0 | 0 |
| Examen, avec spécialiste, un modèle local de 26B | 13/13 | 18/20 | 24498 | 41 | 234 s | 0 | 1 |
| Examen, avec recherches, un modèle local de 26B (2 questions) | 7/7 | 15/16 | 26292 | 29 | 258 s | 0 | 0 |
| Examen, sans recherches, un modèle local de 26B (2 questions) | 6/7 | 18/20 | 24032 | 28 | 213 s | 0 | 0 |

Lecture :

- Trois questions donnent une indication, pas une preuve.
- Avec le modèle de 26B, seul : 14 faits attendus sur 14, 4 685 tokens par question, 20 phrases soutenues sur 20. L’équipe : 13/14, 39 569 tokens, 17/20. Le modérateur n’a pas aidé (12/14).
- Avec le modèle de 20B, l’équipe a trouvé plus de faits (11, puis 13 avec le modérateur, contre 9 sur 14), mais aussi plus de phrases douteuses, pour 15 à 25 fois plus de tokens.
- Les erreurs possibles sont comptées par le code et par l’autre modèle ; elles contiennent des fausses alertes (par exemple « 20 % … 5 % » dans une même phrase).
- Le spécialiste : 13 faits sur 13 contre 12, pour 2,5 fois plus de tokens.
- Aucun réglage par défaut n’a été changé.

## English

24 December 2026, packaged Windows application, local models, real web searches, one run per question. Cost: 0.

**The question.** Does a team do better than one model given the same pages? **The answer: no, not here.** The small team offered by default (a researcher, a writer, a final check) is clearly better on no measure. It uses more than twice the tokens. The five roles use eleven times more than one model alone, without covering more sub-questions.

<!-- figures:en -->

**The 20 questions, 4-billion-parameter model**

|  | Sub-questions covered | Expected facts found by the code | Sentences supported | False or missing from the source | Unclear | Supported, without the mark “not verified” | Calls | Tokens per question | Time | Failures |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| One model alone | 43.5/66 (66%) | 30/53 (57%) | 48/59 (81%, 70 to 89) | 8 | 3 | 48/59 (81%) | 1.0 | 4,509 | 8 s | 0/20 |
| Small team (default) | 37/66 (56%) | 35/53 (66%) | 31/46 (67%, 53 to 79) | 12 | 3 | 22/28 (79%) | 6.9 | 10,643 | 21 s | 0/20 |

**The 5 figure questions, same model**

|  | Sub-questions covered | Expected facts found by the code | Sentences supported | False or missing from the source | Unclear | Supported, without the mark “not verified” | Calls | Tokens per question | Time | Failures |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| One model alone | 9/16 (56%) | 6/10 (60%) | 27/35 (77%, 61 to 88) | 6 | 2 | 27/35 (77%) | 1.0 | 5,970 | 10 s | 0/5 |
| Small team (default) | 8.5/16 (53%) | 6/10 (60%) | 21/29 (72%, 54 to 85) | 6 | 2 | 19/25 (76%) | 7.2 | 12,440 | 24 s | 0/5 |
| Five roles | 9/16 (56%) | 8/10 (80%) | 32/49 (65%, 51 to 77) | 13 | 4 | 23/31 (74%) | 16.4 | 67,017 | 98 s | 0/5 |

**8 questions, 9-billion-parameter model**

|  | Sub-questions covered | Expected facts found by the code | Sentences supported | False or missing from the source | Unclear | Supported, without the mark “not verified” | Calls | Tokens per question | Time | Failures |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| One model alone | 19.5/30 (65%) | 17/27 (63%) | 21/24 (88%, 69 to 96) | 2 | 1 | 21/24 (88%) | 1.0 | 4,398 | 17 s | 0/8 |
| Small team (default) | 18/30 (60%) | 17/27 (63%) | 15/19 (79%, 57 to 91) | 3 | 1 | 15/17 (88%) | 7.9 | 16,637 | 54 s | 0/8 |

- The 20 questions, 4-billion-parameter model: one model alone covers more sub-questions 10 times, the team 4 times, equal 6 times.
- 8 questions, 9-billion-parameter model: one model alone covers more sub-questions 3 times, the team 1 times, equal 4 times.
- Small team (default), 4B: of 19 factual sentences marked “not verified” by the application, 9 were supported all the same.
- Five roles, 4B: of 18 factual sentences marked “not verified” by the application, 9 were supported all the same.
- Small team (default), 9B: of 2 factual sentences marked “not verified” by the application, 0 were supported all the same.
- Seed of the draw: 20261224.

<!-- /figures -->

**How to read this.** “One model alone”: one call, with the passages the code picks from the pages the team found. It searches nothing: its tokens and time count neither the search nor the reading. In brackets: the share, then the 95% interval. The intervals overlap: the gap in supported sentences is not proved. The code looks for the expected facts by their words and figures; on that count, with the small model, the team is ahead.

**Who judged.** A model read the passages, not a person. The sentences were mixed, without the name of their mode. The sub-questions were marked on whole reports, whose shape often gives the mode away. The box “judged by hand” of the plan therefore stays open.

**The failures.**

- No mode saw the wrong total of quote A, nor added up the electricity correctly (`0.92 MWh` among kWh). None said that the call for projects was closed.
- The final check also removes or marks true sentences: with the small model, about one “not verified” mark in two is wrong. This is the first thing to improve.
- New Zealand law, 9-billion-parameter model: both modes say it is in force, though it was repealed. One of the sources said so in its title.
- Electricity, 9-billion-parameter model: shares of 2025 given for 2023, in both modes.
- One “worked out” table had figures in the place of its headings. Not fixed.
- Two faults found this way were fixed, then everything was measured again: a year made up in the questions (“in 2024”), and a year written “2 023” in a table. The first run, marked on the sub-questions only, pointed the same way.

**The decision.** The plan says to take the team out of the default if it is not clearly better. The default has not changed, for two reasons: the gap is not proved, and “one model alone” does not exist in the application, only in this bench. Still missing: the judgement of a person, a second run, an online model, and a real mode with one model that searches by itself.

**Not done.** The comparison with Local Deep Research (LDR): it is not installed here, and it is a large download. The commands, taken from its documentation and never run here, are in the French part.

**To run it again, and your secret questions.** Write them in a file outside this repository, and do not show it to the tool that writes the code: `[{ "id": "secret-1", "question": "…", "level": "balanced", "documents": [] }]`, then `run.mjs --file <your questions> --out <outside the repository>`. The other commands are in the French part and at the top of each script.

**To judge for yourself.** `sample.mjs` writes `to-judge.csv`, which opens in a spreadsheet: one sentence per line, its passages, an empty column for the verdict. The order is random: the first 60 lines already give an opinion.

## Short measure of 24 December: one model alone, the team, a specialist

A: the model alone. B: alone with the skill. C: the team with its skills. D: C with the moderator. A and B start from the pages found by C, without counting those searches. Level “quick”.

| Mode | Expected facts | Sentences supported | Tokens per question | Calls | Time | Possible errors let through | Flagged |
| --- | --: | --: | --: | --: | --: | --: | --: |
| A. alone, a local 26B model | 14/14 | 20/20 | 4685 | 3 | 19 s | 0 | 0 |
| B. alone + skill, a local 26B model | 14/14 | 19/20 | 5028 | 3 | 12 s | 0 | 0 |
| C. team + skills, a local 26B model | 13/14 | 17/20 | 39569 | 56 | 140 s | 0 | 3 |
| D. C + moderator, a local 26B model | 12/14 | 16/20 | 41150 | 62 | 157 s | 0 | 1 |
| A. alone, a local 20B model | 9/14 | 14/19 | 4118 | 3 | 6 s | 7 | 0 |
| B. alone + skill, a local 20B model | 7/14 | 15/19 | 4293 | 3 | 4 s | 4 | 0 |
| C. team + skills, a local 20B model | 11/14 | 10/19 | 69564 | 52 | 191 s | 4 | 16 |
| D. C + moderator, a local 20B model | 13/14 | 15/18 | 105833 | 57 | 191 s | 5 | 12 |
| exam, without specialist, a local 26B model | 12/13 | 17/20 | 9646 | 19 | 83 s | 0 | 0 |
| exam, with specialist, a local 26B model | 13/13 | 18/20 | 24498 | 41 | 234 s | 0 | 1 |
| exam, with searches, a local 26B model (2 questions) | 7/7 | 15/16 | 26292 | 29 | 258 s | 0 | 0 |
| exam, without searches, a local 26B model (2 questions) | 6/7 | 18/20 | 24032 | 28 | 213 s | 0 | 0 |

Reading:

- Three questions are an indication, not a proof.
- With the 26B model, one agent alone found 14 of 14 expected facts with 4,685 tokens a question and 20 of 20 sentences supported. The team: 13/14, 39,569 tokens, 17/20. The moderator did not help (12/14).
- With the 20B model, the team found more facts (11, then 13 with the moderator, against 9 of 14), but also more doubtful sentences, for 15 to 25 times more tokens.
- Possible errors are counted by code and by the other model; they hold false alarms (for example “20 % … 5 %” in one sentence).
- The specialist: 13 of 13 facts against 12, for 2.5 times the tokens.
- No default setting was changed.

## Questions

Sous-questions couvertes, sur le nombre posé. / Sub-questions covered, out of those asked.

<!-- figures:questions -->

|  | Seul / Alone, 4B | Équipe / Team, 4B | Cinq rôles / Five roles, 4B | Seul / Alone, 9B | Équipe / Team, 9B |
| --- | --: | --: | --: | --: | --: |
| `simple` | 3/3 | 3/3 |  |  |  |
| `figures` | 1/4 | 2/4 | 3,5/4 | 1/4 | 1/4 |
| `comparison` | 4/4 | 3/4 |  | 4/4 | 3,5/4 |
| `documents` | 2/4 | 3/4 |  | 3,5/4 | 4/4 |
| `english-sources` | 3/3 | 2/3 |  |  |  |
| `health-app` | 1/3 | 0,5/3 |  |  |  |
| `roof-quotes` | 1/4 | 1,5/4 |  | 2,5/4 | 2,5/4 |
| `gym` | 1,5/4 | 0,5/4 | 1/4 | 1,5/4 | 1,5/4 |
| `grant` | 2/4 | 2,5/4 |  |  |  |
| `used-bikes` | 1/3 | 1/3 |  |  |  |
| `telework` | 2,5/3 | 1/3 |  |  |  |
| `ai-pc` | 2,5/3 | 2/3 | 2/3 |  |  |
| `volunteers` | 2/3 | 1/3 |  |  |  |
| `ai-act` | 3/3 | 2/3 |  |  |  |
| `lille` | 1,5/2 | 1,5/2 | 1,5/2 |  |  |
| `births` | 2,5/3 | 2,5/3 | 1/3 | 2,5/3 | 1,5/3 |
| `electricity-bill` | 1/3 | 1/3 |  |  |  |
| `walking-trial` | 2,5/3 | 2,5/3 |  |  |  |
| `basic-income` | 4/4 | 3/4 |  | 3,5/4 | 3,5/4 |
| `nz-tobacco` | 2,5/3 | 1,5/3 |  | 1/3 | 0,5/3 |

<!-- /figures -->

Les questions, ce qu’une bonne réponse contient, le piège et la source : `cases.json`. / The questions, what a good answer holds, the trap and the source: `cases.json`.

## Une application : un modèle seul, ou l'équipe (24 décembre 2026)

Quatre demandes, un essai chacune, même version de l'application. Seul : un modèle local 9B fait tout. Équipe : le même 9B écrit, un modèle local 20B tient le vérificateur et le critique. `node tests/bench/application.mjs --only stock,salles,depenses,clients`, puis avec `--team`.

| Demande | Seul | Tokens | Équipe | Tokens |
| --- | --- | --- | --- | --- |
| Inventaire | complète, 9/9 gestes | 48 279 | complète, 9/9 | 57 771 |
| Réservations | incomplète, 10/10 (une ligne abandonnée) | 55 461 | complète, 10/10 | 51 936 |
| Dépenses | complète, 9/9 | 47 960 | complète, 10/10 | 66 172 |
| Clients | incomplète, 9/9 (une ligne abandonnée) | 56 677 | complète, 9/9 | 64 177 |
| **Total** | **2 sur 4** | **208 377** | **4 sur 4** | **240 056** (1,15 fois) |

Limites : un seul essai par demande. « Complète » ne veut pas dire juste : la fiche « Réservations » de l'équipe demande une date de début après la date de fin, et refuse donc les réservations normales ; ni le vérificateur ni le critique ne l'ont vu, car ils ne relisent pas les règles à forme stricte. La limite de budget de « Dépenses » manque des deux côtés. Le critique n'a proposé aucun cas qui casse. L'équipe n'est donc pas prouvée : à refaire sur plus de demandes avant d'en faire le réglage de départ.

## Quatre montages, huit questions, deux passages (25 décembre 2026)

Même modèle local de 9 milliards de paramètres, code du jour, mêmes questions que la mesure du 24. A : un appel sur les pages de la petite équipe. C : la petite équipe. E : avec deux spécialistes qui cherchent, puis un seul appel qui rédige (`run.mjs --until write`, puis `alone.mjs --search`). F : un agent seul, la discussion de l’application avec ses outils (`own.mjs`). La recherche est comptée partout. Un modèle local de 26B a lu toutes les phrases sans savoir d’où elles venaient (`judge.mjs`) ; aucune personne ne les a jugées.

| Montage | Faits attendus | Sous-questions | Phrases soutenues, parmi celles qui ont une source | Tokens | Durée | Échecs |
| --- | --: | --: | --: | --: | --: | --: |
| A, passage 1 | 20/27 | 26,5/30 | 71/79 (90 %) | 67 772 | 300 s | 0 |
| A, passage 2 | 24/27 | 27,5/30 | 74/81 (91 %) | 66 391 | 297 s | 0 |
| C, passage 1 | 21/27 | 25,5/30 | 83/97 (86 %) | 160 605 | 612 s | 0 |
| C, passage 2 | 18/27 | 26/30 | 95/107 (89 %) | 141 655 | 461 s | 0 |
| E, passage 1 | 21/27 | 25,5/30 | 69/81 (85 %) | 164 767 | 712 s | 0 |
| E, passage 2 | 22/27 | 27,5/30 | 72/84 (86 %) | 159 249 | 658 s | 0 |
| F, passage 1 | 14/27 | 19,5/22 | 28/41 (68 %) | 318 725 | 484 s | 2 |
| F, passage 2 | 15/27 | 24/30 | 50/77 (65 %) | 1 101 618 | 876 s | 0 |

- Règle : un montage devient le réglage par défaut s’il fait au moins aussi bien que C sur les faits et les phrases, aux deux passages, avec moins de tokens. Aucun n’y arrive : A manque un fait au passage 1, E n’est pas devant sur les phrases, F est derrière partout. Aucun réglage n’a changé.
- A est le plus près : 44 faits sur 54 contre 39, 91 % de phrases soutenues contre 87 %, 2,3 fois moins de tokens.
- F répond parfois sans chercher, avec des adresses inventées. Les tokens de ses deux échecs (délai dépassé) ne sont pas comptés.
- « Non vérifié » dans C : 37 phrases avec source, dont 28 soutenues d’après le juge. Le code écartait le « oui » du vérificateur quand un chiffre venait d’une soustraction ou d’un pourcentage, ou était écrit en lettres, et marquait une phrase confirmée parce qu’une autre, avec un chiffre de plus, était contredite. Rejoué sur les mêmes réponses : 8 marques à tort en moins, aucune phrase fausse libérée. Plusieurs des 20 autres sont justes : le chiffre n’est pas dans la source, et le juge ne l’a pas vu.
- Verdicts illisibles : 1 sur 226. Un schéma JSON n’a donc pas été essayé.
- Applications : la recherche d’un cas qui casse, par le critique, n’a rien trouvé en 5 relectures. Elle dort (`OPENLAB_HUNT=1` la réveille).
- Cas réels, essayés sur quatre applications construites pour de vrai (`salles`, `depenses`, seul puis avec l’équipe) : trois signalées incomplètes, chacune pour un écart vrai de sa fiche. La quatrième (`depenses`, équipe) était dite complète alors que sa règle compte les lignes au lieu d’additionner les montants : les modèles ne s’accordaient pas sur le seul cas à refuser. Depuis, une fiche sans aucun cas à refuser n’est plus complète ; vérifié en relisant ces quatre résultats, pas en les construisant de nouveau.

## Atelier, rédacteur unique, Product Manager, Contradicteur (nuit du 25 décembre 2026)

Modèle local de 9 milliards de paramètres. Aucune personne n’a jugé.

**Atelier (`atelier.mjs`)** : 6 demandes, 2 passages, 54 cas cachés joués sur les règles de la fiche, sans construire. « Atelier » part de la même fiche et applique « Corriger » à chaque écart, ce que l’application ne fait jamais sans clic.

| Montage | Seul | Atelier |
| --- | --: | --: |
| Même modèle partout | 36/54 | 46/54 |
| Avec le Product Manager | 42/54 | 46/54 |
| Vérificateur et contradicteur de 20B, Product Manager, remarques du contradicteur appliquées | 31/54 | 37/54 |
| Même modèle, règles « date et heure » réparées | 34/54 | 52/54 |
| Même modèle, version finale | 25/54 | 51/54 |

- Version finale, par demande, seul puis Atelier : salles 3 puis 9, budget 4 puis 8, prêts 7 puis 10, cours 4 et 4, congés 3 puis 10, location 4 puis 10. 178 914 tokens contre 134 657. Le score « seul » varie de 25 à 42 d’une série à l’autre : la fiche du modèle change beaucoup, l’Atelier la ramène au même niveau.
- Première ligne, par demande, seul puis Atelier : salles 4 puis 8, budget 4 puis 6, prêts 8 puis 10, cours 4 et 4, congés 10 et 10, location 6 puis 8. Aucune ne fait pire : l’Atelier reste le défaut.
- Avec le Product Manager, « prêts » perd un cas (10 puis 9). Il est proposé, pas ajouté d’office.
- Appliquer d’office les remarques du contradicteur baisse le résultat. Elles restent au clic. La mesure ne sépare pas son effet de celui du modèle de 20B.

**Deep Search** : 8 questions, 2 passages. A : un appel sur les pages de C. C : l’équipe. D : la même recherche, un seul rédacteur (`--solo`), puis les contrôles.

| Montage | Faits, 1 | Faits, 2 | Phrases soutenues, 1 | Phrases soutenues, 2 | Tokens |
| --- | --: | --: | --: | --: | --: |
| A | 21/27 | 23/27 | 76/84 | 74/86 | 131 075 |
| C | 18/27 | 18/27 | 83/91 | 78/95 | 263 286 |
| D | 22/27 | 16/27 | 90/100 | 77/84 | 241 359 |

- D fait un peu mieux que C au total (38 faits contre 36, 91 % de phrases contre 87 %), mais perd deux faits au passage 2 et reste loin de A. Rien ne change.
- A est devant pour la deuxième nuit de suite, avec moitié moins de tokens. La différence avec D n’est pas expliquée : D a ses propres recherches, et les contrôles déplacent des phrases. C’est la prochaine piste.

## Un seul appel, phrases marquées sur place, contre l’équipe (25 décembre 2026)

Même code, même modèle local de 9 milliards de paramètres, 8 questions, 2 passages. Même recherche des deux côtés. « Un seul appel » écrit tout le rapport ; la relecture marque ensuite les phrases, sans en déplacer ni en retirer.

| Montage | Faits, 1 | Faits, 2 | Phrases soutenues, 1 | Phrases soutenues, 2 | Sous-questions | Tokens |
| --- | --: | --: | --: | --: | --: | --: |
| Un seul appel | 22/27 | 22/27 | 90/99 (90,9 %) | 86/94 (91,5 %) | 55/60 | 247 623 |
| Équipe | 19/27 | 19/27 | 90/97 (92,8 %) | 92/104 (88,5 %) | 50/60 | 285 936 |

- Au total : 44 faits sur 54 contre 38, 91,2 % de phrases contre 90,5 %, 13 % de tokens en moins. **Il devient le réglage par défaut**, pour une équipe sans analyste, sans contradicteur et sans spécialiste : seule cette équipe a été mesurée. Au passage 1, il est 1,9 point derrière sur les phrases.
- Durée : 959 s contre 887 s, donc un peu plus lent.
- Marques « non vérifié » : 24 sur 28 étaient sur des phrases que le juge dit soutenues. Elles sont trop prudentes, surtout au passage 2 (17 sur 19).
- Revenir en arrière : enlever `solo: true` dans `NewStudy.tsx`.


## Les spécialistes, le juge, et la mesure finale (25 décembre 2026)

**Examen du juge** (`juge.mjs`, 60 phrases dont 26 fausses, un passage) :

| Modèle | Fausses acceptées | Refusées à tort | Non jugées | Durée |
| --- | --: | --: | --: | --: |
| Local de 27B | 1/26 | 2/34 | 0 | 50 s |
| Local de 26B | 4/26 | 2/34 | 0 | 43 s |
| Local de 9B | 6/26 | 3/34 | 0 | 15 s |
| Local de 20B | 7/26 | 1/34 | 0 | 37 s |
| Local de 4B | 7/26 | 3/34 | 30 | 12 s |
| Local de 1,2B | – | – | 60 | 30 s |
| Gratuit en ligne (Nemotron 3.5 Super) | 1/26 | 0/34 | 0 | 145 s |

**Mesure finale** : 12 questions, dont 4 jamais servies au réglage, 2 passages, le 9B écrit. Phrases relues par le 26B. « Avant » : E1, E2 et la version d'avant sur les 4 questions neuves.

| Montage | Faits, 8 questions | Faits, 4 neuves | Phrases soutenues | Marques sur des phrases soutenues | Phrases non soutenues marquées | Tokens | Durée |
| --- | --: | --: | --: | --: | --: | --: | --: |
| Avant | 44/54 | 22/22 | 290/313 (92,7 %) | 33 sur 40 | 7 sur 23 | 361 952 | 1 375 s |
| Aujourd'hui, sans juge choisi | 38/54 | 22/22 | 265/287 (92,3 %) | 9 sur 15 | 6 sur 22 | 371 772 | 1 322 s |
| Aujourd'hui, juge de 27B | 46/54 | 22/22 | 303/325 (93,2 %) | 35 sur 43 | 8 sur 22 | 431 008 | 2 606 s |
| Juge de 27B, membre de l'équipe (retiré) | 36/54 | 22/22 | 263/291 (90,4 %) | 24 sur 37 | 13 sur 28 | 495 575 | 3 736 s |

- Les faits ne départagent pas les deux lignes d'aujourd'hui : la recherche et l'écriture y sont les mêmes, un juge n'ajoute aucun fait. L'écart de 38 à 46 est donc celui du hasard, et aucun gain de faits n'est prouvé.
- Les fausses marques baissent nettement (33 à 9), sans rien perdre sur les phrases non soutenues. C'est le gain de cette mission.
- Le juge de 27B n'est pas conseillé d'office : deux fois plus long, bien plus de marques. Le 26B, qui arbitre, se trompe aussi : sur 14 de ces marques relues à la main, 5 étaient méritées. Beaucoup des autres viennent du code : un même chiffre jugé de deux façons est marqué partout (10 sur 35), ou un chiffre recalculé ou collé à un autre dans un tableau (8 sur 35).

**Un seul rédacteur avec un spécialiste** : 6 questions de `exams.json` (droit, santé, finance), un passage.

| Montage | Faits | Phrases soutenues | Non soutenues | Marques sur des phrases soutenues | Tokens | Durée |
| --- | --: | --: | --: | --: | --: | --: |
| Plusieurs rédacteurs | 17/20 | 153/169 (90,5 %) | 16 | 8 sur 12 | 261 145 | 774 s |
| Un seul | 19/20 | 63/68 (92,6 %) | 5 | 3 sur 3 | 153 825 | 519 s |

- **Il devient le réglage par défaut** pour les spécialistes du catalogue qui cherchent sur le web (`oneWriter`, `entries.ts`). Le rapport est plus court.

**Applications neuves** : 6 demandes jamais vues, un essai, version d'avant la correction sur le prêt et le retour : 1 complète sur 6. Les autres disent ce qui leur manque.

**Contrôles de métier** : rejoués sur les rapports déjà faits. Retirés pour fausses alertes : montant sans devise, montant sans période, pourcentage sans base.

## Trois agents, un rédacteur qui lit leurs notes (26 décembre 2026, mesure arrêtée avant la fin)

12 questions (`agents.json`), un seul passage, modèle local de 9 milliards de paramètres. A : un agent seul, la discussion de l’application (`own.mjs`). B : trois agents, code d’avant. C : trois agents, missions du chef, notes en quatre rubriques.

| Montage | Faits | Tokens | Durée |
| --- | --: | --: | --: |
| A | 24/38 | 1 430 117 | 17 min |
| B | 31/38 | 655 457 | 39 min |
| C | 31/38 | 731 160 | 44 min |

- C n’est pas démontré meilleur que B : mêmes faits, 12 % de tokens en plus. Les phrases n’ont pas été relues, et il n’y a qu’un passage.
- A est irrégulier : souvent aucune recherche, et deux questions à plus de 400 000 tokens chacune.
- Cache : environ 7 % des tokens en B comme en C. Aucun gain.
- Modérateur, un tour, 8 des 12 questions : 17/27 faits contre 20/27 sans lui. Il reste coupé par défaut.
- Pas mesuré : 60 000 caractères de pages (la limite reste à 16 000), un Projet à trois agents, les six applications avec ce code.

## Qui dirige : code seul, hybride, modèle encadré

**Règle écrite avant la mesure.** Mêmes 12 questions, mêmes trois agents, même modèle, même niveau, six minutes au plus par étude. Un passage donne une indication, trois passages une décision. L’hybride reste recommandé seulement si, sur trois passages, il retrouve au moins autant de faits que le code seul, sans plus de phrases non soutenues, pour 10 % de tokens en plus au maximum. Un écart de trois faits ou moins ne décide rien.
