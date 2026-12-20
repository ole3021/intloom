import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderCapacity } from '../capacity-view.js'
import { DEFAULT_WEEK, capacityForWeek, validateTask } from '../planner.js'

const root = new URL('../', import.meta.url)
const html = await readFile(new URL('index.html', root), 'utf8')

function tag(hook) {
  const matches = html.match(new RegExp('<[a-z][a-z0-9]*\\b[^>]*data-testid="' + hook + '"[^>]*>', 'g')) || []
  assert.equal(matches.length, 1, hook + ' must have one source element')
  return matches[0]
}

test('the task form and filters use labelled, native controls with stable hook and option values', () => {
  assert.match(tag('task-form'), /^<form /)
  assert.match(tag('title-input'), /^<textarea /)
  for (const hook of ['week-input', 'view-week']) assert.match(tag(hook), /^<input type="week"/)
  assert.match(tag('estimate-input'), /^<input type="number"/)
  assert.match(tag('search-input'), /^<input type="search"/)
  const choices = {
    'filter-status': ['all', 'planned', 'active', 'done'], 'status-input': ['planned', 'active', 'done'],
    'filter-assignee': ['all', 'Alex', 'Mei', 'Sam'], 'assignee-input': ['Alex', 'Mei', 'Sam'],
  }
  for (const [hook, options] of Object.entries(choices)) {
    const open = tag(hook)
    assert.match(open, /^<select /)
    const inside = html.split(open)[1].split('</select>')[0]
    const values = [...inside.matchAll(/<option(?: value="([^"]*)")?>([^<]*)<\/option>/g)].map(match => match[1] ?? match[2])
    assert.deepEqual(values, options)
  }
  for (const hook of ['title-input', 'week-input', 'view-week', 'estimate-input', 'search-input', ...Object.keys(choices)]) {
    assert.ok(html.includes('<label for="' + hook + '">'), 'visible label for ' + hook)
  }
})

test('task rows, editor actions, export and errors have the required semantic elements', () => {
  assert.match(tag('task-card'), /^<li /)
  for (const hook of ['task-title', 'task-estimate', 'task-assignee', 'task-status', 'team-capacity']) tag(hook)
  for (const hook of ['edit-task', 'delete-task', 'save-task', 'cancel-edit', 'export-csv', 'clear-filters']) {
    assert.match(tag(hook), /^<button /)
  }
  assert.match(tag('validation-error'), /role="alert"/)
  assert.match(tag('save-task'), /type="submit"/)
})

test('the estimate example is valid and the export button uses its visible name', () => {
  const estimate = tag('estimate-input').match(/placeholder="([^"]+)"/)?.[1]
  validateTask({ estimate, title: 'Review', assignee: 'Alex', week: DEFAULT_WEEK, status: 'active' })
  const button = tag('export-csv')
  assert.doesNotMatch(button, /aria-label(?:ledby)?=/)
  const content = html.split(button)[1].split('</button>')[0]
  assert.equal(content.replace(/<[^>]*>/g, '').trim(), 'Export CSV')
})

test('capacity renderer writes the precise load, excess and overload flag together', () => {
  // Record the renderer's DOM writes in Node. Layout is checked in the parent browser.
  const element = () => ({ dataset: {}, style: {}, textContent: '' })
  function cloneCard() {
    const selectors = ['h3', '.avatar', '.person-load', '.person-limit', '.load-track > div', '.balance']
    const parts = new Map(selectors.map(selector => [selector, element()]))
    return { ...element(), querySelector: selector => parts.get(selector) }
  }
  const ids = ['team-capacity', 'team-load', 'utilization', 'ruler-fill']
  const elements = new Map(ids.map(id => [id, element()]))
  elements.set('person-template', { content: { firstElementChild: { cloneNode: cloneCard } } })
  let cards
  elements.set('people', { replaceChildren(...children) { cards = children } })
  const root = { getElementById: id => elements.get(id) }
  const tasks = [24, 1e-15].map(estimate =>
    validateTask({ estimate, title: 'Review', week: DEFAULT_WEEK, assignee: 'Alex', status: 'active' }))

  for (const [count, expectedLoad, overloaded, label] of [
    [1, '24', 'false', 'At capacity'],
    [2, '24.000000000000001', 'true', '0.000000000000001 h over capacity'],
  ]) {
    renderCapacity(root, capacityForWeek(tasks.slice(0, count), DEFAULT_WEEK))
    const alex = cards.find(card => card.dataset.testid === 'capacity-Alex')
    assert.equal(String(alex.dataset.overloaded), overloaded)
    assert.equal(alex.dataset.load, expectedLoad)
    assert.equal(alex.querySelector('.person-load').textContent, expectedLoad)
    assert.equal(alex.querySelector('.balance').textContent, label)
    assert.equal(elements.get('team-capacity').dataset.load, expectedLoad)
    assert.equal(elements.get('team-load').textContent, expectedLoad)
    assert.equal(cards[1].querySelector('.balance').textContent, '20 h available')
  }
})

test('all resources in the static page are local and each icon reference resolves', async () => {
  const references = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1])
  const resources = new Set(references.map(reference => reference.split('#')[0]))
  for (const path of resources) {
    assert.ok(path.startsWith('./'))
    assert.ok((await readFile(new URL(path, root))).length > 0)
  }
  const sprite = await readFile(new URL('assets/icons.svg', root), 'utf8')
  for (const reference of references.filter(value => value.includes('#'))) {
    assert.ok(sprite.includes('id="' + reference.split('#')[1] + '"'))
  }
})
