import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'], ['style.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'], ['desk.js', 'text/javascript; charset=utf-8'],
  ['brand.svg', 'image/svg+xml'], ['notebook.svg', 'image/svg+xml']
]);

export function createDeskServer() {
  return createServer(async (request, response) => {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const path = request.url.split('?')[0];
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!assets.has(name)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const bytes = await readFile(new URL(name, import.meta.url));
      response.writeHead(200, { 'Content-Type': assets.get(name), 'Content-Length': bytes.length });
      response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch {
      response.writeHead(500).end();
    }
  });
}

if (import.meta.main) {
  const server = createDeskServer();
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(Number(process.env.PORT ?? 8080), '127.0.0.1', () => {
    console.log('Field Notes is ready at http://127.0.0.1:' + server.address().port);
  });
}
