#!/usr/bin/env bash
# Waits until the live site runs a commit, or a newer commit that contains it.
#
#   scripts/live-check-wait.sh <sha> <base-url>
#
# The live-check workflow runs it right after a merge to main. The Pi deploys
# only the newest commit on main, so when two merges land close together the
# older one is never live on its own: a live commit that has <sha> as an
# ancestor counts. Polls GET /api/health every LIVE_CHECK_POLL_SECONDS (30) for
# at most LIVE_CHECK_WAIT_SECONDS (1200). Prints the live commit and exits 0. It
# exits 1 at the limit when the site answered with a commit that does not hold
# <sha> (the deploy failed and the Pi rolled back, deploy/deploy.sh), exits 2
# when the site never reported a commit (the tailnet or the site is down, or
# the build recorded none, not the deploy), or exits 3 when the last live
# commit was unknown here and `git fetch` failed, so whether it holds <sha>
# cannot be told (a CI problem, not the deploy).
set -euo pipefail

sha="${1:?usage: live-check-wait.sh <sha> <base-url>}"
base_url="${2:?usage: live-check-wait.sh <sha> <base-url>}"
poll="${LIVE_CHECK_POLL_SECONDS:-30}"
limit="${LIVE_CHECK_WAIT_SECONDS:-1200}"
deadline=$(($(date +%s) + limit))

contains_sha() {
  local live="$1"
  [ "$live" = "$sha" ] && return 0
  git cat-file -e "$live^{commit}" 2>/dev/null || git fetch --quiet origin main ||
    { echo "live-check-wait: git fetch origin main failed, so commit $live is unknown" >&2; fetch_failed=1; return 1; }
  git merge-base --is-ancestor "$sha" "$live" 2>/dev/null
}

last=''
# Set by contains_sha when the fetch for the last live commit failed.
fetch_failed=''
while [ "$(date +%s)" -lt "$deadline" ]; do
  live="$(curl -fsS --max-time 10 "$base_url/api/health" 2>/dev/null | jq -r '.commit // empty' 2>/dev/null || true)"
  if [ -n "$live" ]; then
    last="$live"
    fetch_failed=''
    if contains_sha "$live"; then
      echo "$live"
      exit 0
    fi
  fi
  echo "live-check-wait: live commit is '${live:-no answer}', waiting for commit $sha" >&2
  sleep "$poll"
done

if [ -z "$last" ]; then
  echo "live-check-wait: $base_url/api/health never reported a commit in ${limit}s" >&2
  exit 2
fi
if [ -n "$fetch_failed" ]; then
  echo "live-check-wait: git fetch origin main kept failing for ${limit}s, so it is unknown whether '$last' holds commit $sha" >&2
  exit 3
fi
echo "live-check-wait: commit $sha was not live after ${limit}s; the site last ran '$last'" >&2
exit 1
