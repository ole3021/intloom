import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['styles.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['planner.js', 'text/javascript; charset=utf-8'],
  ['icons.svg', 'image/svg+xml'],
  ['mark.svg', 'image/svg+xml'],
  ['tests/browser.html', 'text/html; charset=utf-8'],
  ['tests/browser.mjs', 'text/javascript; charset=utf-8'],
]);

export async function serve(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = request.url.split('?')[0];
  const name = path === '/' ? 'index.html' : path.slice(1);
  if (!assets.has(name)) {
    response.writeHead(404).end('File not found');
    return;
  }
  try {
    const data = await readFile(new URL('./' + name, import.meta.url));
    response.writeHead(200, {
      'Content-Type': assets.get(name),
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
    }).end(request.method === 'HEAD' ? undefined : data);
  } catch {
    response.writeHead(500).end('Could not read the requested application file.');
  }
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Choose a port from 1 to 65535.');
  const server = createServer(serve);
  server.on('error', error => {
    console.error('Could not start Weekcraft. ' + error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => console.log('Weekcraft is ready at http://127.0.0.1:' + port));
}
