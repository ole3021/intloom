import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('the handoff contains uniquely identified, checkable features', () => {
  const features = JSON.parse(readFileSync(new URL('../feature-list.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(features) && features.length > 0)
  const ids = new Set()
  for (const feature of features) {
    assert.match(feature.id, /^[A-Z]+-\d+$/)
    assert.ok(!ids.has(feature.id), `duplicate feature ID ${feature.id}`)
    ids.add(feature.id)
    assert.equal(typeof feature.passes, 'boolean', feature.id)
    assert.ok(feature.description.trim(), feature.id)
    assert.ok(Array.isArray(feature.steps) && feature.steps.length > 0, feature.id)
    for (const step of feature.steps) assert.ok(step.trim(), feature.id)
  }
})
