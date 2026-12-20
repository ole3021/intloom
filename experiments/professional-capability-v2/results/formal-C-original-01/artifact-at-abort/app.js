import {
  DEFAULT_WEEK, TASK_KEY, VIEW_KEY, weekStart, adjacentWeek, titleLength,
  validateTask, saveTask, deleteTask, readTasks, commitTasks, weeklyTasks,
  filterTasks, capacityForWeek, csvForWeek,
} from './planner.js';

const byId = id => document.getElementById(id);
const form = byId('task-form');
const viewPicker = byId('view-week');
const list = byId('tasks');
const errorBox = byId('error');
const storageError = byId('storage-error');
const filters = { search: byId('search'), assignee: byId('filter-assignee'), status: byId('filter-status') };
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
let records = [];
let viewWeek = DEFAULT_WEEK;
let editingTask = null;
let newTaskDraft = null;
let explicitNewWeek = false;
let errorField = null;
let noticeTimer;

function announce(message) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  noticeTimer = setTimeout(() => { byId('notice').textContent = ''; }, 5200);
}

function loadRecords() {
  try {
    records = readTasks(localStorage);
    storageError.hidden = true;
  } catch {
    storageError.textContent = 'Could not read saved tasks. Check this site’s browser storage and reload.';
    storageError.hidden = false;
  }
}

function draft() {
  return Object.fromEntries(new FormData(form));
}

function newTaskDefaults() {
  return { title: '', assignee: 'Alex', week: viewWeek, estimate: '', status: 'planned' };
}

function differsFrom(input, original) {
  return Object.entries(input).some(([name, value]) => value !== String(original[name]));
}

function currentNewDraft() {
  const input = draft();
  return explicitNewWeek || differsFrom(input, newTaskDefaults()) ? input : null;
}

function clearError() {
  if (errorField) {
    errorField.removeAttribute('aria-invalid');
    errorField.removeAttribute('aria-describedby');
  }
  errorField = null;
  errorBox.hidden = true;
  errorBox.textContent = '';
}

function showError(message, field) {
  clearError();
  errorBox.textContent = message;
  errorBox.hidden = false;
  if (field) {
    errorField = form.elements.namedItem(field);
    errorField.setAttribute('aria-invalid', 'true');
    errorField.setAttribute('aria-describedby', 'error');
    errorField.focus();
  }
}

function currentFilters() {
  return { search: filters.search.value, assignee: filters.assignee.value, status: filters.status.value };
}

function weekly() {
  return weeklyTasks(records, viewWeek);
}

function taskCount(count) {
  return count + (count === 1 ? ' task' : ' tasks');
}

function renderList() {
  const week = weekly();
  const filter = currentFilters();
  const visible = filterTasks(week, filter);
  const filtering = filter.search.trim() !== '' || filter.assignee !== 'all' || filter.status !== 'all';
  byId('count').textContent = (filtering ? visible.length + ' of ' : '') + taskCount(week.length);
  const cards = visible.map(task => {
    const card = byId('task-template').content.firstElementChild.cloneNode(true);
    card.dataset.taskId = task.id;
    card.dataset.status = task.status;
    card.dataset.person = task.assignee;
    card.classList.toggle('editing', task.id === editingTask?.id);
    card.querySelector('h3').textContent = task.title;
    card.querySelector('.owner span').textContent = task.assignee;
    card.querySelector('.status').textContent = task.status[0].toUpperCase() + task.status.slice(1);
    card.querySelector('.estimate span').textContent = task.estimate + ' h';
    for (const [selector, verb] of [['[data-testid="edit-task"]', 'Edit'], ['[data-testid="delete-task"]', 'Delete']]) {
      const button = card.querySelector(selector);
      button.setAttribute('aria-label', verb + ' ' + task.title);
      button.title = verb + ' task';
    }
    return card;
  });
  list.replaceChildren(...cards);
  byId('empty').hidden = visible.length > 0;
  byId('empty-title').textContent = week.length ? 'No matching tasks' : 'No tasks for this week';
  byId('empty-copy').textContent = week.length
    ? 'Clear filters to see every task in this week’s plan.'
    : 'Add a task to see how it uses the team’s hours.';
}

