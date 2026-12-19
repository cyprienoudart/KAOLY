---
name: clickup
description: Référence ClickUp de KAOLY (paliers, statuts, types et tags, fiche d'une tâche, nom et priorité, checklists, Doc, assignation, dépendances, journal à marqueurs, tâches textuelles, création de tâche, appels de l'API REST par tools/clickup/cu.sh). À charger avant de créer, renommer, retagger ou restructurer une tâche ou une page du Doc, avant tout appel cu.sh qui n'est pas prendre.sh, un commentaire ou une case cochée, et dans la session master.
---

# ClickUp de KAOLY : la référence

Les règles de tous les jours (statuts, journal, assignation, checklists) sont aussi résumées dans `CLAUDE.md` ; ce qui suit en est le détail complet. Les ids (workspace, espace, dossier, listes, Doc, pages) sont dans `tools/clickup/config.json`.

## Structure

Espace privé **KAOLY** → dossier **KAOLY** → une liste par grande partie du projet, qui est aussi une zone du code (tableau des listes et des zones dans `CLAUDE.md`). Plus le Doc du projet dans l'espace. Rien d'autre : pas de liste « Pilotage », « Idées » ou par palier. Vues List et Board.


## Paliers

Les paliers découpent le projet dans le temps (`palier-1` : le socle qui marche, puis les étapes suivantes). Chaque palier a un tag `palier-<n>` et sa définition (objectif, « Fini quand ») dans la page « Paliers » du Doc. **Chaque tâche porte exactement un tag de palier.**

- Chaque palier est une section `## palier-<n> · <nom>` de la page, avec une ligne `État : En cours`, `À venir` ou `Terminé le …`. **Un seul « En cours »** : `prendre.sh` le lit là pour trier la file.
- On travaille le palier en cours. Une tâche d'un palier suivant ne se prend que si elle porte `anticipable`.
- Un palier est fini quand toutes ses tâches sont `complete` et que ses critères sont tenus : le pilote l'écrit dans la page « Paliers » (« Terminé le … »).
- Ajouter, retirer ou redéfinir un palier est une décision du pilote (tâche `décision`).

## Statuts

| Statut | Sens | Qui le pose |
|---|---|---|
| `to do` | à faire, personne dessus. Un agent ne la prend seul que si elle porte `agent-ok` (fiche et checklists complètes) | n'importe qui, à la création |
| `in progress` | quelqu'un travaille dessus ; **toujours un assigné** | celui qui la prend, dès le début |
| `blocked` | **temporaire** : on attend une dépendance, une décision du pilote ou un accès, et on reprend dès que c'est levé. **Dépendance ClickUp ou commentaire `[BLOCKED]` obligatoire** | celui qui la porte |
| `in review` | PR ouverte et `checks` vert, ou livrable textuel posté : attend la fusion par la session si rien ne manque (skill `livrer`, « Fusionner »), sinon le pilote | celui qui la porte (l'Action « ClickUp statut » à l'ouverture de la PR) |
| `changes requested` | relecture refusée, ou tâche finie que l'on rouvre pour y ajouter quelque chose : le commentaire `[CHANGES]` dit quoi faire. N'importe quelle session peut la reprendre | le pilote |
| `complete` | fusionnée ou validée | l'Action « ClickUp statut » à la fusion de la PR ; sinon le pilote, ou un agent sur sa demande explicite |

Il n'y a pas de statut « annulée » : une tâche qu'on ne fera plus se **supprime** (le pilote seul ; corbeille ClickUp, 30 jours), après un commentaire `[DECISION]` sur la tâche qui reprend son sujet s'il y en a une. Si une partie garde de l'intérêt, on retouche la fiche et on la remet en `to do`, `changes requested` ou `blocked`.

## Types de tâche et tags

Le type se lit aux tags ; sans tag de type, c'est une tâche de code (branche, worktree et PR vers `main`).

