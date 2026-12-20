#!/bin/sh
set -eu
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo 'Install Node.js 26 to run LedgerIssue.' >&2
  exit 1
fi
node --input-type=module -e '
  if (process.versions.node.split(".")[0] !== "26") {
    console.error("LedgerIssue targets Node.js 26. Found " + process.version)
    process.exit(1)
  }
'

# Run the workspace checks even during sessions where the CLI is incomplete.
node --test tests/scaffold.test.mjs
echo 'Workspace checks passed. Run npm test for the CLI regression suite.'
