import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serveAsset } from '../serve.mjs';

// Exercise the Node HTTP handler with real asset bytes without binding a port.
async function request(url, method = 'GET') {
  const response = {
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
      return this;
    },
    end(body) { this.body = body; },
  };
  await serveAsset({ url, method }, response);
  return response;
}

test('the local server provides the page and every runtime asset with matching bytes and MIME types', async () => {
  for (const [file, type] of [
    ['index.html', 'text/html'], ['styles.css', 'text/css'],
    ['app.js', 'text/javascript'], ['planner.js', 'text/javascript'],
    ['icons.svg', 'image/svg+xml'], ['mark.svg', 'image/svg+xml'],
  ]) {
    const response = await request(file === 'index.html' ? '/' : '/' + file + '?v=1');
    assert.equal(response.status, 200, file);
    assert.equal(response.headers['Content-Type'], type + '; charset=utf-8');
    assert.deepEqual(response.body, await readFile(new URL('../' + file, import.meta.url)));
  }
});

test('the local server supports HEAD and limits access to application assets', async () => {
  const head = await request('/index.html', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, undefined);
  assert.equal((await request('/plan.json')).status, 404);
  assert.equal((await request('/index.html', 'POST')).status, 405);
});
