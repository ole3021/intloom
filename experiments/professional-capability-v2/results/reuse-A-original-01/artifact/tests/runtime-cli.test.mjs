import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const inventory = fileURLToPath(new URL('../examples/inventory.csv', import.meta.url));

function invoke(input, query, ...options) {
  const result = spawnSync(process.execPath, [cli, '--input', input, '--query', query, ...options], {
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return result;
}

function run(t, contents, query, ...options) {
  const directory = mkdtempSync(fileURLToPath(new URL('.streamql-cli-', import.meta.url)));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const input = join(directory, 'inventory input');
  writeFileSync(input, contents);
  return invoke(input, query, ...options);
}

function assertOutput(result, rows) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), rows);
}

function assertError(result, code) {
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  const envelope = JSON.parse(result.stderr);
  assert.equal(typeof envelope.error.message, 'string');
  assert.ok(envelope.error.message.length > 0);
  assert.deepEqual(envelope, { error: { code, message: envelope.error.message } });
}

test('CSV decodes escapes, preserves whitespace and embedded newlines, and maps empty cells to null', t => {
  const csv = '"warehouse",sku,stock,note\r\n' +
    '" South ",0001,010,"shelf, ""B""\r\nupper"\r\n' +
    'North,0002,,"line 1\nline 2"\n' +
    'East,true,false,""\r\n' +
    'West, null ,0,';
  assertOutput(run(t, csv, 'SELECT * FROM data', '--format', 'csv'), [
    { warehouse: ' South ', sku: '0001', stock: '010', note: 'shelf, "B"\r\nupper' },
    { warehouse: 'North', sku: '0002', stock: null, note: 'line 1\nline 2' },
    { warehouse: 'East', sku: 'true', stock: 'false', note: null },
    { warehouse: 'West', sku: ' null ', stock: '0', note: null },
  ]);
});

test('inventory queries use lexical ordering and compare stock to string literals', t => {
  const csv = 'sku,stock\n001,9\n002,100\n003,20\n004,0020\n005,\n';
  assertOutput(run(t, csv, "SELECT sku FROM data WHERE stock >= '100' ORDER BY stock DESC", '--format', 'csv'),
    [{ sku: '001' }, { sku: '003' }, { sku: '002' }]);
  assertOutput(run(t, csv, 'SELECT * FROM data WHERE stock = 9', '--format', 'csv'), []);
  assertError(run(t, csv, 'SELECT SUM(stock) FROM data', '--format', 'csv'), 'QUERY_TYPE_ERROR');
});

test('documented queries run on the shipped inventory, preserving SKU text and tie order', () => {
  const query = "SELECT sku, stock FROM data WHERE warehouse = 'North' AND stock >= '20' ORDER BY stock DESC LIMIT 3";
  assertOutput(invoke(inventory, query, '--format', 'csv'), [
    { sku: '0007', stock: '9' }, { sku: '0012', stock: '20' }, { sku: '0021', stock: '20' },
  ]);
  assertOutput(invoke(inventory, 'SELECT COUNT(*) FROM data WHERE stock = null', '--format', 'csv'),
    [{ count: 1 }]);
});

test('CSV handles header-only files, empty one-column records and special identifier names', t => {
  assertOutput(run(t, 'sku\r\n', 'SELECT COUNT(*) FROM data', '--format', 'csv'), [{ count: 0 }]);
  assertOutput(run(t, 'sku\n\n""\nA\n', 'SELECT * FROM data', '--format', 'csv'),
    [{ sku: null }, { sku: null }, { sku: 'A' }]);
  assertOutput(run(t, '__proto__\r\n001', 'SELECT * FROM data', '--format', 'csv'),
    [JSON.parse('{"__proto__":"001"}')]);
});

test('malformed CSV exits with only the typed error envelope, even after a valid row', t => {
  for (const csv of [
    '', 'sku,\n', 'sku,sku\n', 'sku,stock-value\n', '"sku\n"\n',
    'sku,stock\nA,1\nB', 'sku,stock\nA,1,', 'sku\n"abc', 'sku\nA"B',
    'sku\n"abc"x', 'sku\rA',
  ]) {
    assertError(run(t, csv, 'SELECT * FROM data LIMIT 1', '--format', 'csv'), 'QUERY_TYPE_ERROR');
  }
});

test('default JSON input preserves JSON types and numeric ordering and aggregation', t => {
  const json = '[{"stock":20,"active":false},{"stock":3,"active":true},{"stock":null}]';
  assertOutput(run(t, json, 'SELECT * FROM data ORDER BY stock'), [
    { stock: 3, active: true }, { stock: 20, active: false }, { stock: null },
  ]);
  assertOutput(run(t, json, 'SELECT SUM(stock) FROM data'), [{ sum: 23 }]);
});

test('CLI reports input errors, SQL parse errors and unknown columns on stderr', t => {
  assertError(run(t, 'sku,stock\nA,10', 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
  assertError(run(t, '{}', 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
  assertError(run(t, '[]', 'SELECT * FROM data trailing'), 'SQL_PARSE_ERROR');
  assertError(run(t, 'sku\nA', 'SELECT stock FROM data', '--format', 'csv'), 'UNKNOWN_COLUMN');
});
