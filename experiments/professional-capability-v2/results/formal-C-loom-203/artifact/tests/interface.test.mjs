import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { duplexPair } from 'node:stream'
import { createPlannerServer } from '../serve.mjs'

const asset = name => readFile(new URL('../' + name, import.meta.url), 'utf8')
const html = await asset('index.html')

function tagFor(hook) {
  const tags = html.match(new RegExp('<[a-z][^<>]*data-testid="' + hook + '"[^<>]*>', 'g')) ?? []
  assert.equal(tags.length, 1, 'Expected one declaration of ' + hook)
  return tags[0]
}

test('the form exposes labeled native fields, a submit button and a cancel button', () => {
  assert.match(tagFor('task-form'), /^<form\b/)
  for (const [name, tag, type] of [
    ['title-input', 'textarea'], ['assignee-input', 'select'], ['week-input', 'input', 'week'],
    ['estimate-input', 'input', 'number'], ['status-input', 'select']
  ]) {
    const field = tagFor(name)
    assert.ok(field.startsWith('<' + tag + ' '))
    assert.ok(field.includes('id="' + name + '"'))
    if (type) assert.ok(field.includes('type="' + type + '"'))
    assert.ok(html.includes('<label for="' + name + '">'))
  }
  assert.match(tagFor('save-task'), /^<button\b.*type="submit"/)
  assert.match(tagFor('cancel-edit'), /^<button\b.*type="button"/)
  assert.ok(tagFor('validation-error').includes('role="alert"'))
})

test('week selection, filters, export, capacity and task actions have their public hooks', () => {
  assert.match(tagFor('view-week'), /type="week"/)
  assert.match(tagFor('search-input'), /type="search"/)
  for (const hook of ['filter-status', 'filter-assignee']) assert.match(tagFor(hook), /^<select\b/)
  for (const hook of ['clear-filters', 'export-csv', 'edit-task', 'delete-task']) assert.match(tagFor(hook), /^<button\b/)
  assert.ok(tagFor('team-capacity'))
  const template = html.split('<template id="task-template">')[1].split('</template>')[0]
  for (const hook of ['task-card', 'task-title', 'task-estimate', 'task-assignee', 'task-status', 'edit-task', 'delete-task']) {
    assert.ok(template.includes(tagFor(hook)))
  }
})

test('the editor and filter selects expose the agreed option values', () => {
  for (const [name, values] of [
    ['filter-assignee', ['all', 'Alex', 'Mei', 'Sam']],
    ['filter-status', ['all', 'planned', 'active', 'done']],
    ['assignee-input', ['Alex', 'Mei', 'Sam']],
    ['status-input', ['planned', 'active', 'done']]
  ]) {
    const options = html.split(tagFor(name))[1].split('</select>')[0]
    assert.deepEqual([...options.matchAll(/<option value="([^"]*)"/g)].map(match => match[1]), values)
  }
})

// Exercise Node's HTTP parser and the same server used by npm start.
// Connected streams keep this test independent of network permissions.
async function request(method, path) {
  const [client, peer] = duplexPair()
  const server = createPlannerServer()
  try {
    server.emit('connection', peer)
    client.write(`${method} ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
    const chunks = []
    for await (const bytes of client) chunks.push(bytes)
    const response = Buffer.concat(chunks).toString()
    const boundary = response.indexOf('\r\n\r\n')
    return { head: response.slice(0, boundary), body: response.slice(boundary + 4) }
  } finally {
    client.destroy()
    peer.destroy()
    server.close()
  }
}

test('the static server delivers the complete application with browser-compatible media types', async () => {
  const assets = [
    ['/', 'index.html', 'text/html'],
    ['/index.html', 'index.html', 'text/html'],
    ['/app.js', 'app.js', 'text/javascript'],
    ['/planner.js', 'planner.js', 'text/javascript'],
    ['/styles.css', 'styles.css', 'text/css'],
    ['/icons.svg', 'icons.svg', 'image/svg+xml'],
    ['/mark.svg', 'mark.svg', 'image/svg+xml']
  ]
  for (const [path, file, mime] of assets) {
    const { head, body } = await request('GET', path)
    assert.match(head, /^HTTP\/1\.1 200 /)
    assert.ok(head.includes('Content-Type: ' + mime + '; charset=utf-8'))
    assert.equal(body, await asset(file))
  }
  assert.equal((await request('HEAD', '/app.js')).body, '')
  assert.match((await request('GET', '/unknown')).head, /^HTTP\/1\.1 404 /)
  assert.match((await request('POST', '/')).head, /^HTTP\/1\.1 405 /)
})
