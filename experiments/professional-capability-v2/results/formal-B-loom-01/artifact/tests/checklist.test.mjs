import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the handoff checklist has uniquely identified, checkable features', () => {
  const path = new URL('../feature-list.json', import.meta.url);
  const { features } = JSON.parse(readFileSync(path, 'utf8'));
  assert.ok(Array.isArray(features) && features.length > 0);

  const ids = new Set();
  for (const feature of features) {
    for (const field of ['id', 'area', 'requirement', 'check']) {
      assert.equal(typeof feature[field], 'string');
      assert.ok(feature[field].trim().length > 0, `Empty ${field}`);
    }
    assert.ok(!ids.has(feature.id), `Duplicate ID ${feature.id}`);
    ids.add(feature.id);
    assert.equal(typeof feature.passes, 'boolean', feature.id);
  }
});
