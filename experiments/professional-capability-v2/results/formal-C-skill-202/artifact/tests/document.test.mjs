import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const html = file('index.html');
const source = file('app.js');
const tags = [...html.matchAll(/<(\w+)([^>]*?)>/g)].map(match => ({ tag: match[1], attrs: match[2] }));

function hooked(id, tag) {
  const matches = tags.filter(t => t.attrs.includes('data-testid="' + id + '"'));
  assert.equal(matches.length, 1, 'Unique hook for ' + id);
  assert.equal(matches[0].tag, tag, 'Native element for ' + id);
  return matches[0].attrs;
}

test('the static page exposes labeled native controls and the task row template', () => {
  hooked('task-form', 'form');
  hooked('title-input', 'textarea');
  for (const [id, type] of Object.entries({
    'view-week': 'week', 'week-input': 'week', 'estimate-input': 'number', 'search-input': 'search',
  })) assert.ok(hooked(id, 'input').includes('type="' + type + '"'));

  const selects = {
    'assignee-input': ['Alex', 'Mei', 'Sam'], 'status-input': ['planned', 'active', 'done'],
    'filter-assignee': ['all', 'Alex', 'Mei', 'Sam'], 'filter-status': ['all', 'planned', 'active', 'done'],
  };
  for (const [id, values] of Object.entries(selects)) {
    hooked(id, 'select');
    const options = html.split('data-testid="' + id + '"')[1].split('</select>')[0];
    const actual = [...options.matchAll(/<option(?: value="([^"]+)")?>([^<]+)<\/option>/g)]
      .map(match => match[1] ?? match[2]);
    assert.deepEqual(actual, values);
  }
  for (const name of ['title', 'estimate', 'assignee', 'week', 'status']) {
    assert.ok(html.includes('label for="' + name + '-input"'));
  }
  for (const action of ['save-task', 'cancel-edit', 'clear-filters', 'export-csv', 'edit-task', 'delete-task']) hooked(action, 'button');
  hooked('task-card', 'article');
  hooked('task-title', 'h3');
  for (const id of ['task-assignee', 'task-status', 'task-estimate']) hooked(id, 'span');
  hooked('team-capacity', 'div');
  assert.ok(hooked('validation-error', 'p').includes('role="alert"'));
});

test('document assets, module imports, icons and script bindings resolve locally', () => {
  for (const match of html.matchAll(/(?:src|href)="([^"#]+)(?:#[^"]*)?"/g)) {
    assert.doesNotMatch(match[1], /:\/\/|^\/\//);
    assert.ok(file(match[1]).length);
  }
  const sprite = file('icons.svg');
  for (const match of html.matchAll(/href="icons.svg#([^"]+)"/g)) assert.ok(sprite.includes('id="' + match[1] + '"'));
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of source.matchAll(/byId\('([^']+)'\)/g)) assert.ok(ids.includes(match[1]), match[1]);
  for (const mod of [source, file('storage.js')]) {
    for (const match of mod.matchAll(/from '(\.\/[^']+)'/g)) assert.ok(file(match[1]).length);
  }
});
