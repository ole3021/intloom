import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, changeTask, filterTasks, forWeek, readTasks,
  shiftWeek, validateTask, weekRange, weekStart, weeklyCSV, weeklyCapacity,
} from './planner.js';

const byId = id => document.getElementById(id);
const hook = (name, root = document) => root.querySelector('[data-testid="' + name + '"]');
const form = byId('task-form');
const titleInput = byId('title');
const list = byId('task-list');
const viewWeek = byId('view-week');
const search = byId('search');
const ownerFilter = byId('owner-filter');
const statusFilter = byId('status-filter');
const errorBox = byId('validation-error');
const save = hook('save-task');
const cancel = hook('cancel-edit');

let selectedWeek = DEFAULT_WEEK;
let tasks = [];
let editingTask = null;
const editDrafts = new Map();
let addDraft = null;
let noticeTimer;
let writing = false;

function announce(message) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  noticeTimer = setTimeout(() => { byId('notice').textContent = ''; }, 4800);
}

function storageError(error) {
  if (error.name === 'QuotaExceededError') return 'Browser storage is full. Free up space and try saving again.';
  if (error.name === 'SecurityError') return 'Browser storage is unavailable. Allow local storage for this page, then try again.';
  return error.message || 'Could not access saved tasks. Check browser storage and try again.';
}

function refreshFromStorage() {
  try {
    tasks = readTasks(window.localStorage);
    byId('storage-warning').hidden = true;
  } catch (error) {
    byId('storage-warning').textContent = storageError(error);
    byId('storage-warning').hidden = false;
  }
  renderWeek();
}

function template(id) {
  return byId(id).content.firstElementChild.cloneNode(true);
}

function renderCapacity(weekly) {
  const summary = weeklyCapacity(weekly);
  const team = hook('team-capacity');
  Object.assign(team.dataset, { load: summary.load, capacity: summary.capacity });
  byId('team-load').textContent = summary.load;
  team.querySelector('.team-total b').textContent = summary.capacity;
  const people = summary.people.map(({ name, capacity, load, overloaded, balance }) => {
    const person = template('person-template');
    Object.assign(person.dataset, { person: name, testid: 'capacity-' + name, load, capacity, overloaded });
    person.querySelector('.avatar').textContent = name[0];
    person.querySelector('.name').textContent = name;
    person.querySelector('.person-hours strong').textContent = load;
    person.querySelector('.person-hours span').textContent = capacity;
    person.querySelector('.person-hours').setAttribute('aria-label', load + ' hours booked of ' + capacity + ' hours');
    person.style.setProperty('--used', Math.min(100, 100 * Number(load) / capacity) + '%');
    const available = balance === '0' ? 'At capacity' : balance + ' h available';
    person.querySelector('.balance').textContent = overloaded ? balance.slice(1) + ' h over capacity' : available;
    return person;
  });
  byId('people').replaceChildren(...people);
}

function taskCard(task) {
  const card = template('task-template');
  card.dataset.taskId = task.id;
  card.dataset.person = task.assignee;
  hook('task-title', card).textContent = task.title;
  card.querySelector('.avatar').textContent = task.assignee[0];
  hook('task-assignee', card).textContent = task.assignee;
  hook('task-estimate', card).textContent = task.estimate + ' h';
  const status = hook('task-status', card);
  status.dataset.status = task.status;
  status.textContent = task.status[0].toUpperCase() + task.status.slice(1);
  hook('edit-task', card).setAttribute('aria-label', 'Edit ' + task.title);
  hook('delete-task', card).setAttribute('aria-label', 'Delete ' + task.title);
  return card;
}

function renderList(weekly = forWeek(tasks, selectedWeek)) {
  const visible = filterTasks(weekly, { search: search.value, assignee: ownerFilter.value, status: statusFilter.value });
  list.replaceChildren(...visible.map(taskCard));
  byId('task-count').textContent = visible.length === weekly.length ? String(weekly.length) : visible.length + ' of ' + weekly.length;
  byId('empty').hidden = visible.length !== 0;
  byId('empty-title').textContent = weekly.length ? 'No matching tasks' : 'No tasks this week';
  byId('empty-help').textContent = weekly.length
    ? 'Clear the filters to see all tasks for this week.'
    : 'Add the first task to start planning your team’s week.';
  byId('empty-action').querySelector('span').textContent = weekly.length ? 'Clear filters' : editingTask ? 'Continue editing' : 'Add a task';
}

function renderWeek() {
  const weekly = forWeek(tasks, selectedWeek);
  viewWeek.value = selectedWeek;
  byId('week-range').textContent = weekRange(selectedWeek);
  renderCapacity(weekly);
  renderList(weekly);
}

function fields() {
  return Object.fromEntries(new FormData(form));
}

function setFields(values) {
  for (const [key, value] of Object.entries(values)) {
    const control = form.elements.namedItem(key);
    if (control) control.value = value;
  }
}

function clearError() {
  const invalid = form.querySelector('[aria-invalid="true"]');
  if (invalid) {
    invalid.removeAttribute('aria-invalid');
    if (invalid.id === 'estimate') invalid.setAttribute('aria-describedby', 'estimate-help');
    else invalid.removeAttribute('aria-describedby');
  }
  errorBox.textContent = '';
  errorBox.hidden = true;
}

function showError(error) {
  clearError();
  errorBox.textContent = storageError(error);
  errorBox.hidden = false;
  if (error instanceof FieldError) {
    const field = form.elements.namedItem(error.field);
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', errorBox.id);
    field.focus();
  }
}

