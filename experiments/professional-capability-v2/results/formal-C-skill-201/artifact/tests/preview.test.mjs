import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { duplexPair } from 'node:stream'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'
import { server } from '../server.js'

// Send actual HTTP messages to the Node server without binding a network port.
async function request(path) {
  const [client, incoming] = duplexPair()
  server.emit('connection', incoming)
  client.write('GET ' + path + ' HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n')
  const message = await text(client)
  const boundary = message.indexOf('\r\n\r\n')
  return { headers: message.slice(0, boundary), body: message.slice(boundary + 4) }
}

test('static preview serves the complete app with correct HTTP media types', async () => {
  const paths = {
    'index.html': 'text/html', 'app.js': 'text/javascript', 'planner.js': 'text/javascript', 'capacity-view.js': 'text/javascript',
    'styles.css': 'text/css', 'assets/mark.svg': 'image/svg+xml',
    'assets/planner.svg': 'image/svg+xml', 'assets/icons.svg': 'image/svg+xml',
  }
  for (const [file, mime] of Object.entries(paths)) {
    const response = await request(file === 'index.html' ? '/' : '/' + file)
    assert.ok(response.headers.startsWith('HTTP/1.1 200 OK'))
    assert.ok(response.headers.includes('Content-Type: ' + mime + '; charset=utf-8'))
    assert.equal(response.body, await readFile(new URL('../' + file, import.meta.url), 'utf8'))
  }
  const unknown = await request('/absent.html')
  assert.ok(unknown.headers.startsWith('HTTP/1.1 404'))
})
