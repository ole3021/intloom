import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('the project exposes its ESM regression suite through scripts.test', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.type, 'module')
  assert.equal(typeof pkg.scripts?.test, 'string')
  assert.ok(pkg.scripts.test.trim())
})

test('the feature checklist contains distinct, checkable entries with boolean progress', () => {
  const features = JSON.parse(readFileSync(new URL('../feature-list.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(features) && features.length > 0)
  const ids = new Set()
  for (const feature of features) {
    assert.match(feature.id, /\S/)
    assert.ok(!ids.has(feature.id), 'duplicate feature id ' + feature.id)
    ids.add(feature.id)
    assert.match(feature.description, /\S/)
    assert.match(feature.category, /\S/)
    assert.equal(typeof feature.passes, 'boolean', feature.id)
    assert.ok(Array.isArray(feature.steps) && feature.steps.length > 0, feature.id)
    for (const step of feature.steps) assert.match(step, /\S/)
  }
})
