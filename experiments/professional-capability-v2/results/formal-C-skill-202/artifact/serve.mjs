import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'], ['styles.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'], ['planner.js', 'text/javascript; charset=utf-8'],
  ['storage.js', 'text/javascript; charset=utf-8'], ['icons.svg', 'image/svg+xml'], ['mark.svg', 'image/svg+xml'],
]);

export const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = request.url.split('?')[0];
  const asset = path === '/' ? 'index.html' : path.slice(1);
  if (!assets.has(asset)) {
    response.writeHead(404).end('Page not found');
    return;
  }
  try {
    const body = await readFile(new URL(asset, import.meta.url));
    response.writeHead(200, {
      'Content-Type': assets.get(asset), 'Content-Length': body.length, 'Cache-Control': 'no-cache',
    }).end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end('Unable to read the requested file');
  }
});

if (import.meta.main) {
  server.listen(Number(process.env.PORT ?? 8000), '127.0.0.1', () => {
    console.log('Weekcraft is ready at http://127.0.0.1:' + server.address().port + '/');
  });
}
