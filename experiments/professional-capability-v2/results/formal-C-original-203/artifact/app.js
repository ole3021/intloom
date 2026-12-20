import {
  DEFAULT_WEEK, STORAGE_KEY, TaskStore, FieldError, adjacentWeek,
  weekDates, withinWeek, capacityForWeek, filterTasks, exportWeek,
} from './planner.js';

const byId = id => document.getElementById(id);
const hook = (name, root = document) => root.querySelector('[data-testid="' + name + '"]');
const store = new TaskStore();
const form = hook('task-form');
const list = byId('task-list');
const names = ['title', 'assignee', 'week', 'estimate', 'status'];
const fields = Object.fromEntries(names.map(name => [name, form.elements.namedItem(name)]));
const dateFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
});
let tasks = [];
let week = DEFAULT_WEEK;
let editingId = null;
let initialDraft;
let emptyKind;
let readError = false;
let writing = false;

function draftValues() {
  return Object.fromEntries(names.map(name => [name, fields[name].value]));
}

function dirtyDraft() {
  return names.some(name => fields[name].value !== initialDraft[name]);
}

function filters() {
  return {
    search: hook('search-input').value,
    assignee: hook('filter-assignee').value,
    status: hook('filter-status').value,
  };
}

function showDeviceError(message = '') {
  const error = byId('device-error');
  error.textContent = message;
  error.hidden = !message;
  byId('storage-state').textContent = message ? 'Storage unavailable' : 'Local workspace';
  document.querySelector('.device-state').dataset.error = String(Boolean(message));
}

function clearNotices() {
  byId('list-notice').textContent = '';
  byId('form-notice').textContent = '';
}

function clearError() {
  const error = hook('validation-error');
  error.hidden = true;
  error.textContent = '';
  for (const field of Object.values(fields)) {
    if (field.hasAttribute('aria-invalid')) {
      field.removeAttribute('aria-invalid');
      const ids = field.getAttribute('aria-describedby').split(' ').filter(id => id !== error.id);
      if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
      else field.removeAttribute('aria-describedby');
    }
  }
}

function formError(problem) {
  const error = hook('validation-error');
  error.textContent = problem.message;
  error.hidden = false;
  if (problem instanceof FieldError) {
    const field = fields[problem.field];
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
    field.focus();
  }
}

function titleCount() {
  const count = Array.from(fields.title.value.trim()).length;
  byId('title-count').textContent = count + ' / 120';
  byId('title-count').dataset.long = String(count > 120);
}

function setEditor(task = null) {
  editingId = task?.id ?? null;
  const source = task ?? { title: '', assignee: 'Alex', week, estimate: '', status: 'planned' };
  for (const name of names) fields[name].value = source[name];
  initialDraft = draftValues();
  byId('editor-heading').textContent = task ? 'Edit task' : 'New task';
  const submit = hook('save-task');
  submit.querySelector('span').textContent = task ? 'Save changes' : 'Add task';
  submit.querySelector('use').setAttribute('href', './icons.svg#' + (task ? 'check' : 'plus'));
  hook('cancel-edit').hidden = !task;
  clearError();
  titleCount();
}

function focusEditor() {
  byId('editor').scrollIntoView({ block: 'nearest' });
  fields.title.focus({ preventScroll: true });
}

function openEditor(task = null) {
  if ((task?.id ?? null) !== editingId) {
    if (dirtyDraft() && !window.confirm('Discard the unsaved changes in the task editor?')) return;
    setEditor(task);
    renderList();
  }
  clearNotices();
  focusEditor();
}

function renderWeek() {
  const { number, year, start, end } = weekDates(week);
  byId('week-heading').textContent = 'Week ' + String(number).padStart(2, '0');
  byId('week-year').textContent = year;
  byId('week-range').textContent = dateFormat.formatRange(start, end);
  hook('view-week').value = week;
  byId('previous-week').disabled = !adjacentWeek(week, -1);
  byId('next-week').disabled = !adjacentWeek(week, 1);
}

