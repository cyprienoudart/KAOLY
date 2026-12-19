#!/usr/bin/env bash
# Contrôles propres au projet, appelés par tools/ci/checks.sh (étape [projet], bloquante).
# Lancé à la racine du dépôt, en CI (CI=true) comme en local. Sortie non nulle = échec.
set -euo pipefail
if [ -d app ] && [ -f app/package.json ]; then
  cd app
  [ -n "${CI:-}" ] && npm ci --no-audit --no-fund >/dev/null
  ./node_modules/.bin/tsc --noEmit
fi
