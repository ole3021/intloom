#!/bin/sh
set -eu

cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo 'Setup requires Node.js 26 on PATH.' >&2
  exit 1
fi

node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

assert.equal(process.versions.node.split('.')[0], '26', 'Use Node.js 26');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const pkg = readJson('package.json');
assert.equal(pkg.type, 'module');
assert.ok(pkg.scripts?.test, 'package.json needs a test command');
const features = readJson('feature-list.json');
assert.ok(Array.isArray(features) && features.length > 0);
assert.equal(new Set(features.map((feature) => feature.id)).size, features.length);
for (const feature of features) {
  assert.ok(typeof feature.id === 'string' && feature.id.length > 0);
  assert.ok(typeof feature.description === 'string' && feature.description.length > 0);
  assert.ok(Array.isArray(feature.steps) && feature.steps.length > 0);
  assert.ok(feature.steps.every((step) => typeof step === 'string' && step.length > 0));
  assert.equal(typeof feature.passes, 'boolean');
}
console.log(`Setup verified on Node ${process.versions.node}. Run npm test for CLI regressions.`);
JS
