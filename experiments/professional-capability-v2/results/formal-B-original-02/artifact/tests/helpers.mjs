import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const root = resolve(import.meta.dirname, '..')

export function fixture(t) {
  const directory = mkdtempSync(join(root, '.ledgerissue-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

// A string payload lets a test exercise the CLI's JSON parser directly.
export function request(store, payload, expectedError) {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload)
  const result = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', raw], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, expectedError ? 1 : 0, result.stderr || result.stdout)
  assert.ok(result.stdout.trim(), result.stderr || 'expected a JSON response on stdout')
  const reply = JSON.parse(result.stdout)
  if (expectedError) {
    assert.equal(typeof reply.error?.message, 'string')
    assert.ok(reply.error.message.length > 0)
    assert.deepEqual(reply, { ok: false, error: { code: expectedError, message: reply.error.message } })
    return
  }
  assert.deepEqual(reply, { ok: true, data: reply.data })
  return reply.data
}
