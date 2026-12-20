import { DEFAULT_FILTERS, Desk, FieldError, INITIAL_WEEK, STORAGE_KEY, addHours, capacityFor, csvFor, tasksInWeek, visibleTasks, weekStart, withDeskLock } from './desk.js';

const byId = id => document.getElementById(id);
const form = byId('task-form');
const viewWeek = byId('view-week');
const titleField = form.elements.title;
const filterControls = {
  search: byId('search-input'),
  assignee: byId('filter-assignee'),
  status: byId('filter-status')
};
let desk;
let editingId = null;
let weekTasks = [];
let feedbackTimer;

function currentDesk() {
  return desk ??= new Desk(window.localStorage);
}

function clearError(element) {
  element.textContent = '';
  element.hidden = true;
}

function showError(element, message) {
  element.hidden = false;
  element.textContent = message;
}

function clearFormError() {
  clearError(byId('validation-error'));
  for (const field of form.querySelectorAll('[aria-invalid]')) {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

function formError(error) {
  const message = byId('validation-error');
  showError(message, error.message);
  if (error instanceof FieldError) {
    const field = form.elements[error.field];
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', message.id);
    field.focus();
  }
}

function announce(message) {
  clearTimeout(feedbackTimer);
  byId('feedback').textContent = message;
  feedbackTimer = setTimeout(() => { byId('feedback').textContent = ''; }, 5000);
}

function deskError(error) {
  showError(byId('desk-error'), error.message || 'Could not open browser storage for this desk.');
}

async function write(action, onError = deskError) {
  try {
    await withDeskLock(() => {
      const activeDesk = currentDesk();
      clearError(byId('desk-error'));
      action(activeDesk);
    });
  } catch (error) {
    onError(error);
  }
}

function newEditor() {
  editingId = null;
  form.reset();
  form.elements.week.value = viewWeek.value;
  byId('form-heading').textContent = 'New assignment';
  byId('save-task').querySelector('span').textContent = 'Save assignment';
  byId('save-task').querySelector('use').setAttribute('href', '#plus');
  byId('cancel-edit').hidden = true;
  clearFormError();
}

function startNew() {
  if (editingId !== null) newEditor();
  titleField.focus();
}

function editTask(task) {
  editingId = task.id;
  for (const key of ['title', 'assignee', 'estimate', 'week', 'status']) form.elements[key].value = task[key];
  byId('form-heading').textContent = 'Edit assignment';
  byId('save-task').querySelector('span').textContent = 'Save changes';
  byId('save-task').querySelector('use').setAttribute('href', '#pen');
  byId('cancel-edit').hidden = false;
  clearFormError();
  titleField.focus();
}

function focusCard(id) {
  const card = [...byId('list').children].find(item => item.dataset.taskId === id);
  (card?.querySelector('[data-testid="edit-task"]') ?? byId('add-link')).focus();
}

function removeTask(task, card) {
  if (!window.confirm('Delete “' + task.title + '” from ' + task.week + '?')) return;
  const nextId = (card.nextElementSibling ?? card.previousElementSibling)?.dataset.taskId;
  write(store => {
    store.remove(task.id);
    if (editingId === task.id) newEditor();
    renderWeek();
    focusCard(nextId);
    announce('Deleted “' + task.title + '”.');
  });
}

function renderTask(task) {
  const card = byId('task-template').content.firstElementChild.cloneNode(true);
  const field = name => card.querySelector('[data-testid="' + name + '"]');
  card.dataset.taskId = task.id;
  field('task-title').textContent = task.title;
  field('task-status').textContent = task.status[0].toUpperCase() + task.status.slice(1);
  field('task-status').dataset.status = task.status;
  field('task-estimate').textContent = task.estimate + ' h';
  field('task-assignee').textContent = task.assignee;
  const initial = card.querySelector('.mini-initial');
  initial.textContent = task.assignee[0];
  initial.dataset.person = task.assignee;
  field('edit-task').setAttribute('aria-label', 'Edit ' + task.title);
  field('edit-task').addEventListener('click', () => editTask(task));
  field('delete-task').setAttribute('aria-label', 'Delete ' + task.title);
  field('delete-task').addEventListener('click', () => removeTask(task, card));
  return card;
}

function renderList() {
  const filters = desk?.filters ?? DEFAULT_FILTERS;
  for (const [name, control] of Object.entries(filterControls)) {
    if (control.value !== filters[name]) control.value = filters[name];
  }
  const tasks = visibleTasks(weekTasks, filters);
  const count = byId('count');
  count.textContent = tasks.length;
  count.setAttribute('aria-label', tasks.length + ' visible assignments');
  const cards = document.createDocumentFragment();
  for (const task of tasks) cards.append(renderTask(task));
  byId('list').replaceChildren(cards);
  byId('empty').hidden = tasks.length > 0;
  if (tasks.length === 0) {
    const filtered = weekTasks.length > 0;
    byId('empty-heading').textContent = filtered ? 'No matching assignments' : 'No assignments this week';
    byId('empty-detail').textContent = filtered ? 'Adjust your search or clear the filters to see this week’s assignments.' : 'Plan an interview, a fact-check, or your next research brief.';
    byId('empty-action').firstChild.textContent = filtered ? 'Clear filters ' : 'Add the first assignment ';
  }
}

function renderCapacity() {
  const { people, load, capacity } = capacityFor(weekTasks);
  const team = byId('team-capacity');
  team.dataset.load = load;
  team.dataset.capacity = capacity;
  byId('team-load').textContent = load;
  const rows = people.map(person => {
    const row = byId('person-template').content.firstElementChild.cloneNode(true);
    Object.assign(row.dataset, { testid: 'capacity-' + person.name, load: person.load, capacity: person.capacity, overloaded: person.overloaded });
    row.querySelector('.name').textContent = person.name;
    const initial = row.querySelector('.initial');
    initial.textContent = person.name[0];
    initial.dataset.person = person.name;
    row.querySelector('.hours').textContent = person.load + ' / ' + person.capacity + ' h';
    row.querySelector('.track span').style.width = Math.min(100, 100 * person.load / person.capacity) + '%';
    const remaining = addHours(person.capacity, -person.load);
    row.querySelector('.availability').textContent = remaining === 0 ? 'At capacity'
      : person.overloaded ? -remaining + ' h over capacity' : remaining + ' h available';
    return row;
  });
  byId('people').replaceChildren(...rows);
}

const dateFormat = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function renderWeek() {
  const state = desk?.state ?? { selectedWeek: INITIAL_WEEK, tasks: [] };
  const monday = weekStart(state.selectedWeek);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  byId('date-range').textContent = dateFormat.formatRange(monday, sunday);
  viewWeek.value = state.selectedWeek;
  weekTasks = tasksInWeek(state.tasks, state.selectedWeek);
  renderCapacity();
  renderList();
}

function clearFilters() {
  desk?.clearFilters();
  renderList();
}

form.addEventListener('submit', event => {
  event.preventDefault();
  clearFormError();
  const draft = Object.fromEntries(new FormData(form));
  const id = editingId;
  write(store => {
    const saved = store.save(draft, id);
    newEditor();
    renderWeek();
    if (id !== null) focusCard(id);
    else titleField.focus();
    announce('Saved “' + saved.title + '” to ' + saved.week + '.');
  }, formError);
});

byId('cancel-edit').addEventListener('click', () => {
  const id = editingId;
  newEditor();
  focusCard(id);
});
byId('add-link').addEventListener('click', event => {
  event.preventDefault();
  startNew();
});
byId('empty-action').addEventListener('click', () => {
  if (!weekTasks.length) return startNew();
  clearFilters();
  filterControls.search.focus();
});
for (const [name, control] of Object.entries(filterControls)) {
  control.addEventListener(name === 'search' ? 'input' : 'change', () => {
    if (desk) desk.filters[name] = control.value;
    renderList();
  });
}
byId('clear-filters').addEventListener('click', clearFilters);

viewWeek.addEventListener('change', () => {
  const week = viewWeek.value;
  write(store => {
    store.selectWeek(week);
    if (editingId === null) form.elements.week.value = week;
    renderWeek();
  }, error => {
    viewWeek.value = desk?.state.selectedWeek ?? INITIAL_WEEK;
    deskError(error);
  });
});
byId('duplicate-week').addEventListener('click', () => {
  write(store => {
    const copied = store.duplicate();
    const target = store.state.selectedWeek;
    if (editingId === null) form.elements.week.value = target;
    renderWeek();
    byId('duplicate-week').focus();
    announce(copied === 0 ? 'Moved to ' + target + '. No assignments to copy.' :
      copied + (copied === 1 ? ' assignment copied to ' : ' assignments copied to ') + target + ' as planned.');
  });
});
byId('export-csv').addEventListener('click', () => {
  const data = new Blob([csvFor(weekTasks)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'field-notes-' + viewWeek.value + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce('Exported ' + viewWeek.value + ' assignments as CSV.');
});

window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  try {
    const previousWeek = viewWeek.value;
    currentDesk().reload();
    clearError(byId('desk-error'));
    renderWeek();
    if (editingId === null && previousWeek !== viewWeek.value) form.elements.week.value = viewWeek.value;
  } catch (error) { deskError(error); }
});

try { currentDesk(); } catch (error) { deskError(error); }
renderWeek();
newEditor();
