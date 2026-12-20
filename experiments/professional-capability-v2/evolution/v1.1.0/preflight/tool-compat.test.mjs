import { test } from 'node:test';
import assert from 'node:assert/strict';

test('Node assertion and test API are usable by this Bun runner', () => {
  const input = [{ value: null }, {}];
  assert.deepEqual(input.map(row => row.value ?? null), [null, null]);
});
