// A loopback-only preview for the static app. Deploy the same files to any static host.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const files = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/app.js', 'app.js'],
  ['/capacity-view.js', 'capacity-view.js'],
  ['/planner.js', 'planner.js'],
  ['/styles.css', 'styles.css'],
  ...['icons.svg', 'mark.svg', 'planner.svg'].map(name => ['/assets/' + name, 'assets/' + name]),
])
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
export const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  const file = files.get(request.url.split('?')[0])
  if (!file) {
    response.writeHead(404).end('File not found')
    return
  }
  try {
    const body = await readFile(new URL(file, import.meta.url))
    response.writeHead(200, {
      'Content-Type': types[file.split('.').pop()] + '; charset=utf-8',
      'Content-Length': body.length,
    })
    response.end(request.method === 'HEAD' ? undefined : body)
  } catch {
    response.writeHead(500).end('Unable to read the application file')
  }
})
if (import.meta.main) {
  const port = Number(process.env.PORT || 8080)
  server.on('error', error => {
    console.error('Weekcraft could not start.', error.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    console.log('Weekcraft is available at http://127.0.0.1:' + server.address().port)
  })
}
