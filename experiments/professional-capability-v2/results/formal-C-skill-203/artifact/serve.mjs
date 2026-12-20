import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['icons.svg', 'image/svg+xml'],
  ['weekcraft.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['planner.js', 'text/javascript; charset=utf-8'],
]);

export async function serveAsset(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = request.url.split('?')[0];
  const file = path === '/' ? 'index.html' : path.slice(1);
  if (!files.has(file)) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      'Content-Type': files.get(file), 'Content-Length': body.length,
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end('Could not read the requested file.');
  }
}

if (import.meta.main) {
  const server = createServer(serveAsset);
  server.on('error', error => {
    console.error('Could not start the local server. ' + error.message);
    process.exitCode = 1;
  });
  server.listen(Number(process.env.PORT ?? 8000), '127.0.0.1', () => {
    console.log('Weekcraft is available at http://127.0.0.1:' + server.address().port + '/');
  });
}
