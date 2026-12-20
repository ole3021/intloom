import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Duplex } from 'node:stream';
import { serve } from '../serve.js';

async function request(url, method = 'GET') {
  const response = {
    writeHead(status, headers = {}) { Object.assign(this, { status, headers }); return this; },
    end(body) { this.body = body; },
  };
  await serve({ url, method }, response);
  return response;
}

test('the root page and every local browser asset are served with the appropriate type', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/app.js', 'text/javascript'], ['/style.css', 'text/css'],
    ['/planner.js', 'text/javascript'], ['/mark.svg', 'image/svg+xml'], ['/tests/browser.html', 'text/html'],
    ['/tests/browser.js', 'text/javascript']]) {
    const result = await request(path + '?v=1');
    assert.equal(result.status, 200, path);
    assert.equal(result.headers['Content-Type'].split(';')[0], type);
    assert.equal(result.headers['Content-Length'], result.body.length);
    assert.ok(result.body.length > 0);
  }
  assert.equal((await request('/', 'HEAD')).body, undefined);
});

test('the local server serves only app and browser test assets', async () => {
  for (const path of ['/package.json', '/../index.html', '/plan.json', '/missing']) {
    assert.equal((await request(path)).status, 404);
  }
  assert.equal((await request('/', 'POST')).status, 405);
});

test('HTTP requests pass through the Node server and return the real planner document', async () => {
  const chunks = [];
  const connection = new Duplex({
    read() {},
    write(chunk, encoding, callback) { chunks.push(chunk); callback(); },
  });
  const server = createServer(serve);
  const finished = once(connection, 'finish');
  server.emit('connection', connection);
  connection.push('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  await finished;
  const wire = Buffer.concat(chunks).toString();
  assert.match(wire, /^HTTP\/1\.1 200 OK/);
  assert.match(wire, /Content-Type: text\/html/);
  assert.match(wire, /<title>Weekly plan · Weekcraft<\/title>/);
  connection.destroy();
});
