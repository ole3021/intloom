import {
  AssignmentError, availableHours, deleteAssignment, duplicateWeek, exportWeek, filterTasks,
  newPlan, readPlan, roster, saveAssignment, selectWeek, storageKey, weekCapacity, weekStart,
  weekTasks, writePlan,
} from './planner.js';

const byId = id => document.getElementById(id);
const form = byId('task-form');
const viewWeek = byId('view-week');
const assignmentWeek = byId('week');
const search = byId('search-input');
const assigneeFilter = byId('filter-assignee');
const statusFilter = byId('filter-status');
const list = byId('task-list');
const errorSummary = byId('validation-error');
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});
let plan = newPlan();
let editId = null;
let newAssignmentDraft = null;
let suggestedWeek = null;
let noticeTimeout;

function announce(message, persistent = false) {
  clearTimeout(noticeTimeout);
  byId('notice').textContent = message;
  if (!persistent) noticeTimeout = setTimeout(() => { byId('notice').textContent = ''; }, 6500);
}

function storageProblem() {
  byId('local-status').classList.add('problem');
  byId('storage-label').textContent = 'Storage unavailable';
  announce('Cannot access the saved planner. Check storage for this site, then try again.', true);
}

// Read and write the full book together. Cooperating tabs serialize updates when
// Web Locks are available, while each action still applies to its displayed week.
async function commit(change) {
  const week = plan.selectedWeek;
  function update() {
    let latest;
    try {
      latest = readPlan(localStorage);
    } catch {
      storageProblem();
      return false;
    }
    const next = change({ ...latest, selectedWeek: week });
    try {
      writePlan(localStorage, next);
    } catch {
      storageProblem();
      return false;
    }
    plan = next;
    byId('storage-label').textContent = 'Saved locally';
    byId('local-status').classList.remove('problem');
    return true;
  }
  return navigator.locks ? navigator.locks.request(storageKey, update) : update();
}

function renderCapacity(name, summary) {
  const item = byId('capacity-template').content.firstElementChild.cloneNode(true);
  const team = name === 'Team capacity';
  item.dataset.testid = team ? 'team-capacity' : 'capacity-' + name;
  item.dataset.load = summary.loadText;
  item.dataset.capacity = summary.capacity;
  item.dataset.overloaded = summary.overloaded;
  item.querySelector('.capacity-name').textContent = name;
  const avatar = item.querySelector('.avatar');
  if (team) {
    item.classList.add('team');
    avatar.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#people"/></svg>';
  } else {
    item.dataset.person = name;
    avatar.textContent = name[0];
  }
  item.querySelector('.load').textContent = summary.loadText;
  item.querySelector('.budget').textContent = ' / ' + summary.capacity + ' h';
  item.querySelector('.track span').style.width = Math.min(summary.load / summary.capacity * 100, 100) + '%';
  item.querySelector('.remaining').textContent = availableHours(summary);
  return item;
}

function assignmentRow(task) {
  const row = byId('assignment-template').content.firstElementChild.cloneNode(true);
  row.dataset.taskId = task.id;
  const part = hook => row.querySelector('[data-testid="' + hook + '"]');
  part('task-title').textContent = task.title;
  part('task-estimate').textContent = task.estimate + ' h';
  const owner = part('task-assignee');
  owner.textContent = task.assignee;
  owner.dataset.person = task.assignee;
  owner.dataset.initial = task.assignee[0];
  const badge = part('task-status');
  badge.textContent = task.status[0].toUpperCase() + task.status.slice(1);
  badge.dataset.status = task.status;
  part('edit-task').setAttribute('aria-label', 'Edit ' + task.title);
  part('delete-task').setAttribute('aria-label', 'Delete ' + task.title);
  return row;
}

function renderLedger(week = weekTasks(plan)) {
  const visible = filterTasks(week, {
    search: search.value, assignee: assigneeFilter.value, status: statusFilter.value,
  });
  list.replaceChildren(...visible.map(assignmentRow));
  const count = visible.length === week.length ? week.length : visible.length + ' of ' + week.length;
  byId('count').textContent = count + (week.length === 1 ? ' assignment' : ' assignments');
  byId('empty').hidden = visible.length > 0;
  const noMatches = week.length > 0 && visible.length === 0;
  byId('empty-title').textContent = noMatches ? 'No assignments match these filters' : 'No assignments for this week';
  byId('empty-guide').textContent = noMatches
    ? 'Change your search or use Clear filters to see the whole week.'
    : 'Add an interview, source check or draft review.';
  byId('empty-add').hidden = noMatches;
}

function renderWeek() {
  viewWeek.value = plan.selectedWeek;
  const start = weekStart(plan.selectedWeek);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  byId('date-range').textContent = dateFormat.formatRange(start, end);
  const tasks = weekTasks(plan);
  const { team, people } = weekCapacity(tasks);
  byId('capacities').replaceChildren(renderCapacity('Team capacity', team),
    ...Object.keys(roster).map(name => renderCapacity(name, people[name])));
  renderLedger(tasks);
}

function resetFilters() {
  search.value = '';
  assigneeFilter.value = 'all';
  statusFilter.value = 'all';
}

function clearErrors() {
  for (const input of form.querySelectorAll('[aria-invalid]')) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
  errorSummary.replaceChildren();
  errorSummary.hidden = true;
}