function displayMode() {
  byId('form-heading').textContent = editingTask ? 'Edit task' : 'Add task';
  save.querySelector('span').textContent = editingTask ? 'Save changes' : 'Add task';
  byId('save-symbol').setAttribute('href', editingTask ? '#i-check' : '#i-plus');
  byId('add-shortcut').querySelector('span').textContent = editingTask ? 'Continue editing' : 'Add task';
  byId('add-shortcut').querySelector('use').setAttribute('href', editingTask ? '#i-pen' : '#i-plus');
  cancel.hidden = !editingTask;
  clearError();
}

function editTask(task) {
  if (editingTask?.id === task.id) {
    titleInput.focus();
    return;
  }
  const current = fields();
  if (!editingTask) addDraft = current;
  else if (Object.entries(current).some(([key, value]) => value !== String(editingTask[key]))) {
    editDrafts.set(editingTask.id, current);
  }
  const draft = editDrafts.get(task.id);
  editingTask = task;
  setFields(draft ?? task);
  editDrafts.delete(task.id);
  displayMode();
  titleInput.focus();
  announce((draft ? 'Resumed your draft for “' : 'Editing “') + task.title + '”.');
}

function resetEditor() {
  editingTask = null;
  form.reset();
  byId('week').value = selectedWeek;
  if (addDraft) setFields(addDraft);
  addDraft = null;
  displayMode();
}

function focusEdit(id) {
  const card = [...list.children].find(element => element.dataset.taskId === id);
  (card ? hook('edit-task', card) : byId('add-shortcut')).focus();
}

function chooseWeek(next) {
  if (!weekStart(next)) {
    viewWeek.value = selectedWeek;
    announce('Choose a valid viewing week.');
    return;
  }
  if (!editingTask && !titleInput.value && !byId('estimate').value && byId('week').value === selectedWeek) {
    byId('week').value = next;
  }
  if (addDraft && !addDraft.title && !addDraft.estimate && addDraft.week === selectedWeek) addDraft.week = next;
  selectedWeek = next;
  renderWeek();
}

function clearFilters() {
  search.value = '';
  ownerFilter.value = 'all';
  statusFilter.value = 'all';
  renderList();
}

async function persist(change) {
  // The lock serializes read/modify/write across tabs on browsers that support it.
  const write = () => changeTask(window.localStorage, change);
  const next = navigator.locks ? await navigator.locks.request(STORAGE_KEY, write) : write();
  tasks = next;
  byId('storage-warning').hidden = true;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (writing) return;
  const id = editingTask?.id;
  try {
    const input = validateTask(fields());
    writing = true;
    save.disabled = true;
    await persist({ action: id ? 'edit' : 'add', id, input });
    resetEditor();
    renderWeek();
    announce((id ? 'Updated' : 'Added') + ' “' + input.title + '” in ' + input.week + '.');
    if (id) focusEdit(id);
    else titleInput.focus();
  } catch (error) {
    showError(error);
  } finally {
    writing = false;
    save.disabled = false;
  }
});

cancel.addEventListener('click', () => {
  if (writing) return;
  const id = editingTask.id;
  resetEditor();
  renderList();
  focusEdit(id);
  announce('Edit cancelled.');
});

list.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || writing) return;
  const id = button.closest('[data-task-id]').dataset.taskId;
  const task = tasks.find(item => item.id === id);
  if (!task) return;
  if (button.dataset.testid === 'edit-task') {
    editTask(task);
    return;
  }
  if (!window.confirm('Delete “' + task.title + '”?')) return;
  const index = [...list.children].indexOf(button.closest('[data-task-id]'));
  try {
    writing = true;
    await persist({ action: 'delete', id });
    editDrafts.delete(id);
    if (editingTask?.id === id) resetEditor();
    renderWeek();
    const neighbor = list.children[Math.min(index, list.children.length - 1)];
    (neighbor ? hook('edit-task', neighbor) : byId('add-shortcut')).focus();
    announce('Deleted “' + task.title + '”.');
  } catch (error) {
    byId('storage-warning').textContent = storageError(error);
    byId('storage-warning').hidden = false;
  } finally {
    writing = false;
  }
});

viewWeek.addEventListener('change', () => chooseWeek(viewWeek.value));
byId('previous-week').addEventListener('click', () => chooseWeek(shiftWeek(selectedWeek, -1)));
byId('next-week').addEventListener('click', () => chooseWeek(shiftWeek(selectedWeek, 1)));
search.addEventListener('input', () => renderList());
ownerFilter.addEventListener('change', () => renderList());
statusFilter.addEventListener('change', () => renderList());
hook('clear-filters').addEventListener('click', clearFilters);
byId('add-shortcut').addEventListener('click', () => titleInput.focus());
byId('empty-action').addEventListener('click', () => {
  if (forWeek(tasks, selectedWeek).length) {
    clearFilters();
    search.focus();
  } else titleInput.focus();
});

form.addEventListener('input', event => {
  if (event.target.hasAttribute('aria-invalid')) clearError();
});

hook('export-csv').addEventListener('click', () => {
  const file = new Blob([weeklyCSV(tasks, selectedWeek)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.setAttribute('download', 'weekcraft-' + selectedWeek + '.csv');
  anchor.href = url;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  announce('Exported tasks for ' + selectedWeek + '.');
});

window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) refreshFromStorage();
});

refreshFromStorage();
