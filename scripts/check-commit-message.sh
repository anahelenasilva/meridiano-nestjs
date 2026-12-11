#!/usr/bin/env bash
# Fails when a commit message's first line is not a conventional commit, such
# as "feat(feeds): add Dark Reading to the technology feed".
#
#   bash scripts/check-commit-message.sh [--pr-title] <file holding the message>
#
# .githooks/commit-msg runs it on every commit, where git's own merge, revert,
# fixup!, squash! and amend! messages pass. PR Title and the implement
# workflows run main's copy with --pr-title on the PR title, which becomes the
# squash commit on main as-is, so there those messages fail.
#
# Git runs commit-msg before it strips the message, so blank lines and `#`
# comments above the subject (from a commit.template) are skipped here, as git
# skips them when it records the commit.
set -uo pipefail

pr_title=false
if [ "${1:-}" = "--pr-title" ]; then
  pr_title=true
  shift
fi

if [ ! -r "${1:-}" ]; then
  echo "Usage: bash scripts/check-commit-message.sh [--pr-title] <file holding the message>" >&2
  exit 2
fi

first_line="$(grep -v -m 1 -E '^[[:space:]]*(#|$)' "$1")"
types='feat|fix|refactor|perf|test|docs|chore|build|ci|style|revert'

if printf '%s' "$first_line" | grep -qE "^(${types})(\([a-z0-9._/-]+\))?!?: [^ ]"; then
  exit 0
fi
if [ "$pr_title" = false ] && printf '%s' "$first_line" | grep -qE '^(Merge |Revert "|fixup! |squash! |amend! )'; then
  exit 0
fi

cat >&2 <<EOT
Not a conventional commit: "${first_line}"
Start it with a type, an optional scope in parentheses, a colon and a space:
  fix(feeds): skip a feed item that has no link
Types: ${types//|/, }
EOT
exit 1
