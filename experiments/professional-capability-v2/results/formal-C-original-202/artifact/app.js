import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, weekStart, shiftWeek, readTasks, saveTask,
  deleteTask, normalizeTask, tasksInWeek, matchingTasks, weeklyCapacity, exportWeek
} from './planner.js';

const byId = id => document.getElementById(id);
const fromTemplate = id => byId(id).content.firstElementChild.cloneNode(true);
const form = byId('task-form');
const fields = form.elements;
const viewPicker = byId('view-week');
const list = byId('task-list');
const listHeading = byId('list-heading');
const dates = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

let tasks = [];
let viewedWeek = DEFAULT_WEEK;
let editing = null;
let pendingNewTask = null;
let noticeTimeout;
let saving = false;

function filters() {
  return { search: byId('search').value, assignee: byId('filter-assignee').value, status: byId('filter-status').value };
}

function announce(message) {
  clearTimeout(noticeTimeout);
  byId('announcement').textContent = message;
  byId('notice-message').textContent = message;
  byId('notice').hidden = false;
  noticeTimeout = setTimeout(() => { byId('notice').hidden = true; }, 6500);
}

function renderCapacity(weekTasks) {
  const { people, loadText, capacity } = weeklyCapacity(weekTasks);
  const team = byId('team-numbers');
  Object.assign(team.parentElement.dataset, { load: loadText, capacity });
  team.textContent = loadText + ' / ' + capacity + ' h';
  byId('people').replaceChildren(...people.map(person => {
    const el = fromTemplate('person-template');
    const { name, load, loadText, capacity, overloaded, remainingText } = person;
    Object.assign(el.dataset, { testid: 'capacity-' + name, person: name, load: loadText, capacity, overloaded });
    el.querySelector('h3').textContent = name;
    el.querySelector('.avatar').textContent = name[0];
    el.querySelector('.hours strong').textContent = loadText;
    el.querySelector('.limit').textContent = '/ ' + capacity + ' h';
    el.querySelector('.meter div').style.width = Math.min(100, load * 100 / capacity) + '%';
    let availability = remainingText + ' h available';
    if (overloaded) availability = remainingText.slice(1) + ' h over capacity';
    else if (remainingText === '0') availability = 'Fully booked';
    el.querySelector('.availability span').textContent = availability;
    return el;
  }));
}

function buildRow(task) {
  const row = fromTemplate('task-template');
  row.dataset.taskId = task.id;
  row.dataset.editing = String(task.id === editing?.id);
  row.querySelector('[data-testid="task-title"]').textContent = task.title;
  row.querySelector('[data-testid="task-estimate"]').textContent = task.estimate + ' h';
  row.querySelector('[data-testid="task-assignee"]').textContent = task.assignee;
  row.querySelector('.task-person').dataset.person = task.assignee;
  const status = row.querySelector('.status');
  status.dataset.status = task.status;
  status.textContent = task.status[0].toUpperCase() + task.status.slice(1);
  const editButton = row.querySelector('[data-testid="edit-task"]');
  editButton.setAttribute('aria-label', 'Edit ' + task.title);
  editButton.addEventListener('click', () => startEdit(task));
  const deleteButton = row.querySelector('[data-testid="delete-task"]');
  deleteButton.setAttribute('aria-label', 'Delete ' + task.title);
  deleteButton.addEventListener('click', () => removeTask(task));
  return row;
}

function renderList(weekTasks = tasksInWeek(tasks, viewedWeek)) {
  const current = filters();
  const visible = matchingTasks(weekTasks, current);
  const filtered = Boolean(current.search || current.assignee !== 'all' || current.status !== 'all');
  const total = weekTasks.length;
  byId('result-count').textContent = (filtered ? visible.length + ' of ' : '') + total + (total === 1 ? ' task' : ' tasks');
  byId('clear-filters').disabled = !filtered;
  list.replaceChildren(...visible.map(buildRow));
  byId('empty-state').hidden = visible.length > 0;
  if (!visible.length) {
    byId('empty-title').textContent = total ? 'No matching tasks' : 'No tasks this week';
    byId('empty-copy').textContent = total
      ? 'Change your search or clear filters to see the rest of this week’s plan.'
      : 'Add a task to see its hours in your weekly plan.';
  }
}

function renderWeek() {
  if (viewPicker.value !== viewedWeek) viewPicker.value = viewedWeek;
  const start = weekStart(viewedWeek);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  byId('week-dates').textContent = dates.formatRange(start, end);
  byId('previous-week').disabled = shiftWeek(viewedWeek, -1) === viewedWeek;
  byId('next-week').disabled = shiftWeek(viewedWeek, 1) === viewedWeek;
  const weekTasks = tasksInWeek(tasks, viewedWeek);
  renderCapacity(weekTasks);
  renderList(weekTasks);
}

function chooseWeek(week) {
  if (!weekStart(week) || week === viewedWeek) return;
  if (!editing && fields.week.value === viewedWeek) fields.week.value = week;
  viewedWeek = week;
  renderWeek();
}

