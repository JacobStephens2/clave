#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d "${TMPDIR:-/tmp}/clave-deploy.XXXXXX")
trap 'rm -rf "$fixture"' EXIT
export TMPDIR="$fixture" RUNNER_TEMP="$fixture" GITHUB_STEP_SUMMARY=/dev/stdout
export GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1
export SSH_PRIVATE_KEY=fixture SSH_KNOWN_HOSTS=fixture
export DEPLOY_COMMIT=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export original=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export CLAVE_DB_PATH="$fixture/rooms.sqlite"
node --input-type=module <<'NODE'
import Database from "better-sqlite3";
const db = new Database(process.env.CLAVE_DB_PATH);
db.exec("CREATE TABLE rooms(code TEXT, terminal_event TEXT, last_active_at TEXT)");
const insert = db.prepare("INSERT INTO rooms VALUES (?, NULL, ?)");
for (let i = 0; i < 16; i++) insert.run(String(i), new Date().toISOString());
db.close();
NODE

ssh() {
  [[ ${!#} == "deploy $DEPLOY_COMMIT" ]] || return 1
  cat > /dev/null
  touch "$RUNNER_TEMP/attempted"
  case "$scenario" in
    blocked) node "$root/packages/server/dist/deploy-guard.js" ;;
    unrelated) echo "Release preparation failed." >&2; return 2 ;;
    transport) return 255 ;;
  esac
}

curl() {
  if [[ ${!#} == */healthz ]]; then
    printf '{"ok":%s,"service":"clave"}\n' "$healthy"
  elif [[ -e "$RUNNER_TEMP/attempted" ]]; then
    printf '{"commit":"%s"}\n' "$live"
  else
    printf '{"commit":"%s"}\n' "$original"
  fi
}
export -f ssh curl
export root

check() {
  local expected=$1 status=0 output
  export scenario=$2 live=$3 healthy=$4
  rm -f "$fixture/attempted"
  output=$(bash "$root/ops/deploy-production.sh" 2>&1) || status=$?
  if [[ $status != "$expected" || "$output" != *"$5"* ]]; then
    echo "$scenario ($live, health=$healthy): expected $expected and '$5', got $status: $output" >&2
    exit 1
  fi
  if [[ $scenario == blocked && $output == *"Deployed "* ]]; then
    echo "Reported a blocked release as deployed." >&2
    exit 1
  fi
}

cd "$fixture"
touch clave-release.tgz
check 0 blocked "$original" true "Deferred $DEPLOY_COMMIT"
check 0 success "$DEPLOY_COMMIT" true "Deployed $DEPLOY_COMMIT"
check 2 unrelated "$original" true "Release preparation failed."
check 255 transport "$original" true ""
check 1 blocked "$original" false ""
check 1 blocked "$DEPLOY_COMMIT" true ""
check 1 success "$original" true ""
check 1 success "$DEPLOY_COMMIT" false ""
original=unknown
check 1 blocked "$original" true "Cannot verify"
check 0 success "$DEPLOY_COMMIT" true "Deployed $DEPLOY_COMMIT"
echo "Production deployment checks passed."
