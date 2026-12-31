#!/usr/bin/env bash
# One-time local setup. The app and the regular storage checks never request admin access.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
root=$PWD
if (( $# )); then
  echo "Usage: ./scripts/setup-r2-cors.sh" >&2
  exit 1
fi
(
  source scripts/r2-storage.sh
  load_printdrop_r2
  unset S3_ACCESS_KEY S3_SECRET_KEY
  # Skip Cloudflare sign-in entirely when the bucket is already accepting this origin.
  if node scripts/r2-cors.mjs probe; then exit 0; else rc=$?; fi
  [[ $rc -eq 2 ]] || exit "$rc"

  account=${S3_ENDPOINT#https://}
  account=${account%%.*}
  echo "Local CORS setup for bucket $S3_BUCKET on account …${account: -4}."
  echo "The bucket owner must approve R2 access on Cloudflare. No token needs to be pasted."
  sandbox=$(mktemp -d "${TMPDIR:-/tmp}/printdrop-cors.XXXXXXXX")
  sandbox=$(cd "$sandbox" && pwd -P)
  cd "$sandbox"
  isolated() {
    env -i PATH="$PATH" HOME="$sandbox" XDG_CONFIG_HOME="$sandbox" DO_NOT_TRACK=1 \
      CF_SEND_TELEMETRY=false NO_COLOR=1 "$@"
  }
  cf="$sandbox/node_modules/.bin/cf"
  cleanup() {
    if [[ -x "$cf" ]]; then
      isolated "$cf" auth logout || echo "Cloudflare logout failed. Revoke the CLI session in Cloudflare." >&2
    fi
    cd "$root"
    rm -rf -- "$sandbox"
  }
  trap cleanup EXIT
  trap 'exit 130' INT TERM HUP
  printf '{"private":true}\n' > package.json
  isolated npm install --ignore-scripts --no-save --no-audit --no-fund --no-package-lock cf@1.4.0
  isolated "$cf" auth login --device --scopes workers-r2.write --no-use-keyring
  isolated CLOUDFLARE_ACCOUNT_ID="$account" S3_ENDPOINT="$S3_ENDPOINT" S3_BUCKET="$S3_BUCKET" \
    node "$root/scripts/r2-cors.mjs" apply
)
exec ./scripts/check-storage.sh --r2 --browser
