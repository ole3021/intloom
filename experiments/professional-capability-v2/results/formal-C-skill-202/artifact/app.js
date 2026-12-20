import {
  DEFAULT_WEEK, FieldError, exportWeek, filterTasks, shiftWeek, summarizeCapacity,
  tasksInWeek, weekDates, weekStart,
} from './planner.js';
import { STORAGE_KEY, deleteTask, readTasks, saveTask } from './storage.js';

const byId = id => document.getElementById(id);
const form = byId('task-form');
const fields = form.elements;
const list = byId('task-list');
const weekPicker = byId('view-week');
let week = DEFAULT_WEEK;
let tasks = [];
let editingId = null;
let suspendedAddDraft = null;
let suggestedAddWeek = DEFAULT_WEEK;
let writing = false;
let feedbackTimer;

function announce(message) {
  clearTimeout(feedbackTimer);
  byId('feedback').textContent = message;
  feedbackTimer = setTimeout(() => { byId('feedback').textContent = ''; }, 4800);
}

function storageNotice(error) {
  const notice = byId('storage-error');
  let message = error?.message;
  if (error?.name === 'QuotaExceededError') message = 'Device storage is full. Your change could not be saved.';
  if (error?.name === 'SecurityError') message = 'Allow browser storage for this site to load and save tasks.';
  notice.textContent = message || '';
  notice.hidden = !error;
  byId('local-state').classList.toggle('problem', Boolean(error));
  byId('local-state').querySelector('span').textContent = error ? 'Storage issue' : 'On this device';
}

function renderCapacity(weekly) {
  const { team, people } = summarizeCapacity(weekly);
  const panel = byId('team-capacity');
  panel.dataset.load = team.load;
  panel.dataset.capacity = team.capacity;
  byId('team-load').textContent = team.load;
  byId('team-percent').textContent = Math.round(Number(team.load) * 100 / team.capacity) + '% allocated';

  const cards = people.map(person => {
    const card = byId('person-template').content.firstElementChild.cloneNode(true);
    card.dataset.testid = 'capacity-' + person.name;
    card.dataset.person = person.name;
    card.dataset.load = person.load;
    card.dataset.capacity = person.capacity;
    card.dataset.overloaded = String(person.overloaded);
    card.classList.toggle('at-capacity', person.balance === '0');
    card.querySelector('.avatar').textContent = person.name[0];
    card.querySelector('strong').textContent = person.name;
    card.querySelector('.person-hours b').textContent = person.load;
    card.querySelector('.person-hours span').textContent = ' / ' + person.capacity + ' h';
    card.querySelector('.meter i').style.width = Math.min(100, Number(person.load) * 100 / person.capacity) + '%';
    let balance = person.balance + ' h available';
    if (person.balance === '0') balance = 'At capacity';
    if (person.overloaded) balance = 'Over capacity by ' + person.balance.slice(1) + ' h';
    card.querySelector('.person-balance span').textContent = balance;
    return card;
  });
  byId('capacity-strip').replaceChildren(panel, ...cards);
}

function taskCard(task) {
  const card = byId('task-template').content.firstElementChild.cloneNode(true);
  const hook = name => card.querySelector('[data-testid="' + name + '"]');
  card.dataset.taskId = task.id;
  card.dataset.person = task.assignee;
  card.dataset.status = task.status;
  card.dataset.editing = String(task.id === editingId);
  hook('task-title').textContent = task.title;
  hook('task-estimate').textContent = task.estimate + ' h';
  hook('task-assignee').textContent = task.assignee;
  hook('task-status').textContent = task.status[0].toUpperCase() + task.status.slice(1);
  card.querySelector('.avatar').textContent = task.assignee[0];
  for (const action of ['edit', 'delete']) {
    const button = hook(action + '-task');
    const verb = action[0].toUpperCase() + action.slice(1);
    button.title = verb + ' task';
    button.setAttribute('aria-label', verb + ' “' + task.title + '”');
  }
  return card;
}

function renderList(weekly = tasksInWeek(tasks, week)) {
  const filters = {
    search: byId('search').value, assignee: byId('filter-assignee').value, status: byId('filter-status').value,
  };
  const visible = filterTasks(weekly, filters);
  list.replaceChildren(...visible.map(taskCard));
  const filtering = filters.search.trim() || filters.assignee !== 'all' || filters.status !== 'all';
  const count = byId('task-count');
  count.textContent = filtering ? visible.length + ' of ' + weekly.length : String(weekly.length);
  count.setAttribute('aria-label', visible.length + ' of ' + weekly.length + ' tasks visible');
  byId('empty-state').hidden = visible.length > 0;
  byId('empty-heading').textContent = weekly.length ? 'No tasks match these filters' : 'No tasks scheduled for this week';
  byId('empty-help').textContent = weekly.length
    ? 'Use Clear filters to see all tasks for this week.' : 'Add your first task to start planning the week.';
  byId('empty-add').hidden = weekly.length > 0;
  byId('mobile-add').hidden = weekly.length === 0;
  const shortcut = editingId === null ? 'Add a task' : 'Continue editing';
  byId('empty-add').querySelector('span').textContent = shortcut;
  byId('mobile-add').querySelector('span').textContent = shortcut;
}

function renderWeek() {
  const weekly = tasksInWeek(tasks, week);
  weekPicker.value = week;
  byId('week-dates').textContent = weekDates(week);
  byId('export-scope').textContent = 'Download all tasks for ' + week + ', including tasks outside the current filters.';
  byId('prev-week').disabled = !shiftWeek(week, -1);
  byId('next-week').disabled = !shiftWeek(week, 1);
  renderCapacity(weekly);
  renderList(weekly);
}

