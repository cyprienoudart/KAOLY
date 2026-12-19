#!/bin/bash
# Table de cas de tools/t3/lancer.sh, sans lancer de fil : `t3` est remplacé par /usr/bin/true.
# Lancée par tools/git/garde.test.sh (donc par checks). Chaque cas part d'un dossier de lancement différent,
# comme le bouton de t3.json (racine du clone) : le script doit trouver le clone d'où qu'on l'appelle.
# Le script est copié dans un dépôt git neuf (un vrai clone, pas un worktree : dans un worktree, git rend déjà
# --git-common-dir en absolu et le défaut d'un chemin relatif ne se voit pas).
set -u
SOURCE=$(cd "$(dirname "$0")" && pwd)/lancer.sh
RACINE=$(mktemp -d)
trap 'rm -rf "$RACINE"' EXIT
git init -q "$RACINE" && mkdir -p "$RACINE/tools/t3" && cp "$SOURCE" "$RACINE/tools/t3/lancer.sh"
ICI=$RACINE/tools/t3
faux=0; n=0
cas() {  # cas <nom> <dossier de lancement> <code attendu> <motif attendu dans la sortie> <arguments…>
  local nom=$1 dossier=$2 code=$3 motif=$4; shift 4
  local sortie rendu
  sortie=$(cd "$dossier" && T3CODE_CLI_PATH=/usr/bin/true sh "$ICI/lancer.sh" "$@" 2>&1); rendu=$?
  n=$((n + 1))
  if [ "$rendu" -eq "$code" ] && printf '%s' "$sortie" | grep -q -- "$motif"; then
    echo "ok   $nom"
  else
    echo "FAUX $nom : code $rendu, sortie : $sortie"; faux=$((faux + 1))
  fi
}
cas "racine du dépôt, id invalide : refus" "$RACINE" 2 "n'est pas un id de tâche" session 'x y'
cas "dossier tools/t3, id invalide : refus" "$ICI" 2 "n'est pas un id de tâche" session 'x y'
cas "hors du dépôt, id invalide : refus" /tmp 2 "n'est pas un id de tâche" session 'x y'
cas "sans argument : usage" "$RACINE" 2 "usage"
cas "rôle inconnu : usage" "$RACINE" 2 "usage" chef
cas "agent absent du projet : refus" "$RACINE" 2 "pas d'agent simulateur" simulateur
echo "t3/lancer.test.sh : $n cas, $faux faux"
[ "$faux" -eq 0 ]
