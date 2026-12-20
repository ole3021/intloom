#!/bin/sh
set -eu
cd "$(dirname "$0")"

node --input-type=module -e '
  if (process.versions.node.split(".")[0] !== "26") {
    console.error("The specified test runtime is Node.js 26. Found " + process.version)
    process.exit(1)
  }
'

exec node --test tests/*.test.mjs
