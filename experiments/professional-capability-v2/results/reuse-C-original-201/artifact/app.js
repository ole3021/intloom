import {
  EditorialDesk, FieldError, ROSTER, STATUSES, STORAGE_KEY, capacityFor, exportCsv, weekMonday
} from "./desk.js";
import { bindFieldError } from "./form-validation.js";

const byId = id => document.getElementById(id);
const hook = (name, root = document) => root.querySelector('[data-testid="' + name + '"]');
const storage = {
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value)
};
const desk = new EditorialDesk(storage);
const form = byId("task-form");
const validation = bindFieldError(form, byId("validation-error"));
const fields = form.elements;
const weekView = byId("view-week");
const list = byId("task-list");
const search = byId("search-input");
const assigneeFilter = byId("filter-assignee");
const statusFilter = byId("filter-status");
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
});
let editingId = null;
let renderedWeek = null;
let feedbackTimer;

function titleCase(value) {
  return value[0].toUpperCase() + value.slice(1);
}

for (const name of Object.keys(ROSTER)) {
  fields.assignee.add(new Option(name, name));
  assigneeFilter.add(new Option(name, name));
}
for (const status of STATUSES) {
  fields.status.add(new Option(titleCase(status), status));
  statusFilter.add(new Option(titleCase(status), status));
}

function announce(message) {
  clearTimeout(feedbackTimer);
  byId("feedback").textContent = message;
  feedbackTimer = setTimeout(() => { byId("feedback").textContent = ""; }, 6500);
}

function run(action) {
  try {
    action();
    byId("storage-error").hidden = true;
  } catch (error) {
    byId("feedback").textContent = "";
    if (error instanceof FieldError) {
      validation.show(error);
    } else {
      byId("storage-error").textContent = error.message;
      byId("storage-error").hidden = false;
      byId("storage-error").scrollIntoView({ block: "nearest" });
    }
  }
}

function renderCapacity(tasks) {
  const { people, load, capacity } = capacityFor(tasks);
  const team = hook("team-capacity");
  team.dataset.load = String(load);
  team.dataset.capacity = String(capacity);
  byId("team-load").textContent = load;
  for (const person of people) {
    let block = hook("capacity-" + person.name);
    if (!block) {
      block = byId("person-template").content.firstElementChild.cloneNode(true);
      block.dataset.testid = "capacity-" + person.name;
      block.dataset.person = person.name;
      block.querySelector(".initial").textContent = person.name[0];
      block.querySelector(".person-name").textContent = person.name;
      byId("capacities").append(block);
    }
    block.dataset.load = String(person.load);
    block.dataset.capacity = String(person.capacity);
    block.dataset.overloaded = String(person.overloaded);
    const booked = document.createElement("strong");
    booked.textContent = person.load;
    block.querySelector(".person-hours").replaceChildren(booked, " / " + person.capacity + " h");
    block.querySelector(".meter i").style.width = Math.min(100, person.load / person.capacity * 100) + "%";
    let availability = person.remaining + " h available";
    if (!person.remaining) availability = "Fully booked";
    if (person.overloaded) availability = Math.abs(person.remaining) + " h over capacity";
    block.querySelector(".availability").textContent = availability;
  }
}

function taskCard(task) {
  const card = byId("task-template").content.firstElementChild.cloneNode(true);
  card.dataset.taskId = task.id;
  card.dataset.person = task.assignee;
  card.classList.toggle("is-editing", task.id === editingId);
  hook("task-title", card).textContent = task.title;
  card.querySelector(".initial").textContent = task.assignee[0];
  hook("task-assignee", card).textContent = task.assignee;
  hook("task-estimate", card).textContent = task.estimate + " h";
  const status = hook("task-status", card);
  status.textContent = task.status;
  status.dataset.status = task.status;
  const edit = hook("edit-task", card);
  edit.setAttribute("aria-label", "Edit " + task.title);
  edit.addEventListener("click", () => editTask(task));
  const remove = hook("delete-task", card);
  remove.setAttribute("aria-label", "Delete " + task.title);
  remove.addEventListener("click", () => deleteTask(task));
  return card;
}

function renderList() {
  const visible = desk.visibleTasks;
  const total = desk.weeklyTasks.length;
  list.replaceChildren(...visible.map(taskCard));
  byId("result-count").textContent = visible.length === total ? total : visible.length + " / " + total;
  byId("result-count").setAttribute("aria-label", visible.length + " of " + total + " assignments visible");
  byId("empty-state").hidden = visible.length > 0;
  if (visible.length) return;
  byId("empty-heading").textContent = total ? "No matching assignments" : "No assignments yet";
  byId("empty-description").textContent = total ? "Try another title, assignee or status." : "Add your first assignment for this week.";
  const action = byId("empty-action");
  action.firstChild.textContent = total ? "Show all assignments" : "Create an assignment";
}

