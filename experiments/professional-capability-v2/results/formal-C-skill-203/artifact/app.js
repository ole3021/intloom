import {
  DEFAULT_WEEK, STORAGE_KEY, capacityFor, filterTasks, shiftWeek, taskStore,
  tasksInWeek, validateTask, weekCsv, weekDates, weekStart,
} from './planner.js';

const byId = id => document.getElementById(id);
const form = byId('task-form');
const field = name => form.elements.namedItem(name);
const viewWeek = byId('view-week');
const search = byId('search-input');
const assigneeFilter = byId('filter-assignee');
const statusFilter = byId('filter-status');
const list = byId('task-list');
const empty = byId('empty');
const store = () => taskStore(window.localStorage);

let records = [];
let week = DEFAULT_WEEK;
let editStart = null;
let noticeTimer;

function announce(message, persistent = false) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  if (!persistent) noticeTimer = setTimeout(() => { byId('notice').textContent = ''; }, 5000);
}

function loadRecords() {
  try {
    records = store().read();
  } catch {
    announce('Could not read saved tasks. Check local storage access for this site.', true);
  }
}

function copyTemplate(id) {
  return byId(id).content.firstElementChild.cloneNode(true);
}

function renderCapacity(weekTasks) {
  const summary = capacityFor(weekTasks);
  const team = byId('team-capacity');
  team.dataset.load = summary.load;
  team.dataset.capacity = summary.capacity;
  byId('team-hours').textContent = summary.load;
  byId('team-limit').textContent = summary.capacity;

  const people = summary.people.map(person => {
    const row = copyTemplate('person-template');
    Object.assign(row.dataset, {
      testid: 'capacity-' + person.name,
      person: person.name,
      load: person.load,
      capacity: person.capacity,
      overloaded: String(person.overloaded),
    });
    row.classList.toggle('at-capacity', person.load === String(person.capacity));
    row.querySelector('.avatar').textContent = person.name[0];
    row.querySelector('.person-name').textContent = person.name;
    row.querySelector('.load').textContent = person.load;
    row.querySelector('.limit').textContent = person.capacity;
    row.querySelector('.track span').style.width = Math.min(100, Number(person.load) / person.capacity * 100) + '%';
    row.querySelector('.availability').textContent = person.state;
    return row;
  });
  byId('people').replaceChildren(...people);
}

function taskCard(task) {
  const card = copyTemplate('card-template');
  card.dataset.taskId = task.id;
  card.dataset.person = task.assignee;
  card.dataset.status = task.status;
  card.classList.toggle('is-editing', task.id === editStart?.id);
  card.querySelector('.task-title').textContent = task.title;
  card.querySelector('.avatar').textContent = task.assignee[0];
  card.querySelector('.name').textContent = task.assignee;
  card.querySelector('.task-estimate').textContent = task.estimate + ' h';
  card.querySelector('.task-status').textContent = task.status[0].toUpperCase() + task.status.slice(1);
  for (const action of ['edit', 'delete']) {
    const button = card.querySelector('.' + action + '-button');
    const label = action === 'edit' ? 'Edit ' : 'Delete ';
    button.setAttribute('aria-label', label + task.title);
    button.title = label + task.title;
  }
  return card;
}

function emptyListDetail(noMatches) {
  if (noMatches) return 'Try another title or clear your filters to see this week’s tasks.';
  if (!editStart) return 'Add your first task to start planning the week.';
  const draftWeek = field('week').value;
  const context = weekStart(draftWeek) ? 'You’re editing a task for ' + draftWeek + '.' : 'Your open edit needs a task week.';
  return context + ' Save or cancel the edit to add a task for ' + week + '.';
}

function renderList(weekTasks = tasksInWeek(records, week)) {
  const visible = filterTasks(weekTasks, {
    search: search.value, assignee: assigneeFilter.value, status: statusFilter.value,
  });
  const count = byId('task-count');
  count.textContent = visible.length === weekTasks.length ? visible.length : visible.length + ' / ' + weekTasks.length;
  count.setAttribute('aria-label', visible.length + ' of ' + weekTasks.length + ' weekly tasks visible');
  const cards = document.createDocumentFragment();
  for (const task of visible) cards.append(taskCard(task));
  list.replaceChildren(cards);
  empty.hidden = visible.length > 0;
  if (empty.hidden) return;
  const noMatches = weekTasks.length > 0;
  empty.classList.toggle('no-matches', noMatches);
  byId('empty-heading').textContent = noMatches ? 'No matching tasks' : 'No tasks for this week';
  byId('empty-detail').textContent = emptyListDetail(noMatches);
  const action = byId('empty-action');
  action.querySelector('span').textContent = noMatches ? 'Clear filters' : editStart ? 'Continue editing' : 'Add task';
  action.querySelector('use').setAttribute('href', './icons.svg#' + (noMatches ? 'reset' : editStart ? 'edit' : 'plus'));
}

function renderWeek() {
  const weekTasks = tasksInWeek(records, week);
  viewWeek.value = week;
  byId('week-dates').querySelector('span').textContent = weekDates(week);
  byId('prev-week').disabled = shiftWeek(week, -1) === week;
  byId('next-week').disabled = shiftWeek(week, 1) === week;
  renderCapacity(weekTasks);
  renderList(weekTasks);
}

