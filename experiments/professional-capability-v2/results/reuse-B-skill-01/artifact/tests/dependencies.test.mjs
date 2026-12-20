import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import test from 'node:test';
import { newStore, rejectedWithoutChange, success } from './cli-helpers.mjs';

test('completion requires all prerequisites, and finished dependents protect them from reopening', t => {
  const store = newStore(t);
  const build = success(store, { action: 'add', title: 'Build', status: 'in_progress' });
  const review = success(store, { action: 'add', title: 'Review' });
  const dependencies = [build.id, review.id];
  const sign = success(store, { action: 'add', title: 'Sign', dependsOn: dependencies });
  const update = (id, changes) => ({ action: 'update', id, changes });
  const finish = id => update(id, { status: 'done' });

  rejectedWithoutChange(store, { action: 'add', title: 'Deliver', status: 'done', dependsOn: [sign.id] }, 'BLOCKED');
  rejectedWithoutChange(store, finish(sign.id), 'BLOCKED');
  success(store, finish(review.id));
  rejectedWithoutChange(store, finish(sign.id), 'BLOCKED');
  success(store, finish(build.id));
  assert.deepEqual(success(store, finish(sign.id)), { ...sign, status: 'done' });

  for (const status of ['open', 'in_progress']) {
    rejectedWithoutChange(store, update(build.id, { status }), 'BLOCKED');
  }
  const extra = success(store, { action: 'add', title: 'Collect telemetry' });
  assert.equal(extra.id, 'I0004');
  rejectedWithoutChange(store, update(sign.id, { dependsOn: [extra.id] }), 'BLOCKED');
  // Both field changes take effect together. The reopened task can now take on new work.
  success(store, update(sign.id, { status: 'in_progress', dependsOn: [extra.id] }));
  assert.deepEqual(success(store, { action: 'list', query: 'sign' }), [
    { ...sign, status: 'in_progress', dependsOn: [extra.id], blocked: true }
  ]);
  success(store, update(build.id, { status: 'open' }));
});

test('a deep chain can be queried, but closing the chain is rejected atomically', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'First' });
  const issues = [first];
  for (let i = 2; i <= 12000; i++) {
    issues.push({ ...first, id: 'I' + String(i).padStart(4, '0'), dependsOn: [issues.at(-1).id] });
  }
  writeFileSync(store, JSON.stringify({ version: 1, nextId: issues.length + 1, issues }));
  assert.deepEqual(success(store, { action: 'ready' }), [{ ...first, blocked: false }]);
  rejectedWithoutChange(store, {
    action: 'update', id: first.id, changes: { dependsOn: [issues.at(-1).id] }
  }, 'DEPENDENCY_CYCLE');
});
