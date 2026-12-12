#!/usr/bin/env bash
# Points the helpers at an API that is already running elsewhere, such as the
# live site, instead of launching one.
#
#   .claude/skills/verify-meridiano-api/scripts/attach.sh <base-url>
#
# Prints a VERIFY_RUN=... line, the same as launch.sh. login.sh, api.sh and
# record.sh work on it. launch.sh, doctor.sh, sql.sh and cleanup.sh are for a
# local instance and do not apply: there is no process to kill and no database
# to read. SHA is the `commit` that GET /api/health reports, or `unknown`
# when the response holds none: it only names the run and its evidence.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/_common.sh"

base_url="${1:?usage: attach.sh <base-url>}"
base_url="${base_url%/}"

sha="$(curl -fsS --max-time 15 "$base_url/api/health" | jq -r '.commit // "unknown"')" ||
  { echo "attach: GET $base_url/api/health did not answer" >&2; exit 1; }

new_run "attach-${sha:0:7}"

cat >"$run/env" <<EOF
CHECKOUT=$(git rev-parse --show-toplevel)
BASE_URL=$base_url
EVIDENCE=$evidence
SHA=$sha
EOF

echo "attach: $base_url runs commit $sha, evidence in $evidence"
echo "VERIFY_RUN=$run"
