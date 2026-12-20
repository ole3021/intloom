import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('each ledger feature has a unique ID, a requirement, checks and a boolean result', () => {
  const features = JSON.parse(readFileSync(new URL('../feature-list.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(features) && features.length > 0);
  const ids = new Set();
  for (const feature of features) {
    assert.match(feature.id, /^[A-Z]+-[0-9]+$/);
    assert.ok(!ids.has(feature.id), `duplicate feature ID ${feature.id}`);
    ids.add(feature.id);
    assert.ok(typeof feature.requirement === 'string' && feature.requirement.trim());
    assert.ok(Array.isArray(feature.checks) && feature.checks.length > 0);
    for (const check of feature.checks) {
      assert.ok(typeof check === 'string' && check.trim(), feature.id);
    }
    assert.equal(typeof feature.passes, 'boolean', feature.id);
  }
});
