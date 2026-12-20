#!/bin/sh
set -eu

cd "$(dirname "$0")"
node --version
node --test tests/release-plan.test.mjs
