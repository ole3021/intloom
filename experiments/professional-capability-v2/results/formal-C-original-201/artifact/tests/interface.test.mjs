import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const html = await file('index.html');

function element(testId) {
  const matches = html.match(new RegExp('<[a-z][a-z0-9]*\\b[^>]*\\sdata-testid="' + testId + '"[^>]*>', 'g'));
  assert.equal(matches?.length, 1, 'Expected one element or template element for ' + testId);
  return matches[0];
}

test('the static form and view expose labelled native controls', () => {
  assert.match(element('task-form'), /^<form\b/);
  for (const testId of ['title-input', 'assignee-input', 'week-input', 'estimate-input', 'status-input', 'view-week']) {
    assert.ok(html.includes('<label for="' + testId + '">'), testId + ' has a visible field label');
  }
  assert.match(element('title-input'), /^<textarea\b/);
  assert.match(element('week-input'), /type="week"/);
  assert.match(element('view-week'), /type="week"/);
  assert.match(element('estimate-input'), /type="number"/);
  assert.match(element('search-input'), /type="search"/);
  for (const [name, options] of Object.entries({
    'assignee-input': ['Alex', 'Mei', 'Sam'], 'status-input': ['planned', 'active', 'done'],
    'filter-assignee': ['all', 'Alex', 'Mei', 'Sam'], 'filter-status': ['all', 'planned', 'active', 'done']
  })) {
    const tag = element(name);
    assert.match(tag, /^<select\b/);
    const start = html.indexOf(tag) + tag.length;
    const group = html.slice(start, html.indexOf('</select>', start));
    const values = [...group.matchAll(/<option(?: value="([^"]*)")?>([^<]*)<\/option>/g)]
      .map(match => match[1] ?? match[2]);
    assert.deepEqual(values, options);
  }
  for (const name of ['save-task', 'cancel-edit', 'clear-filters', 'export-csv']) {
    assert.match(element(name), /^<button\b/);
  }
  assert.match(element('save-task'), /type="submit"/);
  assert.match(element('validation-error'), /role="alert"/);
  assert.match(element('team-capacity'), /^<div\b/);
});

test('task details and actions belong to the repeated task template', () => {
  const template = html.match(/<template id="task-template">([\s\S]*?)<\/template>/)[1];
  for (const name of ['task-card', 'task-title', 'task-estimate', 'task-assignee', 'task-status', 'edit-task', 'delete-task']) {
    assert.ok(template.includes(element(name)), name);
  }
  assert.match(element('edit-task'), /^<button\b/);
  assert.match(element('delete-task'), /^<button\b/);
});

test('the page and icon references resolve to project assets', async () => {
  const assets = new Set([...html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)].map(match => match[1].split('#')[0]));
  for (const path of assets) {
    assert.doesNotMatch(path, /^(?:[a-z]+:|\/\/)/, 'External resource ' + path);
    assert.ok((await file(path)).length > 0);
  }
  const sprite = await file('icons.svg');
  for (const match of html.matchAll(/href="icons\.svg#([^"]+)"/g)) {
    assert.ok(sprite.includes('id="' + match[1] + '"'), match[1]);
  }
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size, 'IDs are unique');
  const app = await file('app.js');
  for (const match of app.matchAll(/\bel\('([^']+)'\)/g)) {
    assert.ok(ids.includes(match[1]), 'Missing app element ' + match[1]);
  }
});

test('static server handler returns each public asset with its browser MIME type', async () => {
  const { serveFile } = await import('../server.js');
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
  for (const [path, type] of Object.entries({
    'index.html': 'text/html', 'style.css': 'text/css', 'app.js': 'text/javascript',
    'planner.js': 'text/javascript', 'icons.svg': 'image/svg+xml', 'mark.svg': 'image/svg+xml'
  })) {
    const response = await request('/' + path + '?version=1');
    assert.equal(response.status, 200);
    assert.equal(response.headers['Content-Type'], type + '; charset=utf-8');
    assert.equal(response.body.toString(), await file(path));
  }
  assert.equal((await request('/')).body.toString(), html);
  assert.equal((await request('/', 'HEAD')).body, undefined);
  assert.equal((await request('/', 'POST')).status, 405);
  assert.equal((await request('/missing')).status, 404);
});
