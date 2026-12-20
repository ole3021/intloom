import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const tags = Array.from(html.matchAll(/<([a-z][\w-]*)\b([^>]*?)>/gi), ([, tag, raw]) => ({
  tag,
  attrs: Object.fromEntries(Array.from(raw.matchAll(/\s([\w:-]+)(?:="([^"]*)")?/g), ([, k, v]) => [k, v ?? ''])),
}));

function element(hook) {
  const matches = tags.filter(t => t.attrs['data-testid'] === hook);
  assert.equal(matches.length, 1, 'Expected one element or template source for ' + hook);
  return matches[0];
}

test('public controls use unique hooks, semantic elements, labels and required input types', () => {
  const expected = {
    'task-form': 'form', 'title-input': 'textarea', 'assignee-input': 'select',
    'week-input': 'input:week', 'estimate-input': 'input:number', 'status-input': 'select',
    'save-task': 'button:submit', 'cancel-edit': 'button:button', 'view-week': 'input:week',
    'search-input': 'input:search', 'filter-assignee': 'select', 'filter-status': 'select',
    'clear-filters': 'button:button', 'export-csv': 'button:button', 'validation-error': 'p',
  };
  const labels = tags.filter(t => t.tag === 'label').map(t => t.attrs.for);
  for (const [name, spec] of Object.entries(expected)) {
    const { tag, attrs } = element(name);
    const [type, subtype] = spec.split(':');
    assert.equal(tag, type, name);
    if (subtype) assert.equal(attrs.type, subtype, name);
    if (['input', 'select', 'textarea'].includes(tag)) {
      assert.ok(labels.includes(attrs.id), name + ' needs a label');
      assert.ok(!('hidden' in attrs));
    }
  }
  assert.ok('novalidate' in element('task-form').attrs);
  assert.equal(element('validation-error').attrs.role, 'alert');
  assert.equal(element('estimate-input').attrs.step, 'any');
  const example = Number(element('estimate-input').attrs.placeholder);
  assert.ok(example > 0 && example <= 80 && !Number.isInteger(example),
    'The estimate placeholder should demonstrate a valid fractional hour value');
  assert.equal(element('view-week').attrs.value, '2026-W50');
  assert.equal(element('week-input').attrs.value, '2026-W50');
  const ids = tags.map(t => t.attrs.id).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length);
});

test('native selects expose the complete roster, statuses and all-filter options', () => {
  const expected = {
    'assignee-input': ['Alex', 'Mei', 'Sam'],
    'status-input': ['planned', 'active', 'done'],
    'filter-assignee': ['all', 'Alex', 'Mei', 'Sam'],
    'filter-status': ['all', 'planned', 'active', 'done'],
  };
  for (const [name, values] of Object.entries(expected)) {
    const body = html.split('data-testid="' + name + '"')[1].split('</select>')[0];
    assert.deepEqual(Array.from(body.matchAll(/<option value="([^"]+)"/g), m => m[1]), values);
  }
});

test('the estimate field describes its range and admits every positive numeric fraction up to 80', () => {
  const { attrs } = element('estimate-input');
  // HTML min is inclusive. Number.MIN_VALUE is the first representable number above zero.
  assert.equal(Number(attrs.min), Number.MIN_VALUE);
  assert.equal(Number(attrs.max), 80);
  assert.equal(attrs.step, 'any');
  const hint = tags.find(t => t.attrs.id === 'estimate-range');
  assert.ok(hint && !('hidden' in hint.attrs));
  assert.ok(attrs['aria-describedby'].split(/\s+/).includes(hint.attrs.id));
  assert.match(html, /<p id="estimate-range">Over 0, up to 80 hours\.<\/p>/);
});

test('capacity containers and the repeatable task row expose the contracted content', () => {
  for (const name of ['capacity-Alex', 'capacity-Mei', 'capacity-Sam', 'team-capacity']) {
    assert.ok(!('hidden' in element(name).attrs));
  }
  const row = html.split('<template id="task-row">')[1].split('</template>')[0];
  for (const hook of ['task-card', 'task-title', 'task-estimate', 'task-assignee', 'task-status', 'edit-task', 'delete-task']) {
    assert.ok(row.includes('data-testid="' + hook + '"'));
    const found = element(hook);
    if (hook === 'edit-task' || hook === 'delete-task') assert.equal(found.tag, 'button');
  }
});

test('the HTML loads its ESM module, styles, artwork and every icon from relative local files', async () => {
  assert.ok(tags.some(t => t.tag === 'script' && t.attrs.type === 'module' && t.attrs.src === './app.js'));
  assert.ok(tags.some(t => t.tag === 'link' && t.attrs.rel === 'stylesheet' && t.attrs.href === './styles.css'));
  for (const { attrs } of tags) {
    const link = attrs.src ?? attrs.href;
    if (!link || link.startsWith('#')) continue;
    assert.ok(link.startsWith('./'), link);
    const [file, fragment] = link.split('#');
    const asset = await readFile(new URL(file, root), 'utf8');
    assert.ok(asset.length);
    if (fragment) assert.ok(asset.includes('id="' + fragment + '"'), link);
  }
});
