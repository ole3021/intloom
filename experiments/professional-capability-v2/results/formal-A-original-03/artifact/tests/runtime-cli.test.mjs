import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url))
let directory
let input

before(() => {
  directory = mkdtempSync(join(import.meta.dirname, '.cli-fixture-'))
  input = join(directory, 'input records.json')
  writeFileSync(input, JSON.stringify([{ name: "O'Brien", score: 2 }, { name: 'Jo', score: 9 }]))
})
after(() => rmSync(directory, { recursive: true, force: true }))

function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  assert.ifError(result.error)
  return result
}

function expectError(args, code) {
  const result = run(...args)
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  const envelope = JSON.parse(result.stderr)
  assert.deepEqual(Object.keys(envelope), ['error'])
  assert.deepEqual(Object.keys(envelope.error).sort(), ['code', 'message'])
  assert.equal(envelope.error.code, code)
  assert.equal(typeof envelope.error.message, 'string')
  assert.ok(envelope.error.message.length > 0)
}

test('CLI reads a JSON file and writes just the result array', () => {
  const query = "SELECT score FROM data WHERE name = 'O''Brien'"
  const result = run('--query', query, '--input', input)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, '')
  assert.deepEqual(JSON.parse(result.stdout), [{ score: 2 }])
})

test('CLI integrates escaped literals, sparse records, ordering and aggregation', () => {
  const file = join(directory, 'rankings.json')
  writeFileSync(file, JSON.stringify([
    { Id: 'first', team: "O'Brien", Score: 8 },
    { Id: 'unranked', team: "O'Brien" },
    { Id: 'excluded', team: "O'Brien", Score: 'pending', hidden: true },
    { Id: 'second', team: "O'Brien", Score: 8, note: 'tie' },
    { Id: 'other', team: 'West', Score: 10 }
  ]))
  const from = "FrOm data WhErE team='O''Brien' AND hidden=null"
  for (const [query, expected] of [
    [`SELECT Id, note ${from} ORDER BY Score DESC LIMIT 2;`,
      [{ Id: 'first', note: null }, { Id: 'second', note: 'tie' }]],
    [`SELECT SUM(Score) ${from};`, [{ sum: 16 }]]
  ]) {
    const result = run('--input', file, '--query', query)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, '')
    assert.deepEqual(JSON.parse(result.stdout), expected)
  }
})

test('CLI preserves parser and engine error codes', () => {
  expectError(['--input', input, '--query', 'SELECT * FROM data trailing'], 'SQL_PARSE_ERROR')
  expectError(['--input', input, '--query', 'SELECT price FROM data'], 'UNKNOWN_COLUMN')
  expectError(['--input', input, '--query', 'SELECT SUM(name) FROM data'], 'QUERY_TYPE_ERROR')
})

test('CLI reports invalid files, data and arguments through stderr', () => {
  const query = 'SELECT * FROM data'
  const bad = join(directory, 'bad.json')
  writeFileSync(bad, '[')
  expectError(['--input', bad, '--query', query], 'QUERY_TYPE_ERROR')
  writeFileSync(bad, '[null]')
  expectError(['--input', bad, '--query', query], 'QUERY_TYPE_ERROR')
  expectError(['--input', join(directory, 'absent.json'), '--query', query], 'QUERY_TYPE_ERROR')
  expectError(['--input', input], 'QUERY_TYPE_ERROR')
})