function renderCapacity() {
  const summary = capacityForWeek(weekly());
  byId('team').dataset.load = summary.load;
  byId('team').dataset.capacity = summary.capacity;
  byId('team-load').textContent = summary.load;
  const percent = Number(summary.load) / summary.capacity * 100;
  byId('percent').textContent = Math.round(percent) + '%';
  byId('team-fill').style.width = Math.min(100, percent) + '%';
  byId('team-fill').parentElement.classList.toggle('excess', percent > 100);
  const people = summary.people.map(({ name, capacity, load, overloaded, state }) => {
    const person = byId('person-template').content.firstElementChild.cloneNode(true);
    Object.assign(person.dataset, { testid: 'capacity-' + name, person: name, load, capacity, overloaded });
    person.querySelector('.avatar').textContent = name[0];
    person.querySelector('h3').textContent = name;
    person.querySelector('.ratio').textContent = load + ' / ' + capacity + ' h';
    person.querySelector('.balance').textContent = state;
    person.querySelector('.track i').style.width = Math.min(100, Number(load) / capacity * 100) + '%';
    return person;
  });
  byId('people').replaceChildren(...people);
}

function renderWeek() {
  viewPicker.value = viewWeek;
  const start = weekStart(viewWeek);
  const end = new Date(start.getTime() + 6 * 86400000);
  byId('date-range').textContent = dateFormat.formatRange(start, end);
  byId('previous-week').disabled = !adjacentWeek(viewWeek, -1);
  byId('next-week').disabled = !adjacentWeek(viewWeek, 1);
  renderCapacity();
  renderList();
}

function selectWeek(value) {
  if (!weekStart(value)) {
    viewPicker.value = viewWeek;
    announce('Choose a valid planning week.');
    return;
  }
  if (!editingTask && !currentNewDraft()) byId('week').value = value;
  viewWeek = value;
  renderWeek();
  // Remembering the view is optional. Task writes report any persistence failure.
  try { localStorage.setItem(VIEW_KEY, viewWeek); } catch { /* Keep the current view in memory. */ }
}

function setEditor(task = null) {
  if (task && !editingTask) newTaskDraft = currentNewDraft();
  editingTask = task;
  const defaults = newTaskDefaults();
  const values = task ?? newTaskDraft ?? defaults;
  for (const name of Object.keys(defaults)) form.elements.namedItem(name).value = values[name];
  if (!task) {
    if (!newTaskDraft) explicitNewWeek = false;
    newTaskDraft = null;
  }
  clearError();
  byId('length').textContent = titleLength(byId('title').value) + ' / 120';
  byId('form-title').textContent = task ? 'Edit task' : 'New task';
  byId('save-label').textContent = task ? 'Save changes' : 'Add task';
  byId('jump').textContent = task ? 'Continue editing' : 'Add task';
  byId('cancel').hidden = !task;
  form.closest('.editor').classList.toggle('editing', Boolean(task));
}

function focusEdit(id) {
  const card = Array.from(list.children).find(row => row.dataset.taskId === id);
  (card?.querySelector('[data-testid="edit-task"]') ?? byId('tasks-heading')).focus();
}

