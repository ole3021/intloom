import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Duplex } from 'node:stream';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { serve } from '../server.mjs';

// Send a real HTTP/1.1 request through Node's parser without reserving a TCP port.
async function request(path, method = 'GET') {
  const chunks = [];
  const socket = new Duplex({
    read() {},
    write(chunk, encoding, done) { chunks.push(Buffer.from(chunk)); done(); },
  });
  const server = createServer(serve);
  const finished = once(socket, 'finish');
  server.emit('connection', socket);
  socket.push(method + ' ' + path + ' HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  await finished;
  socket.destroy();
  const response = Buffer.concat(chunks).toString();
  const boundary = response.indexOf('\r\n\r\n');
  return { headers: response.slice(0, boundary), body: response.slice(boundary + 4) };
}

test('plain static HTTP serves the real HTML, ES modules, styles and images with correct media types', async () => {
  for (const [file, type] of [['index.html', 'text/html'], ['styles.css', 'text/css'], ['app.js', 'text/javascript'],
    ['planner.js', 'text/javascript'], ['icons.svg', 'image/svg+xml'], ['mark.svg', 'image/svg+xml']]) {
    const { headers, body } = await request(file === 'index.html' ? '/' : '/' + file + '?v=1');
    assert.ok(headers.startsWith('HTTP/1.1 200'));
    assert.ok(headers.includes('Content-Type: ' + type));
    assert.equal(body, await readFile(new URL('../' + file, import.meta.url), 'utf8'));
  }
});

test('HTTP supports HEAD, limits serving to app files, and rejects write methods', async () => {
  const head = await request('/index.html', 'HEAD');
  assert.match(head.headers, /200 OK/);
  assert.equal(head.body, '');
  for (const path of ['/missing.js', '/../index.html', '/plan.json']) {
    assert.match((await request(path)).headers, /404 Not Found/);
  }
  assert.match((await request('/', 'POST')).headers, /405 Method Not Allowed/);
});
