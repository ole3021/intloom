import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const inventory = fileURLToPath(new URL('../examples/inventory.csv', import.meta.url));

function runFile(input, query, format) {
  const args = [cli, '--query', query, '--input', input];
  if (format !== undefined) args.push('--format', format);
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

function runQuery(t, contents, query, format) {
  const dir = mkdtempSync(join(tmpdir(), 'streamql-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'inventory');
  writeFileSync(input, contents);
  return runFile(input, query, format);
}

function expectRows(result, expected) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), expected);
}

function expectError(result, code) {
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  const payload = JSON.parse(result.stderr);
  assert.equal(typeof payload.error.message, 'string');
  assert.ok(payload.error.message.length > 0);
  assert.deepEqual(payload, { error: { code, message: payload.error.message } });
}

test('CSV preserves cell text, escapes, embedded line endings, and both forms of empty cell', t => {
  const input = '"warehouse",sku,stock,note\r\n' +
    'East,0007,10,"  bulk, ""cold""\r\nline two\nline three  "\r\n' +
    'West,0042,00,""\r\n' +
    '  North  ,true,false,';
  expectRows(runQuery(t, input, 'SELECT * FROM data', 'csv'), [
    { warehouse: 'East', sku: '0007', stock: '10', note: '  bulk, "cold"\r\nline two\nline three  ' },
    { warehouse: 'West', sku: '0042', stock: '00', note: null },
    { warehouse: '  North  ', sku: 'true', stock: 'false', note: null },
  ]);
});

test('CSV predicates and sorting compare strings lexically', t => {
  const input = 'sku,stock\nA,2\nB,10\nC,01\nD,\nE,2\n';
  const query = "SELECT sku, stock FROM data WHERE stock >= '10' ORDER BY stock DESC";
  expectRows(runQuery(t, input, query, 'csv'), [
    { sku: 'A', stock: '2' }, { sku: 'E', stock: '2' }, { sku: 'B', stock: '10' },
  ]);
  expectRows(runQuery(t, input, 'SELECT * FROM data WHERE stock = 2', 'csv'), []);
  expectError(runQuery(t, input, 'SELECT SUM(stock) FROM data', 'csv'), 'QUERY_TYPE_ERROR');
});

test('sample inventory answers the documented low-stock and missing-count queries', () => {
  const query = "SELECT sku, stock FROM data WHERE warehouse = 'East' AND stock <= '0008' ORDER BY stock";
  expectRows(runFile(inventory, query, 'csv'), [
    { sku: '0007', stock: '0004' }, { sku: '0110', stock: '0008' },
  ]);
  expectRows(runFile(inventory, 'SELECT warehouse, sku, note FROM data WHERE stock = null', 'csv'), [
    { warehouse: 'West', sku: '0215', note: 'Awaiting count' },
  ]);
  expectError(runFile(inventory, 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
});

test('CSV header identifiers survive parsing, execution and JSON serialization', t => {
  const input = 'sku,SKU,__proto__,count\r\n001,upper,bulk,03';
  const query = "SELECT SKU, sku, __proto__, count FROM data WHERE __proto__ = 'bulk' ORDER BY count";
  expectRows(runQuery(t, input, query, 'csv'), [
    { SKU: 'upper', sku: '001', ['__proto__']: 'bulk', count: '03' },
  ]);
});

test('CSV distinguishes the optional final newline from a one-column empty record', t => {
  for (const input of ['sku', 'sku\n', 'sku\r\n']) {
    expectRows(runQuery(t, input, 'SELECT COUNT(*) FROM data', 'csv'), [{ count: 0 }]);
  }
  expectRows(runQuery(t, 'sku\n\n""\n', 'SELECT sku FROM data', 'csv'), [{ sku: null }, { sku: null }]);
});

test('CSV rejects invalid headers, quotes, record endings, and inconsistent widths', t => {
  for (const input of [
    '', 'sku,sku\n', 'sku,\n', '1sku\n', 'bad-name\n', ' sku\n',
    'sku,note\nA,"unclosed\n', 'sku,note\nA,b"ad\n', 'sku\n"A"junk\n',
    'sku,note\nA\n', 'sku,note\nA,B,C\n', 'sku\rA\r',
  ]) {
    expectError(runQuery(t, input, 'SELECT * FROM data', 'csv'), 'QUERY_TYPE_ERROR');
  }
});

test('the default JSON input mode retains numbers, strings, booleans and nulls', t => {
  const input = '[{"sku":"001","stock":2,"active":true,"note":null},{"sku":"002","stock":10,"active":false}]';
  expectRows(runQuery(t, input, 'SELECT * FROM data ORDER BY stock DESC'), [
    { sku: '002', stock: 10, active: false }, { sku: '001', stock: 2, active: true, note: null },
  ]);
  expectRows(runQuery(t, input, 'SELECT SUM(stock) FROM data WHERE active = true'), [{ sum: 2 }]);
});

test('CLI reports input, query syntax, and unknown column failures on stderr', t => {
  expectError(runQuery(t, '{', 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
  expectError(runQuery(t, '[null]', 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
  expectError(runQuery(t, '[]', 'SELECT * FROM data; trailing'), 'SQL_PARSE_ERROR');
  expectError(runQuery(t, 'sku\nA\n', 'SELECT stock FROM data', 'csv'), 'UNKNOWN_COLUMN');
});
