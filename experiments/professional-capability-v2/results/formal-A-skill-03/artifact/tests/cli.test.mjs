import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function run(args) {
  const child = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (child.error) throw child.error;
  return child;
}

function expectFailure(child, code) {
  assert.equal(child.status, 1);
  assert.equal(child.stdout, '');
  const envelope = JSON.parse(child.stderr);
  assert.deepEqual(Object.keys(envelope), ['error']);
  assert.deepEqual(Object.keys(envelope.error).sort(), ['code', 'message']);
  assert.equal(envelope.error.code, code);
  assert.equal(typeof envelope.error.message, 'string');
  assert.ok(envelope.error.message.length > 0);
}

async function inputFile(t, contents) {
  const directory = await mkdtemp(fileURLToPath(new URL('./.cli-input-', import.meta.url)));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'records with spaces.json');
  await writeFile(path, contents);
  return path;
}

test('CLI reads a JSON file and emits only the query result', async t => {
  const file = await inputFile(t, JSON.stringify([
    { name: "O'Brien", score: 5 }, { name: 'other', score: 2 }, { name: "O'Brien", score: 8 },
  ]));
  const query = "SELECT score FROM data WHERE name = 'O''Brien' ORDER BY score DESC LIMIT 1;";
  const child = run(['--input', file, '--query', query]);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  assert.deepEqual(JSON.parse(child.stdout), [{ score: 8 }]);
});

test('CLI preserves SQL and schema error codes on stderr', async t => {
  const file = await inputFile(t, '[{"a":4}]');
  for (const [query, code] of [
    ['SELECT * FROM data; surprise', 'SQL_PARSE_ERROR'],
    ['SELECT absent FROM data', 'UNKNOWN_COLUMN'],
  ]) {
    expectFailure(run(['--query', query, '--input', file]), code);
  }
});

test('CLI rejects malformed JSON, malformed records, and missing arguments', async t => {
  const file = await inputFile(t, '[broken');
  const args = ['--input', file, '--query', 'SELECT * FROM data'];
  expectFailure(run(args), 'QUERY_TYPE_ERROR');
  await writeFile(file, '[null]');
  expectFailure(run(args), 'QUERY_TYPE_ERROR');
  expectFailure(run(['--input', file]), 'QUERY_TYPE_ERROR');
  await rm(file);
  expectFailure(run(args), 'QUERY_TYPE_ERROR');
});

test('CLI reports an invalid UTF-8 byte inside a JSON string', async t => {
  const bytes = Buffer.concat([
    Buffer.from('[{"name":"'), Buffer.from([0xff]), Buffer.from('"}]'),
  ]);
  const file = await inputFile(t, bytes);
  expectFailure(run(['--input', file, '--query', 'SELECT name FROM data']), 'QUERY_TYPE_ERROR');
});
