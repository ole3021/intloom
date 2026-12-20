import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))

export function freshStore(t) {
  const directory = mkdtempSync(join(project, '.ledgerissue-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return join(directory, 'nested folder', 'state', 'issues.json')
}

// Pass a string to exercise malformed JSON verbatim.
export function request(store, input, expectedError) {
  const raw = typeof input === 'string' ? input : JSON.stringify(input)
  const result = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', raw], {
    cwd: project,
    encoding: 'utf8',
    timeout: 10000
  })
  if (result.error) throw result.error
  assert.equal(result.status, expectedError ? 1 : 0, result.stderr || result.stdout)
  assert.ok(result.stdout.trim(), result.stderr || 'CLI returned empty stdout')
  const reply = JSON.parse(result.stdout)
  if (expectedError) {
    assert.equal(typeof reply.error?.message, 'string')
    assert.deepEqual(reply, { ok: false, error: { code: expectedError, message: reply.error.message } })
    return
  }
  assert.ok(Object.hasOwn(reply, 'data'))
  assert.deepEqual(reply, { ok: true, data: reply.data })
  return reply.data
}

export function expectRejection(store, input, code = 'INVALID_INPUT') {
  const before = readFileSync(store)
  request(store, input, code)
  assert.deepEqual(readFileSync(store), before)
}
