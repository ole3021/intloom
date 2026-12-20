import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, readTasks, saveTask, deleteTask, validWeek,
  weekDates, tasksInWeek, filterTasks, weeklyCapacity, weekCsv
} from './planner.js';

const byId = id => document.getElementById(id);
const form = byId('task-form');
const fields = form.elements;
const search = byId('search');
const assigneeFilter = byId('filter-assignee');
const statusFilter = byId('filter-status');
const weekPicker = byId('view-week');
const errorBox = byId('validation-error');
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'
});

let tasks = [];
let selectedWeek = DEFAULT_WEEK;
let editId = null;
let addDraft = null;
let readError = '';
let noticeTimer;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

function fromTemplate(name) {
  return byId(name + '-template').content.firstElementChild.cloneNode(true);
}

function announce(message) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  noticeTimer = setTimeout(() => { byId('notice').textContent = ''; }, 5100);
}

function setStorageState(label) {
  byId('storage-label').textContent = label || 'Saved locally';
  byId('storage-indicator').classList.toggle('has-error', Boolean(label));
}

function storageMessage(error) {
  if (error.name === 'QuotaExceededError') return 'Browser storage is full. Free up space and try again.';
  if (error.name === 'SecurityError') return 'Allow local storage for this site, then try again.';
  return error.message || 'Could not access local storage. Check your browser settings and try again.';
}

function refreshStorage() {
  try {
    tasks = readTasks(window.localStorage);
    readError = '';
    setStorageState('');
  } catch (error) {
    readError = storageMessage(error);
    setStorageState('Storage unavailable');
  }
  renderWeek();
}

function renderCapacity(weekly) {
  const { people, team } = weeklyCapacity(weekly);
  const cells = [team, ...people].map(person => {
    const isTeam = !person.name;
    const cell = fromTemplate(isTeam ? 'team' : 'person');
    const percent = Number(person.load) * 100 / person.capacity;
    if (isTeam) {
      const badge = cell.querySelector('.percent');
      badge.textContent = Math.round(percent) + '%';
      badge.title = 'Team capacity used';
    } else {
      cell.dataset.testid = 'capacity-' + person.name;
      cell.querySelector('h2').textContent = person.name;
      const avatar = cell.querySelector('.avatar');
      avatar.textContent = person.name[0];
      avatar.classList.add(person.name.toLowerCase());
    }
    cell.dataset.load = person.load;
    cell.dataset.capacity = String(person.capacity);
    cell.dataset.overloaded = String(person.overloaded);
    cell.querySelector('strong').textContent = person.load;
    cell.querySelector('.denominator').textContent = '/ ' + person.capacity + ' h';
    cell.querySelector('.reading').classList.toggle('long-reading', person.load.length > 7);
    cell.querySelector('.track span').style.width = Math.min(100, percent) + '%';
    let balance = person.remaining + ' h available';
    if (person.overloaded) balance = 'Over by ' + person.remaining + ' h';
    else if (person.remaining === '0') balance = 'At capacity';
    cell.querySelector('.balance').textContent = balance;
    return cell;
  });
  byId('capacities').replaceChildren(...cells);
}

function renderTask(task) {
  const row = fromTemplate('task');
  row.dataset.taskId = task.id;
  row.classList.toggle('is-editing', task.id === editId);
  row.querySelector('.task-title').textContent = task.title;
  row.querySelector('.person-name').textContent = task.assignee;
  const avatar = row.querySelector('.avatar');
  avatar.textContent = task.assignee[0];
  avatar.classList.add(task.assignee.toLowerCase());
  const status = row.querySelector('.status-pill');
  status.classList.add(task.status);
  status.textContent = task.status[0].toUpperCase() + task.status.slice(1);
  row.querySelector('.hours').textContent = task.estimate + ' h';
  for (const action of ['edit', 'delete']) {
    const button = row.querySelector('.' + action);
    const verb = action === 'edit' ? 'Edit' : 'Delete';
    button.setAttribute('aria-label', verb + ' ' + task.title);
    button.title = verb + ' task';
  }
  return row;
}

