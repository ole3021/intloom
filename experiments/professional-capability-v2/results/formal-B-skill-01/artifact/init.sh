#!/bin/sh
set -eu

cd "$(dirname "$0")"
node --input-type=module -e '
  if (process.versions.node.split(".")[0] !== "26") {
    console.error("LedgerIssue requires Node.js 26. Found " + process.version)
    process.exit(1)
  }
'
node --test tests/scaffold.test.mjs
