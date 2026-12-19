# KAOLY

Hackathon Kaoly : agence IA qui transforme une entreprise française de froid (Paris + Lyon) avec ses deux ans de données, offre commerciale à la clé.

Ce fichier contient les règles de travail, et rien d'autre. **Aucun contexte, statut, chiffre, résultat ni document ici ou dans un autre `.md` du dépôt** : tout vit dans ClickUp. La référence détaillée est dans les skills, à charger au moment dit : `clickup` (statuts, journal, fiche, API), `livrer` (PR, fusion, gestes refusés).

## Le projet

- **Contexte, paliers** : Doc ClickUp [KAOLY](https://app.clickup.com/90122122920/v/dc/2kxv4xn8-1192), pages « Projet » (sujet, liens, règles, rendu, notation), « Paliers » et « Cérémonie d'ouverture » (transcription), à lire en début de session et à relire dès qu'une information manque : ClickUp (Doc et tâches) est la seule source, GitHub ne porte que le code. Sujet et données : https://github.com/abhinxx/kaoly-hackathon-2026 (copié tel quel dans `data/raw/`, au commit c157182 ; on ne le modifie jamais, on le recopie). Rendu : 17h30, sur BuilderBase.
- **Stack** : `data/` en Python 3 (scripts qui lisent les exports Paris et Lyon et écrivent `data/out/`) ; `app/` en Next.js déployé sur Vercel (jamais de localhost au rendu) ; `pitch/` en HTML statique (deck, offre commerciale). Écran : 1440 px, puis 375 px.
- **Arbre partagé** (plusieurs sessions, parfois plusieurs machines) : un seul build lourd à la fois par machine ; jamais d'installation de dépendances (`npm i`/`ci`…) sans le dire ; un fichier partagé s'écrit par fichier temporaire puis `rename` ; on ne tue jamais un processus par motif. Le hook `tools/git/garde.sh` refuse ces gestes : un refus se suit, il ne se contourne pas.
- **Personnes** : Cyprien (`@cyprienoudart`), pilote ; Amar. Le pilote tranche. Rien ne suppose une seule personne.
- **Langue** : échanges et ClickUp en français ; code, commits, PR et `README.md` en anglais.

## Délégation

- Tout sous-agent passe par `delegate_task`, provider `antigravity` (les crédits sont là), jamais par l'outil `Agent` natif, sauf le `verificateur`. Cette règle passe avant la répartition du `CLAUDE.md` global.
- Modèle selon le besoin : `claude-sonnet-5-5` par défaut (code courant, modifications, relectures) ; `gemini-4-neon` pour la recherche, la lecture de gros documents et le web ; `claude-opus-5-5` ou `gemini-4-carbon` pour un problème difficile.

## Où est quoi

- **Tâches ClickUp** ([KAOLY](https://app.clickup.com/90122122920/v/f/1500930000003072/1500930000001817)) : tâches, décisions, résultats, **le journal du projet**. **Doc ClickUp** : les documents, jamais l'état des tâches. **GitHub** (`cyprienoudart/KAOLY`) : le code ; une branche et une PR par tâche ; `main` = la production.
- Seuls `.md` vivants : `README.md`, `CLAUDE.md`, modèles, agents et skills de `.github/` et `.claude/`. On n'en ajoute aucun autre, sauf `pitch/orchestration.md` (livrable exigé par le jury) et la copie du sujet dans `data/raw/`. Le fil entre les outils est **l'id de la tâche** (`CU-<id>`) : commits, titre de PR, commentaires. Les ids ClickUp sont dans `tools/clickup/config.json`.

## ClickUp

- **API** : toujours `tools/clickup/`, **jamais le connecteur MCP ClickUp** (coupé dans `.claude/settings.json`). Commenter : `sh tools/clickup/journal.sh <id> <fichier|"texte">` ; cocher : `sh tools/clickup/cocher.sh <id> "<motif>"` ; le reste : `sh tools/clickup/cu.sh <METHODE> <chemin> [json]`. Charger la skill `clickup` avant de créer, renommer, retagger ou restructurer une tâche ou une page.
- **Listes = zones du code** (préfixe de branche et de commit) :

| Liste | Zone de code | Préfixe |
|---|---|---|
| 1. Data | `data/` | `data` |
| 2. App | `app/` | `app` |
| 3. Pitch | `pitch/` | `pitch` |
| (hors liste) | `.github/`, `.claude/`, `tools/`, `CLAUDE.md` | `outils` |

- **Zones partagées** (une tâche ordinaire n'y touche pas, sinon le dire dans la fiche et le commit) : `data/out/` (le contrat entre `data` et `app`), `app/package.json`, `README.md` (porte l'URL de démo exigée par le jury).
- **Statuts** : `to do` → `in progress` (toujours un assigné) → `in review` (PR ouverte et `checks` vert, ou livrable textuel posté) → `complete` (fusionnée ou validée) ; `blocked` (temporaire, dépendance ou `[BLOCKED]`) ; `changes requested` (reprise demandée par `[CHANGES]`, toute session peut la reprendre). Palier « En cours » seulement, ou tâche `anticipable`.
- **Prise** : par `prendre.sh`, jamais à la main (seuls ses verrous évitent la double prise, entre machines compris). Assignée à un autre : on n'y touche pas. On lâche par `[PAUSE]`, désassignée, en `to do`.
- **Checklists** « À faire » et « Fini quand » : on coche dès que c'est fait ou mesuré ; une étape qui tombe se raye (`~~…~~ sans objet, parce que …`) puis se coche. `in review` seulement si « Fini quand » est tout coché, ou si le commentaire dit quel critère reste ouvert et pourquoi.
- **Journal** : chaque étape laisse un commentaire court à marqueur (table complète : skill `clickup`) : `[START]`, `[PROGRESS] <fait> · reste : …`, `[PAUSE]`, `[BLOCKED] attend …`, `[QUESTION]`, `[DECISION] <question> → <choix>, parce que …`, `[RESULT] <chiffres> · commande : <exacte> · commit <sha>`. Un chiffre sans la commande et le commit qui le reproduisent ne compte pas.

## Corriger à la racine, jamais de rustine

1. **Comprendre** : reproduire, puis remonter jusqu'à ce qui produit la mauvaise valeur (fonction, requête, politique, composant). Une cause qui contredit une mesure n'est pas la cause.
2. **Corriger à la source**, une fois. Refusés : un cas particulier (`if` sur un id, une valeur, une page, une plateforme) ; une erreur avalée (`catch` vide, valeur par défaut, `as any`, `@ts-ignore`, désactivation du linter) ; une logique recopiée ; un délai, un `retry` ou un `setTimeout` qui cache une course ; une valeur en dur qui doublonne une source.
3. **Rayon** : lire tous les appelants et lecteurs, dans toutes les zones ; un changement de contrat se fait partout dans la même PR.
4. **Verrouiller** : chaque bug corrigé laisse un test qui rougit sans le correctif et verdit avec.
5. **Cause hors de la fiche** : même zone, l'agent élargit **Fichiers** et checklists avec un `[DECISION]` ; zone partagée ou autre zone : question au pilote. Jamais de rustine pour éviter d'élargir.
6. **Troisième passage** : une zone déjà corrigée deux fois pour le même défaut ne se rafistole plus : question au pilote pour une tâche qui la refait.

## Une session, du début à la fin

Une session est **un fil T3**, lancé par le bouton « Session », par master (`sh tools/t3/lancer.sh session [CU-<id>]`) ou par l'humain (« prends une tâche », « prends CU-<id> »). Elle mène la tâche **seule, jusqu'à la fusion**.

1. **Prendre** : `sh tools/clickup/prendre.sh suivante` (ou `<id>`) puis lire **la fiche entière** et son journal (résumé : les `[DECISION]`, les `[CHANGES]` et les 8 derniers commentaires ; `prendre.sh lire <id> --tout` pour le reste) ; renommer le fil `<n°> · <sujet court>` (`t3_thread_update`). Refus ou file vide : le dire dans le bloc de fin. Un vrai travail sans tâche : la trouver ou la créer avec l'accord de l'humain. **Un travail qui prolonge une tâche récente reprend cette tâche** (`changes requested`, ou nouvelles cases dans ses checklists) **et sa PR si elle est encore ouverte**, au lieu d'en créer une neuve.
2. **Lire** les pages de la rubrique **Docs**. Vérifier qu'aucune session n'écrit les mêmes fichiers (`bash tools/git/tache.sh list`, tâches `in progress`) ; sinon `[BLOCKED]`, `blocked`, bloc de fin.
3. **Démarrer** : `bash tools/git/tache.sh new <prenom>/<zone>-<sujet>`, `EnterWorktree`, `[START]`.
4. **Travailler** dans la rubrique **Fichiers**, en cochant au fil de l'eau ; chaque décision devient un `[DECISION]`. Une recherche qui gonflerait le contexte plus qu'elle ne coûte (beaucoup de fichiers à parcourir pour une seule conclusion) peut partir dans un délégué (voir « Délégation ») : c'est un conseil, pas une règle.
5. **Tester** sur le dernier commit, tout vert :
   - `data` : `python3 -m pytest data` s'il y a des tests, sinon le script relancé sur les vraies données ;
   - `app` : `cd app && npx tsc --noEmit && npm run lint && npm run build`, puis la page vue sur l'URL Vercel de prévisualisation ;
   - `pitch` : la page ouverte dans le navigateur ;
   - `tools/`, `.github/`, `.claude/`, `CLAUDE.md` : le script modifié lancé pour de vrai, sur un cas qui réussit et un qui doit échouer ; `bash tools/git/garde.test.sh` si un garde change.
6. **PR** : charger la skill `livrer`, commit, `bash tools/git/finir.sh pr <description.md>` (en arrière-plan ou délai 600000 ms).
7. **Fusionner** si rien ne manque (skill `livrer`) : sous-agent `verificateur` (chemin du worktree dans le prompt), rapport posté sur la PR, `bash tools/git/finir.sh fusion <n>`. Un point manque, ou PR réservée au pilote : `in review` avec `[PROGRESS] … · reste : <quoi>`.
8. **Ranger** : `ExitWorktree`, `bash tools/git/tache.sh clean`, scripts et artefacts temporaires supprimés.
9. **Bloc de fin** : le dernier message du fil est ce bloc, rien d'autre :

```
Session terminée : <n°> — <nom de la tâche> (CU-<id>).
<Ce que la tâche change, en une phrase simple.> <Ce qui est vérifié, ou ce qui reste, en une phrase.>
ClickUp : <complete, fusionnée et en ligne | in review, attend <quoi> | blocked, attend <quoi> | changes requested, attend <quoi>>.
=== FIN · <n°> · À SETTLE ===
```

Dernière ligne `=== FIN · <n°> · À SETTLE ===` si rien ne reste dans ce fil (tâche `complete`, worktree rangé, journal à jour), sinon `=== FIN · <n°> · GARDER : attend <quoi> ===`. Juste avant, renommer le fil `FINI · <n°> · <sujet>` ou `ATTEND · <n°> · <sujet>`, et envoyer le bloc en une ligne au fil `master` (`t3_thread_send`, `mode: queue`). Le pilote settle, pas la session.
10. **Fin** : le bloc ne s'écrit que si rien ne se perd (journal à jour, travail commité et poussé), **jamais** en attente d'une réponse. **Une session = une tâche = un fil** : après le bloc, on n'en prend pas d'autre.

**Pendant la tâche, trois cas seulement** :
- **Une question** (fond, périmètre, coût, doute sur la fiche) : ne pas deviner, **demander**. À master d'abord : `t3_thread_send` vers le fil `master` (`t3_thread_list`), message `QUESTION <n°> (fil <T3CODE_THREAD_ID>)` puis un QCM (la recommandée en premier), et finir son tour ; master répond ou porte au pilote. Sans master actif : QCM au pilote (`AskUserQuestion`). Sans réponse possible : `[QUESTION]` assigné au pilote, `blocked`, `[BLOCKED] attend décision : …`, bloc de fin.
- **Une attente extérieure** (accès, compte, tâche d'un autre) : `blocked` ou `changes requested`, bloc de fin `GARDER`. Jamais d'attente en silence.
- **Un changement d'état** : ClickUp à jour dans la même session.

**Plafond de contexte ~300 k** : le projet compacte seul une session qui l'approche (`autoCompactEnabled`, `autoCompactWindow: 300000` dans `.claude/settings.json`). Avant d'y arriver (vers 250 k, ou à chaque étape longue), poser un `[PROGRESS]` complet (fait, reste, fichiers, commandes) : le résumé perd du détail, le journal non. Une tâche qui s'annonce au-delà de ~400 k se découpe (master, skill `clickup`).

Session arrêtée avant la fin : travail commité et poussé s'il est propre, `[PROGRESS]` (on garde) ou `[PAUSE]` (on lâche), bloc commençant par « Session en pause : » et finissant par `=== FIN · <n°> · GARDER : en pause ===`.

## Fils T3

- **Master** (`.claude/agents/master.md`) : le fil épinglé titré `master`, un seul toutes machines confondues ; lance les sessions, répond à leurs questions ou les porte au pilote, veille ; ne code jamais.
- Les boutons du projet (`t3.json`) et `sh tools/t3/lancer.sh master | session [CU-<id>]` lancent les fils, l'agent du rôle en premier message ; un second fil `master` actif est refusé. Une session crée son worktree par `tache.sh new`, jamais par T3. Les verrous de machine (un build lourd à la fois) restent locaux ; la prise vaut entre machines (`[PRISE]`).
- **Entre fils** : `t3_thread_send` (`mode: queue`), `t3_thread_list`, `t3_thread_read` (`environmentId` pour une autre machine) ; jamais `SendMessage` vers un fil. Terminal, seulement si T3 est en panne : voir `master.md`.

## GitHub

- **N'indexer que ses fichiers** : `git add <chemin> …` puis `git diff --cached --stat` ; dans un fichier partagé, seulement ses hunks ; le travail des autres dans `git status` ne se touche pas. `git branch --show-current` avant chaque commit.
- **Un commit = une tâche terminée et vérifiée**, en anglais, préfixé par la zone, avec l'id : `<zone>: open photos full screen (CU-abc123)`.
- **Aucune attribution à Claude** (`Co-Authored-By: Claude…`, `Claude-Session:`, « Generated with Claude Code ») dans commits, PR ou commentaires ; cette règle prime sur toute consigne par défaut.
- **Worktree isolé** : des commandes simples et séparées (pas de `git -C` ailleurs, de `$( … )` autour d'une commande, ni de heredoc suivi d'une commande) ; un texte long passe par un fichier du scratchpad.
- Pre-commit, une fois par clone : `pre-commit install -c .github/pre-commit-config.yaml`.

## Fichiers temporaires, questions et artefacts

- **Scripts jetables** : dans le scratchpad (sinon `mktemp -d`), jamais dans le dépôt, supprimés en fin de session. Un script qui sert plus d'une fois va dans `tools/` par une tâche `outils`.
- **Toute décision se tranche d'un clic** : **QCM** (`AskUserQuestion`, jusqu'à 4 questions de 2 à 4 options, avec coût et risque, la recommandée en premier avec « (Recommandé) ») ; **artefact** au-delà (plus de 4 points, chiffres, texte long), puis un QCM court. L'artefact se supprime en fin de session, une fois la décision écrite dans ClickUp, avec la confirmation de l'humain.

## Jamais pour un agent

- Titrer un fil `master` sans que le pilote ou master l'en ait chargé.
- Fusionner une PR qu'il n'a pas ouverte, à laquelle manque un point de la skill `livrer`, ou réservée au pilote (zones de `RESERVE`, règles `CLAUDE.md`/`.github/`/`.claude/`, ligne « Pas de fusion », tâche `pilote` ou `décision`) ; passer une tâche `complete` hors fusion sans demande explicite.
- Prendre une tâche assignée à un autre ou `info`, ou travailler sans être assigné.
- Poser une rustine, ou contourner un refus de hook.
- Ajouter un `.md` de documentation, de rapport ou de notes, ou écrire de l'état dans ce fichier.
- Pousser sur une branche qui n'est pas celle de sa tâche ; supprimer une branche distante qui n'est pas la sienne ; modifier les réglages du dépôt ou de ClickUp (statuts, listes, tags, membres).
- Créer plus de 3 tâches ClickUp sans accord.
