#!/bin/sh
set -eu
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js 26 to work on LedgerIssue." >&2
  exit 1
fi

node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

console.log(`LedgerIssue targets Node.js 26. Current runtime is ${process.version}.`);
const features = JSON.parse(readFileSync('feature-list.json', 'utf8'));
assert.ok(Array.isArray(features) && features.length > 0);
assert.equal(new Set(features.map(item => item.id)).size, features.length, 'Duplicate feature ID');
for (const item of features) {
  assert.ok(typeof item.id === 'string' && item.id.length > 0);
  assert.ok(typeof item.description === 'string' && item.description.length > 0);
  assert.ok(Array.isArray(item.steps) && item.steps.length > 0);
  assert.equal(typeof item.passes, 'boolean');
}
console.log(`Loaded ${features.length} acceptance entries.`);
JS

for file in tests/*.test.mjs; do
  node --check "$file"
done
echo "Test files parsed. Run npm test to exercise the CLI."
