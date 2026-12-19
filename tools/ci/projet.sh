#!/usr/bin/env bash
# Contrôles propres au projet, appelés par tools/ci/checks.sh (étape [projet], bloquante).
# Lancé à la racine du dépôt, en CI (CI=true) comme en local. Sortie non nulle = échec.
set -euo pipefail

if [ -d data ]; then
  python3 -m pytest data -q
  for build in data/*/build.py; do
    [ -f "$build" ] && python3 "$build"
  done
  if [ -n "$(git status --porcelain -- data/out)" ]; then
    echo "data/out ne sort pas des scripts de build : relancer les builds data et commiter data/out." >&2
    git status --short -- data/out >&2
    git diff --stat -- data/out >&2
    exit 1
  fi
fi

materialiser_node_modules() {
  local cible
  cible="$(readlink node_modules)"
  rm -rf node_modules.clone
  cp -cR "$cible" node_modules.clone
  rm node_modules
  mv node_modules.clone node_modules
}

if [ -f app/package.json ]; then
  cd app
  if [ -n "${CI:-}" ]; then
    npm ci --no-audit --no-fund >/dev/null
  elif [ ! -e node_modules/.bin/tsc ]; then
    echo "app/node_modules absent ou incomplet ($(pwd)/node_modules)." >&2
    echo "ci_locale.sh et les worktrees empruntent ceux du clone principal : y lancer 'cd app && KAOLY_INSTALL=1 npm ci', puis relancer." >&2
    exit 1
  elif [ -L node_modules ]; then
    materialiser_node_modules
  fi
  ./node_modules/.bin/tsc --noEmit
  npm run --silent lint
  NODE_OPTIONS=--experimental-strip-types npm test --silent
  npm run --silent build
fi