function selectWeek(value) {
  if (!weekStart(value)) {
    viewWeek.value = week;
    announce('Choose a valid week.');
    return;
  }
  week = value;
  if (!editStart) field('week').value = week;
  renderWeek();
}

function showErrors(errors, message = Object.values(errors).join(' ')) {
  const error = byId('validation-error');
  for (const control of form.querySelectorAll('[name]')) {
    if (errors[control.name]) {
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', 'validation-error');
    } else {
      control.removeAttribute('aria-invalid');
      if (control.name === 'estimate') control.setAttribute('aria-describedby', 'hours-unit');
      else control.removeAttribute('aria-describedby');
    }
  }
  error.textContent = message;
  error.hidden = !message;
}

function setFormMode(task = null) {
  form.reset();
  field('week').value = week;
  if (task) {
    for (const control of form.querySelectorAll('[name]')) control.value = task[control.name];
  }
  editStart = task ? { id: task.id, ...Object.fromEntries(new FormData(form)) } : null;
  byId('form-heading').textContent = task ? 'Edit task' : 'Add task';
  byId('save-task').querySelector('span').textContent = task ? 'Save changes' : 'Add task';
  byId('form-glyph').setAttribute('href', './icons.svg#' + (task ? 'edit' : 'plus'));
  byId('save-glyph').setAttribute('href', './icons.svg#' + (task ? 'check' : 'plus'));
  byId('cancel-edit').hidden = !task;
  showErrors({});
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const draft = Object.fromEntries(new FormData(form));
  const { errors } = validateTask(draft);
  if (Object.keys(errors).length) {
    showErrors(errors);
    field(Object.keys(errors)[0]).focus();
    return;
  }
  try {
    const { records: updated, saved } = store().save(draft, editStart?.id);
    const verb = editStart ? 'Updated' : 'Added';
    records = updated;
    setFormMode();
    renderWeek();
    announce(verb + ' “' + saved.title + '” in ' + saved.week + '.');
    field('title').focus();
  } catch (error) {
    const message = error.message.startsWith('This task was deleted')
      ? error.message : 'Could not save this task. Check available storage and local storage access, then try again.';
    showErrors({}, message);
  }
});

form.addEventListener('input', event => {
  if (event.target === field('week') && editStart && !empty.hidden) {
    byId('empty-detail').textContent = emptyListDetail(empty.classList.contains('no-matches'));
  }
  if (form.querySelector('[aria-invalid=true]')) {
    showErrors(validateTask(Object.fromEntries(new FormData(form))).errors);
  }
});

byId('cancel-edit').addEventListener('click', () => {
  const previous = editStart?.id;
  setFormMode();
  renderList();
  const card = Array.from(list.children).find(card => card.dataset.taskId === previous);
  (card?.querySelector('.edit-button') ?? search).focus();
  announce('Edit cancelled.');
});

function canSwitchEditor(task) {
  if (!editStart) return true;
  const changed = Array.from(new FormData(form)).some(([name, value]) => value !== editStart[name]);
  return !changed || window.confirm('Discard unsaved changes to “' + editStart.title + '” and edit “' + task.title + '”?');
}

list.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const id = button.closest('.task-card').dataset.taskId;
  const task = records.find(record => record.id === id);
  if (!task) return;
  if (button.dataset.testid === 'edit-task') {
    if (id !== editStart?.id && canSwitchEditor(task)) {
      setFormMode(task);
      renderList();
    }
    field('title').focus();
  } else if (button.dataset.testid === 'delete-task' && window.confirm('Delete “' + task.title + '”?')) {
    const index = Array.from(list.children).indexOf(button.closest('.task-card'));
    try {
      records = store().remove(id);
    } catch {
      announce('Could not delete the task. Check local storage access and try again.', true);
      return;
    }
    if (editStart?.id === id) setFormMode();
    renderWeek();
    const next = list.children[Math.min(index, list.children.length - 1)];
    (next?.querySelector('.edit-button') ?? search).focus();
    announce('Deleted “' + task.title + '”.');
  }
});

function clearFilters() {
  search.value = '';
  assigneeFilter.value = 'all';
  statusFilter.value = 'all';
  renderList();
}
byId('clear-filters').addEventListener('click', clearFilters);
search.addEventListener('input', () => renderList());
for (const control of [assigneeFilter, statusFilter]) control.addEventListener('change', () => renderList());
byId('empty-action').addEventListener('click', () => {
  if (empty.classList.contains('no-matches')) {
    clearFilters();
    search.focus();
  } else field('title').focus();
});
viewWeek.addEventListener('change', () => selectWeek(viewWeek.value));
byId('prev-week').addEventListener('click', () => selectWeek(shiftWeek(week, -1)));
byId('next-week').addEventListener('click', () => selectWeek(shiftWeek(week, 1)));

byId('export-csv').addEventListener('click', () => {
  const csv = weekCsv(records, week);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'weekcraft-' + week + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce('Exported tasks for ' + week + '.');
});

window.addEventListener('storage', event => {
  if (event.storageArea === window.localStorage && (event.key === STORAGE_KEY || event.key === null)) {
    loadRecords();
    renderWeek();
  }
});

loadRecords();
setFormMode();
renderWeek();
