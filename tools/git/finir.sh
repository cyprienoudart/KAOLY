#!/usr/bin/env bash
# Fin d'une tâche de code (skill `livrer`, « Ouvrir la PR » et « Fusionner »), lancée depuis le worktree de la tâche.
#   bash tools/git/finir.sh pr <description.md>   pousse la branche, ouvre (ou met à jour) la PR vers main avec
#                                                 cette description, attend `checks`, poste [PR] sur la tâche
#   bash tools/git/finir.sh fusion <n°>            vérifie les checks GitHub, fusionne en squash, attend le déploiement
#                                                 de production, met à jour le clone principal, retire le worktree ;
#                                                 sortie 3 : fusionnée, production non confirmée
#   bash tools/git/finir.sh production <sha>       attend seul le déploiement de production de ce commit de main
# Titre de la PR = sujet du dernier commit (`<zone>: … (CU-<id>)`). La description suit le modèle
# .github/pull_request_template.md, ligne « **Tâche ClickUp** » comprise. Sortie non nulle = rien n'est fini, sauf 3 pour fusion.
set -euo pipefail
ROOT="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
ICI="$(cd "$(dirname "$0")" && pwd)"
CU="$ICI/../clickup/cu.sh"
die() { echo "finir.sh : $*" >&2; exit 1; }
# Contexte du statut de commit publié par le déploiement de production (Vercel). Vide : pas d'attente.
STATUT_PRODUCTION="Vercel"
CHECKS_REQUIS="checks"
FUSION_SANS_PRODUCTION=3

commenter() {  # commenter <id> <texte>
  sh "$CU" POST "/task/$1/comment" "$(python3 -c 'import json,sys; print(json.dumps({"comment_text":sys.argv[1],"notify_all":False}))' "$2")" >/dev/null \
    || echo "finir.sh : commentaire ClickUp non posté sur $1" >&2
}

attendre_production() {  # attendre_production <sha> : 0 READY, 1 sinon, la raison sur stderr
  local sha="$1" res="" i
  [ -n "$STATUT_PRODUCTION" ] || return 0
  echo "Déploiement « $STATUT_PRODUCTION » de ${sha}…"
  for i in $(seq 1 90); do
    res="$(gh api "repos/{owner}/{repo}/commits/$sha/status" \
      --jq ".statuses[] | select(.context==\"$STATUT_PRODUCTION\") | \"\(.state) \(.target_url)\"")"
    case "$res" in success*|failure*|error*) break ;; esac
    sleep 10
  done
  case "$res" in
    success*) echo "Production READY : ${res#* }"; return 0 ;;
    "") echo "aucun statut « $STATUT_PRODUCTION » sur $sha au bout de 15 min" >&2 ;;
    pending*) echo "déploiement toujours en cours au bout de 15 min : ${res#* }" >&2 ;;
    *) echo "déploiement en échec : $res" >&2 ;;
  esac
  return 1
}

