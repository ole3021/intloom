import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['styles.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['planner.js', 'text/javascript; charset=utf-8'],
  ['icons.svg', 'image/svg+xml'],
  ['weekcraft.svg', 'image/svg+xml']
]);

export async function serveAsset(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = request.url.split('?')[0];
  const asset = path === '/' ? 'index.html' : path.slice(1);
  if (!assets.has(asset)) {
    response.writeHead(404).end('File not found.');
    return;
  }
  try {
    const body = await readFile(new URL(asset, import.meta.url));
    response.writeHead(200, { 'Content-Type': assets.get(asset), 'Content-Length': body.length });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end('Could not read the requested file.');
  }
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8000);
  const server = createServer(serveAsset);
  server.on('error', error => {
    console.error('Could not start Weekcraft:', error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('Weekcraft is ready at http://127.0.0.1:' + server.address().port);
  });
}
