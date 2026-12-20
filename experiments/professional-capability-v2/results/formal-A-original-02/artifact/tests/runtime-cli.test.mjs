import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const testDir = dirname(fileURLToPath(import.meta.url));

function fixture(t, contents) {
  const dir = mkdtempSync(join(testDir, '.streamql-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'input file.json');
  writeFileSync(file, contents);
  return file;
}

function invoke(...args) {
  const run = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (run.error) throw run.error;
  return run;
}

function assertFailure(run, code) {
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  const response = JSON.parse(run.stderr);
  assert.deepEqual(Object.keys(response), ['error']);
  assert.deepEqual(Object.keys(response.error).sort(), ['code', 'message']);
  assert.equal(response.error.code, code);
  assert.equal(typeof response.error.message, 'string');
  assert.ok(response.error.message.trim());
}

test('CLI emits one JSON array on stdout for a query with an escaped quote', t => {
  const input = fixture(t, JSON.stringify([
    { owner: "O'Brien", id: 'b', price: 2 }, { owner: "O'Brien", id: 'a', price: 1 },
    { owner: 'Other', id: 'x', price: 0 },
  ]));
  const query = "SELECT id FROM data WHERE owner = 'O''Brien' ORDER BY price LIMIT 1";
  const run = invoke('--input', input, '--query', query);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
  assert.deepEqual(JSON.parse(run.stdout), [{ id: 'a' }]);
});

test('CLI forwards parser and engine errors to stderr', t => {
  const input = fixture(t, '[{"id":1}]');
  assertFailure(invoke('--input', input, '--query', 'SELECT * FROM data junk'), 'SQL_PARSE_ERROR');
  assertFailure(invoke('--input', input, '--query', 'SELECT absent FROM data'), 'UNKNOWN_COLUMN');
});

test('CLI evaluates mixed-case aggregate SQL against sparse columns', t => {
  const input = fixture(t, JSON.stringify([
    { Owner: "O'Brien", Amount: -1.25 }, { Owner: "O'Brien", Amount: 3.5 },
    { Owner: "O'Brien" }, { Owner: 'Other', Amount: 'excluded' },
  ]));
  const sql = "sElEcT SuM(Amount) FrOm data WhErE Owner='O''Brien'";
  for (const [suffix, expected] of [
    [';', [{ sum: 2.25 }]], [' AND Amount>10;', [{ sum: 0 }]], [' LIMIT 0;', []],
  ]) {
    const run = invoke('--input', input, '--query', sql + suffix);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, '');
    assert.deepEqual(JSON.parse(run.stdout), expected);
  }
  assertFailure(invoke('--input', input, '--query', 'SELECT SUM(Amount) FROM data LIMIT 0'), 'QUERY_TYPE_ERROR');
  assertFailure(invoke('--input', input, '--query', sql + ' ORDER BY Amount'), 'SQL_PARSE_ERROR');
});

test('CLI reports invalid JSON, invalid records, missing files and missing options', t => {
  const input = fixture(t, '{bad json');
  const query = 'SELECT * FROM data';
  assertFailure(invoke('--input', input, '--query', query), 'QUERY_TYPE_ERROR');
  writeFileSync(input, '[null]');
  assertFailure(invoke('--input', input, '--query', query), 'QUERY_TYPE_ERROR');
  assertFailure(invoke('--input', input + '.missing', '--query', query), 'QUERY_TYPE_ERROR');
  assertFailure(invoke('--input', input), 'QUERY_TYPE_ERROR');
});