| Tag | Sens |
|---|---|
| `textuel` | pas de code : recherche, analyse, rédaction. Pas de branche ni de PR (voir « Tâches textuelles ») |
| `info` | une information à connaître (contrainte, annonce, lien), sans travail à faire. Reste `to do` sans assigné ; **on ne la prend jamais**, on la lit. Passe `complete` quand elle n'est plus vraie |
| `décision` | une question à trancher. La fiche commence par la question, les options avec leurs pour et contre, la recommandation. Le pilote tranche |
| `palier-<n>` | le palier de la tâche (un seul) |
| `indispensable` / `optionnel` | le projet n'aboutit pas sans / gain réel mais sautable |
| `anticipable` | peut démarrer sans attendre les tâches précédentes ni le palier en cours |
| `agent-ok` | un agent Claude peut la mener de bout en bout, et la prendre seul dans la file (`prendre.sh suivante`) : ne se pose que sur une fiche complète, checklists comprises |
| `humain` | jugement, relecture ou démarche : pas un agent |
| `pilote` | seul le pilote peut la faire (comptes, engagements, choix de fond) |

## Fiche d'une tâche (description)

```
**Pourquoi** : …
**Fichiers** : chemins exacts que la tâche crée ou modifie (et seulement ceux-là) ; « aucun » pour textuel / info
**À faire** : voir la checklist « À faire »
**Fini quand** : voir la checklist « Fini quand »
**Dépend de** : tâches (aussi en dépendance ClickUp)
**Docs** : pages du Doc à lire (liens), ou « aucune »
**Qui** : agent-ok / humain / pilote
**Pièges** : …
**Prompt agent** : le prompt de lancement d'une session, si agent-ok
```

Une décision tranchée : commentaire `[DECISION]`, puis « Décidé le … : … » en tête de la description.

## Nom et priorité

- **Nom** : `<liste>.<palier>.<n> — <titre>`, par exemple `2.1.4 — Brancher l'envoi des e-mails`. `<liste>` est le numéro de la liste (tableau de `CLAUDE.md` ; une tâche `outils` va en 1), `<palier>` celui de son tag `palier-<n>`, `<n>` le plus grand `n` déjà pris dans ce couple liste + palier (tâches fermées comprises), plus un. Le compteur repart à 1 dans chaque palier, il n'est pas global. Une tâche qui change de liste ou de palier prend le numéro suivant du nouveau couple.
- **Priorité** : toute tâche a une vraie priorité ClickUp (champ `priority`, jamais un tag), posée dès sa création : `1` urgent (bloque la vente ou la production, décidé par le pilote), `2` high (palier en cours ou en retard, `indispensable`), `3` normal (palier en cours ou en retard, sinon), `4` low (palier suivant). Les tâches `info` n'en ont pas.

## Checklists : les étapes et leur avancement

- Les étapes d'une tâche vivent dans des **checklists ClickUp**, pas dans le texte de la description : une checklist **« À faire »** (une étape par élément) et une checklist **« Fini quand »** (un critère vérifiable par élément). Elles se créent avec la tâche ; une tâche `info` ou `décision` n'en a pas.
- **L'avancement se lit à la case** : on coche une étape dès qu'elle est faite, un critère dès qu'il est mesuré, dans la même session. Une étape qui tombe se raye du nom (`~~…~~ sans objet, parce que …`) puis se coche ; une étape qui apparaît s'ajoute à la checklist. La description ne porte jamais l'avancement.
- Une tâche ne passe `in review` que si toute sa checklist « Fini quand » est cochée, ou si le commentaire dit quel critère reste ouvert et pourquoi.

## Documents (Doc ClickUp)

Un seul Doc par projet, dans l'espace. Pages de départ : **Projet** (contexte, sujet, objectifs, contraintes) et **Paliers**. Tout autre document (spécification, analyse longue, compte rendu, sujet reçu) devient une page de ce Doc, jamais un fichier du dépôt.

- Une page qui sert à une tâche est citée dans sa rubrique **Docs**.
- Créer ou réécrire une page laisse un commentaire `[DOC] <nom de la page> : <lien>` sur la tâche concernée.
- On ne réécrit pas une page qu'une autre tâche `in progress` est en train de modifier.

## Assignation

