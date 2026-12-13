#!/usr/bin/env bash
# Logs the live-check user in on the live site and calls a fixed set of read
# routes. No AI, so the live-check workflow runs it on every merge.
#
#   VERIFY_EMAIL=... VERIFY_PASSWORD=... scripts/live-check-smoke.sh <base-url> <report.json>
#
# Writes <report.json> in the shape of
# .sandcastle/agent-workflows/live-check/report-schema.ts, so the workflow
# files its failures the same way it files the agent's. Exits 1 when a call
# fails. Prints VERIFY_RUN=... for the agent step to reuse the login.
set -euo pipefail

base_url="${1:?usage: live-check-smoke.sh <base-url> <report.json>}"
report="${2:?usage: live-check-smoke.sh <base-url> <report.json>}"
helpers="$(git rev-parse --show-toplevel)/.claude/skills/verify-meridiano-api/scripts"

failures='[]'
# $5 is `infra` for a failure no change to this repo can fix, which the file
# job hands to a person instead of the implementer.
fail() {
  failures="$(jq -c --arg t "$1" --arg r "$2" --arg e "$3" --arg a "$4" --arg k "${5:-}" \
    '. + [{title: $t, request: $r, expected: $e, actual: $a} + (if $k == "" then {} else {kind: $k} end)]' <<<"$failures")"
}

# $1 is the report's summary.
write_report() {
  jq -n --argjson f "$failures" --arg s "$1" \
    '{verdict: (if ($f | length) == 0 then "pass" else "fail" end),
      frontend_checked: false,
      summary: $s,
      failures: $f}' >"$report"
}

# attach.sh exits 1 when GET /api/health gives no answer. Under `set -e` that
# would end this script with no report, and the file job would file a broken
# check instead of the failure. A site or tailnet that is down is infra, as
# when live-check-wait.sh never gets a commit, so it goes to a person.
if ! attach_out="$("$helpers/attach.sh" "$base_url")"; then
  fail "The live site's API answers GET /api/health again" "GET /api/health" "200" "no answer" infra
  write_report "Smoke check: GET /api/health gave no answer, so nothing else was checked."
  exit 1
fi
echo "$attach_out" >&2
export VERIFY_RUN="${attach_out##*VERIFY_RUN=}"

# The frontend page, with no login. The frontend is its own service, so a
# failure here is infra.
# curl exits nonzero when nothing answers
# (https://curl.se/docs/manpage.html#EXIT-CODES), which `set -e` would turn
# into an exit with no report
# (https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html).
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$base_url/")" || code=000
[ "$code" = 200 ] || fail "The live site's home page loads again" "GET /" "200" "$code" infra

# Read routes the frontend opens first. Each is GET with the test user's JWT.
routes=(
  '/api/articles?perPage=1&archive_scope=all'
  '/api/articles/lean'
  '/api/briefings'
  '/api/bookmarks/count'
  '/api/profiles'
  '/api/ask/models'
  '/api/youtube/channels'
  '/api/youtube/categories'
  '/api/youtube/transcriptions/lean'
)

# Without both, login.sh would look for a creds file the runner does not
# have. A missing secret is the workflow's setup, which no change to the code
# fixes, so it goes to a person.
if [ -z "${VERIFY_EMAIL:-}" ] || [ -z "${VERIFY_PASSWORD:-}" ]; then
  fail "The live check has the live-check user's login in its secrets again" "POST /api/auth/login" "201" \
    "VERIFY_EMAIL or VERIFY_PASSWORD is empty, so no login was sent" infra
# login.sh prints the response body when it fails, and this log is public, so
# its stderr stays on the runner and the report carries the status only.
elif "$helpers/login.sh" >/dev/null 2>"$VERIFY_RUN/login-err"; then
  # A failure reports the status only: the repo is public, and a body holds
  # Ana's data.
  for path in "${routes[@]}"; do
    if ! EXPECT=200 "$helpers/api.sh" smoke GET "$path" >/dev/null 2>"$VERIFY_RUN/last-err"; then
      fail "GET ${path%%\?*} returns 200 on the live site again" "GET $path" "200" \
        "$(grep -oE 'HTTP [0-9]+' "$VERIFY_RUN/last-err" | head -n1 || echo 'no answer')"
    fi
  done
else
  status="$(grep -oE 'returned [0-9]+' "$VERIFY_RUN/login-err" | sed 's/returned/HTTP/' | head -n1 || echo 'no answer')"
  # 429 is the login limit of 5 attempts per 15 minutes
  # (src/auth/auth.controller.ts), and 401 most likely a wrong or expired
  # LIVE_CHECK_PASSWORD. Neither is a bug to fix, so both go to a person.
  kind=''
  case "$status" in 'HTTP 401' | 'HTTP 429') kind=infra ;; esac
  fail "The live-check user can log in on the live site again" "POST /api/auth/login" "201" \
    "$status" "$kind"
fi

write_report "Smoke check: the home page and ${#routes[@]} read routes as the live-check user."

echo "VERIFY_RUN=$VERIFY_RUN"
[ "$failures" = '[]' ]
