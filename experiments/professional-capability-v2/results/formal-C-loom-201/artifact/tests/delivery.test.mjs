import test from 'node:test';
import assert from 'node:assert/strict';
import { serve } from '../serve.mjs';

async function request(url, method = 'GET') {
  const result = {};
  await serve({ method, url }, {
    writeHead(status, headers) { Object.assign(result, { status, headers }); },
    end(body) { result.text = body?.toString(); }
  });
  return result;
}

test('the static entry point and its local resources are served with browser MIME types', async () => {
  const page = await request('/');
  assert.equal(page.status, 200);
  assert.match(page.headers['Content-Type'], /text\/html/);
  assert.match(page.text, /<script type="module" src="\.\/app\.js"/);
  const assets = [...page.text.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(new Set(assets), new Set(['./app.js', './styles.css', './mark.svg']));
  const js = await request('/app.js');
  assert.match(js.text, /from '\.\/planner\.js'/);
  for (const [path, mime] of [['/app.js', 'text/javascript'], ['/planner.js', 'text/javascript'],
    ['/styles.css', 'text/css'], ['/mark.svg', 'image/svg+xml']]) {
    const res = await request(path);
    assert.equal(res.status, 200);
    assert.ok(res.headers['Content-Type'].startsWith(mime));
    assert.ok(res.text.length > 0);
    assert.doesNotMatch(res.text, /(?:src|href)=["']https?:\/\/|@import\s/);
  }
});

test('static hosting handles HEAD and only serves product files', async () => {
  const head = await request('/?check=1', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.text, undefined);
  assert.equal((await request('/plan.json')).status, 404);
  assert.equal((await request('/index.html', 'POST')).status, 405);
});

test('public form and filter hooks identify uniquely labeled native controls', async () => {
  const { text: html } = await request('/');
  const controls = [...html.matchAll(/<(input|textarea|select)\b([^>]*)>/g)];
  const contracts = [
    ['title-input', 'textarea'], ['assignee-input', 'select'], ['week-input', 'input', 'week'],
    ['estimate-input', 'input', 'number'], ['status-input', 'select'], ['view-week', 'input', 'week'],
    ['search-input', 'input', 'search'], ['filter-assignee', 'select'], ['filter-status', 'select']
  ];
  for (const [hook, tag, type] of contracts) {
    const matches = controls.filter(([, , attributes]) => attributes.includes('data-testid="' + hook + '"'));
    assert.equal(matches.length, 1, hook);
    const [, controlTag, attributes] = matches[0];
    assert.equal(controlTag, tag);
    if (type) assert.ok(attributes.includes('type="' + type + '"'));
    const id = /\bid="([^"]+)"/.exec(attributes)[1];
    assert.ok(html.includes('<label for="' + id + '"'), hook + ' has a label');
  }
  const allHooks = [...html.matchAll(/data-testid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(allHooks).size, allHooks.length);
  for (const hook of ['task-form', 'save-task', 'cancel-edit', 'clear-filters', 'team-capacity',
    'export-csv', 'validation-error', 'task-card', 'task-title', 'task-estimate',
    'task-assignee', 'task-status', 'edit-task', 'delete-task']) assert.ok(allHooks.includes(hook), hook);
});
