export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(["planned", "active", "done"]);
export const DEFAULT_WEEK = "2026-W50";
export const STORAGE_KEY = "field-notes.weekly-desk.v1";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function firstMonday(year) {
  const date = new Date(0);
  date.setUTCFullYear(year, 0, 4);
  date.setUTCDate(4 - (date.getUTCDay() + 6) % 7);
  return date;
}

function isoWeek(monday) {
  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const year = thursday.getUTCFullYear();
  const week = 1 + Math.round((monday - firstMonday(year)) / WEEK_MS);
  return String(year).padStart(4, "0") + "-W" + String(week).padStart(2, "0");
}

export function weekMonday(week) {
  if (typeof week !== "string") return null;
  const match = /^(\d{4,})-W(\d{2})$/.exec(week);
  if (!match || Number(match[1]) < 1) return null;
  const monday = firstMonday(Number(match[1]));
  monday.setUTCDate(monday.getUTCDate() + (Number(match[2]) - 1) * 7);
  return isoWeek(monday) === week ? monday : null;
}

export function followingWeek(week) {
  const date = weekMonday(week);
  if (!date) throw new Error("Choose a valid ISO week.");
  date.setUTCDate(date.getUTCDate() + 7);
  const next = isoWeek(date);
  if (!weekMonday(next)) throw new Error("The next week is outside the supported date range.");
  return next;
}

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

export function fieldMessage(name, value) {
  switch (name) {
    case "title": {
      const title = typeof value === "string" ? value.trim() : "";
      if (!title) return "Give this assignment a title.";
      if (Array.from(title).length > 120) return "Shorten the title to 120 characters or fewer.";
      break;
    }
    case "assignee":
      if (typeof value !== "string" || !Object.hasOwn(ROSTER, value)) return "Choose Alex, Mei or Sam.";
      break;
    case "status":
      if (!STATUSES.includes(value)) return "Choose an assignment status.";
      break;
    case "week":
      if (!weekMonday(value)) return "Choose a valid ISO week for this assignment.";
      break;
    case "estimate": {
      const hours = typeof value === "string" ? Number(value) : value;
      if (!Number.isFinite(hours) || hours <= 0 || hours > 80) {
        return "Enter an estimate greater than 0 and up to 80 hours.";
      }
      break;
    }
  }
  return "";
}

export function validateAssignment(draft) {
  for (const name of ["title", "assignee", "status", "week", "estimate"]) {
    const message = fieldMessage(name, draft[name]);
    if (message) throw new FieldError(name, message);
  }
  return {
    title: draft.title.trim(), assignee: draft.assignee, week: draft.week,
    estimate: Number(draft.estimate), status: draft.status
  };
}

function emptyState() {
  return { selectedWeek: DEFAULT_WEEK, tasks: [] };
}

function allFilters() {
  return { search: "", assignee: "all", status: "all" };
}

function freshId(used) {
  let id;
  do {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  } while (used.has(id));
  used.add(id);
  return id;
}

function readState(storage) {
  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    throw new Error("Browser storage is unavailable. Allow local storage to open and save your desk.");
  }
  if (raw === null) return emptyState();
  try {
    const state = JSON.parse(raw);
    if (!weekMonday(state.selectedWeek) || !Array.isArray(state.tasks)) throw new Error();
    const ids = new Set();
    for (const task of state.tasks) {
      const normalized = validateAssignment(task);
      if (typeof task.id !== "string" || !task.id || ids.has(task.id) ||
          normalized.estimate !== task.estimate || normalized.title !== task.title) throw new Error();
      ids.add(task.id);
    }
    return state;
  } catch {
    throw new Error("The saved desk could not be read. Its contents have been kept in browser storage.");
  }
}

export class EditorialDesk {
  constructor(storage) {
    this.storage = storage;
    this.state = emptyState();
    this.filters = allFilters();
  }

  reload() {
    this.state = readState(this.storage);
  }

  get weeklyTasks() {
    return this.state.tasks.filter(task => task.week === this.state.selectedWeek);
  }

  get visibleTasks() {
    const { search, assignee, status } = this.filters;
    const query = search.trim().toLowerCase();
    return this.weeklyTasks.filter(task =>
      task.title.toLowerCase().includes(query) &&
      (assignee === "all" || task.assignee === assignee) &&
      (status === "all" || task.status === status)
    );
  }

  clearFilters() {
    this.filters = allFilters();
  }

  // Read the latest collection before each write. Commit tasks and week together.
  commit(change) {
    const next = change(readState(this.storage).tasks);
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      throw new Error("This change could not be saved. Check available browser storage and try again.");
    }
    this.state = next;
  }

  selectWeek(week) {
    if (!weekMonday(week)) throw new Error("Choose a valid ISO week.");
    this.commit(tasks => ({ tasks, selectedWeek: week }));
  }

  save(draft, editingId = null) {
    const assignment = validateAssignment(draft);
    let saved;
    this.commit(tasks => {
      if (editingId !== null && !tasks.some(task => task.id === editingId)) {
        throw new Error("This assignment has already been removed. Cancel the edit to start a new assignment.");
      }
      const id = editingId ?? freshId(new Set(tasks.map(task => task.id)));
      saved = { id, ...assignment };
      const updated = editingId === null ? [...tasks, saved] : tasks.map(task => task.id === id ? saved : task);
      return { tasks: updated, selectedWeek: this.state.selectedWeek };
    });
    return saved;
  }

  remove(id) {
    this.commit(tasks => ({ tasks: tasks.filter(task => task.id !== id), selectedWeek: this.state.selectedWeek }));
  }

  duplicateWeek() {
    const source = this.state.selectedWeek;
    const target = followingWeek(source);
    let count;
    this.commit(tasks => {
      const used = new Set(tasks.map(task => task.id));
      const copies = tasks.filter(task => task.week === source).map(task => ({
        ...task, id: freshId(used), week: target, status: "planned"
      }));
      count = copies.length;
      return { tasks: [...tasks, ...copies], selectedWeek: target };
    });
    this.clearFilters();
    return count;
  }
}

// Round floating-point addition to the precision of the entered decimal hours.
export function addHours(a, b) {
  const decimalPlaces = n => {
    const [digits, exponent = "0"] = String(n).split("e");
    return (digits.split(".")[1]?.length ?? 0) - Number(exponent);
  };
  const places = Math.max(0, decimalPlaces(a), decimalPlaces(b));
  return places > 100 ? a + b : Number((a + b).toFixed(places));
}

export function capacityFor(tasks) {
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const load = tasks.filter(task => task.assignee === name && task.status !== "done")
      .reduce((total, task) => addHours(total, task.estimate), 0);
    return { name, capacity, load, remaining: addHours(capacity, -load), overloaded: load > capacity };
  });
  return { people, load: people.reduce((total, person) => addHours(total, person.load), 0),
    capacity: people.reduce((total, person) => total + person.capacity, 0) };
}

const CSV_FIELDS = ["id", "title", "assignee", "week", "estimate", "status"];
export function exportCsv(tasks) {
  function escape(value) {
    const text = String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }
  const rows = tasks.map(task => CSV_FIELDS.map(field => escape(task[field])).join(","));
  return [CSV_FIELDS.join(","), ...rows].join("\r\n");
}
