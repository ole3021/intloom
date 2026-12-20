import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
}

test('the package declares ESM and a regression test command', () => {
  const manifest = readJson('../package.json');
  assert.equal(manifest.type, 'module');
  assert.ok(manifest.scripts.test.trim());
});

test('each tracked feature has a unique ID, acceptance checks and a boolean result', () => {
  const features = readJson('../feature-list.json');
  assert.ok(Array.isArray(features) && features.length > 0);
  const ids = new Set();
  for (const feature of features) {
    assert.ok(feature.id.trim());
    assert.ok(!ids.has(feature.id), `Repeated ID: ${feature.id}`);
    ids.add(feature.id);
    assert.ok(feature.requirement.trim(), feature.id);
    assert.ok(Array.isArray(feature.checks) && feature.checks.length > 0, feature.id);
    assert.ok(feature.checks.every(check => typeof check === 'string' && check.trim()), feature.id);
    assert.equal(typeof feature.passes, 'boolean', feature.id);
  }
});
