#!/usr/bin/env bash
# The explicit storage diagnostic uses a different temporary PNG key per check.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
r2=false
browser=false
if [[ "${1:-}" == --r2 ]]; then r2=true; shift; fi
if [[ "${1:-}" == --browser ]]; then browser=true; shift; fi
if (( $# )); then
  echo "Usage: ./scripts/check-storage.sh [--r2] [--browser]" >&2
  exit 1
fi
if [[ "$r2" == true ]]; then
  source scripts/r2-storage.sh
  load_printdrop_r2
  echo "Checking the private R2 bucket with a temporary PNG."
else
  set -a
  source .local/dev.env
  source scripts/local-storage.sh
  set +a
  echo "Checking the local SeaweedFS bucket at $S3_ENDPOINT"
fi
export PRINTDROP_ORIGIN=http://127.0.0.1:5174
unset DB_PASSWORD MYSQL_ROOT_PASSWORD PRINTDROP_TOKEN_KEY CHETQN_CLIENT_SECRET
cd backend
exec ./mvnw -B -ntp -Dtest=StorageCheck -Dprintdrop.checkBrowsers="$browser" test
