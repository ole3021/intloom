#!/bin/sh
set -eu

cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "LedgerIssue requires Node.js 26 on PATH." >&2
  exit 1
fi

node --input-type=module -e '
  if (process.versions.node.split(".")[0] !== "26") {
    console.error("LedgerIssue requires Node.js 26. Found " + process.version)
    process.exit(1)
  }
  console.log("Using Node.js " + process.version)
'
node --test tests/scaffold.test.mjs
echo "Setup checks passed. Run node --run test for the CLI regressions."
