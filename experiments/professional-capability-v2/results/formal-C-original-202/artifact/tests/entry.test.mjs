import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { serveAsset } from '../serve.js';

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const html = await read('index.html');

test('the entry page loads local assets and every referenced icon exists', async () => {
  for (const [, reference] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (reference.startsWith('#')) continue;
    assert.ok(reference.startsWith('./'), reference);
    const [asset, fragment] = reference.split('#');
    const content = await read(asset);
    assert.ok(content.length > 0);
    if (fragment) assert.ok(content.includes('id="' + fragment + '"'), fragment);
  }
  assert.match(html, /<script type="module" src="\.\/app\.js"><\/script>/);
  const app = await read('app.js');
  for (const [, id] of app.matchAll(/byId\('([^']+)'\)/g)) {
    assert.ok(html.includes('id="' + id + '"'), 'Missing element ' + id);
  }
});

test('task and filter fields expose unique hooks on labeled native controls', () => {
  const tags = [...html.matchAll(/<(input|select|textarea)\b([^>]+)>/g)].map(([, name, attributes]) => {
    return { tag: name, ...Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(match => match.slice(1))) };
  });
  const required = {
    'title-input': 'textarea', 'assignee-input': 'select', 'status-input': 'select',
    'week-input': 'week', 'estimate-input': 'number', 'view-week': 'week',
    'filter-assignee': 'select', 'filter-status': 'select', 'search-input': 'search'
  };
  for (const [hook, type] of Object.entries(required)) {
    const found = tags.filter(tag => tag['data-testid'] === hook);
    assert.equal(found.length, 1, hook);
    const [element] = found;
    assert.equal(element.type ?? element.tag, type);
    assert.match(html, new RegExp('<label for="' + element.id + '">[^<]+'));
  }
  for (const [hook, options] of [
    ['assignee-input', ['Alex', 'Mei', 'Sam']], ['status-input', ['planned', 'active', 'done']],
    ['filter-assignee', ['all', 'Alex', 'Mei', 'Sam']], ['filter-status', ['all', 'planned', 'active', 'done']]
  ]) {
    const select = html.match(new RegExp('<select [^>]*data-testid="' + hook + '"[^>]*>([\\s\\S]*?)</select>'))[1];
    const values = [...select.matchAll(/<option(?: value="([^"]+)")?>([^<]+)<\/option>/g)].map(([, value, label]) => value ?? label);
    assert.deepEqual(values, options);
  }
});

test('resting field borders meet 3:1 contrast against the panel and page', async () => {
  const css = await read('styles.css');
  function luminance(token) {
    const hex = css.match(new RegExp('--' + token + ':\\s*#([0-9a-f]{6});', 'i'))[1];
    const channels = hex.match(/../g).map(channel => parseInt(channel, 16) / 255);
    const [r, g, b] = channels.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  assert.match(css, /input, select, textarea \{[^}]*border: 1px solid var\(--field-border\)/);
  for (const background of ['white', 'paper']) {
    const ratio = (luminance(background) + 0.05) / (luminance('field-border') + 0.05);
    assert.ok(ratio >= 3, 'Field border contrast against ' + background + ' is ' + ratio);
  }
});

test('the static handler serves the complete planner with appropriate MIME types', async () => {
  for (const [path, filename, mime] of [
    ['/', 'index.html', 'text/html'], ['/index.html', 'index.html', 'text/html'],
    ['/styles.css', 'styles.css', 'text/css'], ['/app.js?v=1', 'app.js', 'text/javascript'],
    ['/planner.js', 'planner.js', 'text/javascript'], ['/icons.svg', 'icons.svg', 'image/svg+xml'],
    ['/weekcraft.svg', 'weekcraft.svg', 'image/svg+xml']
  ]) {
    const { status, headers, body } = await request('GET', path);
    assert.equal(status, 200);
    assert.equal(headers['Content-Type'].split(';')[0], mime);
    assert.equal(body.length, headers['Content-Length']);
    assert.equal(body.toString(), await read(filename));
  }
  const head = await request('HEAD', '/index.html');
  assert.equal(head.status, 200);
  assert.equal(head.body, undefined);
  assert.equal(head.headers['Content-Length'], Buffer.byteLength(html));
  assert.equal((await request('GET', '/missing.txt')).status, 404);
  assert.equal((await request('POST', '/')).status, 405);
});

async function request(method, url) {
  const result = {};
  await serveAsset({ method, url }, {
    writeHead(status, headers) {
      Object.assign(result, { status, headers });
      return this;
    },
    end(body) { result.body = body; }
  });
  return result;
}
