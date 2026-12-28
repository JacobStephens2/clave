#!/usr/bin/env bash
set -euo pipefail
umask 077

work=$(mktemp -d "${TMPDIR:-$RUNNER_TEMP}/clave-deploy.XXXXXX")
trap 'rm -rf "$work"' EXIT
printf '%s\n' "$SSH_PRIVATE_KEY" > "$work/key"
printf '%s\n' "$SSH_KNOWN_HOSTS" > "$work/known_hosts"
unset SSH_PRIVATE_KEY SSH_KNOWN_HOSTS

public_get() {
  curl --fail --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 \
    "https://clave.dance/$1"
}

# A blocked deployment must leave the same release serving traffic. Allow a
# successful deployment to repair a site with missing release metadata.
run="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
if ! previous=$(public_get "release.json?before=$run" | jq -er '.commit'); then
  previous=""
fi
status=0
ssh -i "$work/key" -o IdentitiesOnly=yes -o BatchMode=yes \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$work/known_hosts" \
  -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
  clave-deploy@stephens.page "deploy $DEPLOY_COMMIT" < clave-release.tgz 2> "$work/stderr" || status=$?
cat "$work/stderr" >&2

expected=$DEPLOY_COMMIT
if (( status != 0 )); then
  # Other remote commands can also exit 2. Require the deployed guard's diagnostic.
  if (( status != 2 )) || ! grep -Exq 'Deploy blocked: [1-9][0-9]* active room\(s\) have moved in the last 48 hours\.' "$work/stderr"; then
    exit "$status"
  fi
  if [[ ! "$previous" =~ ^[0-9a-f]{40}$ ]]; then
    echo "::error::Cannot verify which release was live before the guard blocked deployment."
    exit 1
  fi
  expected=$previous
fi

public_get healthz | jq -e '.ok == true and .service == "clave"'
public_get "release.json?commit=$expected&after=$run" | jq -e --arg expected "$expected" '.commit == $expected'
if (( status == 0 )); then
  printf 'Deployed %s to https://clave.dance\n' "$DEPLOY_COMMIT" >> "$GITHUB_STEP_SUMMARY"
else
  echo "::warning::Deployment deferred by active rooms. $previous is still live."
  printf 'Deferred %s due to active rooms. Verified %s is still healthy. Retry CI on the default branch once the guard clears.\n' \
    "$DEPLOY_COMMIT" "$previous" >> "$GITHUB_STEP_SUMMARY"
fi