etat_checks_requis() {  # etat_checks_requis <n°> : pass, fail, pending ou absent, sur les seuls CHECKS_REQUIS
  local n="$1" noms
  noms="$(python3 -c 'import json,sys; print(json.dumps(sys.argv[1].split()))' "$CHECKS_REQUIS")"
  gh pr view "$n" --json statusCheckRollup --jq "
    def etat: if .context then
        (if .state == \"SUCCESS\" then \"pass\" elif .state == \"PENDING\" or .state == \"EXPECTED\" then \"pending\" else \"fail\" end)
      elif .status != \"COMPLETED\" then \"pending\"
      elif .conclusion == \"SUCCESS\" or .conclusion == \"NEUTRAL\" or .conclusion == \"SKIPPED\" then \"pass\"
      else \"fail\" end;
    .statusCheckRollup as \$r
    | $noms
    | map(. as \$nom | [\$r[] | select((.name // .context) == \$nom)] | if length == 0 then \"absent\" else (sort_by(.startedAt) | last | etat) end)
    | if any(. == \"fail\") then \"fail\" elif any(. == \"absent\") then \"absent\" elif any(. == \"pending\") then \"pending\" else \"pass\" end"
}

attendre_checks() {  # attendre_checks <n°> : 0 vert, 1 rouge ; CI locale si Actions ne démarre pas
  local n="$1" i etat=absent
  for i in $(seq 1 18); do
    etat="$(etat_checks_requis "$n")"
    [ "$etat" = absent ] || break
    sleep 5
  done
  while [ "$etat" = pending ]; do
    sleep 10
    etat="$(etat_checks_requis "$n")"
  done
  case "$etat" in
    pass) return 0 ;;
    fail) return 1 ;;
  esac
  echo "finir.sh : checks requis ($CHECKS_REQUIS) absents au bout de 90 s, CI locale (tools/ci/ci_locale.sh $n)" >&2
  bash "$ROOT/tools/ci/ci_locale.sh" "$n" >/dev/null
}

case "${1:-}" in
  pr)
    desc="${2:-}"; [ -f "$desc" ] || die "description introuvable : ${desc:-<vide>}"
    b="$(git branch --show-current)"
    [[ "$b" =~ ^[a-z]+/(data|app|pitch|outils)(-[a-z0-9]+)+$ ]] || die "branche « $b » : il faut celle de la tâche (<prenom>/<zone>-<sujet>), jamais main"
    [ -z "$(git status --porcelain)" ] || die "arbre sale : commiter ou retirer ses fichiers d'abord (git status)"
    git fetch -q origin main
    [ "$(git rev-list --count origin/main..HEAD)" -gt 0 ] || die "aucun commit à proposer par rapport à origin/main"
    titre="$(git log -1 --format=%s)"
    id="$(grep -oE 'CU-[a-z0-9]{6,}' <<<"$titre" | head -1 | cut -c4-)" || true
    [ -n "$id" ] || die "le sujet du dernier commit n'a pas de CU-<id> : « $titre »"
    grep -qE "^\*\*Tâche ClickUp\*\* : CU-$id\b" "$desc" || die "la description n'a pas la ligne « **Tâche ClickUp** : CU-$id »"
    if grep -qiE 'Co-Authored-By:\s*Claude|Claude-Session:|Generated with \[?Claude Code' "$desc" <(git log --format=%B origin/main..HEAD); then
      die "attribution à Claude dans la description ou un commit (CLAUDE.md, GitHub)"
    fi
    git push -q -u origin "$b"
    n="$(gh pr view "$b" --json number,state --jq 'select(.state=="OPEN") | .number' 2>/dev/null || true)"
    if [ -n "$n" ]; then gh pr edit "$n" --body-file "$desc" >/dev/null
    else gh pr create --base main --head "$b" --title "$titre" --body-file "$desc" >/dev/null; n="$(gh pr view "$b" --json number --jq .number)"; fi
    url="$(gh pr view "$n" --json url --jq .url)"
    if attendre_checks "$n"; then etat=vert; else etat=ÉCHEC; fi
    commenter "$id" "[PR] #$n $titre · checks : $etat · $url"
    echo "PR #$n · checks : $etat · $url"
    [ "$etat" = vert ] || { gh pr checks "$n" 2>&1 | head -20 >&2; exit 1; }
    ;;
  fusion)
    n="${2:-}"; [[ "$n" =~ ^[0-9]+$ ]] || die "numéro de PR attendu"
    eval "$(gh pr view "$n" --json state,mergeable,headRefOid \
      --jq '"etat=\(.state|@sh) fusionnable=\(.mergeable|@sh) sha=\(.headRefOid|@sh)"')"
    [ "$etat" = OPEN ] || die "PR #$n : état $etat"
    [ "$fusionnable" = MERGEABLE ] || die "PR #$n : $fusionnable avec main (git fetch origin main && git merge origin/main, tests, push)"
    [ "$(etat_checks_requis "$n")" = pass ] || die "PR #$n : checks requis ($CHECKS_REQUIS) pas verts (gh pr checks $n)"
    # Le pilote marque une PR par une ligne qui commence par « pas de fusion » (description ou commentaire).
    gh pr view "$n" --json body,comments --jq '.body, .comments[].body' | grep -qiE '^\s*\**pas de fusion' \
      && die "PR #$n marquée « pas de fusion »"
    # --match-head-commit : un commit poussé entre ces contrôles et la fusion n'entre pas en ligne.
    gh pr merge "$n" --squash --match-head-commit "$sha" >/dev/null
    m="$(gh pr view "$n" --json mergeCommit --jq .mergeCommit.oid)"
    echo "PR #$n fusionnée ($m)."
    git -C "$ROOT" pull -q --ff-only || echo "finir.sh : git pull --ff-only du clone principal refusé, le dire" >&2
    bash "$ICI/tache.sh" clean
    attendre_production "$m" || {
      echo "finir.sh : PR #$n bien fusionnée ($m), production non confirmée : le dire au pilote (sortie $FUSION_SANS_PRODUCTION)" >&2
      exit "$FUSION_SANS_PRODUCTION"
    }
    ;;
  production)
    sha="${2:-}"; [[ "$sha" =~ ^[0-9a-f]{7,40}$ ]] || die "sha de commit attendu"
    attendre_production "$sha" || die "production non confirmée pour $sha"
    ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