function clearFilters() {
  search.value = '';
  assigneeFilter.value = 'all';
  statusFilter.value = 'all';
  renderList();
}

function emptyState(kind) {
  const box = node('div', 'empty');
  if (kind === 'empty') {
    const image = node('img', 'empty-art');
    image.src = './empty-week.svg';
    image.alt = '';
    image.width = 200;
    image.height = 126;
    const jump = node('button', 'text-action empty-form-shortcut', editId ? 'Continue editing' : 'Add first task');
    jump.type = 'button';
    jump.append(icon('arrow'));
    jump.addEventListener('click', () => fields.title.focus());
    box.append(image, node('h3', '', 'No tasks this week'), node('p', '', 'Add your first task to start planning the week.'), jump);
  } else {
    const emblem = node('span', 'filter-emblem');
    emblem.append(icon(kind === 'error' ? 'info' : 'search'));
    box.append(emblem);
    if (kind === 'error') {
      box.append(node('h3', '', 'Unable to load tasks'), node('p', '', readError));
      const retry = node('button', 'text-action', 'Try again');
      retry.type = 'button';
      retry.addEventListener('click', refreshStorage);
      box.append(retry);
    } else {
      box.append(node('h3', '', 'No matching tasks'), node('p', '', 'Change your search or clear the filters to see more tasks.'));
    }
  }
  return box;
}

function renderList(weekly = tasksInWeek(tasks, selectedWeek)) {
  const visible = filterTasks(weekly, { search: search.value, assignee: assigneeFilter.value, status: statusFilter.value });
  const content = byId('list-content');
  byId('result-count').textContent = readError ? '' : visible.length + ' of ' + weekly.length + (weekly.length === 1 ? ' task' : ' tasks');
  byId('jump-form').hidden = Boolean(readError);
  byId('jump-form').lastElementChild.textContent = editId ? 'Continue editing' : 'Add task';
  if (readError || !visible.length) {
    content.replaceChildren(emptyState(readError ? 'error' : weekly.length ? 'filtered' : 'empty'));
    return;
  }
  const headings = node('div', 'column-head task-columns');
  headings.setAttribute('aria-hidden', 'true');
  for (const label of ['Task', 'Assignee', 'Status', 'Hours', 'Actions']) headings.append(node('span', '', label));
  const list = node('ul', 'tasks');
  list.setAttribute('aria-label', 'Tasks in the selected week');
  list.append(...visible.map(renderTask));
  content.replaceChildren(headings, list);
}

function renderWeek() {
  const weekly = tasksInWeek(tasks, selectedWeek);
  const [start, end] = weekDates(selectedWeek);
  byId('date-range').textContent = dateFormat.formatRange(start, end);
  byId('export').disabled = Boolean(readError);
  byId('capacities').hidden = Boolean(readError);
  renderCapacity(weekly);
  renderList(weekly);
}

function clearError() {
  errorBox.hidden = true;
  errorBox.textContent = '';
  for (const field of form.querySelectorAll('[aria-invalid]')) {
    field.removeAttribute('aria-invalid');
    if (field.name === 'estimate') field.setAttribute('aria-describedby', 'estimate-unit');
    else field.removeAttribute('aria-describedby');
  }
}

function showError(message, field) {
  clearError();
  errorBox.textContent = message;
  errorBox.hidden = false;
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', field.name === 'estimate' ? 'estimate-unit validation-error' : 'validation-error');
    field.focus();
  }
}

function setEditMode(id) {
  editId = id;
  byId('form-heading').textContent = id ? 'Edit task' : 'Add task';
  byId('save-label').textContent = id ? 'Save changes' : 'Add task';
  byId('save-icon').setAttribute('href', id ? '#i-check' : '#i-plus');
  byId('cancel').hidden = !id;
  clearError();
}

function readDraft() {
  return Object.fromEntries(new FormData(form));
}

function readUnfinishedAddDraft() {
  const draft = readDraft();
  const pristine = draft.title === '' && draft.estimate === '' && draft.week === selectedWeek
    && draft.assignee === 'Alex' && draft.status === 'planned';
  return pristine ? null : draft;
}

