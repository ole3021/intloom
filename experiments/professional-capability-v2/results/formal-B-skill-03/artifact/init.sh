#!/bin/sh
set -eu

cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "LedgerIssue requires Node.js 26 on PATH." >&2
  exit 1
fi
if [ "$(node -p "process.versions.node.split('.')[0]")" != 26 ]; then
  echo "LedgerIssue requires Node.js 26. Found $(node --version)." >&2
  exit 1
fi

node --test tests/scaffold.test.mjs
echo "Workspace initialized. Run npm test for the CLI regression baseline."
