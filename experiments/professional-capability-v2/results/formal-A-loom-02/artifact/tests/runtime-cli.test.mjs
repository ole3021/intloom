import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const cli = join(import.meta.dirname, '../src/cli.mjs');

function inputFile(t, contents) {
  const dir = mkdtempSync(join(import.meta.dirname, '.runtime-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'input data.json');
  writeFileSync(file, contents);
  return file;
}

function run(...args) {
  const child = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10_000 });
  assert.ifError(child.error);
  return child;
}

function expectFailure(child, code) {
  assert.equal(child.status, 1);
  assert.equal(child.stdout, '');
  const { error } = JSON.parse(child.stderr);
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.ok(error.message.length > 0);
  assert.deepEqual(JSON.parse(child.stderr), { error: { code, message: error.message } });
}

test('CLI reads a file and writes only the ordered JSON result', t => {
  const file = inputFile(t, JSON.stringify([{ n: 2 }, { n: 1 }]));
  const child = run('--query', 'SELECT n FROM data ORDER BY n LIMIT 1', '--input', file);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  assert.deepEqual(JSON.parse(child.stdout), [{ n: 1 }]);
});

test('quoted strings and keyword-shaped columns survive parsing, execution and JSON output', t => {
  const file = inputFile(t, JSON.stringify([
    { Group: "A's; B", sum: 1.5, count: 'first' },
    { Group: "A's; B", sum: 1.5 },
    { Group: "A's; B", sum: null, count: 'last' },
    { Group: 'other', sum: false },
  ]));
  const from = "FROM data WhErE Group = 'A''s; B'";
  for (const [query, expected] of [
    [`SeLeCt count ${from} ORDER BY sum DESC LIMIT 2;`, [{ count: 'first' }, { count: null }]],
    [`SELECT SUM(sum) ${from};`, [{ sum: 3 }]],
  ]) {
    const child = run('--input', file, '--query', query);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, '');
    assert.deepEqual(JSON.parse(child.stdout), expected);
  }
});

test('CLI validates aggregate syntax even on an empty file-backed table', t => {
  const file = inputFile(t, '[]');
  const query = 'SELECT SUM(score) FROM data ORDER BY score LIMIT 0';
  expectFailure(run('--input', file, '--query', query), 'SQL_PARSE_ERROR');
});

test('CLI preserves parser and engine error codes', t => {
  const file = inputFile(t, '[{"id":1}]');
  expectFailure(run('--input', file, '--query', 'SELECT'), 'SQL_PARSE_ERROR');
  expectFailure(run('--input', file, '--query', 'SELECT Missing FROM data LIMIT 0'), 'UNKNOWN_COLUMN');
});

test('CLI reports malformed JSON, invalid records, and unreadable files on stderr', t => {
  const query = 'SELECT * FROM data';
  const file = inputFile(t, '{broken');
  expectFailure(run('--input', file, '--query', query), 'QUERY_TYPE_ERROR');
  expectFailure(run('--input', inputFile(t, '[null]'), '--query', query), 'QUERY_TYPE_ERROR');
  expectFailure(run('--input', file + '.absent', '--query', query), 'QUERY_TYPE_ERROR');
});

test('CLI rejects missing, duplicate, and unexpected options', () => {
  expectFailure(run('--query'), 'QUERY_TYPE_ERROR');
  expectFailure(run('--query', 'SELECT * FROM data', '--query', 'SELECT'), 'QUERY_TYPE_ERROR');
  expectFailure(run('--extra', '1'), 'QUERY_TYPE_ERROR');
});
