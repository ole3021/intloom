import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/index.html', 'text/html'],
  ['/styles.css', 'text/css'],
  ['/app.js', 'text/javascript'],
  ['/planner.js', 'text/javascript'],
  ['/mark.svg', 'image/svg+xml'],
  ['/icons.svg', 'image/svg+xml'],
]);

export async function serveAsset(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = req.url.split('?')[0];
  const file = path === '/' ? '/index.html' : path;
  if (!files.has(file)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(new URL('.' + file, import.meta.url));
    res.writeHead(200, { 'Content-Type': files.get(file) + '; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(500).end('Could not read the application file.');
  }
}

if (import.meta.main) {
  const server = createServer(serveAsset);
  server.on('error', error => {
    console.error('Weekcraft could not start the local server. ' + error.message);
    process.exitCode = 1;
  });
  server.listen(Number(process.env.PORT ?? 8000), '127.0.0.1', () => {
    console.log('Weekcraft is ready at http://127.0.0.1:' + server.address().port + '/');
  });
}
