#!/usr/bin/env bash
# Fails when a commit message's first line is not a conventional commit, such
# as "feat(feeds): add Dark Reading to the technology feed".
#
#   bash scripts/check-commit-message.sh <file holding the message>
#
# .githooks/commit-msg runs it on every commit, and PR Title runs it on the PR
# title, which becomes the squash commit on main. Git's own merge, revert,
# fixup! and squash! messages pass.
set -uo pipefail

first_line="$(head -n 1 "$1")"
types='feat|fix|refactor|perf|test|docs|chore|build|ci|style|revert'

if printf '%s' "$first_line" | grep -qE "^(${types})(\([a-z0-9._/-]+\))?!?: [^ ]"; then
  exit 0
fi
if printf '%s' "$first_line" | grep -qE '^(Merge |Revert "|fixup! |squash! |amend! )'; then
  exit 0
fi

cat >&2 <<EOF
Not a conventional commit: "${first_line}"
Start it with a type, an optional scope in parentheses, a colon and a space:
  fix(feeds): skip a feed item that has no link
Types: ${types//|/, }
EOF
exit 1
