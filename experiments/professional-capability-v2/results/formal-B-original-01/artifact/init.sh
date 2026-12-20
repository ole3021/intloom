#!/bin/sh
set -eu

cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "LedgerIssue requires Node.js 26 on PATH." >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "The project test command requires npm on PATH." >&2
  exit 1
fi

node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

assert.equal(process.versions.node.split('.')[0], '26', 'Use Node.js 26 to run LedgerIssue.');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const pkg = readJson('package.json');
assert.equal(pkg.type, 'module');
assert.ok(pkg.scripts?.test, 'package.json needs a test command');

const { features } = readJson('feature-list.json');
assert.ok(Array.isArray(features) && features.length > 0, 'Expected a feature list');
const ids = new Set();
for (const feature of features) {
  assert.ok(typeof feature.id === 'string' && feature.id && !ids.has(feature.id), 'Expected a unique feature ID');
  ids.add(feature.id);
  assert.ok(typeof feature.requirement === 'string' && feature.requirement.trim(), feature.id);
  assert.ok(Array.isArray(feature.checks) && feature.checks.length > 0, feature.id);
  assert.ok(feature.checks.every(check => typeof check === 'string' && check.trim()), feature.id);
  assert.equal(typeof feature.passes, 'boolean', feature.id);
}
console.log(`Node ${process.versions.node}. Loaded ${ids.size} feature records. Run npm test for CLI checks.`);
JS
