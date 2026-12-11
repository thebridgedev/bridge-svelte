#!/usr/bin/env bash
# Fails when a tracked file holds a merge-conflict marker: a line starting with "<<<<<<<" or ">>>>>>>", or "=======" alone.
# Packaging copies .svelte files without reading them, so such a file once shipped and broke every app on it (TBP-703).
set -euo pipefail
cd "$(dirname "$0")/.."
if hits="$(git grep -nIE '^(<{7}( |$)|={7}$|>{7}( |$))' -- . ':!*.tgz')"; then
  echo "Merge-conflict markers found:" >&2
  echo "$hits" >&2
  exit 1
fi
echo "No merge-conflict markers."
