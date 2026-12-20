import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Duplex } from 'node:stream';
import test from 'node:test';
import { createDeskServer } from '../server.mjs';

// Send a real HTTP/1.1 message into Node's HTTP server through a memory stream.
// This checks the static delivery path on hosts that prohibit listening sockets.
async function get(path) {
  const chunks = [];
  const connection = new Duplex({
    read() {},
    write(chunk, encoding, done) {
      chunks.push(Buffer.from(chunk));
      done();
    }
  });
  const server = createDeskServer();
  try {
    server.emit('connection', connection);
    const finished = once(connection, 'finish');
    connection.push('GET ' + path + ' HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
    await finished;
    const response = Buffer.concat(chunks).toString('utf8');
    const separator = response.indexOf('\r\n\r\n');
    return { headers: response.slice(0, separator), body: response.slice(separator + 4) };
  } finally {
    connection.destroy();
    server.close();
  }
}

test('the static entry point and its complete asset graph return local content with the right types', async () => {
  const page = await get('/');
  assert.match(page.headers, /^HTTP\/1.1 200 OK/);
  assert.match(page.headers, /Content-Type: text\/html/);
  assert.match(page.body, /<html lang="en">/);
  const resources = [...page.body.matchAll(/(?:src|href)="([^"#][^"]*)"/g)].map(match => match[1]);
  assert.deepEqual(new Set(resources), new Set(['brand.svg', 'style.css', 'app.js', 'notebook.svg']));
  const script = await get('/app.js');
  const imports = [...script.body.matchAll(/^import .+? from '([^']+)'/gm)].map(match => match[1]);
  assert.deepEqual(imports, ['./desk.js']);
  for (const asset of new Set([...resources, 'desk.js'])) {
    const { headers, body } = await get('/' + asset);
    assert.match(headers, /^HTTP\/1.1 200 OK/);
    const mime = asset.endsWith('.svg') ? 'image/svg+xml' : asset.endsWith('.js') ? 'text/javascript' : 'text/css';
    assert.ok(headers.includes('Content-Type: ' + mime));
    assert.ok(body.length > 0);
    if (asset.endsWith('.css')) {
      assert.doesNotMatch(body, /@import|url\(\s*['"]?(?:https?:)?\/\//);
    }
  }
  assert.match((await get('/missing')).headers, /^HTTP\/1.1 404/);
});

test('default field outlines have at least 3:1 contrast on both desk backgrounds', async () => {
  const { body: css } = await get('/style.css');
  const border = css.match(/input, select, textarea \{[^}]*\bborder:\s*1px solid (#[\da-f]{6})/i)[1];
  const paper = css.match(/--paper:\s*(#[\da-f]{6})/i)[1];
  const editor = css.match(/\.form-panel \{[^}]*\bbackground:\s*(#[\da-f]{6})/i)[1];

  function luminance(hex) {
    const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
      const c = Number.parseInt(pair, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  for (const background of [paper, editor]) {
    const a = luminance(border);
    const b = luminance(background);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    assert.ok(ratio >= 3, 'Field outline against ' + background + ' has contrast ' + ratio.toFixed(2));
  }
});

test('labelled native controls and card actions use the promised hooks and option values', async () => {
  const { body: html } = await get('/');
  const tags = new Map();
  for (const match of html.matchAll(/<(\w+)\b([^>]*?\bdata-testid="([^"]+)"[^>]*)>/g)) {
    const [, tag, attrs, hook] = match;
    assert.ok(!tags.has(hook), 'duplicate markup hook: ' + hook);
    tags.set(hook, { tag, attrs });
  }
  for (const [tag, hooks] of Object.entries({
    form: ['task-form'], textarea: ['title-input'],
    input: ['view-week', 'week-input', 'estimate-input', 'search-input'],
    select: ['assignee-input', 'status-input', 'filter-assignee', 'filter-status'],
    button: ['save-task', 'cancel-edit', 'clear-filters', 'export-csv', 'duplicate-week', 'edit-task', 'delete-task'],
    article: ['task-card'], h3: ['task-title'], span: ['task-assignee', 'task-estimate', 'task-status'],
    p: ['team-capacity', 'validation-error']
  })) {
    for (const hook of hooks) assert.equal(tags.get(hook)?.tag, tag, hook);
  }
  assert.match(tags.get('save-task').attrs, /type="submit"/);
  assert.match(tags.get('cancel-edit').attrs, /type="button"/);
  assert.match(tags.get('duplicate-week').attrs, /aria-label="[^"]*selected week[^"]*next week/);
  assert.doesNotMatch(tags.get('duplicate-week').attrs, /hidden|disabled/);
  assert.match(tags.get('validation-error').attrs, /role="alert"/);
  for (const hook of ['view-week', 'week-input']) {
    assert.match(tags.get(hook).attrs, /type="week"/);
    assert.match(tags.get(hook).attrs, /value="2026-W50"/);
  }
  assert.match(tags.get('estimate-input').attrs, /type="number"/);
  assert.match(tags.get('estimate-input').attrs, /step="any"/);
  const estimateExample = tags.get('estimate-input').attrs.match(/placeholder="([^"]*)"/)?.[1];
  if (estimateExample) {
    const hours = Number(estimateExample);
    assert.ok(hours > 0 && hours <= 80, 'The estimate example must be a valid booking.');
  }
  for (const [hook, { tag }] of tags) {
    if (['input', 'textarea', 'select'].includes(tag)) assert.ok(html.includes('for="' + hook + '"'), hook + ' label');
  }
  const roster = ['Alex', 'Mei', 'Sam'];
  const states = ['planned', 'active', 'done'];
  for (const [hook, expected] of Object.entries({
    'assignee-input': roster, 'filter-assignee': ['all', ...roster],
    'status-input': states, 'filter-status': ['all', ...states]
  })) {
    const options = html.split('data-testid="' + hook + '"')[1].split('</select>')[0];
    const values = [...options.matchAll(/<option(?: value="([^"]+)")?>([^<]+)<\/option>/g)].map(match => match[1] ?? match[2]);
    assert.deepEqual(values, expected, hook);
  }
});
