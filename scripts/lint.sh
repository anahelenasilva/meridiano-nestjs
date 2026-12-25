#!/usr/bin/env bash
# Lints every file lint-files.sh lists, reusing ESLint's cache when that is safe.
#
#   pnpm lint [eslint options]
#
# ESLint's cache only looks at a file's own content, but the type-aware rules
# also read the types it imports: make a function async, and an unchanged caller
# now misses an `await`. So the cache survives only while every file another
# file can import stays the same. Editing specs keeps it, editing anything else
# drops it and lints everything again.
set -euo pipefail

cd "$(dirname "$0")/.." || exit 1

cache_dir=node_modules/.cache/eslint
files="$(bash scripts/lint-files.sh)"

inputs="$(
  grep -vE '\.(spec|test|e2e-spec)\.ts$' <<<"$files" || true
  git ls-files --cached --others --exclude-standard -- \
    pnpm-lock.yaml eslint.config.mjs '*tsconfig*.json' '*package.json'
)"
key="$(
  {
    echo "$inputs"
    git hash-object --stdin-paths <<<"$inputs"
  } | git hash-object --stdin
)"

mkdir -p "$cache_dir"
if [ "$(cat "$cache_dir/key" 2>/dev/null)" != "$key" ]; then
  rm -f "$cache_dir/results"
  echo "$key" >"$cache_dir/key"
fi

# shellcheck disable=SC2086 # one argument per file
exec eslint --cache --cache-location "$cache_dir/results" \
  --cache-strategy content --no-warn-ignored "$@" $files
