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

Tout passe par une PR fusionnée en squash, `checks` vert (`main` n'a pas de protection GitHub : la barrière est `finir.sh`). La session qui a ouvert la PR la fusionne d'office dès que les checks GitHub passent, sans attendre le pilote ni de relecture : `ExitWorktree`, puis `bash tools/git/finir.sh fusion <n>` depuis le clone principal.

Le script vérifie l'état `OPEN`, `MERGEABLE`, `checks` vert et l'absence de ligne « Pas de fusion » (description ou commentaire), fusionne en squash avec `--match-head-commit` (un commit poussé après les contrôles n'entre pas), fait `git pull --ff-only` du clone principal, attend le déploiement de production s'il y en a un (sinon : le dire tout de suite, avec le lien), puis retire les worktrees fusionnés (`tache.sh clean`).

Conflit : `git fetch origin main && git merge origin/main` dans le worktree, tests de la zone, repousser ; un conflit entre deux comportements : question au pilote. Le sous-agent `verificateur` ne se lance qu'à la demande de l'humain.

L'Action passe la tâche `complete` (sauf « ClickUp : ne pas clore » ; sans le secret `CLICKUP_TOKEN`, à la main). Une PR liée au fil qui fusionne settle aussi le fil (réglage T3 par défaut). On se parle dans ClickUp, pas dans les issues GitHub (bugs seulement).
