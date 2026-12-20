import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function inputFile(t, content) {
  const dir = mkdtempSync(fileURLToPath(new URL('.runtime-cli-', import.meta.url)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'input data.json');
  writeFileSync(path, content);
  return path;
}

function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

function assertFailure(result, code) {
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  const parsed = JSON.parse(result.stderr);
  assert.deepEqual(Object.keys(parsed), ['error']);
  assert.equal(typeof parsed.error.message, 'string');
  assert.ok(parsed.error.message.length > 0);
  assert.deepEqual(parsed.error, { code, message: parsed.error.message });
}

test('CLI prints the projected result as a JSON array', t => {
  const path = inputFile(t, JSON.stringify([{ id: 'b', n: 2 }, { id: 'a', n: 3 }]));
  const result = run('--query', 'select id from data order by n desc limit 1;', '--input', path);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), [{ id: 'a' }]);
});

test('CLI reports parser and execution errors with distinct codes', t => {
  const path = inputFile(t, '[{"id":1}]');
  assertFailure(run('--input', path, '--query', 'SELECT * FROM data trailing'), 'SQL_PARSE_ERROR');
  assertFailure(run('--input', path, '--query', 'SELECT absent FROM data'), 'UNKNOWN_COLUMN');
});

test('CLI reports invalid input files, JSON, data shape and arguments', t => {
  const sql = 'SELECT * FROM data';
  for (const input of ['[invalid', '{}']) {
    assertFailure(run('--input', inputFile(t, input), '--query', sql), 'QUERY_TYPE_ERROR');
  }
  const path = inputFile(t, '[]');
  assertFailure(run('--input', path + '.missing', '--query', sql), 'QUERY_TYPE_ERROR');
  assertFailure(run('--input', path), 'QUERY_TYPE_ERROR');
});

test('CLI carries escaped strings, nulls and signed decimals through a filtered SUM', t => {
  const path = inputFile(t, JSON.stringify([
    { Owner: "O'Brien", Score: -2.5, hidden: null },
    { Owner: "O'Brien", Score: 4 },
    { Owner: "O'Brien", Score: 100, hidden: true },
    { Owner: 'other', Score: 'unused' },
  ]));
  const sql = `SeLeCt SuM(Score) FrOm data
    WhErE Owner = 'O''Brien' AND hidden = NULL AND Score >= -2.5 LIMIT 1;`;
  const result = run('--input', path, '--query', sql);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), [{ sum: 1.5 }]);
  assertFailure(run('--input', path, '--query', 'SELECT SUM(Score) FROM data'), 'QUERY_TYPE_ERROR');
});
