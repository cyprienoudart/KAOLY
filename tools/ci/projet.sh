#!/usr/bin/env bash
# Contrôles propres au projet, appelés par tools/ci/checks.sh (étape [projet], bloquante).
# Lancé à la racine du dépôt, en CI (CI=true) comme en local. Sortie non nulle = échec.
set -euo pipefail

if [ -d data ]; then
  python3 -m pytest data -q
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
  elif [ -L node_modules ]; then
    materialiser_node_modules
  fi
  ./node_modules/.bin/tsc --noEmit
  npm run --silent lint
  NODE_OPTIONS=--experimental-strip-types npm test --silent
  npm run --silent build
fi
