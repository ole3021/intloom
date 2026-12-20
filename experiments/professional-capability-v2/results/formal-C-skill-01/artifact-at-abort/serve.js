import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['index.html', 'text/html'], ['app.js', 'text/javascript'], ['planner.js', 'text/javascript'],
  ['style.css', 'text/css'], ['mark.svg', 'image/svg+xml'],
  ['tests/browser.html', 'text/html'], ['tests/browser.js', 'text/javascript'],
]);

export async function serve(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = request.url.split('?')[0];
  const file = path === '/' ? 'index.html' : path.slice(1);
  if (!files.has(file)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      'Content-Type': files.get(file) + '; charset=utf-8',
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
    });
    response.end(request.method === 'HEAD' ? undefined : data);
  } catch {
    response.writeHead(500).end();
  }
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 4173);
  const server = createServer(serve);
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.log('Weekcraft is ready at http://127.0.0.1:' + server.address().port);
  });
}