function suggestAddWeek(next) {
  if (fields.week.value !== suggestedAddWeek) return;
  fields.week.value = next;
  suggestedAddWeek = next;
}

function setWeek(next) {
  if (next === week || !weekStart(next)) return;
  if (editingId === null) suggestAddWeek(next);
  week = next;
  renderWeek();
}

function clearFieldError() {
  for (const control of form.querySelectorAll('[aria-invalid]')) {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
  byId('validation-error').textContent = '';
  byId('validation-error').hidden = true;
}

function showFieldError(error) {
  clearFieldError();
  const control = fields.namedItem(error.field);
  byId('validation-error').textContent = error.message;
  byId('validation-error').hidden = false;
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', 'validation-error');
  control.focus();
}

function readDraft() {
  return Object.fromEntries(new FormData(form));
}

function setEditor(task = null) {
  clearFieldError();
  if (task && editingId === null) suspendedAddDraft = readDraft();
  editingId = task?.id ?? null;
  const values = task ?? suspendedAddDraft;
  if (values) {
    for (const name of ['title', 'assignee', 'week', 'estimate', 'status']) fields.namedItem(name).value = values[name];
  } else {
    form.reset();
    suggestedAddWeek = fields.week.value;
  }
  if (!task) {
    suggestAddWeek(week);
    suspendedAddDraft = null;
  }
  byId('editor-heading').textContent = task ? 'Edit task' : 'Add task';
  byId('save-label').textContent = task ? 'Save changes' : 'Add task';
  byId('cancel-edit').hidden = !task;
  byId('editor-glyph').setAttribute('href', 'icons.svg#' + (task ? 'edit' : 'plus'));
  byId('save-glyph').setAttribute('href', 'icons.svg#' + (task ? 'check' : 'plus'));
}

function focusRow(id) {
  const card = Array.from(list.children).find(row => row.dataset.taskId === id);
  (card?.querySelector('[data-testid="edit-task"]') ?? byId('tasks-heading')).focus();
}

// Cooperating tabs take turns reading and updating the shared collection.
async function write(action, onSuccess) {
  if (writing) return;
  writing = true;
  byId('save-task').disabled = true;
  try {
    const result = navigator.locks
      ? await navigator.locks.request(STORAGE_KEY, async () => action(window.localStorage))
      : action(window.localStorage);
    storageNotice(null);
    onSuccess(result);
  } catch (error) {
    if (error instanceof FieldError) showFieldError(error);
    else storageNotice(error);
  } finally {
    byId('save-task').disabled = false;
    writing = false;
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  clearFieldError();
  const draft = readDraft();
  const id = editingId;
  void write(storage => saveTask(storage, draft, id), result => {
    tasks = result.tasks;
    setEditor();
    renderWeek();
    announce((id === null ? 'Added' : 'Saved') + ' “' + result.task.title + '” in ' + result.task.week + '.');
    if (id !== null) focusRow(id);
    else fields.title.focus();
  });
});
form.addEventListener('input', event => {
  if (event.target.hasAttribute('aria-invalid')) clearFieldError();
});
function chooseTaskWeek() {
  if (editingId === null) suggestedAddWeek = null;
}
fields.week.addEventListener('input', chooseTaskWeek);
fields.week.addEventListener('change', chooseTaskWeek);
byId('cancel-edit').addEventListener('click', () => {
  const id = editingId;
  setEditor();
  renderList();
  focusRow(id);
  announce('Edit cancelled.');
});

list.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const card = button.closest('[data-task-id]');
  const task = tasks.find(record => record.id === card.dataset.taskId);
  if (!task) return;
  if (button.dataset.testid === 'edit-task') {
    if (editingId !== task.id) {
      setEditor(task);
      renderList();
    }
    fields.title.focus();
    return;
  }
  if (!window.confirm('Delete “' + task.title + '”?')) return;
  const nextId = (card.nextElementSibling ?? card.previousElementSibling)?.dataset.taskId;
  void write(storage => deleteTask(storage, task.id), updated => {
    tasks = updated;
    if (editingId === task.id) setEditor();
    renderWeek();
    focusRow(nextId);
    announce('Deleted “' + task.title + '”.');
  });
});

weekPicker.addEventListener('input', () => setWeek(weekPicker.value));
weekPicker.addEventListener('change', () => setWeek(weekPicker.value));
weekPicker.addEventListener('blur', () => { weekPicker.value = week; });
byId('prev-week').addEventListener('click', () => setWeek(shiftWeek(week, -1)));
byId('next-week').addEventListener('click', () => setWeek(shiftWeek(week, 1)));
byId('search').addEventListener('input', () => renderList());
for (const id of ['filter-assignee', 'filter-status']) byId(id).addEventListener('change', () => renderList());
byId('clear-filters').addEventListener('click', () => {
  byId('search').value = '';
  byId('filter-assignee').value = 'all';
  byId('filter-status').value = 'all';
  renderList();
});
for (const id of ['empty-add', 'mobile-add']) byId(id).addEventListener('click', () => fields.title.focus());

byId('export').addEventListener('click', () => {
  const { contents, filename } = exportWeek(tasks, week);
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  announce('Exported ' + filename + '.');
});

function load() {
  try {
    tasks = readTasks(window.localStorage);
    storageNotice(null);
  } catch (error) {
    storageNotice(error);
  }
  renderWeek();
}
window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) load();
});
load();
