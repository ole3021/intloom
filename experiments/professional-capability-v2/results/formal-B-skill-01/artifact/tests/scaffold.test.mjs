import assert from 'node:assert/strict';
import { accessSync, constants, readFileSync } from 'node:fs';
import test from 'node:test';

const projectFile = (path) => new URL('../' + path, import.meta.url);

test('the feature inventory has unique IDs and checkable requirements', () => {
  const features = JSON.parse(readFileSync(projectFile('feature-list.json'), 'utf8'));
  assert.ok(Array.isArray(features) && features.length > 0);
  const ids = new Set();
  for (const { id, requirement, checks, passes } of features) {
    assert.match(id, /^[a-z][a-z0-9-]*$/);
    assert.ok(!ids.has(id), 'duplicate feature ID: ' + id);
    ids.add(id);
    assert.equal(typeof requirement, 'string');
    assert.ok(requirement.trim().length > 0, id);
    assert.ok(Array.isArray(checks) && checks.length > 0, id);
    assert.ok(checks.every((s) => typeof s === 'string' && s.trim().length > 0), id);
    assert.equal(typeof passes, 'boolean', id);
  }
});

test('a fresh session can find setup, usage, progress and the ESM test command', () => {
  accessSync(projectFile('init.sh'), constants.X_OK);
  for (const path of ['TASK.md', 'README.md', 'progress.md']) {
    assert.ok(readFileSync(projectFile(path), 'utf8').trim(), path);
  }
  const manifest = JSON.parse(readFileSync(projectFile('package.json'), 'utf8'));
  assert.equal(manifest.type, 'module');
  assert.ok(manifest.scripts.test.trim());
});
