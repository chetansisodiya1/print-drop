#!/usr/bin/env bash
# Run the real parser and local setup against disposable, non-secret settings.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
root=$PWD
source scripts/r2-storage.sh
sandbox=$(mktemp -d "${TMPDIR:-/tmp}/printdrop-settings.XXXXXXXX")
trap 'rm -rf "$sandbox"' EXIT
cd "$sandbox"
mkdir docs scripts
cp "$root/docs/r2.env.example" docs/
cp "$root/scripts/init-local.sh" scripts/
./scripts/init-local.sh > /dev/null
cmp docs/r2.env.example .local/r2.env

expect_invalid() {
  if (load_printdrop_r2) 2> error.txt; then
    echo "Unexpectedly accepted $1." >&2
    exit 1
  fi
  [[ ! -f executed ]]
  if grep -Eq 'abcdef0123456789|exampleAccessKey|exampleSecret' error.txt; then exit 1; fi
}

# Inherited dev keys must never make an incomplete cloud configuration valid.
source .local/dev.env
expect_invalid "empty R2 credentials"
cat > valid.env <<'EOF'
S3_ENDPOINT=https://abcdef0123456789abcdef0123456789.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=printdrop-files
S3_ACCESS_KEY=exampleAccessKey12345678
S3_SECRET_KEY=abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789
PRINTDROP_STORAGE_BYTES=500000000
PRINTDROP_CLASS_A=25000
PRINTDROP_CLASS_B=250000
PRINTDROP_BILLING_DAY=12
PRINTDROP_STORAGE_ADMIN=00000000-0000-0000-0000-000000000001
PRINTDROP_UPLOADS_PAUSED=true
EOF
cp valid.env .local/r2.env
./scripts/init-local.sh > /dev/null
cmp valid.env .local/r2.env
(
  load_printdrop_r2
  [[ "$S3_BUCKET" == printdrop-files && "$S3_REGION" == auto && ${#S3_SECRET_KEY} == 64 ]]
  [[ "$PRINTDROP_UPLOADS_PAUSED" == true && "$PRINTDROP_STORAGE_BYTES" == 500000000 ]]
  bash -c '[[ "$S3_ACCESS_KEY" == exampleAccessKey12345678 && "$PRINTDROP_CLASS_A" == 25000 ]]'
)
sed 's/cloudflarestorage.com/cloudflarestorage.com.example.test/' valid.env > .local/r2.env
expect_invalid "non-R2 endpoint"
sed '/^S3_SECRET_KEY=/d' valid.env > .local/r2.env
expect_invalid "missing secret"
sed '/^S3_SECRET_KEY=/s/.$//' valid.env > .local/r2.env
expect_invalid "truncated 63-character secret"
grep -q '64-character R2 Secret Access Key' error.txt
sed '/^S3_SECRET_KEY=/s/.$/Z/' valid.env > .local/r2.env
expect_invalid "non-hex secret"
sed '/^S3_SECRET_KEY=/s/$/a/' valid.env > .local/r2.env
expect_invalid "extra character in secret"
sed 's/auto/us-east-1/' valid.env > .local/r2.env
expect_invalid "wrong signing region"
sed 's/PRINTDROP_CLASS_A=25000/PRINTDROP_CLASS_A=1000001/' valid.env > .local/r2.env
expect_invalid "unsafe budget"
sed 's/PRINTDROP_BILLING_DAY=12/PRINTDROP_BILLING_DAY=32/' valid.env > .local/r2.env
expect_invalid "invalid billing day"
cp valid.env .local/r2.env
echo 'S3_BUCKET=other' >> .local/r2.env
expect_invalid "duplicate keys"
cp valid.env .local/r2.env
echo 'UNKNOWN=$(touch executed)' >> .local/r2.env
expect_invalid "commands or unknown fields"
echo "R2 configuration checks passed."
