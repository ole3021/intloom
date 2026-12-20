import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Duplex } from 'node:stream';
import { once } from 'node:events';
import { createPlannerServer } from '../server.mjs';

// Carry HTTP bytes over a stream so the test works without a listening port.
async function request(path, method = 'GET') {
  const chunks = [];
  const connection = new Duplex({
    read() {},
    write(chunk, encoding, done) { chunks.push(Buffer.from(chunk)); done(); },
  });
  const finished = once(connection, 'finish');
  createPlannerServer().emit('connection', connection);
  connection.push(method + ' ' + path + ' HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  await finished;
  const bytes = Buffer.concat(chunks);
  const split = bytes.indexOf('\r\n\r\n');
  return { headers: bytes.toString('utf8', 0, split), body: bytes.subarray(split + 4) };
}

test('static server delivers the real entry page, ESM, styles and artwork', async () => {
  const files = [
    ['/', 'index.html', 'text/html'],
    ['/styles.css', 'styles.css', 'text/css'],
    ['/app.js', 'app.js', 'text/javascript'],
    ['/planner.js', 'planner.js', 'text/javascript'],
    ['/assets/notebook.png', 'assets/notebook.png', 'image/png'],
  ];
  for (const [path, file, type] of files) {
    const response = await request(path);
    assert.match(response.headers, /^HTTP\/1.1 200 OK/);
    assert.ok(response.headers.includes('Content-Type: ' + type));
    assert.deepEqual(response.body, await readFile(new URL('../' + file, import.meta.url)));
  }
});

test('HEAD sends metadata, and unknown routes return 404', async () => {
  const head = await request('/index.html', 'HEAD');
  assert.match(head.headers, /Content-Type: text\/html/);
  assert.equal(head.body.length, 0);
  assert.match((await request('/unlisted')).headers, /^HTTP\/1.1 404/);
  assert.match((await request('/', 'POST')).headers, /^HTTP\/1.1 405/);
});
