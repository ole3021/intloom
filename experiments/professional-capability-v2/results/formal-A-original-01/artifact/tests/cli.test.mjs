import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function inputFile(t, contents) {
  const dir = mkdtempSync(fileURLToPath(new URL('./.cli-input-', import.meta.url)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'input records.json');
  writeFileSync(path, contents);
  return path;
}

function run(...args) {
  const child = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (child.error) throw child.error;
  return child;
}

function assertFailure(child, code) {
  assert.equal(child.status, 1);
  assert.equal(child.stdout, '');
  const response = JSON.parse(child.stderr);
  assert.deepEqual(Object.keys(response), ['error']);
  assert.deepEqual(Object.keys(response.error).sort(), ['code', 'message']);
  assert.equal(response.error.code, code);
  assert.equal(typeof response.error.message, 'string');
  assert.ok(response.error.message.trim());
}

test('CLI reads a JSON file and writes only the result array', t => {
  const path = inputFile(t, JSON.stringify([
    { city: "Xi'an", year: 2025 }, { city: 'Paris', year: 2026 }, { city: "Xi'an", year: 2023 }
  ]));
  const child = run('--input', path, '--query', "SELECT year FROM data WHERE city = 'Xi''an' ORDER BY year");
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  assert.deepEqual(JSON.parse(child.stdout), [{ year: 2023 }, { year: 2025 }]);
});

test('CLI reports database errors using the public codes', t => {
  const path = inputFile(t, '[{"city":"Paris"}]');
  for (const [query, code] of [
    ['SELECT missing FROM data', 'UNKNOWN_COLUMN'],
    ['SELECT SUM(city) FROM data', 'QUERY_TYPE_ERROR'],
    ['SELECT COUNT(*) FROM data ORDER BY city', 'SQL_PARSE_ERROR'],
    ['SELECT * FROM data; garbage', 'SQL_PARSE_ERROR']
  ]) {
    assertFailure(run('--query', query, '--input', path), code);
  }
});

test('CLI reports invalid JSON, invalid records, missing files and usage errors', t => {
  for (const input of ['{invalid', '{"id":3}', '[null]']) {
    assertFailure(run('--query', 'SELECT * FROM data', '--input', inputFile(t, input)), 'QUERY_TYPE_ERROR');
  }
  const absentPath = inputFile(t, '[]') + '.absent';
  assertFailure(run('--input', absentPath, '--query', 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
  assertFailure(run('--query', 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
});

test('CLI rejects invalid UTF-8 bytes inside otherwise valid JSON strings', t => {
  const path = inputFile(t, Buffer.concat([Buffer.from('[{"city":"'), Buffer.from([0xff]), Buffer.from('"}]')]));
  assertFailure(run('--input', path, '--query', 'SELECT city FROM data'), 'QUERY_TYPE_ERROR');
});
