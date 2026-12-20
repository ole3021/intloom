import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function inputFile(t, content) {
  const prefix = fileURLToPath(new URL('../.streamql-cli-test-', import.meta.url));
  const dir = mkdtempSync(prefix);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'input records.json');
  writeFileSync(file, content);
  return file;
}

function invoke(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

function assertFailure(result, code) {
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  const envelope = JSON.parse(result.stderr);
  assert.deepEqual(Object.keys(envelope), ['error']);
  assert.deepEqual(Object.keys(envelope.error).sort(), ['code', 'message']);
  assert.equal(envelope.error.code, code);
  assert.equal(typeof envelope.error.message, 'string');
  assert.ok(envelope.error.message.length > 0);
}

test('CLI emits only the JSON result on stdout', t => {
  const file = inputFile(t, JSON.stringify([{ title: "O'Brien", score: 5 }, { title: 'Else', score: 10 }]));
  const result = invoke('--query', "SELECT score FROM data WHERE title = 'O''Brien';", '--input', file);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), [{ score: 5 }]);
});

test('CLI preserves parse and runtime error codes', t => {
  const file = inputFile(t, '[{"x":false}]');
  for (const [sql, code] of [
    ['SELECT * FROM data LIMIT -1', 'SQL_PARSE_ERROR'],
    ['SELECT absent FROM data', 'UNKNOWN_COLUMN'],
    ['SELECT SUM(x) FROM data', 'QUERY_TYPE_ERROR'],
  ]) {
    assertFailure(invoke('--input', file, '--query', sql), code);
  }
});

test('CLI aggregates sparse records after filtering on an escaped string', t => {
  const rows = [
    { owner: "O'Brien", amount: 3.5 }, { owner: "O'Brien" },
    { owner: 'Other', amount: 'unpriced' }, { owner: "O'Brien", amount: -1 },
  ];
  const file = inputFile(t, JSON.stringify(rows));
  const result = invoke('--input', file, '--query',
    "sElEcT sum(amount) FROM data WHERE owner = 'O''Brien' LIMIT 1;");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), [{ sum: 2.5 }]);
});

test('CLI reports unreadable files, malformed input, and missing arguments as JSON', t => {
  const file = inputFile(t, '{');
  const query = 'SELECT * FROM data';
  assertFailure(invoke('--input', file, '--query', query), 'QUERY_TYPE_ERROR');
  writeFileSync(file, '{"x":1}');
  assertFailure(invoke('--input', file, '--query', query), 'QUERY_TYPE_ERROR');
  assertFailure(invoke('--input', file + '.missing', '--query', query), 'QUERY_TYPE_ERROR');
  assertFailure(invoke('--input', file), 'QUERY_TYPE_ERROR');
});
