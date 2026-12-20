import {
  DEFAULT_WEEK, ROSTER, TASK_KEY, VIEW_KEY, capacityFor, csvForWeek, dateRange,
  forWeek, matchingTasks, shiftWeek, taskStore, validateTask, weekStart
} from './planner.js';

const el = id => document.getElementById(id);
const copyTemplate = id => el(id).content.firstElementChild.cloneNode(true);
const form = el('task-form');
const fields = Object.fromEntries(['title', 'assignee', 'status', 'week', 'estimate']
  .map(name => [name, form.elements.namedItem(name)]));
const search = el('search-input');
const assigneeFilter = el('filter-assignee');
const statusFilter = el('filter-status');
const weekControl = el('view-week');
const list = el('task-list');
const editButtons = new Map();
const cells = new Map();
const store = taskStore({
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value)
});

let tasks = [];
let selectedWeek = DEFAULT_WEEK;
let editingId = null;
let addDraft = null;
let draftChanged = false;
let showValidation = false;
let writePending = false;
let canRead = false;
let feedbackTimer;

function announce(message) {
  clearTimeout(feedbackTimer);
  el('feedback').textContent = message;
  feedbackTimer = setTimeout(() => { el('feedback').textContent = ''; }, 5500);
}

function workspaceError(message = '') {
  const box = el('workspace-error');
  box.textContent = message;
  box.hidden = !message;
}

function readTasks() {
  try {
    tasks = store.read();
    canRead = true;
    workspaceError();
  } catch (error) {
    canRead = false;
    workspaceError(storageMessage(error));
  }
}

function storageMessage(error) {
  if (error.name === 'QuotaExceededError') return 'Device storage is full. Your changes could not be saved.';
  if (error.name === 'SecurityError') return 'Allow local storage for this site to read and save tasks.';
  return error.message || 'Could not access the task list on this device.';
}

function selectedTasks() {
  return forWeek(tasks, selectedWeek);
}

function filters() {
  return { search: search.value, assignee: assigneeFilter.value, status: statusFilter.value };
}

function createCapacityCells() {
  const band = document.querySelector('.capacity-band');
  for (const [name, capacity] of Object.entries(ROSTER)) {
    const cell = copyTemplate('person-template');
    cell.dataset.testid = 'capacity-' + name;
    cell.dataset.person = name;
    cell.querySelector('.avatar').textContent = name[0];
    cell.querySelector('.person-name').textContent = name;
    cell.querySelector('.limit').textContent = capacity + ' h';
    band.append(cell);
    cells.set(name, cell);
  }
}

function displayHours(exact) {
  if (exact.length <= 20) return exact;
  // Keep long decimal sums readable in the capacity band.
  return '≈' + Number(Number(exact).toPrecision(6));
}

function updateCell(cell, { load, loadText, capacity, freeText, overloaded }, isTeam = false) {
  cell.dataset.load = loadText;
  cell.dataset.capacity = String(capacity);
  cell.dataset.overloaded = String(overloaded);
  const loadLabel = cell.querySelector('.load');
  loadLabel.textContent = displayHours(loadText);
  loadLabel.title = loadText + ' h';
  cell.querySelector('.meter i').style.width = Math.min(100, load / capacity * 100) + '%';
  const remaining = overloaded ? freeText.slice(1) : freeText;
  const description = overloaded ? ' h over capacity' : isTeam ? ' h available' : ' h free';
  const availability = cell.querySelector('.availability');
  availability.textContent = remaining === '0' ? 'At capacity' : displayHours(remaining) + description;
  availability.title = remaining === '0' ? 'At capacity' : remaining + description;
}

function renderCapacity() {
  const summary = capacityFor(selectedTasks());
  for (const person of summary.people) updateCell(cells.get(person.name), person);
  updateCell(el('team-capacity'), summary, true);
}

