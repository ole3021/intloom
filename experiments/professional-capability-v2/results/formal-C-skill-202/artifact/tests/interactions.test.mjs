import test from 'node:test';
import assert from 'node:assert/strict';
import { openPlanner } from './planner-page.mjs';

const initial = { title: 'Design review', assignee: 'Alex', estimate: 3, week: '2026-W50', status: 'planned' };
const budget = { title: 'Budget review', assignee: 'Mei', estimate: '6.5', week: '2026-W52', status: 'active' };

test('browsing W50 to W51 keeps the chosen W52 and allocates hours only to W52', async t => {
  const page = await openPlanner(t);
  assert.equal(page.node('view-week').value, '2026-W50');
  page.fill(budget);
  page.click('next-week');
  assert.equal(page.node('view-week').value, '2026-W51');
  assert.deepEqual(page.draft(), budget);
  await page.submit();
  const [task] = page.saved();
  assert.deepEqual(task, { ...budget, estimate: 6.5, id: task.id });
  assert.deepEqual(page.loads('Mei'), ['0', '0']);
  assert.equal(page.draft().week, '2026-W51');
  page.click('next-week');
  assert.deepEqual(page.loads('Mei'), ['6.5', '6.5']);
  assert.equal(page.node('task-list').children[0].dataset.taskId, task.id);
  assert.equal(page.draft().week, '2026-W52');
  page.click('prev-week');
  assert.equal(page.draft().week, '2026-W51');
});

test('cancelling an edit restores every Add field and leaves the saved record intact', async t => {
  const page = await openPlanner(t, [initial]);
  const [original] = page.records;
  page.fill(budget);
  page.edit(original.id);
  assert.deepEqual(page.draft(), { ...initial, estimate: '3' });
  page.fill({ title: 'Discard me', assignee: 'Sam', week: '2027-W02', estimate: '8', status: 'done' });
  page.click('cancel-edit');
  assert.equal(page.node('cancel-edit').hidden, true);
  assert.deepEqual(page.draft(), budget);
  assert.deepEqual(page.saved(), [original]);
  assert.deepEqual(page.loads('Alex'), ['3', '3']);
  const editButton = page.node('task-list').children[0].querySelector('[data-testid="edit-task"]');
  assert.equal(document.activeElement, editButton);

  // Passing through the chosen week must not make it track the view again.
  page.click('next-week');
  page.click('next-week');
  page.click('next-week');
  assert.deepEqual(page.draft(), budget);
});

test('selecting the same pencil twice refocuses the editor and preserves unsaved fields', async t => {
  const page = await openPlanner(t, [{ ...initial, estimate: 4 }]);
  const [original] = page.records;
  page.edit(original.id);
  page.fill(budget);
  page.node('estimate-input').focus();
  page.edit(original.id);

  assert.deepEqual(page.draft(), budget);
  assert.equal(document.activeElement, page.node('title-input'));
  assert.equal(page.node('cancel-edit').hidden, false);
  assert.deepEqual(page.saved(), [original]);
  assert.deepEqual(page.loads('Alex'), ['4', '4']);

  await page.submit();
  assert.deepEqual(page.saved(), [{ ...budget, id: original.id, estimate: 6.5 }]);
  assert.deepEqual(page.loads('Alex'), ['0', '0']);
});

test('an unchosen Add week follows navigation during an edit while the edit keeps its week', async t => {
  const page = await openPlanner(t, [initial]);
  page.fill({ title: 'Unscheduled idea', estimate: '4' });
  page.edit(page.records[0].id);
  page.click('next-week');
  assert.equal(page.draft().week, initial.week);
  page.fill({ week: '2026-W52', estimate: '1.5', assignee: 'Sam' });
  await page.submit();
  assert.deepEqual(page.draft(), {
    title: 'Unscheduled idea', assignee: 'Alex', week: '2026-W51', estimate: '4', status: 'planned',
  });
  assert.deepEqual(page.saved(), [{ ...initial, id: page.records[0].id, week: '2026-W52', assignee: 'Sam', estimate: 1.5 }]);
});

test('choosing the displayed week explicitly keeps that choice through the planning week picker', async t => {
  const page = await openPlanner(t);
  page.fill(budget);
  page.fill({ week: '2026-W50' });
  const picker = page.node('view-week');
  picker.value = '2026-W51';
  picker.fire('change');
  assert.equal(page.draft().week, '2026-W50');
  await page.submit();
  assert.equal(page.saved()[0].week, '2026-W50');
  assert.deepEqual(page.loads('Mei'), ['0', '0']);
});

test('an invalid locked submission gives field feedback and permits a corrected save', async t => {
  const page = await openPlanner(t);
  page.fill({ ...budget, estimate: '0' });
  await page.submit();
  assert.equal(page.node('validation-error').hidden, false);
  assert.equal(document.activeElement, page.node('estimate-input'));
  assert.equal(page.node('estimate-input').attributes.get('aria-invalid'), 'true');
  assert.deepEqual(page.saved(), []);
  page.fill({ estimate: budget.estimate });
  assert.deepEqual(page.draft(), budget);
  await page.submit();
  assert.equal(page.node('validation-error').hidden, true);
  assert.equal(page.saved()[0].estimate, 6.5);
});

test('combined filter controls narrow the list while the export link receives the complete weekly CSV', async t => {
  const page = await openPlanner(t, [
    { ...initial, title: 'Review, "Q4"\nnotes', status: 'active' },
    { ...initial, title: 'Review with Mei', assignee: 'Mei', status: 'active' },
    { ...initial, title: 'Review archive', status: 'done' },
    { ...initial, title: 'Budget', status: 'active' },
    { ...initial, week: '2026-W51' },
  ]);
  for (const [id, value, type] of [
    ['search', 'rEvIeW', 'input'], ['filter-assignee', 'Alex', 'change'], ['filter-status', 'active', 'change'],
  ]) {
    page.node(id).value = value;
    page.node(id).fire(type);
  }
  const [first, second, third, fourth] = page.records;
  assert.deepEqual(page.node('task-list').children.map(row => row.dataset.taskId), [first.id]);
  assert.deepEqual(page.loads('Alex'), ['6', '9']);
  page.click('export');
  const [download] = page.downloads;
  assert.equal(download.filename, 'weekcraft-2026-W50.csv');
  assert.equal(await download.blob.text(), [
    'id,title,assignee,week,estimate,status',
    first.id + ',"Review, ""Q4""\nnotes",Alex,2026-W50,3,active',
    second.id + ',Review with Mei,Mei,2026-W50,3,active',
    third.id + ',Review archive,Alex,2026-W50,3,done',
    fourth.id + ',Budget,Alex,2026-W50,3,active',
  ].join('\r\n'));
  page.click('clear-filters');
  assert.equal(page.node('task-list').children.length, 4);
  assert.deepEqual(page.saved(), page.records);
});
