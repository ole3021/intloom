import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WEEK, summarizeCapacity, tasksInWeek } from '../planner.js';
import { STORAGE_KEY, deleteTask, readTasks, saveTask } from '../storage.js';

const base = { title: 'Design review', week: DEFAULT_WEEK, estimate: 4, assignee: 'Alex', status: 'planned' };
const project = fileURLToPath(new URL('../', import.meta.url));

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

test('duplicate titles retain separate IDs throughout editing, moving and deleting', () => {
  const storage = memoryStorage();
  assert.deepEqual(readTasks(storage), []);
  const first = saveTask(storage, base).task;
  const second = saveTask(storage, { ...base, estimate: 3.5 }).task;
  assert.ok(first.id);
  assert.notEqual(first.id, second.id);
  const draft = { ...second, week: '2026-W51', assignee: 'Sam', status: 'active' };
  assert.deepEqual(readTasks(storage), [first, second]);
  const changed = saveTask(storage, draft, second.id);
  assert.equal(changed.task.id, second.id);
  assert.deepEqual(readTasks(storage), [first, draft]);
  assert.equal(summarizeCapacity(tasksInWeek(changed.tasks, DEFAULT_WEEK)).team.load, '4');
  assert.equal(summarizeCapacity(tasksInWeek(changed.tasks, draft.week)).people[2].load, '3.5');
  assert.deepEqual(deleteTask(storage, first.id), [draft]);
  assert.deepEqual(deleteTask(storage, second.id), []);
  assert.deepEqual(readTasks(storage), []);
});

test('invalid updates, deleted IDs and a failed persistence attempt leave previous data intact', () => {
  const storage = memoryStorage();
  const { task } = saveTask(storage, base);
  const old = storage.getItem(STORAGE_KEY);
  assert.throws(() => saveTask(storage, { ...task, estimate: 100 }, task.id), /estimate/);
  assert.throws(() => saveTask(storage, base, 'removed-id'), /removed/);
  assert.throws(() => deleteTask(storage, 'removed-id'), /removed/);
  const full = { ...storage, setItem() { throw new DOMException('Storage is full', 'QuotaExceededError'); } };
  assert.throws(() => saveTask(full, { ...base, title: 'New title' }, task.id), { name: 'QuotaExceededError' });
  assert.equal(storage.getItem(STORAGE_KEY), old);
  assert.deepEqual(readTasks(storage), [task]);
});

test('unreadable collections and duplicate IDs are preserved on write attempts', () => {
  const storage = memoryStorage();
  const duplicate = { id: 'same', ...base };
  for (const raw of ['{', '{}', JSON.stringify([duplicate, duplicate]), '[{"id":"broken"}]']) {
    storage.setItem(STORAGE_KEY, raw);
    assert.throws(() => saveTask(storage, base), /could not be read/);
    assert.equal(storage.getItem(STORAGE_KEY), raw);
  }
});

test('a fresh Node process can reload and update the same Web Storage data', t => {
  const directory = mkdtempSync(join(project, '.weekcraft-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  function session(script, input) {
    const source = "import { readTasks, saveTask } from './storage.js';\n" +
      'const input = JSON.parse(process.argv[1]);\n' + script;
    return JSON.parse(execFileSync(process.execPath, [
      '--localstorage-file=' + join(directory, 'tasks.db'), '--input-type=module', '--eval', source,
      JSON.stringify(input),
    ], { cwd: project, encoding: 'utf8' }));
  }
  const first = session('console.log(JSON.stringify(saveTask(localStorage, input).task));', base);
  const changed = session(
    'const [task] = readTasks(localStorage); console.log(JSON.stringify(saveTask(localStorage, input, task.id).task));',
    { ...base, assignee: 'Mei', status: 'done', week: '2027-W02' },
  );
  assert.equal(changed.id, first.id);
  assert.equal(changed.assignee, 'Mei');
  assert.equal(changed.week, '2027-W02');
  assert.deepEqual(session('console.log(JSON.stringify(readTasks(localStorage)));', null), [changed]);
});