function renderCard(task) {
  const card = copyTemplate('task-template');
  card.dataset.taskId = task.id;
  card.dataset.person = task.assignee;
  const child = name => card.querySelector('[data-testid="' + name + '"]');
  child('task-title').textContent = task.title;
  child('task-assignee').textContent = task.assignee;
  card.querySelector('.avatar').textContent = task.assignee[0];
  child('task-estimate').textContent = task.estimate + ' h';
  const badge = child('task-status');
  badge.textContent = task.status[0].toUpperCase() + task.status.slice(1);
  badge.dataset.status = task.status;
  const edit = child('edit-task');
  edit.setAttribute('aria-label', 'Edit ' + task.title);
  edit.addEventListener('click', () => openEditor(task));
  editButtons.set(task.id, edit);
  const remove = child('delete-task');
  remove.setAttribute('aria-label', 'Delete ' + task.title);
  remove.addEventListener('click', () => removeTask(task));
  return card;
}

function renderList() {
  const weekly = selectedTasks();
  const filter = filters();
  const visible = matchingTasks(weekly, filter);
  const filtered = filter.search.trim() || filter.assignee !== 'all' || filter.status !== 'all';
  editButtons.clear();
  const fragment = document.createDocumentFragment();
  for (const task of visible) fragment.append(renderCard(task));
  list.replaceChildren(fragment);
  const count = el('task-count');
  count.textContent = filtered ? visible.length + ' / ' + weekly.length : String(weekly.length);
  count.setAttribute('aria-label', visible.length + ' visible out of ' + weekly.length + ' weekly tasks');
  el('empty-state').hidden = visible.length > 0;
  el('add-shortcut').hidden = visible.length === 0;
  if (visible.length) return;
  const noMatches = weekly.length > 0;
  el('empty-title').textContent = !canRead ? 'Task list unavailable' : noMatches
    ? 'No tasks match these filters' : 'No tasks for this week';
  el('empty-help').textContent = !canRead ? 'Check the storage message above.' : noMatches
    ? 'Clear the filters to see all tasks for this week.' : 'Add your first task to start planning the week.';
  el('empty-add').hidden = noMatches || !canRead;
}

function renderWeek() {
  weekControl.value = selectedWeek;
  el('date-range').textContent = dateRange(selectedWeek);
  renderCapacity();
  renderList();
}

function changeWeek(value) {
  if (!weekStart(value) || value === selectedWeek) return;
  selectedWeek = value;
  if (!editingId && !draftChanged) fields.week.value = value;
  try {
    window.localStorage.setItem(VIEW_KEY, value);
  } catch {
    // The current view still works when the preference cannot be persisted.
  }
  renderWeek();
}

function readDraft() {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value]));
}

function fillForm(values) {
  for (const [name, field] of Object.entries(fields)) field.value = values[name];
}

