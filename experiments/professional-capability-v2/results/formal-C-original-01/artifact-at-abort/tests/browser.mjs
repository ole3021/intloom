import { TASK_KEY, VIEW_KEY } from '../planner.js';

const frame = document.querySelector('#planner');
const output = document.querySelector('#result');
const run = document.querySelector('#run');
const w = () => frame.contentWindow;
const doc = () => frame.contentDocument;
const hook = key => doc().querySelector('[data-testid="' + key + '"]');
const cards = () => Array.from(doc().querySelectorAll('[data-testid="task-card"]'));
const saved = () => JSON.parse(w().localStorage.getItem(TASK_KEY) ?? '[]');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function check(condition, label) {
  if (!condition) throw new Error(label);
}

function equal(actual, expected, label) {
  check(JSON.stringify(actual) === JSON.stringify(expected),
    label + ' — expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

async function until(predicate, label) {
  for (let i = 0; i < 150; i++) {
    if (predicate()) return;
    await pause(20);
  }
  throw new Error('Timed out waiting for ' + label);
}

async function openPlanner({ reload = false } = {}) {
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  if (reload) w().location.reload();
  else frame.src = '../index.html';
  await loaded;
  await until(() => hook('capacity-Alex'), 'the capacity panel');
}

function value(key, value) {
  const element = hook(key);
  element.value = value;
  element.dispatchEvent(new (w().Event)('input', { bubbles: true }));
  element.dispatchEvent(new (w().Event)('change', { bubbles: true }));
}

function action(id, key) {
  const card = cards().find(card => card.dataset.taskId === id);
  const button = card?.querySelector('[data-testid="' + key + '"]');
  check(button, 'Visible ' + key + ' for ' + id);
  button.click();
}

async function add(title, assignee, estimate, status = 'planned', week = '2026-W50') {
  const length = saved().length;
  for (const [key, text] of Object.entries({ title, assignee, estimate, status, week })) value(key + '-input', text);
  const submitted = Object.fromEntries(new (w().FormData)(hook('task-form')));
  hook('save-task').click();
  try {
    await until(() => {
      for (const error of [hook('validation-error'), doc().querySelector('#storage-error')]) {
        if (!error.hidden) throw new Error(error.textContent);
      }
      return saved().length === length + 1 && hook('title-input').value === '';
    }, 'save ' + title);
  } catch (error) {
    const observation = {
      submitted, view: hook('view-week').value,
      filters: ['search-input', 'filter-assignee', 'filter-status'].map(key => hook(key).value),
      saveDisabled: hook('save-task').disabled, webLocks: Boolean(w().navigator.locks),
      stored: saved(), visibleIds: cards().map(card => card.dataset.taskId),
      alex: hook('capacity-Alex').innerText, validation: hook('validation-error').textContent,
    };
    throw new Error(error.message + '\n' + JSON.stringify(observation, null, 2));
  }
  return saved().at(-1).id;
}

function capacity(name, load, limit, state, excess) {
  const card = hook('capacity-' + name);
  equal([card.dataset.load, card.dataset.capacity, card.dataset.overloaded], [load, limit, excess].map(String), name + ' data');
  check(card.textContent.includes(load + ' / ' + limit + ' h') && card.textContent.includes(state), name + ' visible balance');
}

function team(load) {
  equal([hook('team-capacity').dataset.load, hook('team-capacity').dataset.capacity], [String(load), '60'], 'team load');
}

async function download() {
  let link;
  doc().addEventListener('click', function capture(event) {
    const anchor = event.target.closest('a[download]');
    if (!anchor) return;
    event.preventDefault();
    link = { url: anchor.href, name: anchor.getAttribute('download') };
    doc().removeEventListener('click', capture, true);
  }, true);
  hook('export-csv').click();
  check(link?.url.startsWith('blob:'), 'a real Blob download');
  const file = await w().fetch(link.url);
  return { name: link.name, text: await file.text() };
}

async function exercise() {
  const steps = [];
  function passed(name) {
    steps.push(name);
    output.textContent = steps.map(s => '✓ ' + s).join('\n');
  }
  await openPlanner();
  equal(hook('view-week').value, '2026-W50', 'default week');
  equal(cards().length, 0, 'empty list');
  check(doc().querySelector('#empty').getBoundingClientRect().height > 0, 'visible empty guidance');
  for (const [name, limit] of [['Alex', 24], ['Mei', 20], ['Sam', 16]]) capacity(name, 0, limit, limit + ' h available', false);
  team(0);
  const unique = ['task-form', 'title-input', 'assignee-input', 'week-input', 'estimate-input', 'status-input', 'save-task',
    'cancel-edit', 'view-week', 'search-input', 'filter-assignee', 'filter-status', 'clear-filters',
    'capacity-Alex', 'capacity-Mei', 'capacity-Sam', 'team-capacity', 'export-csv', 'validation-error'];
  for (const key of unique) equal(doc().querySelectorAll('[data-testid="' + key + '"]').length, 1, key + ' unique');
  for (const key of ['title-input', 'assignee-input', 'week-input', 'estimate-input', 'status-input', 'search-input', 'filter-assignee', 'filter-status', 'view-week']) {
    check(hook(key).labels.length, key + ' label');
  }
  for (const [key, vals] of [
    ['assignee-input', ['Alex', 'Mei', 'Sam']], ['filter-assignee', ['all', 'Alex', 'Mei', 'Sam']],
    ['status-input', ['planned', 'active', 'done']], ['filter-status', ['all', 'planned', 'active', 'done']],
  ]) equal(Array.from(hook(key).options, o => o.value), vals, key + ' option values');
  equal(hook('estimate-input').type, 'number', 'numeric estimate');
  for (const key of ['week-input', 'view-week']) equal(hook(key).getAttribute('type'), 'week', key + ' type');
  const emptyCsv = await download();
  equal(emptyCsv.text, 'id,title,assignee,week,estimate,status\r\n', 'empty-week CSV');
  passed('Empty week, labeled controls, roster, capacity and header-only export');

  equal([hook('search-input').value, hook('filter-assignee').value, hook('filter-status').value],
    ['', 'all', 'all'], 'clear filters at first save');
  const rollout = await add('Plan the December rollout', 'Alex', 26);
  check(!hook('save-task').disabled && hook('validation-error').hidden, 'completed save without a validation error');
  check(doc().querySelector('#notice').textContent.includes('Added “Plan the December rollout” in 2026-W50.'), 'save confirmation');
  for (const phase of ['after save', 'after reload']) {
    if (phase === 'after reload') await openPlanner({ reload: true });
    equal(saved(), [{ id: rollout, title: 'Plan the December rollout', assignee: 'Alex', week: '2026-W50', estimate: 26, status: 'planned' }],
      'full stored record ' + phase);
    equal(cards().map(card => card.dataset.taskId), [rollout], 'single card with stable ID ' + phase);
    equal(hook('task-title').textContent, 'Plan the December rollout', 'saved title ' + phase);
    capacity('Alex', 26, 24, 'Overloaded by 2 h', true);
    team(26);
  }
  for (const width of [1180, 390]) {
    frame.style.width = width + 'px';
    await until(() => doc().documentElement.clientWidth === width, 'viewport resize');
    for (const selector of ['.brand-mark', '#previous-week svg', '#next-week svg',
      '[data-testid="edit-task"] svg', '[data-testid="delete-task"] svg']) {
      const path = doc().querySelector(selector + ' path');
      const bounds = path?.getBoundingClientRect();
      check(bounds?.width > 0 && bounds.height > 0, selector + ' has rendered artwork at ' + width + ' px');
    }
    equal(hook('edit-task').textContent.trim(), 'Edit', 'visible Edit label');
    equal(hook('delete-task').textContent.trim(), 'Delete', 'visible Delete label');
    check(doc().documentElement.scrollWidth <= width, 'task row fits at ' + width + ' px');
  }
  frame.style.width = '1180px';
  doc().getElementById('next-week').click();
  equal(hook('view-week').value, '2026-W51', 'next week arrow');
  team(0);
  doc().getElementById('previous-week').click();
  equal(cards().map(card => card.dataset.taskId), [rollout], 'previous week arrow returns to rollout task');
  team(26);
  w().confirm = () => true;
  action(rollout, 'delete-task');
  await until(() => cards().length === 0, 'remove rollout task');
  passed('26-hour Alex task, reload, overload and visible artwork at desktop and mobile widths');

  value('title-input', 'Book site visit');
  value('week-input', '2026-W51');
  value('estimate-input', '3');
  value('view-week', '2026-W52');
  equal(hook('week-input').value, '2026-W51', 'browsing W52 keeps the chosen task week');
  hook('save-task').click();
  await until(() => saved().length === 1 && !hook('title-input').value, 'save site visit while viewing W52');
  equal([saved()[0].title, saved()[0].week, saved()[0].estimate], ['Book site visit', '2026-W51', 3], 'stored destination week');
  equal(cards().length, 0, 'W52 stays empty');
  team(0);
  equal(hook('week-input').value, '2026-W52', 'fresh form defaults to W52');
  value('view-week', '2026-W51');
  equal(hook('week-input').value, '2026-W51', 'untouched form follows viewed week');
  capacity('Alex', 3, 24, '21 h available', false);
  action(saved()[0].id, 'delete-task');
  await until(() => cards().length === 0, 'remove site visit');
  value('view-week', '2026-W50');
  passed('Explicit W51 draft survives browsing W52 and the fresh form follows navigation');

  for (const title of ['  ', 'x'.repeat(121)]) {
    value('title-input', title);
    hook('save-task').click();
    check(!hook('validation-error').hidden, 'visible title error');
    equal(doc().activeElement.id, 'title', 'focus invalid title');
    equal(hook('title-input').value, title, 'preserve invalid title');
  }
  value('title-input', 'x'.repeat(120));
  for (const estimate of ['', '0', '-1', '80.1']) {
    value('estimate-input', estimate);
    hook('save-task').click();
    equal(doc().activeElement.id, 'estimate', 'focus invalid estimate');
    check(!hook('validation-error').hidden && hook('estimate-input').getAttribute('aria-invalid') === 'true', 'visible estimate error');
    equal(saved(), [], 'no invalid record');
  }
  const boundary = await add('x'.repeat(120), 'Alex', 1);
  w().confirm = () => true;
  action(boundary, 'delete-task');
  await until(() => saved().length === 0, 'remove boundary fixture');
  passed('Title and estimate boundaries, error announcements and draft retention');

  value('title-input', 'Keep this draft');
  value('estimate-input', '3.5');
  const storagePrototype = w().Storage.prototype;
  const setItem = storagePrototype.setItem;
  try {
    storagePrototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    hook('save-task').click();
    await until(() => !hook('save-task').disabled && !hook('validation-error').hidden, 'storage failure feedback');
    check(hook('validation-error').textContent.includes('Could not save'), 'specific storage failure');
    equal(saved(), [], 'failure leaves saved data intact');
    equal(hook('title-input').value, 'Keep this draft', 'write failure preserves draft');
    team(0);
  } finally {
    storagePrototype.setItem = setItem;
  }
  passed('Failed browser storage write keeps the draft and the last saved plan');

  const first = await add('  Prepare release notes  ', 'Alex', 24);
  equal(saved()[0].title, 'Prepare release notes', 'trim saved title');
  capacity('Alex', 24, 24, 'At capacity', false);
  const second = await add('Review release handoff', 'Alex', 0.5, 'active');
  const third = await add('Publish meeting notes', 'Alex', 5, 'done');
  const quoted = 'Review "support",\nincluding coverage';
  const fourth = await add(quoted, 'Mei', 7.5, 'active');
  const other = await add('Plan the next sprint', 'Sam', 80, 'planned', '2026-W51');
  capacity('Alex', 24.5, 24, 'Overloaded by 0.5 h', true);
  capacity('Mei', 7.5, 20, '12.5 h available', false);
  capacity('Sam', 0, 16, '16 h available', false);
  team(32);
  const before = saved();
  await openPlanner();
  equal(saved(), before, 'reload data and IDs');
  equal(cards().map(c => c.dataset.taskId), [first, second, third, fourth], 'selected week rows');
  for (const card of cards()) {
    for (const key of ['task-title', 'task-estimate', 'task-assignee', 'task-status', 'edit-task', 'delete-task']) {
      equal(card.querySelectorAll('[data-testid="' + key + '"]').length, 1, key + ' per card');
    }
  }
  passed('Creation across weeks, stable IDs after reload and fractional overload');

  value('search-input', 'rEVieW');
  value('filter-assignee', 'Mei');
  value('filter-status', 'active');
  equal(cards().map(c => c.dataset.taskId), [fourth], 'all three filters');
  team(32);
  value('search-input', 'absent');
  equal(cards().length, 0, 'no matches');
  check(doc().querySelector('#empty-title').textContent === 'No matching tasks', 'filtered empty state');
  const csv = await download();
  equal(csv.name, 'weekcraft-2026-W50.csv', 'download filename');
  equal(csv.text, [
    'id,title,assignee,week,estimate,status',
    first + ',Prepare release notes,Alex,2026-W50,24,planned',
    second + ',Review release handoff,Alex,2026-W50,0.5,active',
    third + ',Publish meeting notes,Alex,2026-W50,5,done',
    fourth + ',"Review ""support"",\nincluding coverage",Mei,2026-W50,7.5,active', '',
  ].join('\r\n'), 'downloaded CSV bytes for every task in the viewed week');
  hook('clear-filters').click();
  equal(cards().length, 4, 'clear filters');
  value('view-week', '2026-W51');
  equal(cards().map(c => c.dataset.taskId), [other], 'next week');
  team(80);
  value('view-week', '2026-W50');
  passed('Combined filters, zero matches, weekly navigation and escaped Blob download');

  const unfinished = { title: 'Prepare rollout', assignee: 'Mei', estimate: '6', week: '2026-W51', status: 'active' };
  for (const [field, text] of Object.entries(unfinished)) value(field + '-input', text);
  action(first, 'edit-task');
  equal(doc().activeElement.id, 'title', 'enter edit mode');
  value('title-input', 'Unsaved revision');
  value('estimate-input', '9');
  value('assignee-input', 'Sam');
  action(first, 'edit-task');
  equal(doc().activeElement.id, 'title', 'repeat Edit focuses the current draft');
  equal(hook('title-input').value, 'Unsaved revision', 'repeat Edit preserves revised title');
  equal(hook('assignee-input').value, 'Sam', 'repeat Edit preserves reassignment');
  equal(hook('estimate-input').value, '9', 'repeat Edit preserves revised hours');
  let switchPrompt;
  w().confirm = message => { switchPrompt = message; return false; };
  action(second, 'edit-task');
  check(switchPrompt?.includes('Prepare release notes') && switchPrompt.includes('Review release handoff'), 'identify both tasks before switching');
  equal(doc().querySelector('.task-card.editing').dataset.taskId, first, 'declined switch stays on the first task');
  equal(hook('title-input').value, 'Unsaved revision', 'declined switch preserves revised title');
  equal(hook('estimate-input').value, '9', 'declined switch preserves revised hours');
  check(doc().activeElement === hook('title-input'), 'declined switch restores focus to the draft');
  equal(saved(), before, 'no write on attempted switch');
  w().confirm = () => true;
  action(second, 'edit-task');
  equal(hook('title-input').value, 'Review release handoff', 'confirmed discard opens second task');
  w().confirm = () => { throw new Error('Unexpected prompt for a clean edit'); };
  action(first, 'edit-task');
  equal(hook('title-input').value, 'Prepare release notes', 'confirmed discard leaves original title');
  equal(hook('estimate-input').value, '24', 'confirmed discard leaves original hours');
  passed('Two-row edit switch protects dirty fields and permits an explicit discard');
  hook('cancel-edit').click();
  for (const [field, text] of Object.entries(unfinished)) equal(hook(field + '-input').value, text, 'restored new-task ' + field);
  equal(doc().activeElement.closest('[data-task-id]')?.dataset.taskId, first, 'cancel focus');
  await openPlanner();
  equal(saved(), before, 'cancel and reload');
  action(second, 'edit-task');
  value('assignee-input', 'Sam');
  hook('save-task').click();
  await until(() => saved().find(t => t.id === second).assignee === 'Sam', 'reassignment');
  capacity('Alex', 24, 24, 'At capacity', false);
  capacity('Sam', 0.5, 16, '15.5 h available', false);
  action(first, 'edit-task');
  value('status-input', 'done');
  hook('save-task').click();
  await until(() => hook('team-capacity').dataset.load === '8', 'complete task');
  action(fourth, 'edit-task');
  value('title-input', 'Prepare coverage review');
  value('week-input', '2026-W51');
  value('view-week', '2026-W52');
  equal(hook('week-input').value, '2026-W51', 'edit draft week survives view switch');
  hook('save-task').click();
  await until(() => saved().find(t => t.id === fourth).week === '2026-W51', 'move task');
  value('view-week', '2026-W51');
  equal(cards().map(c => c.dataset.taskId), [fourth, other], 'moved row retains ID');
  team(87.5);
  passed('Draft restoration, repeat Edit, cancel, reassignment, completion and moving a draft between weeks');

  let question;
  w().confirm = text => { question = text; return false; };
  action(other, 'delete-task');
  check(question.includes('Plan the next sprint'), 'named confirmation');
  equal(saved().length, 5, 'dismiss delete');
  w().confirm = () => true;
  action(other, 'edit-task');
  action(other, 'delete-task');
  await until(() => saved().length === 4 && hook('cancel-edit').hidden, 'confirmed delete during edit');
  await openPlanner();
  equal(cards().map(c => c.dataset.taskId), [fourth], 'persisted delete');
  team(7.5);
  passed('Delete dismissal, confirmed deletion and persisted result');

  frame.style.width = '390px';
  await pause(40);
  const longTitle = 'A'.repeat(120);
  const long = await add(longTitle, 'Mei', 13, 'planned', '2026-W51');
  capacity('Mei', 20.5, 20, 'Overloaded by 0.5 h', true);
  equal(doc().documentElement.clientWidth, 390, 'mobile viewport');
  check(doc().documentElement.scrollWidth <= 390 && doc().body.scrollWidth <= 390, 'no horizontal overflow');
  for (const element of doc().querySelectorAll('.balance, [data-testid="task-status"]')) {
    const pixels = parseFloat(w().getComputedStyle(element).fontSize);
    check(pixels >= 12 && pixels <= 13, 'mobile ' + element.className + ' type is 12–13 px');
  }
  check(doc().querySelector('.editor').getBoundingClientRect().top >= doc().querySelector('.task-sheet').getBoundingClientRect().bottom, 'stacked editor');
  doc().querySelector('#jump').click();
  equal(doc().activeElement.id, 'title', 'mobile jump focus');
  action(long, 'edit-task');
  equal(doc().querySelector('#jump').textContent, 'Continue editing', 'edit jump label');
  check(hook('save-task').getBoundingClientRect().height >= 44, 'mobile primary target');
  hook('cancel-edit').click();
  passed('390 px layout, unbroken 120-character title, mobile controls and focus');
  return steps.length;
}

run.addEventListener('click', async () => {
  if ([TASK_KEY, VIEW_KEY].some(key => localStorage.getItem(key) !== null)) {
    output.textContent = 'Choose a fresh local server port for browser tests. This origin already has Weekcraft data.';
    return;
  }
  run.disabled = true;
  try {
    frame.style.width = '1180px';
    const count = await exercise();
    output.textContent += '\nAll ' + count + ' browser scenarios passed.';
  } catch (error) {
    output.textContent += '\nFAILED: ' + error.message;
  } finally {
    frame.src = 'about:blank';
    localStorage.removeItem(TASK_KEY);
    localStorage.removeItem(VIEW_KEY);
    run.disabled = false;
  }
});
