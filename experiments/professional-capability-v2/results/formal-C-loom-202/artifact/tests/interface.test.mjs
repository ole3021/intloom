import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ROSTER, STATUSES, DEFAULT_WEEK } from '../planner.js';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');

function tagFor(hook) {
  const matches = [...html.matchAll(new RegExp('<[a-z][a-z0-9]*\\b[^>]*data-testid="' + hook + '"[^>]*>', 'g'))];
  assert.equal(matches.length, 1, 'Unique control or row template for ' + hook);
  return matches[0][0];
}

test('the task form, week view, filters and action buttons have the required native controls', () => {
  assert.match(tagFor('task-form'), /^<form\b/);
  assert.match(tagFor('title-input'), /^<textarea\b/);
  for (const [hook, type] of [['week-input', 'week'], ['view-week', 'week'], ['estimate-input', 'number'], ['search-input', 'search']]) {
    assert.match(tagFor(hook), new RegExp('^<input\\b[^>]*type="' + type + '"'));
  }
  assert.ok(tagFor('view-week').includes('value="' + DEFAULT_WEEK + '"'));
  assert.ok(tagFor('estimate-input').includes('step="any"'));
  for (const hook of ['save-task', 'cancel-edit', 'clear-filters', 'export-csv', 'edit-task', 'delete-task']) {
    assert.match(tagFor(hook), /^<button\b/);
  }
  for (const hook of ['title-input', 'assignee-input', 'status-input', 'estimate-input', 'week-input']) {
    assert.ok(html.includes('<label for="' + hook + '">'), 'Visible label for ' + hook);
  }
  assert.ok(tagFor('cancel-edit').includes('hidden'));
  assert.ok(tagFor('validation-error').includes('role="alert"'));
});

test('native select choices agree with the model and display filters', () => {
  for (const [hook, values] of [
    ['assignee-input', Object.keys(ROSTER)], ['status-input', STATUSES],
    ['filter-assignee', ['all', ...Object.keys(ROSTER)]], ['filter-status', ['all', ...STATUSES]]
  ]) {
    const tag = tagFor(hook);
    assert.match(tag, /^<select\b/);
    const options = html.split(tag)[1].split('</select>')[0];
    const actual = [...options.matchAll(/<option(?: value="([^"]*)")?>([^<]+)<\/option>/g)].map(match => match[1] ?? match[2]);
    assert.deepEqual(actual, values);
  }
});

test('each task template contains its title, hours, person, status and actions', () => {
  const template = html.match(/<template id="task-template">([\s\S]*?)<\/template>/)[1];
  for (const hook of ['task-card', 'task-title', 'task-assignee', 'task-estimate', 'task-status', 'edit-task', 'delete-task']) {
    assert.ok(template.includes(tagFor(hook)));
  }
});

test('document references resolve to unique elements and readable local assets', async () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  const app = await readFile(new URL('app.js', root), 'utf8');
  for (const [, id] of app.matchAll(/byId\('([^']+)'\)/g)) assert.ok(ids.includes(id), 'Element #' + id);
  for (const [, id] of html.matchAll(/(?:for|aria-labelledby|aria-describedby)="([^"]+)"/g)) {
    assert.ok(ids.includes(id), 'Label or description #' + id);
  }
  const localRefs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
  for (const ref of new Set([...localRefs, './empty-week.svg', './planner.js'])) {
    if (ref.startsWith('#')) assert.ok(ids.includes(ref.slice(1)), 'Icon ' + ref);
    else {
      assert.ok(ref.startsWith('./'));
      assert.ok((await readFile(new URL(ref, root))).length > 0, ref);
    }
  }
});

test('the preview handler serves the real document, modules, styles and artwork', async () => {
  const { serveFile } = await import('../serve.js');
  async function request(url, method = 'GET') {
    const response = {
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers;
        return this;
      },
      end(body) { this.body = body; }
    };
    await serveFile({ url, method }, response);
    return response;
  }
  for (const [filename, mime] of [
    ['index.html', 'text/html'], ['styles.css', 'text/css'], ['app.js', 'text/javascript'],
    ['planner.js', 'text/javascript'], ['mark.svg', 'image/svg+xml'], ['empty-week.svg', 'image/svg+xml']
  ]) {
    const response = await request(filename === 'index.html' ? '/' : '/' + filename);
    assert.equal(response.status, 200);
    assert.equal(response.headers['Content-Type'].split(';')[0], mime);
    assert.deepEqual(response.body, await readFile(new URL(filename, root)));
    assert.equal(response.headers['Content-Length'], response.body.length);
  }
  const head = await request('/app.js?v=1', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, undefined);
  assert.equal((await request('/missing')).status, 404);
  assert.equal((await request('/', 'POST')).status, 405);
});
