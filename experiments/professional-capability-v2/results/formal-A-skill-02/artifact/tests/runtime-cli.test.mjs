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

async function inputFile(t, contents) {
  const dir = await mkdtemp(fileURLToPath(new URL('.cli-fixture-', import.meta.url)));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'input data.json');
  await writeFile(path, contents);
  return path;
}

test('CLI prints just the projected JSON array to stdout', async t => {
  const input = await inputFile(t, '[{"id":"second","k":2},{"id":"first","k":1}]');
  const child = run(['--input', input, '--query', 'SELECT id FROM data ORDER BY k LIMIT 1']);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  assert.deepEqual(JSON.parse(child.stdout), [{ id: 'first' }]);
});

test('CLI reports structured failures only on stderr and exits with status 1', async t => {
  const valid = await inputFile(t, '[{"id":1}]');
  const malformed = await inputFile(t, '[{"id":}]');
  const invalidUtf8 = await inputFile(t, Buffer.concat([
    Buffer.from('[{"id":"'), Buffer.from([0xff]), Buffer.from('"}]'),
  ]));
  const wrongType = await inputFile(t, '{"id":1}');
  const query = 'SELECT * FROM data';
  for (const [args, code] of [
    [['--input', valid, '--query', 'SELECT * FROM data trailing'], 'SQL_PARSE_ERROR'],
    [['--input', valid, '--query', 'SELECT absent FROM data'], 'UNKNOWN_COLUMN'],
    [['--input', malformed, '--query', query], 'QUERY_TYPE_ERROR'],
    [['--input', invalidUtf8, '--query', query], 'QUERY_TYPE_ERROR'],
    [['--input', wrongType, '--query', query], 'QUERY_TYPE_ERROR'],
    [['--input', valid + '.missing', '--query', query], 'QUERY_TYPE_ERROR'],
    [['--input', valid], 'QUERY_TYPE_ERROR'],
  ]) {
    const child = run(args);
    assert.equal(child.status, 1);
    assert.equal(child.stdout, '');
    const response = JSON.parse(child.stderr);
    assert.deepEqual(Object.keys(response), ['error']);
    assert.deepEqual(Object.keys(response.error).sort(), ['code', 'message']);
    assert.equal(response.error.code, code);
    assert.equal(typeof response.error.message, 'string');
    assert.ok(response.error.message.length > 0);
  }
});

test('CLI integrates SQL string escaping, filtering and SUM on sparse JSON records', async t => {
  const rows = [
    { Owner: "D'Arcy; AND 李", points: 4.5 },
    { Owner: "D'Arcy; AND 李" },
    { Owner: "D'Arcy; AND 李", points: -1 },
    { Owner: 'other', points: 'pending' },
  ];
  const input = await inputFile(t, JSON.stringify(rows));
  const query = "SeLeCt sUm(points) FrOm data WhErE Owner='D''Arcy; AND 李' LiMiT 1;";
  const child = run(['--input', input, '--query', query]);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  assert.deepEqual(JSON.parse(child.stdout), [{ sum: 3.5 }]);
});