- Une tâche `to do`, **non assignée** et sans tag `info`, ou une tâche `changes requested`, est libre. On la prend par `sh tools/clickup/prendre.sh <id>` (ou `suivante`), qui s'assigne et passe `in progress` dans le même appel. Toutes les sessions sont le même utilisateur ClickUp : seul ce script empêche deux sessions de prendre la même tâche, par un verrou local sur une machine et, entre machines (fils T3), par un commentaire `[PRISE] <machine> · <fil> · <jeton>` relu après écriture : le plus ancien de la minute gagne, le perdant efface le sien.
- `suivante` choisit : `changes requested` d'abord, puis priorité, palier, numéro ; seulement `agent-ok`, palier en cours ou `anticipable`, dépendances `complete`.
- À la prise, la fiche s'imprime avec les `[DECISION]`, les `[CHANGES]` et les 8 derniers commentaires du journal ; `sh tools/clickup/prendre.sh lire <id> --tout` pour le journal entier.
- Une tâche assignée à quelqu'un d'autre ne se touche pas, même si elle semble abandonnée : on commente pour demander.
- On lâche une tâche en se désassignant, en la repassant `to do` et en laissant un commentaire `[PAUSE]`.

## Taille d'une tâche et reprise

- Une tâche tient dans une session de moins de ~400 k de contexte (le projet compacte à ~300 k). Plus grosse à l'estimation (méthode : `.claude/agents/master.md`, « La boucle »), elle se découpe à la création : deux tâches reliées par une dépendance, ou deux étapes de la même tâche (sous-tâches), chacune avec un rendu intermédiaire (PR ou `[RESULT]`).
- Un travail qui prolonge une tâche récente reprend cette tâche (`changes requested` et `[CHANGES]`, ou nouvelles cases dans ses checklists) et sa PR si elle est encore ouverte ; on n'en crée pas une neuve.

## Dépendances

Si A ne peut pas finir avant B : dépendance ClickUp « A attend B » (`POST /task/<A>/dependency` avec `{"depends_on":"<B>"}`) et une ligne dans **Dépend de**. Une tâche `blocked` sans dépendance a un commentaire `[BLOCKED]` qui dit ce qu'elle attend. Une grosse tâche se découpe en sous-tâches (`"parent": "<id>"` à la création) ; la fiche de la parente vaut pour ses sous-tâches.

## Commentaires : le journal

Chaque étape laisse un commentaire court, qui commence par son marqueur, pour qu'une autre session ou une autre personne reprenne sans rien demander :

| Quand | Format |
|---|---|
| prise (posé par `prendre.sh`) | `[PRISE] <machine> · <fil> · <jeton>` |
| on prend la tâche | `[START] branche <prenom>/<zone>-<sujet> (ou « textuel »), fichiers : …` |
| étape notable, fin de session | `[PROGRESS] <ce qui est fait> · reste : <prochaine étape>` |
| on lâche la tâche | `[PAUSE] <état> · reste : … · branche poussée : oui/non` |
| blocage | `[BLOCKED] attend <tâche ou raison>` |
| question à quelqu'un d'autre que l'humain présent | `[QUESTION] <question>` (commentaire assigné à la personne : champ `"assignee"`) |
| PR ouverte | `[PR] #<n> <titre> · checks : vert` |
| passe simulateur demandée / rendue | `[SIMU-DEMANDE] …` puis `[SIMU] …` (skill `simulateur`) |
| résultat, mesure | `[RESULT] <chiffres> · commande : <commande exacte> · commit <sha>` |
| page du Doc créée ou réécrite | `[DOC] <page> : <lien>` |
| décision | `[DECISION] <question> → <choix>, parce que …` |
| relecture du pilote | `[VALIDATED]` ou `[CHANGES] <quoi corriger>` |

Un chiffre sans la commande et le commit qui le reproduisent ne compte pas.

## Tâches textuelles (tag `textuel`)

