import {
  DEFAULT_WEEK, ROSTER, STORAGE_KEY, FieldError, weekBounds, validateTask,
  loadLedger, updateLedger, saveTask, deleteTask, sameTaskVersion, tasksForWeek,
  filterTasks, capacityForWeek, weekCsv
} from './planner.js';

const byId = id => document.getElementById(id);
const form = byId('task-form');
const fields = Object.fromEntries(['title', 'assignee', 'week', 'estimate', 'status'].map(key => [key, byId(key)]));
const list = byId('task-list');
const errorBox = byId('form-error');
const viewWeek = byId('view-week');
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
let selectedWeek = DEFAULT_WEEK;
let tasks = [];
let editing = null;
let savedAddDraft = null;
let dirty = false;
let writing = false;
let noticeTimer;

const personNodes = new Map();
for (const name of Object.keys(ROSTER)) {
  const node = byId('person-template').content.firstElementChild.cloneNode(true);
  node.dataset.testid = 'capacity-' + name;
  node.dataset.person = name;
  node.querySelector('h3').textContent = name;
  node.querySelector('.avatar').textContent = name[0];
  document.querySelector('.capacity-band').append(node);
  personNodes.set(name, node);
}

function announce(message) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  noticeTimer = setTimeout(() => { byId('notice').textContent = ''; }, 5000);
}

function storageError(error) {
  if (error instanceof DOMException) {
    return 'Device storage is unavailable or full. Check your browser storage settings and try again.';
  }
  return error.message;
}

function showStorageError(error) {
  byId('storage-alert').textContent = storageError(error);
  byId('storage-alert').hidden = false;
}

function reloadLedger() {
  try {
    tasks = loadLedger(window.localStorage);
    byId('storage-alert').hidden = true;
    return true;
  } catch (error) {
    showStorageError(error);
    return false;
  }
}

function showCapacity(node, { load, capacity, overloaded, balance }, freeWord) {
  node.dataset.load = String(load);
  node.dataset.capacity = String(capacity);
  node.dataset.overloaded = String(overloaded);
  const label = node.querySelector('.balance');
  if (overloaded) label.textContent = balance + ' h over capacity';
  else if (balance === '0') label.textContent = 'At capacity';
  else label.textContent = balance + ' h ' + freeWord;
}

function renderCapacity(weekTasks) {
  const team = capacityForWeek(weekTasks);
  byId('team-load').textContent = team.load;
  showCapacity(byId('team-capacity'), team, 'available');
  for (const person of team.people) {
    const node = personNodes.get(person.name);
    node.querySelector('.person-hours strong').textContent = person.load;
    node.querySelector('.person-hours span').textContent = '/ ' + person.capacity + ' h';
    node.querySelector('.meter > div').style.width = Math.min(100, Number(person.load) / person.capacity * 100) + '%';
    showCapacity(node, person, 'free');
  }
}

function newCard(task) {
  const node = byId('task-template').content.firstElementChild.cloneNode(true);
  node.dataset.taskId = task.id;
  node.classList.toggle('editing', task.id === editing?.id);
  node.querySelector('.task-title').textContent = task.title;
  const person = node.querySelector('.task-person');
  person.textContent = task.assignee;
  person.dataset.person = task.assignee;
  node.querySelector('.task-estimate').textContent = task.estimate + ' h';
  const status = node.querySelector('.task-status');
  status.textContent = task.status[0].toUpperCase() + task.status.slice(1);
  status.dataset.status = task.status;
  for (const [button, verb] of [[node.querySelector('[data-testid="edit-task"]'), 'Edit'], [node.querySelector('[data-testid="delete-task"]'), 'Delete']]) {
    button.setAttribute('aria-label', verb + ' ' + task.title);
    button.title = verb + ' task';
  }
  return node;
}

function renderList(weekTasks = tasksForWeek(tasks, selectedWeek)) {
  const visible = filterTasks(weekTasks, {
    query: byId('search').value,
    assignee: byId('filter-assignee').value,
    status: byId('filter-status').value
  });
  list.replaceChildren(...visible.map(newCard));
  byId('empty-state').hidden = visible.length > 0;
  byId('empty-title').textContent = weekTasks.length ? 'No matching tasks' : 'No tasks this week';
  byId('empty-help').textContent = weekTasks.length
    ? 'Clear filters to see all tasks for this week.'
    : 'Choose New task to plan the week’s first assignment.';
  const count = visible.length === weekTasks.length ? visible.length : visible.length + ' of ' + weekTasks.length;
  byId('result-count').textContent = 'Showing ' + count + (weekTasks.length === 1 ? ' task' : ' tasks');
}

function renderWeek() {
  const bounds = weekBounds(selectedWeek);
  byId('date-range').textContent = dateFormat.formatRange(bounds.start, bounds.end);
  const weekTasks = tasksForWeek(tasks, selectedWeek);
  renderCapacity(weekTasks);
  renderList(weekTasks);
}

function readDraft() {
  return Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]));
}

function fillDraft(draft) {
  for (const [key, input] of Object.entries(fields)) input.value = draft[key];
}