function displayErrors(errors) {
  const box = el('validation-error');
  box.replaceChildren();
  for (const [name, field] of Object.entries(fields)) {
    if (errors[name]) {
      const message = document.createElement('p');
      message.id = name + '-error';
      message.textContent = errors[name];
      box.append(message);
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', message.id);
    } else {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }
  box.hidden = !box.childElementCount;
}

function setEditorMode(id) {
  editingId = id;
  draftChanged = false;
  showValidation = false;
  displayErrors({});
  el('editor-heading').textContent = id ? 'Edit task' : 'Add task';
  el('save-task').querySelector('span').textContent = id ? 'Save changes' : 'Save task';
  el('cancel-edit').hidden = !id;
  for (const icon of ['editor-icon', 'save-icon']) {
    el(icon).setAttribute('href', 'icons.svg#' + (id ? 'edit' : 'plus'));
  }
}

function openAddForm() {
  form.reset();
  setEditorMode(null);
  if (addDraft) {
    fillForm(addDraft.values);
    draftChanged = addDraft.changed;
    showValidation = addDraft.showValidation;
    if (showValidation) displayErrors(validateTask(addDraft.values).errors);
    addDraft = null;
  }
  if (!draftChanged) fields.week.value = selectedWeek;
}

function openEditor(task) {
  if (editingId === task.id) {
    fields.title.focus();
    return;
  }
  if (editingId === null) {
    const values = readDraft();
    addDraft = { values, changed: draftChanged || values.week !== selectedWeek, showValidation };
  }
  setEditorMode(task.id);
  fillForm(task);
  fields.title.focus();
}

function focusAfterListChange(id) {
  const button = editButtons.get(id) || editButtons.values().next().value;
  if (button) button.focus();
  else if (!el('empty-add').hidden) el('empty-add').focus();
  else fields.title.focus();
}

async function writeTasks(operation) {
  if (writePending) return null;
  writePending = true;
  el('save-task').disabled = true;
  try {
    // Serialize read/modify/write across this origin's tabs when Web Locks are available.
    const result = navigator.locks
      ? await navigator.locks.request(TASK_KEY, operation) : operation();
    workspaceError();
    canRead = true;
    return result;
  } catch (error) {
    const message = storageMessage(error);
    workspaceError(message);
    announce(message);
    return null;
  } finally {
    writePending = false;
    el('save-task').disabled = false;
  }
}

async function saveTask(event) {
  event.preventDefault();
  const { errors, value } = validateTask(readDraft());
  displayErrors(errors);
  if (Object.keys(errors).length) {
    showValidation = true;
    fields[Object.keys(errors)[0]].focus();
    return;
  }
  const id = editingId;
  const result = await writeTasks(() => store.save(value, id));
  if (!result) return;
  tasks = result.tasks;
  openAddForm();
  renderCapacity();
  renderList();
  let message = id ? 'Task updated.' : 'Task added.';
  if (value.week !== selectedWeek) message += ' Saved in ' + value.week + '.';
  else if (!matchingTasks([value], filters()).length) message += ' Hidden by the current filters.';
  announce(message);
  if (id && editButtons.has(id)) editButtons.get(id).focus();
  else fields.title.focus();
}

async function removeTask(task) {
  if (!window.confirm('Delete “' + task.title + '”?')) return;
  const remaining = await writeTasks(() => store.remove(task.id));
  if (!remaining) return;
  tasks = remaining;
  if (editingId === task.id) openAddForm();
  renderCapacity();
  renderList();
  announce('Task deleted.');
  focusAfterListChange();
}

function exportWeek() {
  if (!canRead) return;
  const blob = new Blob([csvForWeek(tasks, selectedWeek)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'weekcraft-' + selectedWeek + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const count = selectedTasks().length;
  announce('Exported ' + count + (count === 1 ? ' task' : ' tasks') + ' for ' + selectedWeek + '.');
}

form.addEventListener('submit', saveTask);
form.addEventListener('input', () => {
  draftChanged = true;
  if (showValidation) displayErrors(validateTask(readDraft()).errors);
});
el('cancel-edit').addEventListener('click', () => {
  const id = editingId;
  openAddForm();
  focusAfterListChange(id);
  announce('Edit cancelled.');
});
for (const link of [el('empty-add'), el('list-add')]) {
  link.addEventListener('click', event => {
    event.preventDefault();
    if (editingId) openAddForm();
    fields.title.focus();
  });
}
weekControl.addEventListener('input', () => changeWeek(weekControl.value));
weekControl.addEventListener('change', () => changeWeek(weekControl.value));
weekControl.addEventListener('blur', () => {
  if (!weekStart(weekControl.value)) {
    weekControl.value = selectedWeek;
    announce('Choose a valid planning week. Showing ' + selectedWeek + '.');
  }
});
el('previous-week').addEventListener('click', () => changeWeek(shiftWeek(selectedWeek, -1)));
el('next-week').addEventListener('click', () => changeWeek(shiftWeek(selectedWeek, 1)));
search.addEventListener('input', renderList);
assigneeFilter.addEventListener('change', renderList);
statusFilter.addEventListener('change', renderList);
el('clear-filters').addEventListener('click', () => {
  search.value = '';
  assigneeFilter.value = 'all';
  statusFilter.value = 'all';
  renderList();
});
el('export-csv').addEventListener('click', exportWeek);
window.addEventListener('storage', event => {
  if (event.key === TASK_KEY || event.key === null) {
    readTasks();
    renderCapacity();
    renderList();
  }
});

try {
  const view = window.localStorage.getItem(VIEW_KEY);
  if (weekStart(view)) selectedWeek = view;
} catch {
  // readTasks reports storage access failures in the workspace.
}
readTasks();
createCapacityCells();
openAddForm();
renderWeek();