function renderBoard() {
  weekView.value = desk.state.selectedWeek;
  const start = weekMonday(desk.state.selectedWeek);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  byId("week-range").textContent = dateFormat.formatRange(start, end);
  if (editingId === null && renderedWeek !== desk.state.selectedWeek) {
    fields.week.value = desk.state.selectedWeek;
    validation.recheck();
  }
  renderedWeek = desk.state.selectedWeek;
  search.value = desk.filters.search;
  assigneeFilter.value = desk.filters.assignee;
  statusFilter.value = desk.filters.status;
  renderCapacity(desk.weeklyTasks);
  renderList();
}

function formMode(editing) {
  byId("form-heading").textContent = editing ? "Edit assignment" : "New assignment";
  const save = hook("save-task");
  save.querySelector("span").textContent = editing ? "Save changes" : "Add assignment";
  save.querySelector("use").setAttribute("href", editing ? "#i-check" : "#i-plus");
  hook("cancel-edit").hidden = !editing;
}

function resetForm() {
  editingId = null;
  form.reset();
  fields.week.value = desk.state.selectedWeek;
  formMode(false);
}

function editTask(task) {
  editingId = task.id;
  validation.clear();
  formMode(true);
  for (const name of ["title", "assignee", "week", "estimate", "status"]) {
    fields.namedItem(name).value = task[name];
  }
  renderList();
  fields.title.focus();
}

function focusEditButton(id) {
  const card = Array.from(list.children).find(item => item.dataset.taskId === id);
  (card ? hook("edit-task", card) : fields.title).focus();
}

function deleteTask(task) {
  if (!window.confirm('Delete “' + task.title + '” from ' + task.week + '?')) return;
  run(() => {
    desk.remove(task.id);
    if (editingId === task.id) resetForm();
    renderBoard();
    (list.querySelector("button") ?? search).focus();
    announce('Deleted “' + task.title + '” from ' + task.week + '.');
  });
}

form.addEventListener("submit", event => {
  event.preventDefault();
  validation.recheck();
  run(() => {
    const priorId = editingId;
    const saved = desk.save(Object.fromEntries(new FormData(form)), editingId);
    resetForm();
    renderBoard();
    if (priorId !== null) focusEditButton(priorId);
    announce('Saved “' + saved.title + '” to ' + saved.week + '.');
  });
});

hook("cancel-edit").addEventListener("click", () => {
  const priorId = editingId;
  resetForm();
  renderList();
  focusEditButton(priorId);
  announce("Edit cancelled.");
});

weekView.addEventListener("change", () => {
  run(() => {
    desk.selectWeek(weekView.value);
    renderBoard();
  });
  weekView.value = desk.state.selectedWeek;
});

function filterList() {
  desk.filters = { search: search.value, assignee: assigneeFilter.value, status: statusFilter.value };
  renderList();
}

function clearFilters() {
  desk.clearFilters();
  renderBoard();
}

search.addEventListener("input", filterList);
assigneeFilter.addEventListener("change", filterList);
statusFilter.addEventListener("change", filterList);
hook("clear-filters").addEventListener("click", clearFilters);
byId("empty-action").addEventListener("click", () => {
  if (desk.weeklyTasks.length) {
    clearFilters();
    search.focus();
  } else {
    if (editingId !== null) resetForm();
    fields.title.focus();
  }
});

hook("duplicate-week").addEventListener("click", () => run(() => {
  const count = desk.duplicateWeek();
  renderBoard();
  announce(count + (count === 1 ? " assignment" : " assignments") + " copied to " + desk.state.selectedWeek + " as planned.");
}));

hook("export-csv").addEventListener("click", () => run(() => {
  const csv = new Blob([exportCsv(desk.weeklyTasks)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(csv);
  const link = document.createElement("a");
  link.href = url;
  link.download = "field-notes-" + desk.state.selectedWeek + ".csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce("Exported assignments for " + desk.state.selectedWeek + ".");
}));

window.addEventListener("storage", event => {
  if (event.key === STORAGE_KEY || event.key === null) run(() => { desk.reload(); renderBoard(); });
});

run(() => desk.reload());
renderBoard();
