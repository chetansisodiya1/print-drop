#!/usr/bin/env bash
# Only the operator can issue the first invitation. Never accept a secret as an argument.
set -euo pipefail
set +x
umask 077
cd "$(dirname "$0")/.."

usage() {
  echo 'Usage: ./scripts/admin.sh --r2 | --local | --external-db' >&2
  exit 1
}
[[ $# -eq 1 ]] || usage
case "$1" in
  --r2) project=printdrop-r2 ;;
  --local) project=printdrop-local ;;
  --external-db) project=external ;;
  *) usage ;;
esac

database() {
  if [[ "$project" == external ]]; then
    MYSQL_PWD="$DB_PASSWORD" mysql --protocol=TCP -N -B -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME"
  else
    docker compose -p "$project" --env-file .local/dev.env -f compose.local.yaml exec -T mysql sh -eu -c '
      export MYSQL_PWD="$MYSQL_PASSWORD"
      exec mysql -N -B -u "$MYSQL_USER" "$MYSQL_DATABASE"'
  fi
}

if [[ "$project" == external ]]; then
  : "${DB_HOST:?}" "${DB_PORT:?}" "${DB_USER:?}" "${DB_PASSWORD:?}" "${DB_NAME:?}" "${CHETQN_ISSUER:?}"
else
  # Resolve the exact issuer used by dev.sh without exporting any client credentials.
  source .local/chetqn.env
fi
issuer=$(printf '%s' "${CHETQN_ISSUER:-http://localhost:5173}" | od -An -v -tx1 | tr -d ' \n')
[[ "$issuer" =~ ^[0-9a-f]+$ ]] || exit 1

if ! open=$(database <<< 'SELECT first_admin_at IS NULL FROM platform_settings WHERE id=1;'); then
  echo 'Could not read admin setup. Start the matching PrintDrop database and run the current backend first.' >&2
  exit 1
fi
if [[ "$open" != 1 ]]; then
  echo 'First admin setup is closed. An existing admin can grant access in PrintDrop → Admins.' >&2
  exit 1
fi

echo "PrintDrop ($project) · Sign in at /admin and set up your PrintDrop authenticator first."
if ! read -r -p 'Your PrintDrop account ID: ' account; then
  echo 'No account ID was entered. Nothing changed.' >&2
  exit 1
fi
if [[ ! "$account" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]; then
  echo 'Copy the full account ID from /admin.' >&2
  exit 1
fi
key=$(openssl rand -hex 32)
[[ "$key" =~ ^[0-9a-f]{64}$ ]]
digest=$(printf '%s' "$key" | openssl dgst -sha256 -r | cut -d' ' -f1)
[[ "$digest" =~ ^[0-9a-f]{64}$ ]]

# Serialize with activation. Reissuing replaces the old digest, never a live admin.
changed=$(database <<SQL
START TRANSACTION;
SELECT first_admin_at IS NULL INTO @open FROM platform_settings WHERE id=1 FOR UPDATE;
SET @eligible = NULL;
SELECT id INTO @eligible FROM admin_accounts
WHERE issuer=CONVERT(UNHEX('$issuer') USING utf8mb4) COLLATE utf8mb4_bin AND subject='$account'
  AND admin_since IS NULL FOR UPDATE;
INSERT INTO admin_setup (slot, account_id, proof_digest, expires_at)
SELECT 1, @eligible, UNHEX('$digest'), UTC_TIMESTAMP(6) + INTERVAL 10 MINUTE
WHERE @open=1 AND @eligible IS NOT NULL AND NOT EXISTS (SELECT 1 FROM admin_accounts WHERE admin_since IS NOT NULL)
ON DUPLICATE KEY UPDATE account_id=@eligible, proof_digest=UNHEX('$digest'), expires_at=UTC_TIMESTAMP(6) + INTERVAL 10 MINUTE;
SET @issued = ROW_COUNT();
INSERT INTO admin_activity(actor, actor_name, action, target, details, occurred_at)
SELECT 'operator', 'PrintDrop operator', 'INVITATION', '$account', 'First admin invitation issued', UTC_TIMESTAMP(6)
WHERE @issued > 0;
COMMIT;
SELECT @issued;
SQL
)
if [[ "$changed" != 1 && "$changed" != 2 ]]; then
  echo 'No eligible account. Check the ID, database, PrintDrop 2FA and whether an admin already exists.' >&2
  exit 1
fi
echo 'Refresh /admin and enter the following key with a fresh authenticator code.'
echo 'The key expires in 10 minutes. Keep it private and never send it in chat.'
printf '%s\n' "$key"
