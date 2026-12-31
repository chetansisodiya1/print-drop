#!/usr/bin/env bash
# Start local services, using Chetqn Auth only when its registration has been configured.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
backend_only=0
r2=0
usage() {
  echo "Usage: ./scripts/dev.sh [--backend-only] [--r2] | --stop" >&2
  exit 1
}
for option in "$@"; do
  case "$option" in
    --backend-only) [[ "$backend_only" == 0 ]] || usage; backend_only=1 ;;
    --r2) [[ "$r2" == 0 ]] || usage; r2=1 ;;
    --stop) [[ $# -eq 1 ]] || usage ;;
    *) usage ;;
  esac
done

backend=http://127.0.0.1:8081
site=http://127.0.0.1:5174
pid_file=.local/dev.pid
read_launcher() {
  [[ -f "$pid_file" ]] && read -r launcher < "$pid_file" &&
    [[ "$launcher" =~ ^[1-9][0-9]*$ ]] && kill -0 "$launcher" 2>/dev/null
}
if [[ "${1:-}" == --stop ]]; then
  if ! read_launcher; then
    echo "No PrintDrop launcher is running."
    exit 0
  fi
  # Ask the owning shell to stop only its children. Never kill a process found by port or PID file.
  owner=$launcher
  touch ".local/dev.stop.$owner"
  for i in {1..60}; do
    if ! read_launcher || [[ "$launcher" != "$owner" ]]; then
      echo "PrintDrop stopped. Database and storage services are still running."
      exit 0
    fi
    sleep 1
  done
  echo "Shutdown requested. The PrintDrop launcher is still busy." >&2
  exit 1
fi

local_get() {
  curl -qfs --noproxy '*' --max-time 2 "$1"
}
backend_ready() {
  local_get "$backend/actuator/health" | grep -q '"status":"UP"' &&
    local_get "$backend/api/session" | grep -q '"csrfToken":null'
}
frontend_ready() {
  local_get "$site/sign-in" | grep -q '<title>PrintDrop</title>' &&
    local_get "$site/api/session" | grep -q '"csrfToken":null'
}
claim_launcher() {
  # Serialize even the first build, before either application has bound its port.
  if command -v shlock >/dev/null; then
    shlock -p "$$" -f "$pid_file"
  else
    exec 9>.local/dev.lock
    flock -n 9 && echo "$$" > "$pid_file"
  fi
}

mkdir -p -m 700 .local
if ! claim_launcher; then
  if ! read_launcher; then
    echo "Could not lock the PrintDrop launcher. Check .local/ and shlock or flock." >&2
    exit 1
  elif [[ -f ".local/dev.stop.$launcher" ]]; then
    echo "PrintDrop is stopping. Retry when it has stopped."
  elif backend_ready; then
    if frontend_ready; then
      echo "PrintDrop is already running. Open $site/sign-in"
    else
      echo "PrintDrop backend is running at $backend"
      echo "The frontend is still starting or the launcher was run with --backend-only."
    fi
  else
    echo "A PrintDrop launch is already in progress. Check the original terminal."
  fi
  echo "To stop it, run ./scripts/dev.sh --stop"
  exit 0
fi
stop_file=.local/dev.stop.$$
pids=()
office_password=''
office_port=0
office_compose() {
  PRINTDROP_OFFICE_PASSWORD="$office_password" PRINTDROP_OFFICE_PORT=0 \
    docker compose -p printdrop-local-office -f compose.office.yaml "$@"
}
cleanup() {
  if (( ${#pids[@]} )); then
    kill "${pids[@]}" 2>/dev/null || true
    wait || true
  fi
  if [[ -n "$office_password" ]]; then office_compose down --timeout 5 || true; fi
  rm -f "$stop_file" "$pid_file"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

# A manually started process or an older launcher may already own these IPv4 ports.
if backend_ready && { [[ "$backend_only" == 1 ]] || frontend_ready; }; then
  echo "PrintDrop is already running outside this launcher. Use Ctrl+C in its terminal to stop it."
  if [[ "$backend_only" == 0 ]]; then echo "Open $site/sign-in"; fi
  exit 0
fi
check_port() {
  if (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; then
    echo "Port 127.0.0.1:$1 is already in use. Stop the service on that port before starting PrintDrop." >&2
    exit 1
  fi
}
check_port 8081
if [[ "$backend_only" == 0 ]]; then check_port 5174; fi

check_children() {
  [[ ! -f "$stop_file" ]] || exit 0
  for pid in "${pids[@]}"; do
    kill -0 "$pid" 2>/dev/null || exit 1
  done
}
wait_until_ready() {
  for i in {1..90}; do
    check_children
    if "$1"; then return; fi
    sleep 1
  done
  echo "$2 startup timed out." >&2
  exit 1
}

scripts/init-local.sh
if [[ "$r2" == 1 ]]; then
  source scripts/r2-storage.sh
  # Fail before starting any containers. No R2 credentials reach Compose or Vite.
  ( load_printdrop_r2 )
  echo "Using Cloudflare R2 with separate PrintDrop MySQL on port 3309."
else
  echo "Using local SeaweedFS and local PrintDrop MySQL."
fi
(
  set -a
  source .local/dev.env
  set +a
  if [[ "$r2" == 1 ]]; then
    DB_PORT=3309 docker compose -p printdrop-r2 --env-file .local/dev.env -f compose.local.yaml up -d --wait mysql
  else
    docker compose -p printdrop-local --env-file .local/dev.env -f compose.local.yaml up -d --wait
  fi
)
[[ ! -f "$stop_file" ]] || exit 0
if [[ "$backend_only" == 0 && ! -x frontend/node_modules/.bin/vite ]]; then (cd frontend && npm ci); fi
(cd backend && ./mvnw -B -ntp -DskipTests package)
[[ ! -f "$stop_file" ]] || exit 0
# A later Maven build can safely replace target/printdrop.jar while this instance runs.
cp backend/target/printdrop.jar .local/printdrop.jar.new
mv .local/printdrop.jar.new .local/printdrop.jar

# Start a private, disposable renderer for both local storage and R2 launches.
# Only the Spring process receives its credentials. No cloud fallback.
office_password=$(openssl rand -hex 32)
if office_compose up -d --wait --wait-timeout 60 &&
   office_address=$(office_compose port office 3000) &&
   [[ "$office_address" =~ ^127\.0\.0\.1:([1-9][0-9]{0,4})$ ]]; then
  office_port=${BASH_REMATCH[1]}
  echo "Office to PDF is ready on this computer."
else
  echo "Office to PDF could not start. Other tools remain available." >&2
fi
[[ ! -f "$stop_file" ]] || exit 0
(
  set -a
  source .local/dev.env
  source .local/chetqn.env
  set +a
  unset MYSQL_ROOT_PASSWORD SPRING_DATASOURCE_URL SPRING_APPLICATION_JSON
  unset PRINTDROP_STORAGE_ACCESS_KEY PRINTDROP_STORAGE_SECRET_KEY
  export DB_HOST=127.0.0.1
  export PRINTDROP_OFFICE_PORT="$office_port" PRINTDROP_OFFICE_PASSWORD="$office_password"
  if [[ "$r2" == 1 ]]; then
    export DB_PORT=3309
    load_printdrop_r2
  else
    set -a
    source scripts/local-storage.sh
    set +a
  fi
  java_cmd=(java)
  issuer=${CHETQN_ISSUER:-http://localhost:5173}
  if [[ -z "${CHETQN_CLIENT_ID:-}" ]]; then
    echo "Sign-in is disabled until you register PrintDrop in Chetqn Auth."
  elif [[ "$issuer" =~ ^https?://localhost(:[0-9]+)?$ ]]; then
    # Vite may bind localhost only on ::1. Keep the registered issuer intact for OIDC.
    if ! auth_ip=$(curl -qfs --noproxy '*' --max-time 5 -o /dev/null -w '%{remote_ip}' \
        "$issuer/.well-known/openid-configuration"); then
      echo "Chetqn Auth discovery failed at $issuer. Start My-Oauth first and retry." >&2
      exit 1
    fi
    if [[ "$auth_ip" == "::1" ]]; then
      java_cmd+=(-Djava.net.preferIPv6Addresses=true)
    fi
  fi
  # Pin the store even if the shell has Spring settings for a cloud deployment.
  exec "${java_cmd[@]}" -jar .local/printdrop.jar --spring.profiles.active=local \
    --printdrop.storage.endpoint="$S3_ENDPOINT" --printdrop.storage.region="$S3_REGION" \
    --printdrop.storage.bucket="$S3_BUCKET"
) 9>&- &
pids+=("$!")
wait_until_ready backend_ready Backend
if [[ "$backend_only" == 0 ]]; then
  (
    cd frontend
    unset PRINTDROP_OFFICE_PASSWORD PRINTDROP_OFFICE_PORT
    export PRINTDROP_BACKEND_ORIGIN="$backend"
    exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort
  ) 9>&- &
  pids+=("$!")
  wait_until_ready frontend_ready Frontend
  echo "Open $site/sign-in"
else
  echo "PrintDrop backend is ready at $backend"
fi
echo "Press Ctrl+C or run ./scripts/dev.sh --stop to stop PrintDrop."
while true; do
  check_children
  sleep 1
done
