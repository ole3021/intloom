import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'text/css; charset=utf-8'],
  ['/app.js', 'text/javascript; charset=utf-8'],
  ['/planner.js', 'text/javascript; charset=utf-8'],
  ['/mark.svg', 'image/svg+xml'],
  ['/empty-week.svg', 'image/svg+xml']
]);

export async function serveFile(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = request.url.split('?')[0];
  const asset = path === '/' ? '/index.html' : path;
  if (!files.has(asset)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL('.' + asset, import.meta.url));
    response.writeHead(200, { 'Content-Type': files.get(asset), 'Content-Length': body.length });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end('Unable to read the application file.');
  }
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8000);
  const server = createServer(serveFile);
  server.once('error', error => {
    console.error('Unable to start the local preview. ' + error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('Weekcraft is available at http://127.0.0.1:' + server.address().port);
  });
}