function clearError() {
  errorBox.hidden = true;
  errorBox.textContent = '';
  for (const input of Object.values(fields)) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
}

function showFormError(error) {
  clearError();
  errorBox.textContent = storageError(error);
  errorBox.hidden = false;
  if (error instanceof FieldError) {
    const input = fields[error.field];
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', errorBox.id);
    input.focus();
  }
}

function addMode() {
  editing = null;
  clearError();
  fillDraft(savedAddDraft ?? { title: '', assignee: 'Alex', week: selectedWeek, estimate: '', status: 'planned' });
  dirty = Boolean(savedAddDraft);
  savedAddDraft = null;
  byId('editor-title').textContent = 'New task';
  byId('save-task').querySelector('span').textContent = 'Add task';
  byId('save-task').querySelector('use').setAttribute('href', '#i-plus');
  byId('cancel-edit').hidden = true;
}

function editMode(task) {
  if (editing && sameTaskVersion(task, editing)) {
    fields.title.focus();
    return;
  }
  if (!editing && dirty) savedAddDraft = readDraft();
  editing = task;
  clearError();
  fillDraft(task);
  byId('editor-title').textContent = 'Edit task';
  byId('save-task').querySelector('span').textContent = 'Save changes';
  byId('save-task').querySelector('use').setAttribute('href', '#i-check');
  byId('cancel-edit').hidden = false;
  renderList();
  fields.title.focus();
}

function editButtonFor(id) {
  return Array.from(list.children).find(node => node.dataset.taskId === id)?.querySelector('[data-testid="edit-task"]');
}

async function write(update) {
  // Re-read under an origin-wide lock when available, including for deletion.
  const persist = () => updateLedger(window.localStorage, update);
  const next = navigator.locks ? await navigator.locks.request(STORAGE_KEY, persist) : persist();
  tasks = next;
  byId('storage-alert').hidden = true;
}

form.addEventListener('input', event => {
  dirty = true;
  if (event.target.hasAttribute('aria-invalid')) clearError();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (writing) return;
  clearError();
  let draft;
  try {
    draft = validateTask(readDraft());
  } catch (error) {
    showFormError(error);
    return;
  }
  const original = editing;
  writing = true;
  form.inert = true;
  try {
    await write(current => saveTask(current, draft, original));
    addMode();
    renderWeek();
    announce('“' + draft.title + '” ' + (original ? 'updated' : 'added') + ' for ' + draft.week + '.');
  } catch (error) {
    showFormError(error);
    return;
  } finally {
    writing = false;
    form.inert = false;
  }
  (editButtonFor(original?.id) ?? fields.title).focus();
});

byId('cancel-edit').addEventListener('click', () => {
  const id = editing?.id;
  addMode();
  renderList();
  (editButtonFor(id) ?? byId('new-task')).focus();
});

byId('new-task').addEventListener('click', () => {
  if (writing) return;
  if (editing) {
    addMode();
    renderList();
  }
  fields.title.focus();
});

list.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || writing) return;
  const card = button.closest('[data-task-id]');
  const task = tasks.find(item => item.id === card.dataset.taskId);
  if (!task) return;
  if (button.dataset.testid === 'edit-task') {
    editMode(task);
    return;
  }
  if (!window.confirm('Delete “' + task.title + '” from ' + task.week + '?')) {
    button.focus();
    return;
  }
  const neighbor = card.nextElementSibling ?? card.previousElementSibling;
  writing = true;
  try {
    await write(current => deleteTask(current, task));
    if (editing?.id === task.id) addMode();
    renderWeek();
    announce('“' + task.title + '” deleted.');
    (editButtonFor(neighbor?.dataset.taskId) ?? byId('new-task')).focus();
  } catch (error) {
    showStorageError(error);
  } finally {
    writing = false;
  }
});

function changeWeek() {
  if (!weekBounds(viewWeek.value) || viewWeek.value === selectedWeek) return;
  selectedWeek = viewWeek.value;
  if (!editing && !dirty) fields.week.value = selectedWeek;
  renderWeek();
}
viewWeek.addEventListener('input', changeWeek);
viewWeek.addEventListener('change', changeWeek);
viewWeek.addEventListener('blur', () => {
  if (!weekBounds(viewWeek.value)) viewWeek.value = selectedWeek;
});

byId('search').addEventListener('input', () => renderList());
for (const id of ['filter-status', 'filter-assignee']) byId(id).addEventListener('change', () => renderList());
byId('clear-filters').addEventListener('click', () => {
  byId('search').value = '';
  byId('filter-status').value = 'all';
  byId('filter-assignee').value = 'all';
  renderList();
});

byId('export').addEventListener('click', () => {
  if (!reloadLedger()) return;
  renderWeek();
  const blob = new Blob([weekCsv(tasks, selectedWeek)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'weekcraft-' + selectedWeek + '.csv';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});

window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) {
    reloadLedger();
    renderWeek();
  }
});

viewWeek.value = DEFAULT_WEEK;
reloadLedger();
addMode();
renderWeek();