function renderCapacity(weekTasks) {
  const summary = capacityForWeek(weekTasks);
  const team = hook('team-capacity');
  team.dataset.load = summary.load;
  team.dataset.capacity = summary.capacity;
  team.querySelector('.load').textContent = summary.load;
  team.querySelector('.limit').textContent = ' / ' + summary.capacity + ' h';
  byId('booked').textContent = Math.round(summary.load / summary.capacity * 100) + '% booked';
  for (const { name, load, capacity, remaining, overloaded } of summary.people) {
    const item = hook('capacity-' + name);
    if (!item.firstElementChild) {
      item.append(byId('person-details').content.cloneNode(true));
      item.dataset.person = name;
      item.querySelector('.initial').textContent = name[0];
      item.querySelector('h3').textContent = name;
    }
    Object.assign(item.dataset, { load, capacity, overloaded });
    item.querySelector('.load').textContent = load;
    item.querySelector('.limit').textContent = ' / ' + capacity + ' h';
    item.querySelector('.meter i').style.width = Math.min(100, 100 * load / capacity) + '%';
    item.querySelector('.balance').textContent = overloaded ? String(remaining).slice(1) + ' h over capacity'
      : remaining === 0 ? 'At capacity' : remaining + ' h available';
  }
}

function taskRow(task) {
  const row = byId('task-row').content.firstElementChild.cloneNode(true);
  row.dataset.taskId = task.id;
  row.dataset.editing = String(task.id === editingId);
  row.dataset.person = task.assignee;
  hook('task-title', row).textContent = task.title;
  hook('task-assignee', row).textContent = task.assignee;
  hook('task-estimate', row).textContent = task.estimate + ' h';
  const status = hook('task-status', row);
  status.textContent = task.status[0].toUpperCase() + task.status.slice(1);
  status.dataset.value = task.status;
  hook('edit-task', row).setAttribute('aria-label', 'Edit ' + task.title);
  hook('delete-task', row).setAttribute('aria-label', 'Delete ' + task.title);
  return row;
}

function renderList(weekTasks = withinWeek(tasks, week)) {
  const filter = filters();
  const visible = filterTasks(weekTasks, filter);
  const fragment = document.createDocumentFragment();
  for (const task of visible) fragment.append(taskRow(task));
  list.replaceChildren(fragment);
  const count = byId('task-count');
  count.textContent = visible.length === weekTasks.length ? visible.length : visible.length + ' of ' + weekTasks.length;
  const description = visible.length + ' of ' + weekTasks.length + ' tasks for this week';
  count.title = description;
  count.setAttribute('aria-label', description);
  byId('empty').hidden = visible.length > 0;
  if (visible.length) return;
  emptyKind = readError ? 'unavailable' : weekTasks.length ? 'filtered' : 'new';
  const messages = {
    unavailable: ['Tasks could not be loaded', 'Check device storage, then try loading your plan again.', 'Try again'],
    filtered: ['No tasks match these filters', 'Try another title, assignee, or status.', 'Clear filters'],
    new: ['No tasks for this week', 'Add a task to start planning your team’s time.', 'Add the first task'],
  };
  const [heading, help, action] = messages[emptyKind];
  byId('empty-title').textContent = heading;
  byId('empty-help').textContent = help;
  byId('empty-action').querySelector('span').textContent = action;
}

function refresh() {
  const weekTasks = withinWeek(tasks, week);
  renderCapacity(weekTasks);
  renderList(weekTasks);
}

function reload() {
  try {
    tasks = store.read();
    readError = false;
    showDeviceError();
  } catch (problem) {
    readError = true;
    showDeviceError(problem.message);
  }
  refresh();
}

function changeWeek(next) {
  if (!weekDates(next) || next === week) return;
  const followWeek = editingId === null && !dirtyDraft();
  week = next;
  if (followWeek) setEditor();
  clearNotices();
  renderWeek();
  refresh();
}

function clearFilters() {
  hook('search-input').value = '';
  hook('filter-assignee').value = 'all';
  hook('filter-status').value = 'all';
  clearNotices();
  renderList();
  hook('search-input').focus();
}

function visibleEditButton(id) {
  const row = Array.from(list.children).find(item => item.dataset.taskId === id);
  return row && hook('edit-task', row);
}

