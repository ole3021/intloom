import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/planner.js', ['planner.js', 'text/javascript']],
  ['/icons.svg', ['icons.svg', 'image/svg+xml']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']]
]);

export async function serveFile(request, response) {
  const file = files.get(request.url.split('?')[0]);
  if (!file || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(file ? 405 : 404).end();
    return;
  }
  try {
    const body = await readFile(new URL(file[0], import.meta.url));
    response.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end();
  }
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 8000);
  const server = createServer(serveFile);
  server.on('error', error => {
    console.error('Weekcraft could not start the local server.', error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('Weekcraft is available at http://127.0.0.1:' + server.address().port);
  });
}