function fillDraft(draft) {
  for (const name of ['title', 'assignee', 'week', 'estimate', 'status']) fields.namedItem(name).value = draft[name];
}

function startEdit(task) {
  if (editId !== task.id) {
    if (!editId) addDraft = readUnfinishedAddDraft();
    setEditMode(task.id);
    fillDraft(task);
    renderList();
  }
  fields.title.focus();
}

function finishForm() {
  setEditMode(null);
  if (addDraft) {
    fillDraft(addDraft);
    addDraft = null;
  } else {
    form.reset();
    fields.week.value = selectedWeek;
  }
}

function focusRow(id) {
  const row = Array.from(document.querySelectorAll('[data-task-id]')).find(element => element.dataset.taskId === id);
  (row?.querySelector('.edit') || byId('list-title')).focus();
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const editing = Boolean(editId);
  const oldWeek = tasks.find(task => task.id === editId)?.week;
  try {
    const saved = saveTask(window.localStorage, readDraft(), editId);
    tasks = saved.tasks;
    readError = '';
    setStorageState('');
    finishForm();
    renderWeek();
    let message = editing ? 'Changes saved' : 'Task added';
    if (editing && oldWeek !== saved.task.week) message = 'Task moved';
    announce(message + ' · ' + saved.task.week + '.');
    if (editing) focusRow(saved.task.id);
    else fields.title.focus();
  } catch (error) {
    if (error instanceof FieldError) showError(error.message, fields.namedItem(error.field));
    else {
      setStorageState('Changes unsaved');
      showError(storageMessage(error));
    }
  }
});

form.addEventListener('input', event => {
  if (event.target.hasAttribute('aria-invalid')) clearError();
});

byId('cancel').addEventListener('click', () => {
  const originalId = editId;
  finishForm();
  renderList();
  focusRow(originalId);
  announce('Edit cancelled.');
});

byId('list-content').addEventListener('click', event => {
  const row = event.target.closest('[data-task-id]');
  const button = event.target.closest('button');
  if (!row || !button) return;
  const task = tasks.find(item => item.id === row.dataset.taskId);
  if (!task) return;
  if (button.classList.contains('edit')) {
    startEdit(task);
  } else if (button.classList.contains('delete') && window.confirm('Delete “' + task.title + '”?')) {
    const nextId = row.nextElementSibling?.dataset.taskId ?? row.previousElementSibling?.dataset.taskId;
    try {
      tasks = deleteTask(window.localStorage, task.id);
      setStorageState('');
      if (editId === task.id) finishForm();
      renderWeek();
      focusRow(nextId);
      announce('Task deleted.');
    } catch (error) {
      setStorageState('Changes unsaved');
      announce(storageMessage(error));
    }
  }
});

function changeWeek() {
  if (!validWeek(weekPicker.value) || selectedWeek === weekPicker.value) return;
  if (!editId && !readUnfinishedAddDraft()) fields.week.value = weekPicker.value;
  selectedWeek = weekPicker.value;
  renderWeek();
}

weekPicker.addEventListener('input', changeWeek);
weekPicker.addEventListener('change', changeWeek);
weekPicker.addEventListener('blur', () => {
  if (!validWeek(weekPicker.value)) {
    weekPicker.value = selectedWeek;
    announce('Choose a valid week. Still viewing ' + selectedWeek + '.');
  }
});
search.addEventListener('input', () => renderList());
assigneeFilter.addEventListener('change', () => renderList());
statusFilter.addEventListener('change', () => renderList());
byId('clear').addEventListener('click', clearFilters);
byId('jump-form').addEventListener('click', () => fields.title.focus());

byId('export').addEventListener('click', () => {
  const csv = weekCsv(tasks, selectedWeek);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = node('a');
  link.href = url;
  link.download = 'weekcraft-' + selectedWeek + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  const count = tasksInWeek(tasks, selectedWeek).length;
  announce('Exported ' + count + (count === 1 ? ' task' : ' tasks') + ' for ' + selectedWeek + '.');
});

window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) refreshStorage();
});
weekPicker.value = selectedWeek;
fields.week.value = selectedWeek;
refreshStorage();
