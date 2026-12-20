// The persisted desk contains only saved assignments and the selected ISO week.
export const INITIAL_WEEK = '2026-W50';
export const CAPACITIES = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const STORAGE_KEY = 'field-notes.assignment-desk.v1';
export const DEFAULT_FILTERS = Object.freeze({ search: '', assignee: 'all', status: 'all' });
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export async function withDeskLock(write) {
  if (!navigator.locks) return write();
  // A synchronous validation error must settle the callback's promise so the lock releases.
  return navigator.locks.request(STORAGE_KEY, async () => write());
}

function firstMonday(year) {
  // January 4 always belongs to ISO week 1. setUTCFullYear also handles years 1–99.
  const date = new Date(0);
  date.setUTCFullYear(year, 0, 4);
  date.setUTCDate(4 - (date.getUTCDay() + 6) % 7);
  return date;
}

export function weekStart(week) {
  if (typeof week !== 'string') return null;
  const match = /^(\d{4,})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  if (year < 1 || number < 1 || number > 53) return null;
  const start = new Date(firstMonday(year).getTime() + (number - 1) * WEEK_MS);
  return start < firstMonday(year + 1) ? start : null;
}

export function followingWeek(week) {
  const start = weekStart(week);
  if (!start) throw new Error('Choose a valid planning week.');
  const monday = new Date(start.getTime() + WEEK_MS);
  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const year = thursday.getUTCFullYear();
  const weekNumber = 1 + Math.round((monday - firstMonday(year)) / WEEK_MS);
  return String(year).padStart(4, '0') + '-W' + String(weekNumber).padStart(2, '0');
}

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

export function assignmentValues(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) throw new FieldError('title', 'Enter a title for this assignment.');
  if ([...title].length > 120) throw new FieldError('title', 'Shorten the assignment title to 120 characters or fewer.');
  if (typeof input.assignee !== 'string' || !Object.hasOwn(CAPACITIES, input.assignee)) throw new FieldError('assignee', 'Choose Alex, Mei, or Sam as the assignee.');
  const estimate = Number(input.estimate);
  if (!['string', 'number'].includes(typeof input.estimate) || !Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'For the estimate, enter more than 0 and up to 80 hours.');
  }
  if (!weekStart(input.week)) throw new FieldError('week', 'Choose a valid ISO week for the assignment.');
  if (!STATUSES.includes(input.status)) throw new FieldError('status', 'Choose Planned, Active, or Done for the status.');
  return { title, assignee: input.assignee, week: input.week, estimate, status: input.status };
}

export function tasksInWeek(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function visibleTasks(weekTasks, { search = '', assignee = 'all', status = 'all' } = {}) {
  const query = search.trim().toLowerCase();
  return weekTasks.filter(task =>
    task.title.toLowerCase().includes(query) &&
    (assignee === 'all' || task.assignee === assignee) &&
    (status === 'all' || task.status === status)
  );
}

// Sum the decimal hour values without accumulating binary rounding artifacts.
export function addHours(...values) {
  const parts = values.map(value => {
    const [mantissa, exp = '0'] = String(value).toLowerCase().split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    return { units: BigInt(whole + fraction), power: Number(exp) - fraction.length };
  });
  const power = Math.min(0, ...parts.map(part => part.power));
  const sum = parts.reduce((total, part) => total + part.units * 10n ** BigInt(part.power - power), 0n);
  return Number(sum.toString() + 'e' + power);
}

export function capacityFor(weekTasks) {
  const people = Object.entries(CAPACITIES).map(([name, capacity]) => {
    const estimates = weekTasks.filter(task => task.assignee === name && task.status !== 'done').map(task => task.estimate);
    const load = addHours(...estimates);
    return { name, capacity, load, overloaded: load > capacity };
  });
  return { people, load: addHours(...people.map(person => person.load)), capacity: 60 };
}

const COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

export function csvFor(weekTasks) {
  function escapeCell(value) {
    const text = String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }
  return [COLUMNS.join(','), ...weekTasks.map(task => COLUMNS.map(key => escapeCell(task[key])).join(','))].join('\r\n');
}

function freshId(used) {
  let id;
  do {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  } while (used.has(id));
  used.add(id);
  return id;
}

function readDesk(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return { selectedWeek: INITIAL_WEEK, tasks: [] };
  try {
    const saved = JSON.parse(raw);
    if (!weekStart(saved.selectedWeek) || !Array.isArray(saved.tasks)) throw new Error();
    const ids = new Set();
    for (const task of saved.tasks) {
      const values = assignmentValues(task);
      if (values.title !== task.title || values.estimate !== task.estimate ||
          typeof task.id !== 'string' || !task.id || ids.has(task.id)) throw new Error();
      ids.add(task.id);
    }
    return saved;
  } catch {
    throw new Error('The saved desk could not be read. Recover your browser’s stored data before saving changes.');
  }
}

export class Desk {
  constructor(storage) {
    this.storage = storage;
    this.clearFilters();
    this.reload();
  }

  clearFilters() {
    this.filters = { ...DEFAULT_FILTERS };
  }

  reload() {
    this.state = readDesk(this.storage);
  }

  commit(next) {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      throw new Error('Could not save on this device. Check available browser storage and try again.');
    }
    this.state = next;
  }

  save(draft, id = null) {
    const values = assignmentValues(draft);
    const state = readDesk(this.storage);
    if (id !== null && !state.tasks.some(task => task.id === id)) throw new Error('This assignment has already been deleted. Cancel the edit to start another.');
    const task = { id: id ?? freshId(new Set(state.tasks.map(task => task.id))), ...values };
    const tasks = id === null ? [...state.tasks, task] : state.tasks.map(item => item.id === id ? task : item);
    this.commit({ ...state, tasks });
    return task;
  }

  remove(id) {
    const state = readDesk(this.storage);
    this.commit({ ...state, tasks: state.tasks.filter(task => task.id !== id) });
  }

  selectWeek(week) {
    if (!weekStart(week)) throw new Error('Choose a valid planning week.');
    this.commit({ ...readDesk(this.storage), selectedWeek: week });
  }

  duplicate(week = this.state.selectedWeek) {
    const state = readDesk(this.storage);
    const selectedWeek = followingWeek(week);
    const used = new Set(state.tasks.map(task => task.id));
    const copies = tasksInWeek(state.tasks, week).map(task => ({
      ...task, id: freshId(used), week: selectedWeek, status: 'planned'
    }));
    this.commit({ selectedWeek, tasks: [...state.tasks, ...copies] });
    this.clearFilters();
    return copies.length;
  }
}
