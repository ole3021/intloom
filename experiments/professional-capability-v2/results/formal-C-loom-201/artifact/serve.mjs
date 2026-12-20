import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const assets = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'text/css; charset=utf-8'],
  ['/app.js', 'text/javascript; charset=utf-8'],
  ['/planner.js', 'text/javascript; charset=utf-8'],
  ['/mark.svg', 'image/svg+xml']
]);

export async function serve(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end();
    return;
  }
  let path = request.url.split('?')[0];
  if (path === '/') path = '/index.html';
  const type = assets.get(path);
  if (!type) {
    response.writeHead(404, { 'Content-Type': 'text/plain' });
    response.end('Not found');
    return;
  }
  try {
    const body = await readFile(new URL('.' + path, import.meta.url));
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-cache' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500, { 'Content-Type': 'text/plain' });
    response.end('The requested app file could not be read.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createServer(serve);
  server.on('error', error => {
    console.error('Could not start Weekcraft. ' + error.message);
    process.exitCode = 1;
  });
  server.listen(Number(process.env.PORT ?? 4173), '127.0.0.1', () => {
    console.log('Weekcraft is available at http://127.0.0.1:' + server.address().port);
  });
}
