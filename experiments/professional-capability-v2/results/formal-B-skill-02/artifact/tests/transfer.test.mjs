import assert from 'node:assert/strict';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { invoke, newStore, rejectUnchanged, success } from './support.mjs';

const original = { id: 'I0001', title: 'Original', status: 'open', priority: 'normal', dependsOn: [] };
const base = { ...original, id: 'I0002', title: 'Build' };
const docs = { ...original, id: 'I0003', title: 'Docs', status: 'done' };
const empty = { version: 1, nextId: 1, issues: [] };

test('an import replaces the whole snapshot atomically and its exported counter round-trips', t => {
  const store = newStore(t);
  success(store, { action: 'export' }, empty);
  assert.equal(existsSync(dirname(store)), false);
  success(store, { action: 'add', title: original.title }, original);
  const oldBytes = readFileSync(store);
  const fd = openSync(store, 'r');
  const review = { ...original, id: 'I0004', title: 'Review', dependsOn: [docs.id] };
  const ship = { ...original, id: 'I0005', title: 'Ship', dependsOn: [base.id, docs.id] };
  const snapshot = { version: 1, nextId: 17, issues: [ship, review, docs, base] };
  try {
    success(store, { action: 'import', data: snapshot }, { imported: 4 });
    assert.deepEqual(readFileSync(fd), oldBytes);
  } finally {
    closeSync(fd);
  }
  success(store, { action: 'export' }, snapshot);
  success(store, { action: 'list' }, [
    { ...base, blocked: false }, { ...docs, blocked: false }, { ...review, blocked: false }, { ...ship, blocked: true }
  ]);
  const doneBase = { ...base, status: 'done' };
  success(store, { action: 'update', id: base.id, changes: { status: 'done' } }, doneBase);
  success(store, { action: 'list', query: 'Ship' }, [{ ...ship, blocked: false }]);
  success(store, { action: 'delete', id: ship.id }, { deleted: ship.id });
  const exported = invoke(store, { action: 'export' }, 0).data;
  assert.deepEqual(exported, { version: 1, nextId: 17, issues: [review, docs, doneBase] });
  const restored = newStore(t);
  success(restored, { action: 'import', data: exported }, { imported: 3 });
  success(restored, { action: 'export' }, exported);
  success(restored, { action: 'add', title: 'Next' }, { ...original, id: 'I0017', title: 'Next' });

  const emptySnapshot = { ...empty, nextId: 41 };
  success(restored, { action: 'import', data: emptySnapshot }, { imported: 0 });
  success(restored, { action: 'export' }, emptySnapshot);
  success(restored, { action: 'add', title: 'Restart' }, { ...original, id: 'I0041', title: 'Restart' });
});

test('snapshot validation rejects malformed envelopes, counters and issue fields before replacement', t => {
  const store = newStore(t);
  success(store, { action: 'add', title: original.title }, original);
  const prior = { version: 1, nextId: 2, issues: [original] };
  const candidate = { version: 1, nextId: 4, issues: [base, docs] };
  const invalid = data => rejectUnchanged(store, { action: 'import', data }, 'INVALID_INPUT', prior);

  for (const data of [undefined, null, [], 'backup', {}, { ...candidate, version: undefined },
    { ...candidate, version: 2 }, { ...candidate, issues: undefined }, { ...candidate, issues: {} }]) {
    invalid(data);
  }
  for (const nextId of [undefined, null, '4', 0, -1, 3, 4.5, Number.MAX_SAFE_INTEGER + 1]) {
    invalid({ ...candidate, nextId });
  }
  for (const row of [null, 3, [], { ...docs, id: base.id }, { ...docs, id: 'X0003' },
    { ...docs, id: 'I1' }, { ...docs, id: 'I0000' }, { ...docs, id: 'I00003' },
    { ...docs, title: '  ' }, { ...docs, title: 'x'.repeat(121) }, { ...docs, status: 'closed' },
    { ...docs, priority: null }, { ...docs, dependsOn: base.id }, { ...docs, dependsOn: [2] },
    { ...docs, dependsOn: ['I2'] }, { ...docs, dependsOn: [base.id, base.id] }]) {
    invalid({ ...candidate, issues: [base, row] });
  }
  for (const key of Object.keys(docs)) {
    const incomplete = { ...docs };
    delete incomplete[key];
    invalid({ ...candidate, issues: [base, incomplete] });
  }
  success(store, { action: 'add', title: base.title }, base);
});

test('import validates references, cycles and completion within the incoming snapshot', t => {
  const store = newStore(t);
  success(store, { action: 'add', title: original.title }, original);
  const prior = { version: 1, nextId: 2, issues: [original] };
  const cases = [
    [[{ ...base, dependsOn: [original.id] }], 'NOT_FOUND'],
    [[{ ...base, dependsOn: [base.id] }], 'DEPENDENCY_CYCLE'],
    [[{ ...base, dependsOn: [docs.id] }, { ...docs, status: 'open', dependsOn: [base.id] }], 'DEPENDENCY_CYCLE'],
    [[{ ...docs, dependsOn: [base.id] }, base], 'BLOCKED']
  ];
  for (const [issues, code] of cases) {
    rejectUnchanged(store, { action: 'import', data: { version: 1, nextId: 4, issues } }, code, prior);
  }
  success(store, { action: 'add', title: base.title }, base);
});

test('only core fields survive import and blocked is computed from current dependencies', t => {
  const store = newStore(t);
  const candidate = { ...empty, nextId: 3, extra: true, issues: [{ ...base, extra: 1, blocked: true }] };
  success(store, { action: 'import', data: candidate }, { imported: 1 });
  success(store, { action: 'export' }, { version: 1, nextId: 3, issues: [base] });
  success(store, { action: 'list' }, [{ ...base, blocked: false }]);
});