function showErrors(error) {
  clearErrors();
  if (error instanceof AssignmentError) {
    for (const [name, message] of Object.entries(error.fields)) {
      const input = form.elements.namedItem(name);
      const detail = document.createElement('p');
      detail.id = 'error-' + name;
      detail.textContent = message;
      errorSummary.append(detail);
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', detail.id);
    }
  } else {
    errorSummary.textContent = error.message;
  }
  errorSummary.hidden = false;
  form.querySelector('[aria-invalid]')?.focus();
}

function suggestSelectedWeek() {
  suggestedWeek = plan.selectedWeek;
  assignmentWeek.value = suggestedWeek;
}

function renderWeekChange() {
  if (assignmentWeek.value === suggestedWeek) suggestSelectedWeek();
  renderWeek();
}

assignmentWeek.addEventListener('input', () => { suggestedWeek = null; });

function openEditor(task = null) {
  if (task && editId === null) {
    newAssignmentDraft = Object.fromEntries(new FormData(form));
    // A suggested week follows navigation. An explicitly chosen week stays put.
    if (newAssignmentDraft.week === suggestedWeek) delete newAssignmentDraft.week;
  }
  const values = task ?? newAssignmentDraft;
  editId = task?.id ?? null;
  form.reset();
  clearErrors();
  if (values) {
    for (const key of ['title', 'assignee', 'estimate', 'status']) {
      form.elements.namedItem(key).value = values[key];
    }
  }
  if (values?.week !== undefined) {
    suggestedWeek = null;
    assignmentWeek.value = values.week;
  } else {
    suggestSelectedWeek();
  }
  if (!task) newAssignmentDraft = null;
  byId('editor-heading').textContent = task ? 'Edit assignment' : 'New assignment';
  byId('save-label').textContent = task ? 'Save changes' : 'Save assignment';
  byId('save-icon').setAttribute('href', task ? '#pen' : '#plus');
  byId('cancel').hidden = !task;
}

function focusRowOrSearch(id) {
  const row = [...list.children].find(item => item.dataset.taskId === id);
  (row?.querySelector('[data-testid="edit-task"]') ?? search).focus();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const draft = Object.fromEntries(new FormData(form));
  const id = editId;
  try {
    if (!await commit(current => saveAssignment(current, draft, id))) return;
    renderWeek();
    openEditor();
    if (id) focusRowOrSearch(id);
    else byId('title').focus();
    announce('Saved “' + draft.title.trim() + '” in ' + draft.week + '.');
  } catch (error) {
    showErrors(error);
  }
});

byId('cancel').addEventListener('click', () => {
  const id = editId;
  openEditor();
  focusRowOrSearch(id);
  announce('Edit cancelled.');
});

for (const link of document.querySelectorAll('a[href="#title"]')) {
  link.addEventListener('click', event => {
    event.preventDefault();
    if (editId) openEditor();
    byId('title').focus();
  });
}

list.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const id = button.closest('[data-task-id]').dataset.taskId;
  const task = plan.tasks.find(item => item.id === id);
  if (!task) return;
  if (button.dataset.testid === 'edit-task') {
    openEditor(task);
    byId('title').focus();
    return;
  }
  if (!confirm('Delete “' + task.title + '” from ' + task.week + '?')) return;
  if (!await commit(current => deleteAssignment(current, id))) return;
  if (id === editId) openEditor();
  renderWeek();
  search.focus();
  announce('Deleted “' + task.title + '”.');
});

viewWeek.addEventListener('change', async () => {
  const week = viewWeek.value;
  if (!weekStart(week)) {
    viewWeek.value = plan.selectedWeek;
    announce('Choose a valid ISO week.');
    return;
  }
  if (!await commit(current => selectWeek(current, week))) {
    viewWeek.value = plan.selectedWeek;
    return;
  }
  renderWeekChange();
});

search.addEventListener('input', () => renderLedger());
assigneeFilter.addEventListener('change', () => renderLedger());
statusFilter.addEventListener('change', () => renderLedger());
byId('clear-filters').addEventListener('click', () => {
  resetFilters();
  renderLedger();
});

byId('duplicate').addEventListener('click', async () => {
  const button = byId('duplicate');
  button.setAttribute('aria-busy', 'true');
  if (button.disabled) return;
  button.disabled = true;
  let copied = 0;
  try {
    if (!await commit(current => {
      const next = duplicateWeek(current);
      copied = next.tasks.length - current.tasks.length;
      return next;
    })) return;
    resetFilters();
    renderWeekChange();
    announce(copied + (copied === 1 ? ' assignment copied to ' : ' assignments copied to ') + plan.selectedWeek + '.');
  } catch (error) {
    announce(error.message);
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.focus({ preventScroll: true });
  }
});

byId('export').addEventListener('click', () => {
  const { contents, filename } = exportWeek(plan);
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  announce('CSV exported for ' + plan.selectedWeek + '.');
});

window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  try {
    // An editor in another tab can browse independently. Keep this tab's week.
    plan = { ...readPlan(localStorage), selectedWeek: plan.selectedWeek };
    renderWeek();
  } catch {
    storageProblem();
  }
});

try {
  plan = readPlan(localStorage);
} catch {
  storageProblem();
}
openEditor();
renderWeek();
