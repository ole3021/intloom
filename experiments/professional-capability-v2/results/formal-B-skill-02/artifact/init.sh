#!/bin/sh
set -eu
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo 'LedgerIssue requires Node.js 26 on PATH.' >&2
  exit 1
fi
if ! node -e 'process.exit(process.versions.node.split(".")[0] === "26" ? 0 : 1)'; then
  echo "LedgerIssue requires Node.js 26. Found $(node --version)." >&2
  exit 1
fi

exec node --test tests/workspace.test.mjs
