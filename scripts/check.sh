#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${DOCKER_HOST:-}" && -S "$HOME/.docker/run/docker.sock" && ! -S /var/run/docker.sock ]]; then
  export DOCKER_HOST="unix://$HOME/.docker/run/docker.sock"
  export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
fi
if [[ "${1:-}" == "--browser" ]]; then
  shift
  PRINTDROP_BROWSER_ARGS=$(node -p 'JSON.stringify(process.argv.slice(1))' -- "$@")
  export PRINTDROP_BROWSER_ARGS
  cd backend
  exec ./mvnw -B -ntp -Dtest=BrowserCheck test
fi
bash scripts/test-r2-settings.sh
(cd backend && ./mvnw -B -ntp clean verify)
if [[ "${1:-}" == "--frontend" ]]; then
  node --test scripts/test-r2-cors.mjs
  (cd frontend && npm run build && npm test)
fi