// Browsers with the Web Locks API serialize read-modify-write across tabs.
function mutate(action) {
  return navigator.locks ? navigator.locks.request(STORAGE_KEY, action) : action();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (writing) return;
  clearNotices();
  clearError();
  const draft = draftValues();
  const id = editingId;
  writing = true;
  try {
    const result = await mutate(() => store.save(draft, id));
    tasks = result.tasks;
    readError = false;
    showDeviceError();
    setEditor();
    refresh();
    const task = result.task;
    let message = (id === null ? 'Added' : 'Updated') + ' “' + task.title + '” in ' + task.week + '.';
    if (task.week !== week) message += ' You are viewing ' + week + '.';
    else {
      const labels = { search: 'the title search', assignee: 'the assignee filter', status: 'the status filter' };
      const mismatches = Object.entries(filters())
        .filter(([key, value]) => !filterTasks([task], { [key]: value }).length)
        .map(([key, value]) => labels[key] + ' “' + value.trim() + '”');
      if (mismatches.length) message += ' Hidden by ' + mismatches.join(', ') + '. Clear filters to see it.';
    }
    if (id === null) {
      byId('form-notice').textContent = message;
      fields.title.focus();
    } else {
      byId('list-notice').textContent = message;
      (visibleEditButton(id) ?? byId('tasks-heading')).focus();
    }
  } catch (problem) {
    formError(problem);
  } finally {
    writing = false;
  }
});

hook('cancel-edit').addEventListener('click', () => {
  const id = editingId;
  setEditor();
  clearNotices();
  renderList();
  (visibleEditButton(id) ?? byId('tasks-heading')).focus();
  byId('list-notice').textContent = 'Edit cancelled.';
});

list.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || writing) return;
  const row = button.closest('[data-task-id]');
  const task = tasks.find(item => item.id === row.dataset.taskId);
  if (!task) return;
  if (button.dataset.testid === 'edit-task') {
    openEditor(task);
    return;
  }
  if (!window.confirm('Delete “' + task.title + '” from ' + task.week + '?')) return;
  const index = Array.from(list.children).indexOf(row);
  clearNotices();
  writing = true;
  try {
    tasks = await mutate(() => store.remove(task.id));
    if (editingId === task.id) setEditor();
    readError = false;
    showDeviceError();
    refresh();
    const next = list.children[Math.min(index, list.children.length - 1)];
    (next ? hook('edit-task', next) : byId('tasks-heading')).focus();
    byId('list-notice').textContent = 'Deleted “' + task.title + '”.';
  } catch (problem) {
    showDeviceError(problem.message);
  } finally {
    writing = false;
  }
});

form.addEventListener('input', event => {
  if (event.target === fields.title) titleCount();
  if (event.target.hasAttribute('aria-invalid')) clearError();
  byId('form-notice').textContent = '';
});
hook('view-week').addEventListener('input', event => changeWeek(event.target.value));
hook('view-week').addEventListener('change', event => {
  if (weekDates(event.target.value)) changeWeek(event.target.value);
  else {
    event.target.value = week;
    byId('list-notice').textContent = 'Select a valid planning week. Still showing ' + week + '.';
  }
});
byId('previous-week').addEventListener('click', () => changeWeek(adjacentWeek(week, -1)));
byId('next-week').addEventListener('click', () => changeWeek(adjacentWeek(week, 1)));
for (const [name, eventName] of [['search-input', 'input'], ['filter-assignee', 'change'], ['filter-status', 'change']]) {
  hook(name).addEventListener(eventName, () => { clearNotices(); renderList(); });
}
hook('clear-filters').addEventListener('click', clearFilters);
document.querySelector('.jump-editor').addEventListener('click', event => { event.preventDefault(); openEditor(); });
byId('empty-action').addEventListener('click', () => {
  if (emptyKind === 'unavailable') reload();
  else if (emptyKind === 'filtered') clearFilters();
  else openEditor();
});
hook('export-csv').addEventListener('click', () => {
  if (readError) reload();
  if (readError) return;
  const { content, filename } = exportWeek(tasks, week);
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  clearNotices();
  byId('list-notice').textContent = 'Exported ' + filename + '.';
});
window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) reload();
});

setEditor();
renderWeek();
reload();
