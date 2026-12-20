import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/planner.js', ['planner.js', 'text/javascript']],
  ['/icons.svg', ['icons.svg', 'image/svg+xml']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']]
])

export function createPlannerServer() {
  return createServer(async (request, response) => {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    const file = files.get(request.url.split('?')[0])
    if (!file) {
      response.writeHead(404).end('File not found')
      return
    }
    try {
      const body = await readFile(new URL(file[0], import.meta.url))
      response.writeHead(200, {
        'Content-Type': file[1] + '; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-cache'
      })
      response.end(request.method === 'HEAD' ? undefined : body)
    } catch {
      response.writeHead(500).end('Could not read the application file')
    }
  })
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000)
  const server = createPlannerServer()
  server.on('error', error => {
    console.error('Could not start Weekcraft.', error.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`Weekcraft is available at http://127.0.0.1:${server.address().port}/`)
  })
}
