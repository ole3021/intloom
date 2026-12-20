import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function readJson(relativePath) {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8'));
}

test('each feature has a unique ID, acceptance steps and an explicit pass state', () => {
  const features = readJson('../feature-list.json');
  assert.ok(Array.isArray(features) && features.length > 0);
  const ids = new Set();
  for (const feature of features) {
    assert.match(feature.id, /\S/);
    assert.equal(ids.has(feature.id), false, feature.id);
    ids.add(feature.id);
    assert.match(feature.description, /\S/);
    assert.ok(Array.isArray(feature.steps) && feature.steps.length > 0);
    for (const step of feature.steps) assert.match(step, /\S/);
    assert.equal(typeof feature.passes, 'boolean');
  }
});

test('the release example contains at least six tasks and a dependency between them', () => {
  const plan = readJson('../examples/release-plan.json');
  assert.equal(plan.version, 1);
  assert.ok(plan.issues.length >= 6);
  const ids = new Set(plan.issues.map(issue => issue.id));
  assert.equal(ids.size, plan.issues.length);
  assert.ok(plan.issues.some(issue => issue.dependsOn.length > 0));
  for (const issue of plan.issues) {
    for (const dependency of issue.dependsOn) assert.ok(ids.has(dependency), dependency);
  }
});
