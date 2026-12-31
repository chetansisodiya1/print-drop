#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p .local
if [[ ! -e .local/dev.env ]]; then
  cat > .local/dev.env <<ENV
DB_PORT=3308
DB_NAME=printdrop
DB_USER=printdrop_user
DB_PASSWORD=$(openssl rand -hex 32)
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 32)
PRINTDROP_TOKEN_KEY=$(openssl rand -base64 32)
S3_ACCESS_KEY=$(openssl rand -hex 12)
S3_SECRET_KEY=$(openssl rand -hex 24)
ENV
fi
if [[ ! -e .local/chetqn.env ]]; then
  cat > .local/chetqn.env <<'ENV'
CHETQN_ISSUER=http://localhost:5173
CHETQN_CLIENT_ID=''
CHETQN_CLIENT_SECRET=''
ENV
  echo "Add your PrintDrop app credentials to .local/chetqn.env to enable sign-in."
fi
if [[ ! -e .local/r2.env && ! -L .local/r2.env ]]; then
  cp -n docs/r2.env.example .local/r2.env
fi
chmod 600 .local/dev.env .local/chetqn.env