Pas de branche, pas de worktree, pas de PR. Le livrable est un commentaire sur la tâche, ou une page du Doc s'il dépasse quelques paragraphes (avec un commentaire `[DOC]`). Une fois posté : statut `in review`. Le pilote répond `[VALIDATED]` (→ `complete`) ou `[CHANGES] …` (→ `changes requested`). Si le texte doit finir dans le dépôt (par exemple le `README.md`), c'est une autre tâche, avec une PR.

## Créer une tâche (agent)

Un agent crée une tâche quand l'humain le demande, ou quand il découvre un besoin hors de sa fiche (au lieu de l'éditer).

1. Chercher si elle existe déjà (tâches des listes, y compris fermées) ; si oui, commenter celle-là.
2. La mettre dans la liste de sa zone, nommée et avec sa priorité (voir « Nom et priorité »), avec un tag de palier, ses tags de type, la fiche remplie autant que possible et ses checklists « À faire » et « Fini quand » (voir « Checklists »).
3. Statut `to do`, sans assigné (assignée seulement si on la prend tout de suite). Tag `agent-ok` seulement si la fiche et ses checklists sont complètes : c'est ce tag qui la fait entrer dans la file des agents.
4. Poser les dépendances, et laisser `[PROGRESS] créé CU-<id> : <nom>` sur la tâche d'origine.
5. Plus de 3 tâches d'un coup : les proposer d'abord (QCM, ou artefact au-delà de 4), l'humain valide, puis un script temporaire les crée (voir « Fichiers temporaires »).

## Utiliser l'API

Toute lecture ou écriture ClickUp passe par l'**API REST**, jamais par le connecteur MCP ClickUp (quota de 100 appels par jour). Le token vient de la variable `CLICKUP_TOKEN` (réglée pour toutes les sessions dans `~/.claude/settings.json`), sinon de `tools/clickup/.env` (ignoré par git, copié dans chaque worktree par `tache.sh`). Quota de l'API : 100 requêtes par minute.

```bash
cu() { sh tools/clickup/cu.sh "$@"; }
sh tools/clickup/prendre.sh                               # la file des tâches libres
sh tools/clickup/prendre.sh suivante                      # prendre la suivante (ou <id>) et lire sa fiche entière
sh tools/clickup/prendre.sh lire <id>                     # lire une fiche entière sans la prendre
cu GET /user                                              # mon id (pour m'assigner)
cu GET "/task/<id>?include_markdown_description=true"     # lire une fiche
cu GET /task/<id>/comment                                  # lire le journal
cu GET "/list/<liste>/task?include_closed=true"            # tâches d'une liste
cu PUT /task/<id> '{"status":"in progress","assignees":{"add":[<mon id>]}}'
cu POST /task/<id>/comment '{"comment_text":"[START] …","notify_all":false}'
cu POST /task/<id>/dependency '{"depends_on":"<autre id>"}'
cu POST /list/<liste>/task '{"name":"2.1.5 — …","markdown_content":"<fiche>","status":"to do","priority":3,"tags":["palier-1"]}'
# Checklists : « checklists » de GET /task/<id> rend leurs ids et ceux des éléments
cu POST /task/<id>/checklist '{"name":"À faire"}'                          # puis « Fini quand »
cu POST /checklist/<checklist>/checklist_item '{"name":"…"}'               # une étape ou un critère
cu PUT /checklist/<checklist>/checklist_item/<élément> '{"resolved":true}' # cocher
# Doc du projet (API v3) : <team>, <doc> dans tools/clickup/config.json
cu GET /v3/workspaces/<team>/docs/<doc>/pageListing                          # pages du Doc
cu GET "/v3/workspaces/<team>/docs/<doc>/pages/<page>?content_format=text/md" # lire une page
cu POST /v3/workspaces/<team>/docs/<doc>/pages '{"name":"…","content":"…","content_format":"text/md"}'
cu PUT /v3/workspaces/<team>/docs/<doc>/pages/<page> '{"content":"…","content_edit_mode":"replace","content_format":"text/md"}'
```

Le JSON passé à `cu.sh` doit être valide : pour un texte long, l'écrire avec `python3 -c 'import json; print(json.dumps({...}))'` plutôt qu'à la main.
