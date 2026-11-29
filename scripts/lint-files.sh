#!/usr/bin/env bash
# Prints the .ts files `pnpm lint` and `pnpm lint:boundaries` check, one per
# line: tracked files plus new files git doesn't ignore, minus tracked files
# deleted from disk but not yet staged.
#
#   eslint $(bash scripts/lint-files.sh)
cd "$(dirname "$0")/.." || exit 1

git ls-files --cached --others --exclude-standard '*.ts' |
  grep -vxF -f <(git ls-files --deleted)
