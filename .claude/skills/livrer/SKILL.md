---
name: livrer
description: Livrer une tâche KAOLY - commit, PR par finir.sh pr, fusion par finir.sh fusion (les quatre points à tenir, ce qui reste au pilote), conflits, gestes git refusés par garde.sh. À charger avant le commit d'une tâche de code, et avant toute fusion.
---

# Livrer : commit, PR, fusion

**Une seule branche vivante : `main`, la production.** Chaque tâche a sa branche, son worktree (`.claude/worktrees/`, par `tache.sh new`, jamais par T3) et sa PR vers `main`. Le clone principal reste sur `main` sans travail.

## Commit

- Seuls les fichiers de la rubrique **Fichiers** de la fiche ; `git add <chemin> …`, `git diff --cached --stat`, `git branch --show-current` : la branche de sa tâche (le hook ne refuse que `main`).
- Un commit par tâche terminée et vérifiée, pas de chapelet de retouches. L'auteur est la personne qui a lancé la session ; aucune attribution à Claude.

## Gestes refusés par `tools/git/garde.sh`

Commit ou push sur `main`, `push --force`, `git add -A`/`.`/`-u`, `commit -a`, `--no-verify`, `stash`, `rebase`, tags, `checkout`/`restore` d'un fichier partagé, `npx next`/`npx tsc`, `npm i`/`ci` sans `KAOLY_INSTALL=1` (après l'avoir dit), `pkill`/`killall` et `kill` sur un `pgrep`, un second `next build` (vu par son titre `next-build (v…)`). Table de cas : `bash tools/git/garde.test.sh`, lancée par `checks` ; un refus à tort se corrige dans `garde.py` avec son cas, jamais en contournant.

## Ouvrir la PR

`bash tools/git/finir.sh pr <description.md>` (en arrière-plan, ou délai 600000 ms : il attend des minutes). Titre = sujet du dernier commit (`<zone>: … (CU-<id>)`) ; description d'après `.github/pull_request_template.md` (ligne « **Tâche ClickUp** » comprise), écrite dans le scratchpad. Il refuse sur `main`, sur un arbre sale, sans `CU-<id>` ou avec une attribution, puis pousse, ouvre la PR, attend `checks` (sans Actions : `ci_locale.sh <n>`) et poste `[PR]` ; l'Action « ClickUp statut » passe la tâche `in review`. Lire les lignes ATTENTION ; rouge : corriger, relancer.

## Fusionner (= mettre en ligne)

`main` est protégée : PR, squash seul, fils résolus, `checks` vert. La session qui a ouvert la PR la fusionne par `bash tools/git/finir.sh fusion <n>` quand rien ne manque, sur le dernier commit :

1. **GitHub** : `checks` vert, fils résolus, `MERGEABLE`. Conflit : `git fetch origin main && git merge origin/main` dans le worktree, tests de la zone, repousser ; un conflit entre deux comportements : question au pilote.
2. **Tests** : ceux de l'étape 5 de `CLAUDE.md`, verts dans le worktree.
3. **Fiche** : chaque critère « Fini quand » tenu, preuve dans le tableau de la PR ; seuls les fichiers de la rubrique **Fichiers**.
4. **Relecture** : rapport du sous-agent `verificateur` (le prompt lui donne le chemin du worktree) posté sur la PR (`<!-- verification -->`), verdict PRÊTE **sur le commit de tête** (ligne « Commit vérifié »), repris sur la tâche. RÉGRESSION ou TOURNE EN ROND : pas de fusion. Le `verificateur` se lance aussi à la demande de l'humain, sur une PR ou une plage de commits.

Le script vérifie `checks`, `MERGEABLE`, le rapport PRÊTE et les tags de la tâche (les points 2 et 3 restent à la session), fusionne avec `--match-head-commit` (un commit poussé après les contrôles n'entre pas), attend le déploiement de production s'il y en a un (sinon : le dire tout de suite, avec le lien) et fait `git pull --ff-only` du clone principal.

**Restent au pilote, même tout vert** (le script les refuse) : règles (`CLAUDE.md`, `.github/`, `.claude/`), zones réservées de `RESERVE` dans `finir.sh` (aucune en plus des règles), PR où une ligne commence par « Pas de fusion », tâche `pilote` ou `décision`.

L'Action passe la tâche `complete` (sauf « ClickUp : ne pas clore » ; sans le secret `CLICKUP_TOKEN`, à la main). Une PR liée au fil qui fusionne settle aussi le fil (réglage T3 par défaut). On se parle dans ClickUp, pas dans les issues GitHub (bugs seulement). `.github/CODEOWNERS` demande une relecture des zones partagées et des règles, sans l'exiger : `main` ne bloque que sur `checks`.