async function persist(change) {
  const apply = () => commitTasks(localStorage, change);
  records = navigator.locks ? await navigator.locks.request(TASK_KEY, apply) : apply();
  storageError.hidden = true;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (byId('save').disabled) return;
  const input = draft();
  const result = validateTask(input);
  if (result.error) {
    showError(result.error, result.field);
    return;
  }
  const id = editingTask?.id ?? null;
  byId('save').disabled = true;
  try {
    await persist(tasks => saveTask(tasks, result.task, id));
  } catch (error) {
    showError(error.message.startsWith('This task was deleted') ? error.message
      : 'Could not save this task. Check browser storage or free up space, then try again.');
    return;
  } finally {
    byId('save').disabled = false;
  }
  setEditor();
  renderCapacity();
  renderList();
  const { title, week } = result.task;
  const hiddenByFilter = week === viewWeek && !filterTasks([result.task], currentFilters()).length;
  announce((id ? 'Updated' : 'Added') + ' “' + title + '” in ' + week + '.' + (hiddenByFilter ? ' Hidden by current filters.' : ''));
  if (id) focusEdit(id);
  else byId('title').focus();
});

function rememberNewWeek() {
  if (!editingTask) explicitNewWeek = true;
}
byId('week').addEventListener('input', rememberNewWeek);
byId('week').addEventListener('change', rememberNewWeek);

form.addEventListener('input', event => {
  if (event.target === byId('title')) byId('length').textContent = titleLength(event.target.value) + ' / 120';
  if (!errorBox.hidden && (!errorField || (event.target === errorField && validateTask(draft()).field !== errorField.name))) clearError();
});

byId('cancel').addEventListener('click', () => {
  const id = editingTask.id;
  setEditor();
  renderList();
  announce('Edit cancelled.');
  focusEdit(id);
});

list.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const card = button.closest('[data-task-id]');
  const task = records.find(record => record.id === card.dataset.taskId);
  if (!task) return;
  if (button.dataset.testid === 'edit-task') {
    if (editingTask?.id !== task.id) {
      if (editingTask && differsFrom(draft(), editingTask)
          && !window.confirm('Discard your unsaved changes to “' + editingTask.title + '” and edit “' + task.title + '”?')) {
        byId('title').focus();
        return;
      }
      setEditor(task);
      renderList();
    }
    byId('title').focus();
    return;
  }
  if (!window.confirm('Delete “' + task.title + '”?')) return;
  const nextId = (card.nextElementSibling ?? card.previousElementSibling)?.dataset.taskId;
  try {
    await persist(tasks => deleteTask(tasks, task.id));
  } catch {
    storageError.textContent = 'Could not delete this task. Check this site’s browser storage and try again.';
    storageError.hidden = false;
    return;
  }
  if (editingTask?.id === task.id) setEditor();
  renderCapacity();
  renderList();
  announce('Deleted “' + task.title + '”.');
  focusEdit(nextId);
});

byId('jump').addEventListener('click', event => {
  event.preventDefault();
  byId('title').focus();
});
viewPicker.addEventListener('change', () => selectWeek(viewPicker.value));
byId('previous-week').addEventListener('click', () => selectWeek(adjacentWeek(viewWeek, -1)));
byId('next-week').addEventListener('click', () => selectWeek(adjacentWeek(viewWeek, 1)));
filters.search.addEventListener('input', renderList);
filters.assignee.addEventListener('change', renderList);
filters.status.addEventListener('change', renderList);
byId('clear').addEventListener('click', () => {
  filters.search.value = '';
  filters.assignee.value = 'all';
  filters.status.value = 'all';
  renderList();
});

byId('export').addEventListener('click', () => {
  const tasks = weekly();
  const url = URL.createObjectURL(new Blob([csvForWeek(tasks)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', 'weekcraft-' + viewWeek + '.csv');
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  announce('Exported ' + taskCount(tasks.length) + ' for ' + viewWeek + '.');
});

window.addEventListener('storage', event => {
  if (event.key === null || event.key === TASK_KEY) {
    loadRecords();
    renderCapacity();
    renderList();
  }
});

try {
  const savedWeek = localStorage.getItem(VIEW_KEY);
  if (weekStart(savedWeek)) viewWeek = savedWeek;
} catch { /* loadRecords reports unavailable storage. */ }
loadRecords();
setEditor();
renderWeek();
