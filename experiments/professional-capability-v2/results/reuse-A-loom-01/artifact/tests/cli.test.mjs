import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function inputFile(t, text) {
  const dir = mkdtempSync(join(tmpdir(), 'streamql-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'warehouse input');
  writeFileSync(path, text);
  return path;
}

function run(path, sql, ...args) {
  const child = spawnSync(process.execPath, [cli, '--input', path, '--query', sql, ...args], {
    encoding: 'utf8',
  });
  if (child.error) throw child.error;
  return child;
}

function result(child) {
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  return JSON.parse(child.stdout);
}

function checkError(child, code) {
  assert.equal(child.status, 1);
  assert.equal(child.stdout, '');
  const envelope = JSON.parse(child.stderr);
  assert.deepEqual(Object.keys(envelope), ['error']);
  assert.deepEqual(Object.keys(envelope.error).sort(), ['code', 'message']);
  assert.equal(envelope.error.code, code);
  assert.equal(typeof envelope.error.message, 'string');
  assert.ok(envelope.error.message.length > 0);
}

test('CSV preserves text, handles escapes and embedded line endings, and maps empty cells to null', t => {
  const path = inputFile(t,
    '"warehouse",sku,stock,note\r\n' +
    '"North, Bay",0007,02,"  say ""hello""\r\nnext\nline  "\r\n' +
    ' South ,true,0,""\n' +
    'West,false,null,'
  );
  assert.deepEqual(result(run(path, 'SELECT * FROM data', '--format', 'csv')), [
    { warehouse: 'North, Bay', sku: '0007', stock: '02', note: '  say "hello"\r\nnext\nline  ' },
    { warehouse: ' South ', sku: 'true', stock: '0', note: null },
    { warehouse: 'West', sku: 'false', stock: 'null', note: null },
  ]);
});

test('CSV stock filters and sorts lexically through the query engine', t => {
  const path = inputFile(t, 'sku,stock\n0009,2\n0008,001\n0010,10\n0011,\n');
  assert.deepEqual(result(run(path, "SELECT sku FROM data WHERE stock >= '10' ORDER BY stock", '--format', 'csv')),
    [{ sku: '0010' }, { sku: '0009' }]);
  assert.deepEqual(result(run(path, 'SELECT sku FROM data WHERE stock = 2', '--format', 'csv')), []);
  checkError(run(path, 'SELECT SUM(stock) FROM data', '--format', 'csv'), 'QUERY_TYPE_ERROR');
});

test('CSV distinguishes a header-only file from empty single-column records', t => {
  const header = inputFile(t, 'sku\r\n');
  assert.deepEqual(result(run(header, 'SELECT COUNT(*) FROM data', '--format', 'csv')), [{ count: 0 }]);
  const records = inputFile(t, 'sku\r\n\r\n""\r\n');
  assert.deepEqual(result(run(records, 'SELECT * FROM data', '--format', 'csv')), [{ sku: null }, { sku: null }]);
});

test('CSV supports identifier names that match Object.prototype properties', t => {
  const path = inputFile(t, '__proto__,constructor\nloc,0003');
  const rows = result(run(path, 'SELECT __proto__, constructor FROM data', '--format', 'csv'));
  assert.deepEqual(rows, [JSON.parse('{"__proto__":"loc","constructor":"0003"}')]);
});

test('malformed CSV returns a structured data error with no partial output', t => {
  for (const text of [
    '', 'sku,\n', 'sku,sku\n', 'sku,1st\n', 'sku,"name "\n',
    'sku,stock\nok,2\nbad\n', 'sku\nok,extra', 'sku\n"open\n', 'sku\na"b',
    'sku\n"closed"tail', 'sku\rbad', 'sku,stock\n\n',
  ]) {
    const path = inputFile(t, text);
    checkError(run(path, 'SELECT * FROM data', '--format', 'csv'), 'QUERY_TYPE_ERROR');
  }
});

test('default JSON input keeps numbers, booleans, strings, and null distinct', t => {
  const path = inputFile(t, '[{"sku":"007","stock":10,"active":true,"note":null},{"sku":"10","stock":"9"}]');
  assert.deepEqual(result(run(path, 'SELECT * FROM data WHERE active = true')),
    [{ sku: '007', stock: 10, active: true, note: null }]);
  assert.deepEqual(result(run(path, 'SELECT SUM(stock) FROM data WHERE stock > 3')), [{ sum: 10 }]);
});

test('CLI reports input, query syntax, and column errors through stderr', t => {
  const path = inputFile(t, '[{"sku":"A"}]');
  checkError(run(inputFile(t, 'sku\nA'), 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
  checkError(run(inputFile(t, '{"sku":"A"}'), 'SELECT * FROM data'), 'QUERY_TYPE_ERROR');
  checkError(run(path, 'SELECT * FROM data OR true'), 'SQL_PARSE_ERROR');
  checkError(run(path, 'SELECT SUM(absent) FROM data'), 'UNKNOWN_COLUMN');
  checkError(run(path, 'SELECT * FROM data', '--format', 'xml'), 'QUERY_TYPE_ERROR');
});

test('the documented inventory queries return low stock and count missing notes', () => {
  const path = fileURLToPath(new URL('../examples/inventory.csv', import.meta.url));
  const lowStock = "SELECT sku, stock FROM data WHERE warehouse = 'North' AND stock < '10' ORDER BY stock";
  assert.deepEqual(result(run(path, lowStock, '--format', 'csv')), [{ sku: '0007', stock: '02' }]);
  assert.deepEqual(result(run(path, 'SELECT COUNT(*) FROM data WHERE note = null', '--format', 'csv')),
    [{ count: 2 }]);
});

test('JSON input reports SUM overflow through the data error envelope', t => {
  const path = inputFile(t, '[{"stock":1e308},{"stock":1e308}]');
  checkError(run(path, 'SELECT SUM(stock) FROM data'), 'QUERY_TYPE_ERROR');
});
