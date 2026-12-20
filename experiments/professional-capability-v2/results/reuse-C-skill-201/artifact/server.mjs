import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'text/css; charset=utf-8'],
  ['/app.js', 'text/javascript; charset=utf-8'],
  ['/planner.js', 'text/javascript; charset=utf-8'],
  ['/assets/notebook.png', 'image/png'],
]);

async function serveAsset(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let path = request.url.split('?')[0];
  if (path === '/') path = '/index.html';
  const type = assets.get(path);
  if (!type) {
    response.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(new URL('.' + path, import.meta.url));
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length });
    response.end(request.method === 'HEAD' ? undefined : bytes);
  } catch {
    response.writeHead(500).end();
  }
}

export function createPlannerServer() {
  return createServer(serveAsset);
}

if (import.meta.main) {
  const server = createPlannerServer();
  server.on('error', error => {
    console.error('Could not start the local server.', error.message);
    process.exitCode = 1;
  });
  server.listen(Number(process.env.PORT ?? 8080), '127.0.0.1', () => {
    console.log('Open Field Notes at http://127.0.0.1:' + server.address().port);
  });
}