function clearError() {
  byId('validation-error').hidden = true;
  byId('validation-error').textContent = '';
  for (const field of form.querySelectorAll('[aria-invalid]')) {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

function showError(error) {
  clearError();
  const message = byId('validation-error');
  message.textContent = error.message;
  message.hidden = false;
  if (error.field) {
    const input = fields.namedItem(error.field);
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', message.id);
    input.focus();
  }
}

function setEditMode(task) {
  editing = task;
  clearError();
  byId('form-heading').textContent = task ? 'Edit task' : 'New task';
  byId('save-label').textContent = task ? 'Save changes' : 'Add task';
  byId('save-icon').setAttribute('href', task ? './icons.svg#check' : './icons.svg#plus');
  byId('cancel-edit').hidden = !task;
}

function fillForm(values) {
  for (const name of ['title', 'assignee', 'week', 'estimate', 'status']) fields.namedItem(name).value = values[name];
}

function startEdit(task) {
  if (editing?.id === task.id) {
    fields.title.focus();
    return;
  }
  if (!editing) {
    const draft = Object.fromEntries(new FormData(form));
    if (draft.title || draft.estimate || draft.assignee !== 'Alex' || draft.status !== 'planned' || draft.week !== viewedWeek) {
      pendingNewTask = draft;
    }
  }
  setEditMode(task);
  fillForm(task);
  for (const row of list.children) row.dataset.editing = String(row.dataset.taskId === task.id);
  fields.title.focus();
}

function resetForm() {
  setEditMode(null);
  form.reset();
  fields.week.value = viewedWeek;
  if (pendingNewTask) {
    fillForm(pendingNewTask);
    pendingNewTask = null;
  }
}

function focusTask(id) {
  const row = Array.from(list.children).find(row => row.dataset.taskId === id);
  (row?.querySelector('[data-testid="edit-task"]') ?? listHeading).focus();
}

function writeChange(operation) {
  // Serialize writes between tabs when the browser provides Web Locks.
  if (navigator.locks) return navigator.locks.request(STORAGE_KEY, operation);
  return operation();
}

function storageMessage(action, error) {
  const detail = error instanceof DOMException ? 'Check that this browser allows local storage and has space available.' : error.message;
  return action + ' ' + detail;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (saving) return;
  clearError();
  const original = editing;
  saving = true;
  let saved;
  try {
    const draft = normalizeTask(Object.fromEntries(new FormData(form)));
    saved = await writeChange(() => saveTask(localStorage, draft, original));
  } catch (error) {
    showError(error instanceof FieldError ? error : new Error(storageMessage('Could not save the task.', error)));
    return;
  } finally {
    saving = false;
  }
  tasks = saved.tasks;
  byId('storage-error').hidden = true;
  resetForm();
  renderWeek();
  let message = original ? 'Task updated.' : 'Task added.';
  if (saved.task.week !== viewedWeek) message += ' Saved to ' + saved.task.week + '.';
  else if (!matchingTasks([saved.task], filters()).length) message += ' Hidden by the current filters.';
  announce(message);
  if (original) focusTask(original.id);
  else fields.title.focus();
});

form.addEventListener('invalid', event => {
  event.preventDefault();
  showError(new FieldError(event.target.name, event.target.validationMessage));
}, true);

byId('cancel-edit').addEventListener('click', () => {
  const id = editing?.id;
  resetForm();
  renderList();
  focusTask(id);
  announce('Edit cancelled.');
});

async function removeTask(task) {
  if (!window.confirm('Delete “' + task.title + '”?')) return;
  try {
    tasks = await writeChange(() => deleteTask(localStorage, task));
  } catch (error) {
    const message = byId('storage-error');
    message.textContent = storageMessage('Could not delete the task.', error);
    message.hidden = false;
    message.scrollIntoView({ block: 'nearest' });
    return;
  }
  byId('storage-error').hidden = true;
  if (editing?.id === task.id) resetForm();
  renderWeek();
  listHeading.focus();
  announce('Deleted “' + task.title + '”.');
}

viewPicker.addEventListener('input', () => chooseWeek(viewPicker.value));
viewPicker.addEventListener('change', () => chooseWeek(viewPicker.value));
viewPicker.addEventListener('blur', () => {
  if (!weekStart(viewPicker.value)) {
    viewPicker.value = viewedWeek;
    announce('Choose a valid week. Showing ' + viewedWeek + '.');
  }
});
byId('previous-week').addEventListener('click', () => chooseWeek(shiftWeek(viewedWeek, -1)));
byId('next-week').addEventListener('click', () => chooseWeek(shiftWeek(viewedWeek, 1)));

byId('search').addEventListener('input', () => renderList());
for (const id of ['filter-status', 'filter-assignee']) byId(id).addEventListener('change', () => renderList());
byId('clear-filters').addEventListener('click', () => {
  byId('search').value = '';
  byId('filter-assignee').value = 'all';
  byId('filter-status').value = 'all';
  renderList();
  byId('search').focus();
});

byId('export-csv').addEventListener('click', () => {
  const blob = new Blob([exportWeek(tasks, viewedWeek)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'weekcraft-' + viewedWeek + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce('Exported ' + viewedWeek + ' as CSV.');
});
byId('dismiss').addEventListener('click', () => { byId('notice').hidden = true; });

function loadFromBrowser() {
  try {
    tasks = readTasks(localStorage);
    byId('storage-error').hidden = true;
  } catch (error) {
    byId('storage-error').textContent = storageMessage('Could not load tasks.', error);
    byId('storage-error').hidden = false;
  }
  renderWeek();
}
window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) loadFromBrowser();
});

// Keep the DOM and keyboard order aligned with the visual order at either size.
const compact = matchMedia('(max-width: 760px)');
function arrangeWorkspace() {
  const first = compact.matches ? byId('editor') : byId('ledger');
  const area = byId('work-area');
  if (area.firstElementChild !== first) {
    const focused = document.activeElement;
    area.prepend(first);
    if (first.contains(focused)) focused.focus({ preventScroll: true });
  }
}
compact.addEventListener('change', arrangeWorkspace);
arrangeWorkspace();
loadFromBrowser();
