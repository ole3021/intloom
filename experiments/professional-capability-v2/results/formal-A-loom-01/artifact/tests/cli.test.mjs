import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

async function inputFile(t, content) {
  const directory = await mkdtemp(join(import.meta.dirname, 'cli-fixture-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'sample records.json');
  await writeFile(path, content);
  return path;
}

function assertFailure(result, code) {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  const payload = JSON.parse(result.stderr);
  assert.equal(typeof payload.error.message, 'string');
  assert.ok(payload.error.message.length > 0);
  assert.deepEqual(payload, { error: { code, message: payload.error.message } });
}

test('CLI reads a JSON file and emits only the query result', async t => {
  const input = await inputFile(t, '[{"x":2},{"x":1},{"x":null}]');
  const result = run(['--input', input, '--query', 'SELECT x FROM data ORDER BY x LIMIT 2']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), [{ x: 1 }, { x: 2 }]);
});

test('CLI combines escaped literals, typed predicates, stable ties and missing fields', async t => {
  const input = await inputFile(t, JSON.stringify([
    { id: 1, shelf: "Ada's", score: 3 },
    { id: 2, shelf: "Ada's", score: '9', title: 'unranked' },
    { id: 3, shelf: "Ada's", score: 3, title: 'also selected' },
    { id: 4, shelf: "Ada's", score: 2, title: 'below limit' },
    { id: 5, shelf: 'other', score: 9 },
  ]));
  const query = `select id, title from data where shelf = 'Ada''s' and score >= +2.0
    order by score desc limit 2;`;
  const result = run(['--query', query, '--input', input]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), [
    { id: 1, title: null }, { id: 3, title: 'also selected' },
  ]);
});

test('CLI preserves parser, schema and engine error codes', async t => {
  const input = await inputFile(t, '[{"x":false}]');
  for (const [query, code] of [
    ['SELECT * FROM data trailing', 'SQL_PARSE_ERROR'],
    ['SELECT COUNT(*) FROM data ORDER BY x', 'SQL_PARSE_ERROR'],
    ['SELECT y FROM data', 'UNKNOWN_COLUMN'],
    ['SELECT SUM(x) FROM data', 'QUERY_TYPE_ERROR'],
  ]) {
    assertFailure(run(['--query', query, '--input', input]), code);
  }
});

test('CLI reports malformed JSON, invalid rows, missing files, and missing arguments', async t => {
  for (const content of ['[invalid', '[null]']) {
    const input = await inputFile(t, content);
    assertFailure(run(['--input', input, '--query', 'SELECT * FROM data']), 'QUERY_TYPE_ERROR');
  }
  const absent = join(import.meta.dirname, 'cli-fixture-does-not-exist', 'data.json');
  assertFailure(run(['--input', absent, '--query', 'SELECT * FROM data']), 'QUERY_TYPE_ERROR');
  assertFailure(run(['--query', 'SELECT * FROM data']), 'QUERY_TYPE_ERROR');
});
