import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { serveAsset } from '../serve.mjs';

const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
const html = await read('index.html');

test('the local server handler returns the application bytes with the correct content types', async () => {
  async function request(url, method = 'GET') {
    const result = {};
    await serveAsset({ url, method }, {
      writeHead(status, headers = {}) {
        Object.assign(result, { status, headers });
        return this;
      },
      end(body) { result.body = body; },
    });
    return result;
  }
  for (const [url, file, type] of [
    ['/', 'index.html', 'text/html'], ['/index.html', 'index.html', 'text/html'],
    ['/app.js', 'app.js', 'text/javascript'], ['/planner.js', 'planner.js', 'text/javascript'],
    ['/weekcraft.css?v=1', 'weekcraft.css', 'text/css'], ['/icons.svg', 'icons.svg', 'image/svg+xml'],
  ]) {
    const { status, headers, body } = await request(url);
    assert.equal(status, 200);
    assert.equal(headers['Content-Type'].split(';')[0], type);
    assert.equal(body.toString('utf8'), await read(file));
  }
  assert.equal((await request('/icons.svg', 'HEAD')).body, undefined);
  assert.equal((await request('/missing')).status, 404);
  assert.equal((await request('/', 'POST')).status, 405);
});

test('all page assets, icon symbols and module imports resolve relative to a nested directory', async () => {
  const mount = new URL('https://weekcraft.invalid/workspaces/weekly/');
  const app = await read('app.js');
  const sprite = await read('icons.svg');
  const imports = [...app.matchAll(/from '([^']+)'/g)].map(match => match[1]);
  const references = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1]);
  for (const reference of new Set([...references, ...imports])) {
    if (reference.startsWith('#')) {
      assert.ok(html.includes('id="' + reference.slice(1) + '"'));
      continue;
    }
    const target = new URL(reference, mount);
    assert.equal(target.origin, mount.origin);
    assert.ok(target.pathname.startsWith(mount.pathname), reference);
    const content = await read(target.pathname.slice(mount.pathname.length));
    assert.ok(content.length > 0, reference);
    if (target.hash) assert.ok(sprite.includes('id="' + target.hash.slice(1) + '"'), reference);
  }
  const css = await read('weekcraft.css');
  for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) assert.ok(url.startsWith('data:'));
});

test('the capacity summary links past the form to a focusable Weekly tasks heading', () => {
  const capacity = html.match(/<section [^>]*aria-labelledby="capacity-heading"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(capacity, /<a\b[^>]*href="#tasks-heading"[^>]*>\s*View weekly tasks\b/);
  assert.match(html, /<h2 id="tasks-heading" tabindex="-1">Weekly tasks<\/h2>/);
});

test('task and filter controls have visible labels, native input types and unique hooks', () => {
  const hooks = [...html.matchAll(/data-testid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(hooks.length, new Set(hooks).size);
  const controls = ['title-input', 'estimate-input', 'week-input', 'view-week', 'search-input',
    'assignee-input', 'status-input', 'filter-assignee', 'filter-status'];
  for (const id of controls) {
    assert.ok(hooks.includes(id), id);
    assert.match(html, new RegExp('<label for="' + id + '">[^<]+</label>'));
  }
  for (const [id, type] of [['view-week', 'week'], ['week-input', 'week'], ['estimate-input', 'number']]) {
    const tag = html.match(new RegExp('<input [^>]*data-testid="' + id + '"[^>]*>'))[0];
    assert.ok(tag.includes('type="' + type + '"'));
  }
  for (const [id, values] of [
    ['assignee-input', ['Alex', 'Mei', 'Sam']],
    ['status-input', ['planned', 'active', 'done']],
    ['filter-assignee', ['all', 'Alex', 'Mei', 'Sam']],
    ['filter-status', ['all', 'planned', 'active', 'done']],
  ]) {
    const select = html.match(new RegExp('<select [^>]*data-testid="' + id + '"[^>]*>(.*?)</select>', 's'))[1];
    assert.deepEqual([...select.matchAll(/<option(?: value="([^"]*)")?>([^<]+)<\/option>/g)].map(m => m[1] ?? m[2]), values);
  }
  const card = html.match(/<article [^>]*data-testid="task-card"[^>]*>(.*?)<\/article>/s)[1];
  for (const hook of ['task-title', 'task-assignee', 'task-status', 'task-estimate', 'edit-task', 'delete-task']) {
    assert.ok(card.includes('data-testid="' + hook + '"'), hook);
  }
});

test('separate Node processes reload the same tasks from disk-backed Web Storage', async t => {
  const workspace = fileURLToPath(root);
  const directory = await mkdtemp(join(workspace, '.weekcraft-storage-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'storage');
  function run(body) {
    const source = "import { taskStore } from './planner.js'; const store = taskStore(localStorage); " + body;
    const result = spawnSync(process.execPath, ['--localstorage-file=' + file, '--input-type=module', '-e', source], {
      cwd: workspace, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const added = run("console.log(JSON.stringify(store.save({ title: '  Plan  ', assignee: 'Sam', week: '2026-W51', estimate: '2.5', status: 'active' }).saved));");
  assert.equal(added.title, 'Plan');
  assert.equal(added.estimate, 2.5);
  assert.deepEqual(run('console.log(JSON.stringify(store.read()));'), [added]);
  const updated = run("const [task] = store.read(); console.log(JSON.stringify(store.save({ ...task, week: '2026-W50', status: 'done' }, task.id).saved));");
  assert.deepEqual(updated, { ...added, week: '2026-W50', status: 'done' });
  assert.deepEqual(run('console.log(JSON.stringify(store.remove(store.read()[0].id)));'), []);
  assert.deepEqual(run('console.log(JSON.stringify(store.read()));'), []);
});
