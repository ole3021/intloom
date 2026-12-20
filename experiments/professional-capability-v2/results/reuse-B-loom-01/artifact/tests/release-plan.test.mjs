import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the example is a version 1 release plan with a valid dependency graph', () => {
  const file = new URL('../examples/release-plan.json', import.meta.url);
  const plan = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(plan.version, 1);
  assert.ok(plan.issues.length >= 6);
  assert.ok(Number.isSafeInteger(plan.nextId));
  const byId = new Map(plan.issues.map(issue => [issue.id, issue]));
  assert.equal(byId.size, plan.issues.length);
  assert.ok(plan.issues.some(issue => issue.dependsOn.length > 0));

  for (const issue of plan.issues) {
    assert.match(issue.id, /^I\d{4,}$/);
    assert.ok(Number(issue.id.slice(1)) < plan.nextId);
    assert.equal(issue.title, issue.title.trim());
    assert.ok(issue.title.length >= 1 && issue.title.length <= 120);
    assert.ok(['open', 'in_progress', 'done'].includes(issue.status));
    assert.ok(['high', 'normal', 'low'].includes(issue.priority));
    assert.ok(Array.isArray(issue.dependsOn));
    assert.equal(new Set(issue.dependsOn).size, issue.dependsOn.length);
    for (const id of issue.dependsOn) {
      assert.ok(byId.has(id), `missing dependency ${id}`);
      if (issue.status === 'done') assert.equal(byId.get(id).status, 'done');
    }
  }

  const visited = new Set();
  const visiting = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    assert.ok(!visiting.has(id), `dependency cycle at ${id}`);
    visiting.add(id);
    for (const dependency of byId.get(id).dependsOn) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of byId.keys()) visit(id);
});
